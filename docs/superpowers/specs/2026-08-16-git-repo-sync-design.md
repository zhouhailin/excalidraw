# Git 仓库同步集成设计文档

## 概述

为 Excalidraw 集成 GitHub 和 Gitee 代码仓库同步功能。用户通过 OAuth2 登录 GitHub 或 Gitee 后，每次保存画布时自动将 `.excalidraw` 文件 commit & push 到对应平台的仓库中作为版本备份。同时提供对话框界面浏览和加载仓库中的文件。

## 需求

| 功能 | 描述 |
|------|------|
| OAuth2 登录 | 支持 GitHub OAuth 和 Gitee OAuth |
| 自动同步 | 保存时自动 commit & push `.excalidraw` 文件到对应平台的仓库 |
| 自动建仓库 | 首次保存时自动创建固定名称的仓库（`excalidraw-workspace`） |
| 浏览文件 | 通过对话框列出仓库中的 `.excalidraw` 文件，点击加载到画布 |
| 平台路由 | GitHub 登录 → GitHub 仓库；Gitee 登录 → Gitee 仓库 |

## 架构设计

### 方案选择

采用 **纯前端 + GitProvider 抽象层** 方案。所有逻辑在浏览器端完成，直接调用 GitHub REST API 和 Gitee API v5，无需额外后端服务。

### 模块结构

```
excalidraw-app/
├── git/
│   ├── types.ts              # GitProvider 接口定义
│   ├── GitHubProvider.ts      # GitHub API 实现
│   ├── GiteeProvider.ts       # Gitee API 实现
│   ├── GitProviderFactory.ts  # 根据登录状态创建对应 Provider
│   ├── oauth.ts              # OAuth2 流程（GitHub & Gitee）
│   ├── useGitSync.ts         # React Hook：自动同步逻辑
│   ├── gitSyncState.ts       # Jotai atom：同步状态管理
│   └── GitSyncStatus.tsx     # 同步状态 UI 组件
├── components/
│   ├── GitLoginButton.tsx     # GitHub/Gitee 登录按钮
│   ├── GitRepoDialog.tsx      # 从仓库打开文件对话框
│   └── GitSettingsPanel.tsx   # 设置面板（仓库配置）
```

### 核心接口

```typescript
// excalidraw-app/git/types.ts

export type Platform = "github" | "gitee";

export interface AuthToken {
  accessToken: string;
  tokenType: string;
  scope: string;
  platform: Platform;
}

export interface RepoInfo {
  owner: string;
  name: string;
  fullName: string;
  private: boolean;
  defaultBranch: string;
}

export interface FileEntry {
  name: string;
  path: string;
  sha: string;
  size: number;
  lastModified: string;
}

export interface CommitResult {
  sha: string;
  url: string;
  message: string;
}

export interface GitProvider {
  // OAuth
  getAuthUrl(): string;
  handleCallback(code: string): Promise<AuthToken>;
  getUser(): Promise<{ login: string; avatarUrl: string }>;

  // 仓库操作
  ensureRepo(): Promise<RepoInfo>;
  listFiles(): Promise<FileEntry[]>;
  getFileContent(path: string): Promise<string>;
  deleteFile(path: string, message?: string): Promise<void>;

  // 文件同步
  commitAndPush(
    filePath: string,
    content: string,
    message: string,
  ): Promise<CommitResult>;
}
```

### 数据流

```
用户保存画布
    ↓
Excalidraw onChange / actionSaveFileToDisk
    ↓
useGitSync hook 拦截（防抖 2s）
    ↓
serializeAsJSON → 编码为 .excalidraw 内容
    ↓
GitProvider.commitAndPush(filePath, content, commitMessage)
    ↓
调用 GitHub/Gitee Contents API
    ↓
更新同步状态 atom（syncing → success/error）
    ↓
GitSyncStatus 组件渲染状态图标
```

## OAuth2 认证

### GitHub OAuth（PKCE）

GitHub 支持 Authorization Code + PKCE flow，适用于公开客户端（SPA）：

1. 生成 `code_verifier`（随机字符串）和 `code_challenge`（SHA256 hash）
2. 重定向到 `https://github.com/login/oauth/authorize?client_id=XXX&scope=repo&code_challenge=YYY&code_challenge_method=S256`
3. 用户授权后回调，携带 `code`
4. 用 `code` + `code_verifier` 换取 `access_token`

**所需 scope：** `repo`（完整仓库读写权限）

### Gitee OAuth（Authorization Code）

Gitee 使用标准 Authorization Code flow：

1. 重定向到 `https://gitee.com/oauth/authorize?client_id=XXX&redirect_uri=YYY&response_type=code&scope=projects`
2. 用户授权后回调，携带 `code`
3. 用 `code` 换取 `access_token`（需要 client_secret）

**所需 scope：** `projects`（仓库读写权限）

### Token 存储

```typescript
// excalidraw-app/git/oauth.ts

const GIT_TOKEN_KEY = "excalidraw-git-token";

export function storeToken(token: AuthToken): void {
  const encrypted = btoa(JSON.stringify(token)); // 简单编码，生产环境可用更强加密
  localStorage.setItem(GIT_TOKEN_KEY, encrypted);
}

export function getStoredToken(): AuthToken | null {
  const encrypted = localStorage.getItem(GIT_TOKEN_KEY);
  if (!encrypted) return null;
  try {
    return JSON.parse(atob(encrypted));
  } catch {
    return null;
  }
}

export function clearToken(): void {
  localStorage.removeItem(GIT_TOKEN_KEY);
}
```

## GitHub Provider 实现

### API 映射

| 操作 | 方法 | Endpoint |
|------|------|----------|
| 获取用户 | GET | `/user` |
| 创建仓库 | POST | `/user/repos` |
| 检查仓库 | GET | `/repos/{owner}/{repo}` |
| 列出文件 | GET | `/repos/{owner}/{repo}/contents/{path}` |
| 获取文件 | GET | `/repos/{owner}/{repo}/contents/{path}` |
| 创建/更新文件 | PUT | `/repos/{owner}/{repo}/contents/{path}` |
| 删除文件 | DELETE | `/repos/{owner}/{repo}/contents/{path}` |

### 关键实现

```typescript
// excalidraw-app/git/GitHubProvider.ts

const GITHUB_API = "https://api.github.com";
const REPO_NAME = "excalidraw-workspace";

export class GitHubProvider implements GitProvider {
  private token: string;
  private repo: RepoInfo | null = null;

  constructor(token: string) {
    this.token = token;
  }

  private async request<T>(endpoint: string, options?: RequestInit): Promise<T> {
    const response = await fetch(`${GITHUB_API}${endpoint}`, {
      ...options,
      headers: {
        Authorization: `Bearer ${this.token}`,
        Accept: "application/vnd.github.v3+json",
        "Content-Type": "application/json",
        ...options?.headers,
      },
    });
    if (!response.ok) {
      throw new Error(`GitHub API error: ${response.status}`);
    }
    return response.json();
  }

  async ensureRepo(): Promise<RepoInfo> {
    if (this.repo) return this.repo;

    try {
      this.repo = await this.request<RepoInfo>(`/repos/me/${REPO_NAME}`);
    } catch {
      // 仓库不存在，创建
      this.repo = await this.request<RepoInfo>("/user/repos", {
        method: "POST",
        body: JSON.stringify({
          name: REPO_NAME,
          private: true,
          auto_init: true,
        }),
      });
    }
    return this.repo;
  }

  async commitAndPush(
    filePath: string,
    content: string,
    message: string,
  ): Promise<CommitResult> {
    const repo = await this.ensureRepo();
    const encodedContent = btoa(unescape(encodeURIComponent(content)));

    // 检查文件是否已存在（更新需要 sha）
    let sha: string | undefined;
    try {
      const existing = await this.request<{ sha: string }>(
        `/repos/${repo.owner}/${repo.name}/contents/${filePath}`,
      );
      sha = existing.sha;
    } catch {
      // 文件不存在，创建新文件
    }

    const body: Record<string, string> = {
      message,
      content: encodedContent,
    };
    if (sha) body.sha = sha;

    return this.request(
      `/repos/${repo.owner}/${repo.name}/contents/${filePath}`,
      { method: "PUT", body: JSON.stringify(body) },
    );
  }

  // ... 其他方法实现
}
```

## Gitee Provider 实现

### API 映射

| 操作 | 方法 | Endpoint |
|------|------|----------|
| 获取用户 | GET | `/api/v5/user` |
| 创建仓库 | POST | `/api/v5/user/repos` |
| 检查仓库 | GET | `/api/v5/repos/{owner}/{repo}` |
| 列出文件 | GET | `/api/v5/repos/{owner}/{repo}/contents/{path}` |
| 获取文件 | GET | `/api/v5/repos/{owner}/{repo}/contents/{path}` |
| 创建/更新文件 | PUT | `/api/v5/repos/{owner}/{repo}/contents/{path}` |
| 删除文件 | DELETE | `/api/v5/repos/{owner}/{repo}/contents/{path}` |

### 关键实现

```typescript
// excalidraw-app/git/GiteeProvider.ts

const GITEE_API = "https://gitee.com/api/v5";
const REPO_NAME = "excalidraw-workspace";

export class GiteeProvider implements GitProvider {
  private token: string;
  private repo: RepoInfo | null = null;

  constructor(token: string) {
    this.token = token;
  }

  private async request<T>(endpoint: string, options?: RequestInit): Promise<T> {
    const url = new URL(`${GITEE_API}${endpoint}`);
    url.searchParams.set("access_token", this.token);

    const response = await fetch(url.toString(), {
      ...options,
      headers: {
        "Content-Type": "application/json",
        ...options?.headers,
      },
    });
    if (!response.ok) {
      throw new Error(`Gitee API error: ${response.status}`);
    }
    return response.json();
  }

  async ensureRepo(): Promise<RepoInfo> {
    if (this.repo) return this.repo;

    try {
      const user = await this.request<{ login: string }>("/user");
      this.repo = await this.request<RepoInfo>(
        `/repos/${user.login}/${REPO_NAME}`,
      );
    } catch {
      // 仓库不存在，创建
      this.repo = await this.request<RepoInfo>("/user/repos", {
        method: "POST",
        body: JSON.stringify({
          name: REPO_NAME,
          private: true,
          auto_init: true,
        }),
      });
    }
    return this.repo;
  }

  // ... 其他方法实现（与 GitHub 类似）
}
```

## 自动同步 Hook

```typescript
// excalidraw-app/git/useGitSync.ts

import { useCallback, useEffect, useRef } from "react";
import { useAtom } from "../app-jotai";
import { gitSyncStatusAtom } from "./gitSyncState";
import { serializeAsJSON } from "@excalidraw/excalidraw/data/json";

export function useGitSync(
  excalidrawAPI: ExcalidrawImperativeAPI | null,
  provider: GitProvider | null,
) {
  const [status, setStatus] = useAtom(gitSyncStatusAtom);
  const timerRef = useRef<number>();

  const sync = useCallback(
    async (elements, appState, files) => {
      if (!provider || !excalidrawAPI) return;

      // 清除之前的定时器
      if (timerRef.current) {
        clearTimeout(timerRef.current);
      }

      // 防抖 2 秒
      timerRef.current = window.setTimeout(async () => {
        setStatus({ state: "syncing" });
        try {
          const json = serializeAsJSON(elements, appState, files, "local");
          const fileName = `${appState.name || "untitled"}.excalidraw`;

          await provider.commitAndPush(
            fileName,
            json,
            `Update ${fileName} - ${new Date().toISOString()}`,
          );

          setStatus({ state: "success", lastSyncTime: Date.now() });
        } catch (error) {
          setStatus({ state: "error", message: error.message });
        }
      }, 2000);
    },
    [provider, excalidrawAPI, setStatus],
  );

  return { sync, status };
}
```

## 状态管理

```typescript
// excalidraw-app/git/gitSyncState.ts

import { atom } from "../app-jotai";

export type SyncStatus =
  | { state: "idle" }
  | { state: "syncing" }
  | { state: "success"; lastSyncTime: number }
  | { state: "error"; message: string };

export const gitSyncStatusAtom = atom<SyncStatus>({ state: "idle" });

export const gitProviderAtom = atom<GitProvider | null>(null);
```

## UI 集成

### 1. 登录入口

在 `AppMainMenu.tsx` 中添加登录按钮：

```tsx
<DropdownMenuItem
  icon={GitHubIcon}
  onSelect={() => handleGitLogin("github")}
>
  使用 GitHub 登录
</DropdownMenuItem>
<DropdownMenuItem
  icon={GiteeIcon}
  onSelect={() => handleGitLogin("gitee")}
>
  使用 Gitee 登录
</DropdownMenuItem>
```

### 2. 从仓库打开对话框

在菜单中添加入口：

```tsx
<DropdownMenuItem
  icon={FolderIcon}
  onSelect={() => setGitRepoDialogOpen(true)}
>
  从仓库打开...
</DropdownMenuItem>
```

对话框内容：
- 文件列表（名称、修改时间、大小）
- 点击文件 → 加载到画布
- 删除按钮 → 删除仓库中的文件

### 3. 同步状态指示

在界面顶部或底部显示同步状态：

```tsx
// GitSyncStatus.tsx
export function GitSyncStatus() {
  const [status] = useAtom(gitSyncStatusAtom);

  if (status.state === "idle") return null;

  return (
    <div className="GitSyncStatus">
      {status.state === "syncing" && <Spinner />}
      {status.state === "success" && <CheckIcon />}
      {status.state === "error" && <ErrorIcon />}
      <span>{getStatusText(status)}</span>
    </div>
  );
}
```

## 集成点

### 与现有保存流程集成

修改 `App.tsx` 中的 `onChange` 回调：

```typescript
const onChange = (elements, appState, files) => {
  // 现有逻辑
  if (!LocalData.isSavePaused()) {
    LocalData.save(elements, appState, files, () => { ... });
  }

  // 新增：Git 同步
  if (gitProvider) {
    gitSync(elements, appState, files);
  }
};
```

### 与导出功能集成

在 `ExportOpts.onExportToBackend` 中增加 Git 同步选项。

## 错误处理

| 场景 | 处理方式 |
|------|----------|
| Token 过期 | 提示用户重新登录 |
| 网络错误 | 显示同步失败状态，下次保存时重试 |
| API 速率限制 | 显示提示，降低同步频率 |
| 仓库权限不足 | 提示用户检查仓库权限 |
| 文件冲突 | 使用 "Update" 策略，覆盖远程文件 |

## 环境变量

需要在 `.env` 文件中配置 OAuth 应用信息：

```env
# GitHub OAuth App
VITE_APP_GITHUB_CLIENT_ID=your_github_client_id

# Gitee OAuth App
VITE_APP_GITEE_CLIENT_ID=your_gitee_client_id
VITE_APP_GITEE_CLIENT_SECRET=your_gitee_client_secret
```

## 安全考虑

1. **Token 存储**：access_token 存储在 localStorage，简单编码处理。生产环境可考虑使用 Web Crypto API 进行加密。
2. **CORS**：GitHub 和 Gitee API 均支持浏览器直接调用，无需代理。
3. **权限最小化**：OAuth scope 仅请求 `repo`（GitHub）和 `projects`（Gitee），不请求其他权限。
4. **CSRF 防护**：OAuth flow 中使用 `state` 参数防止 CSRF 攻击。

## 测试计划

1. **单元测试**
   - GitProvider 接口 mock 测试
   - OAuth flow 测试
   - 同步逻辑测试

2. **集成测试**
   - 完整保存流程测试
   - 文件加载流程测试

3. **手动测试**
   - GitHub OAuth 登录 → 保存 → 检查仓库
   - Gitee OAuth 登录 → 保存 → 检查仓库
   - 从仓库打开文件
   - 错误场景测试（网络断开、token 过期等）

## 后续扩展

1. **多文件管理**：支持创建文件夹、移动文件
2. **版本历史**：查看文件的 commit 历史，支持回滚
3. **协作同步**：多人协作时同步到同一仓库
4. **其他平台**：GitLab、Bitbucket 等
