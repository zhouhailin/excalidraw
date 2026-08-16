# Git 仓库同步集成实现计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 为 Excalidraw 集成 GitHub 和 Gitee 代码仓库同步功能，实现 OAuth2 登录、自动保存同步、仓库文件浏览。

**Architecture:** 纯前端方案，通过 `GitProvider` 抽象接口隔离 GitHub/Gitee 差异。OAuth2 认证后 token 存储在 localStorage，保存时通过 `useGitSync` hook 防抖调用 Git Provider API 将画布数据 commit & push 到远程仓库。

**Tech Stack:** TypeScript, React 19, Jotai (via `../app-jotai`), Vitest, GitHub REST API, Gitee API v5

## Global Constraints

- 仓库名固定为 `excalidraw-workspace`
- 使用 `../app-jotai` 导入 jotai（禁止直接导入 jotai）
- OAuth client ID 通过 `import.meta.env.VITE_APP_*` 读取
- 所有新文件位于 `excalidraw-app/git/` 和 `excalidraw-app/components/`
- 测试文件位于 `excalidraw-app/tests/git/`
- 遵循 ESLint + Prettier 配置

---

### Task 1: 定义 GitProvider 接口和类型

**Files:**
- Create: `excalidraw-app/git/types.ts`

**Interfaces:**
- Produces: `Platform`, `AuthToken`, `RepoInfo`, `FileEntry`, `CommitResult`, `GitProvider` — 所有后续任务依赖这些类型

- [ ] **Step 1: 创建类型定义文件**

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

export interface GitUser {
  login: string;
  avatarUrl: string;
}

export interface GitProvider {
  getAuthUrl(): string;
  handleCallback(code: string, state?: string): Promise<AuthToken>;
  getUser(): Promise<GitUser>;
  ensureRepo(): Promise<RepoInfo>;
  listFiles(): Promise<FileEntry[]>;
  getFileContent(path: string): Promise<string>;
  deleteFile(path: string, message?: string): Promise<void>;
  commitAndPush(
    filePath: string,
    content: string,
    message: string,
  ): Promise<CommitResult>;
}
```

- [ ] **Step 2: 提交**

```bash
git add excalidraw-app/git/types.ts
git commit -m "feat(git): add GitProvider interface and types"
```

---

### Task 2: 实现 OAuth2 认证模块

**Files:**
- Create: `excalidraw-app/git/oauth.ts`
- Test: `excalidraw-app/tests/git/oauth.test.ts`

**Interfaces:**
- Consumes: `Platform`, `AuthToken` from `../git/types`
- Produces: `getAuthUrl(platform, state)`, `exchangeCodeForToken(platform, code, state)`, `storeToken(token)`, `getStoredToken()`, `clearToken()`, `generateState()`

- [ ] **Step 1: 编写 OAuth 测试**

```typescript
// excalidraw-app/tests/git/oauth.test.ts

import { describe, it, expect, beforeEach, vi } from "vitest";
import {
  storeToken,
  getStoredToken,
  clearToken,
  generateState,
  getAuthUrl,
} from "../../git/oauth";
import type { AuthToken } from "../../git/types";

describe("oauth", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  describe("storeToken / getStoredToken / clearToken", () => {
    it("should store and retrieve token", () => {
      const token: AuthToken = {
        accessToken: "test-token",
        tokenType: "bearer",
        scope: "repo",
        platform: "github",
      };
      storeToken(token);
      const retrieved = getStoredToken();
      expect(retrieved).toEqual(token);
    });

    it("should return null when no token stored", () => {
      expect(getStoredToken()).toBeNull();
    });

    it("should clear stored token", () => {
      const token: AuthToken = {
        accessToken: "test-token",
        tokenType: "bearer",
        scope: "repo",
        platform: "github",
      };
      storeToken(token);
      clearToken();
      expect(getStoredToken()).toBeNull();
    });
  });

  describe("generateState", () => {
    it("should generate unique state strings", () => {
      const state1 = generateState();
      const state2 = generateState();
      expect(state1).not.toBe(state2);
      expect(state1.length).toBeGreaterThan(0);
    });
  });

  describe("getAuthUrl", () => {
    it("should generate GitHub auth URL with client_id and state", () => {
      const url = getAuthUrl("github", "test-state");
      expect(url).toContain("github.com/login/oauth/authorize");
      expect(url).toContain("client_id=");
      expect(url).toContain("state=test-state");
      expect(url).toContain("scope=repo");
    });

    it("should generate Gitee auth URL with client_id and state", () => {
      const url = getAuthUrl("gitee", "test-state");
      expect(url).toContain("gitee.com/oauth/authorize");
      expect(url).toContain("client_id=");
      expect(url).toContain("state=test-state");
      expect(url).toContain("scope=projects");
    });
  });
});
```

- [ ] **Step 2: 运行测试验证失败**

Run: `yarn test excalidraw-app/tests/git/oauth.test.ts`
Expected: FAIL（模块不存在）

- [ ] **Step 3: 实现 OAuth 模块**

```typescript
// excalidraw-app/git/oauth.ts

import type { AuthToken, Platform } from "./types";

const GIT_TOKEN_KEY = "excalidraw-git-token";
const GITHUB_CLIENT_ID = import.meta.env.VITE_APP_GITHUB_CLIENT_ID as string;
const GITEE_CLIENT_ID = import.meta.env.VITE_APP_GITEE_CLIENT_ID as string;
const GITEE_CLIENT_SECRET = import.meta.env
  .VITE_APP_GITEE_CLIENT_SECRET as string;

export function generateState(): string {
  const array = new Uint8Array(16);
  window.crypto.getRandomValues(array);
  return Array.from(array, (byte) => byte.toString(16).padStart(2, "0")).join(
    "",
  );
}

export function getAuthUrl(platform: Platform, state: string): string {
  const redirectUri = encodeURIComponent(window.location.origin);

  if (platform === "github") {
    const params = new URLSearchParams({
      client_id: GITHUB_CLIENT_ID,
      redirect_uri: redirectUri,
      scope: "repo",
      state,
    });
    return `https://github.com/login/oauth/authorize?${params.toString()}`;
  }

  // gitee
  const params = new URLSearchParams({
    client_id: GITEE_CLIENT_ID,
    redirect_uri: redirectUri,
    response_type: "code",
    scope: "projects",
    state,
  });
  return `https://gitee.com/oauth/authorize?${params.toString()}`;
}

export async function exchangeCodeForToken(
  platform: Platform,
  code: string,
  state?: string,
): Promise<AuthToken> {
  if (platform === "github") {
    const response = await fetch(
      "https://github.com/login/oauth/access_token",
      {
        method: "POST",
        headers: {
          Accept: "application/json",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          client_id: GITHUB_CLIENT_ID,
          code,
          state,
        }),
      },
    );
    const data = await response.json();
    return {
      accessToken: data.access_token,
      tokenType: data.token_type,
      scope: data.scope,
      platform: "github",
    };
  }

  // gitee
  const response = await fetch("https://gitee.com/oauth/token", {
    method: "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      grant_type: "authorization_code",
      client_id: GITEE_CLIENT_ID,
      client_secret: GITEE_CLIENT_SECRET,
      code,
      redirect_uri: window.location.origin,
    }),
  });
  const data = await response.json();
  return {
    accessToken: data.access_token,
    tokenType: data.token_type,
    scope: data.scope,
    platform: "gitee",
  };
}

export function storeToken(token: AuthToken): void {
  const encoded = btoa(JSON.stringify(token));
  localStorage.setItem(GIT_TOKEN_KEY, encoded);
}

export function getStoredToken(): AuthToken | null {
  const encoded = localStorage.getItem(GIT_TOKEN_KEY);
  if (!encoded) {
    return null;
  }
  try {
    return JSON.parse(atob(encoded)) as AuthToken;
  } catch {
    return null;
  }
}

export function clearToken(): void {
  localStorage.removeItem(GIT_TOKEN_KEY);
}
```

- [ ] **Step 4: 运行测试验证通过**

Run: `yarn test excalidraw-app/tests/git/oauth.test.ts`
Expected: PASS

- [ ] **Step 5: 提交**

```bash
git add excalidraw-app/git/oauth.ts excalidraw-app/tests/git/oauth.test.ts
git commit -m "feat(git): add OAuth2 module for GitHub and Gitee"
```

---

### Task 3: 实现 GitHub Provider

**Files:**
- Create: `excalidraw-app/git/GitHubProvider.ts`
- Test: `excalidraw-app/tests/git/GitHubProvider.test.ts`

**Interfaces:**
- Consumes: `GitProvider`, `AuthToken`, `RepoInfo`, `FileEntry`, `CommitResult`, `GitUser` from `./types`
- Produces: `GitHubProvider` class

- [ ] **Step 1: 编写 GitHub Provider 测试**

```typescript
// excalidraw-app/tests/git/GitHubProvider.test.ts

import { describe, it, expect, vi, beforeEach } from "vitest";
import { GitHubProvider } from "../../git/GitHubProvider";

describe("GitHubProvider", () => {
  let provider: GitHubProvider;
  const mockToken = "test-token";

  beforeEach(() => {
    provider = new GitHubProvider(mockToken);
    vi.restoreAllMocks();
  });

  describe("getUser", () => {
    it("should fetch user info from GitHub API", async () => {
      const mockUser = { login: "testuser", avatar_url: "https://avatar.url" };
      global.fetch = vi.fn().mockResolvedValue({
        ok: true,
        json: () => Promise.resolve(mockUser),
      });

      const user = await provider.getUser();
      expect(user).toEqual({ login: "testuser", avatarUrl: "https://avatar.url" });
      expect(global.fetch).toHaveBeenCalledWith(
        "https://api.github.com/user",
        expect.objectContaining({
          headers: expect.objectContaining({
            Authorization: `Bearer ${mockToken}`,
          }),
        }),
      );
    });
  });

  describe("ensureRepo", () => {
    it("should return existing repo info", async () => {
      const mockRepo = {
        owner: { login: "testuser" },
        name: "excalidraw-workspace",
        full_name: "testuser/excalidraw-workspace",
        private: true,
        default_branch: "main",
      };
      global.fetch = vi.fn().mockResolvedValue({
        ok: true,
        json: () => Promise.resolve(mockRepo),
      });

      const repo = await provider.ensureRepo();
      expect(repo).toEqual({
        owner: "testuser",
        name: "excalidraw-workspace",
        fullName: "testuser/excalidraw-workspace",
        private: true,
        defaultBranch: "main",
      });
    });

    it("should create repo if not exists", async () => {
      const firstFetch = vi.fn().mockResolvedValue({
        ok: false,
        status: 404,
      });
      const createdRepo = {
        owner: { login: "testuser" },
        name: "excalidraw-workspace",
        full_name: "testuser/excalidraw-workspace",
        private: true,
        default_branch: "main",
      };
      const secondFetch = vi.fn().mockResolvedValue({
        ok: true,
        json: () => Promise.resolve(createdRepo),
      });

      let callCount = 0;
      global.fetch = vi.fn().mockImplementation((...args) => {
        callCount++;
        if (callCount === 1) return firstFetch();
        return secondFetch();
      });

      const repo = await provider.ensureRepo();
      expect(repo.name).toBe("excalidraw-workspace");
    });
  });

  describe("commitAndPush", () => {
    it("should create new file when it does not exist", async () => {
      // Mock ensureRepo
      const mockRepo = {
        owner: { login: "testuser" },
        name: "excalidraw-workspace",
        full_name: "testuser/excalidraw-workspace",
        private: true,
        default_branch: "main",
      };
      const commitResult = {
        content: { sha: "abc123" },
        commit: { sha: "def456" },
      };

      let callCount = 0;
      global.fetch = vi.fn().mockImplementation((url: string, options: any) => {
        callCount++;
        if (callCount === 1) {
          // getUser for ensureRepo
          return Promise.resolve({ ok: true, json: () => Promise.resolve({ login: "testuser" }) });
        }
        if (callCount === 2) {
          // getRepo
          return Promise.resolve({ ok: true, json: () => Promise.resolve(mockRepo) });
        }
        if (callCount === 3) {
          // check file existence (404 = not found)
          return Promise.resolve({ ok: false, status: 404 });
        }
        // create file
        expect(options.method).toBe("PUT");
        return Promise.resolve({ ok: true, json: () => Promise.resolve(commitResult) });
      });

      const result = await provider.commitAndPush(
        "test.excalidraw",
        '{"elements":[]}',
        "Update test.excalidraw",
      );
      expect(result.sha).toBeDefined();
    });
  });

  describe("listFiles", () => {
    it("should list .excalidraw files from repo", async () => {
      const mockContents = [
        { name: "drawing1.excalidraw", path: "drawing1.excalidraw", sha: "sha1", size: 1024, type: "file" },
        { name: "README.md", path: "README.md", sha: "sha2", size: 100, type: "file" },
        { name: "drawing2.excalidraw", path: "drawing2.excalidraw", sha: "sha3", size: 2048, type: "file" },
      ];

      let callCount = 0;
      global.fetch = vi.fn().mockImplementation(() => {
        callCount++;
        if (callCount <= 2) {
          // ensureRepo calls
          return Promise.resolve({
            ok: true,
            json: () => Promise.resolve({
              owner: { login: "testuser" },
              name: "excalidraw-workspace",
              full_name: "testuser/excalidraw-workspace",
              private: true,
              default_branch: "main",
            }),
          });
        }
        return Promise.resolve({ ok: true, json: () => Promise.resolve(mockContents) });
      });

      const files = await provider.listFiles();
      // Should filter only .excalidraw files
      expect(files).toHaveLength(2);
      expect(files[0].name).toBe("drawing1.excalidraw");
    });
  });
});
```

- [ ] **Step 2: 运行测试验证失败**

Run: `yarn test excalidraw-app/tests/git/GitHubProvider.test.ts`
Expected: FAIL（模块不存在）

- [ ] **Step 3: 实现 GitHub Provider**

```typescript
// excalidraw-app/git/GitHubProvider.ts

import type {
  GitProvider,
  GitUser,
  RepoInfo,
  FileEntry,
  CommitResult,
  AuthToken,
} from "./types";

const GITHUB_API = "https://api.github.com";
const REPO_NAME = "excalidraw-workspace";

interface GitHubRepoResponse {
  owner: { login: string };
  name: string;
  full_name: string;
  private: boolean;
  default_branch: string;
}

interface GitHubContentResponse {
  name: string;
  path: string;
  sha: string;
  size: number;
  type: string;
  content?: string;
  encoding?: string;
}

interface GitHubCommitResponse {
  content: { sha: string };
  commit: { sha: string; html_url: string };
}

function mapRepoInfo(ghRepo: GitHubRepoResponse): RepoInfo {
  return {
    owner: ghRepo.owner.login,
    name: ghRepo.name,
    fullName: ghRepo.full_name,
    private: ghRepo.private,
    defaultBranch: ghRepo.default_branch,
  };
}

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
      const error = new Error(`GitHub API error: ${response.status}`) as any;
      error.status = response.status;
      throw error;
    }
    return response.json();
  }

  getAuthUrl(): string {
    // Delegated to oauth.ts; kept for interface compliance
    return "";
  }

  async handleCallback(_code: string): Promise<AuthToken> {
    // Delegated to oauth.ts
    throw new Error("Use oauth.ts exchangeCodeForToken instead");
  }

  async getUser(): Promise<GitUser> {
    const data = await this.request<{ login: string; avatar_url: string }>(
      "/user",
    );
    return { login: data.login, avatarUrl: data.avatar_url };
  }

  async ensureRepo(): Promise<RepoInfo> {
    if (this.repo) {
      return this.repo;
    }

    try {
      const ghRepo = await this.request<GitHubRepoResponse>(
        `/repos/me/${REPO_NAME}`,
      );
      this.repo = mapRepoInfo(ghRepo);
    } catch (error: any) {
      if (error.status === 404) {
        const ghRepo = await this.request<GitHubRepoResponse>("/user/repos", {
          method: "POST",
          body: JSON.stringify({
            name: REPO_NAME,
            private: true,
            auto_init: true,
          }),
        });
        this.repo = mapRepoInfo(ghRepo);
      } else {
        throw error;
      }
    }
    return this.repo;
  }

  async listFiles(): Promise<FileEntry[]> {
    const repo = await this.ensureRepo();
    const contents = await this.request<GitHubContentResponse[]>(
      `/repos/${repo.owner}/${repo.name}/contents/`,
    );

    return contents
      .filter((item) => item.type === "file" && item.name.endsWith(".excalidraw"))
      .map((item) => ({
        name: item.name,
        path: item.path,
        sha: item.sha,
        size: item.size,
        lastModified: "", // GitHub contents API doesn't return mtime directly
      }));
  }

  async getFileContent(path: string): Promise<string> {
    const repo = await this.ensureRepo();
    const data = await this.request<GitHubContentResponse>(
      `/repos/${repo.owner}/${repo.name}/contents/${path}`,
    );

    if (data.content && data.encoding === "base64") {
      return decodeURIComponent(
        escape(atob(data.content.replace(/\n/g, ""))),
      );
    }
    throw new Error("Unable to decode file content");
  }

  async deleteFile(path: string, message?: string): Promise<void> {
    const repo = await this.ensureRepo();
    // Need to get file SHA first
    const existing = await this.request<GitHubContentResponse>(
      `/repos/${repo.owner}/${repo.name}/contents/${path}`,
    );

    await this.request(
      `/repos/${repo.owner}/${repo.name}/contents/${path}`,
      {
        method: "DELETE",
        body: JSON.stringify({
          message: message || `Delete ${path}`,
          sha: existing.sha,
        }),
      },
    );
  }

  async commitAndPush(
    filePath: string,
    content: string,
    message: string,
  ): Promise<CommitResult> {
    const repo = await this.ensureRepo();
    const encodedContent = btoa(unescape(encodeURIComponent(content)));

    // Check if file exists (update requires sha)
    let sha: string | undefined;
    try {
      const existing = await this.request<GitHubContentResponse>(
        `/repos/${repo.owner}/${repo.name}/contents/${filePath}`,
      );
      sha = existing.sha;
    } catch {
      // File doesn't exist, will create
    }

    const body: Record<string, string> = {
      message,
      content: encodedContent,
    };
    if (sha) {
      body.sha = sha;
    }

    const result = await this.request<GitHubCommitResponse>(
      `/repos/${repo.owner}/${repo.name}/contents/${filePath}`,
      { method: "PUT", body: JSON.stringify(body) },
    );

    return {
      sha: result.commit.sha,
      url: result.commit.html_url,
      message,
    };
  }
}
```

- [ ] **Step 4: 运行测试验证通过**

Run: `yarn test excalidraw-app/tests/git/GitHubProvider.test.ts`
Expected: PASS

- [ ] **Step 5: 提交**

```bash
git add excalidraw-app/git/GitHubProvider.ts excalidraw-app/tests/git/GitHubProvider.test.ts
git commit -m "feat(git): implement GitHub Provider"
```

---

### Task 4: 实现 Gitee Provider

**Files:**
- Create: `excalidraw-app/git/GiteeProvider.ts`
- Test: `excalidraw-app/tests/git/GiteeProvider.test.ts`

**Interfaces:**
- Consumes: `GitProvider`, `AuthToken`, `RepoInfo`, `FileEntry`, `CommitResult`, `GitUser` from `./types`
- Produces: `GiteeProvider` class

- [ ] **Step 1: 编写 Gitee Provider 测试**

```typescript
// excalidraw-app/tests/git/GiteeProvider.test.ts

import { describe, it, expect, vi, beforeEach } from "vitest";
import { GiteeProvider } from "../../git/GiteeProvider";

describe("GiteeProvider", () => {
  let provider: GiteeProvider;
  const mockToken = "test-token";

  beforeEach(() => {
    provider = new GiteeProvider(mockToken);
    vi.restoreAllMocks();
  });

  describe("getUser", () => {
    it("should fetch user info from Gitee API", async () => {
      const mockUser = { login: "testuser", avatar_url: "https://avatar.url" };
      global.fetch = vi.fn().mockResolvedValue({
        ok: true,
        json: () => Promise.resolve(mockUser),
      });

      const user = await provider.getUser();
      expect(user).toEqual({ login: "testuser", avatarUrl: "https://avatar.url" });
      expect(global.fetch).toHaveBeenCalledWith(
        expect.stringContaining("gitee.com/api/v5/user"),
        expect.any(Object),
      );
    });
  });

  describe("ensureRepo", () => {
    it("should return existing repo info", async () => {
      const mockUser = { login: "testuser" };
      const mockRepo = {
        owner: { login: "testuser" },
        name: "excalidraw-workspace",
        full_name: "testuser/excalidraw-workspace",
        private: true,
        default_branch: "master",
      };

      let callCount = 0;
      global.fetch = vi.fn().mockImplementation((url: string) => {
        callCount++;
        if (callCount === 1) {
          // getUser
          return Promise.resolve({ ok: true, json: () => Promise.resolve(mockUser) });
        }
        // getRepo
        return Promise.resolve({ ok: true, json: () => Promise.resolve(mockRepo) });
      });

      const repo = await provider.ensureRepo();
      expect(repo.name).toBe("excalidraw-workspace");
      expect(repo.owner).toBe("testuser");
    });
  });

  describe("commitAndPush", () => {
    it("should create file via Gitee API", async () => {
      const mockUser = { login: "testuser" };
      const mockRepo = {
        owner: { login: "testuser" },
        name: "excalidraw-workspace",
        full_name: "testuser/excalidraw-workspace",
        private: true,
        default_branch: "master",
      };
      const commitResult = {
        content: { sha: "abc123" },
        commit: { sha: "def456", html_url: "https://gitee.com/commit/def456" },
      };

      let callCount = 0;
      global.fetch = vi.fn().mockImplementation((url: string, options: any) => {
        callCount++;
        if (callCount === 1) {
          return Promise.resolve({ ok: true, json: () => Promise.resolve(mockUser) });
        }
        if (callCount === 2) {
          return Promise.resolve({ ok: true, json: () => Promise.resolve(mockRepo) });
        }
        if (callCount === 3) {
          // file not found
          return Promise.resolve({ ok: false, status: 404 });
        }
        // create file
        return Promise.resolve({ ok: true, json: () => Promise.resolve(commitResult) });
      });

      const result = await provider.commitAndPush(
        "test.excalidraw",
        '{"elements":[]}',
        "Update test.excalidraw",
      );
      expect(result.sha).toBeDefined();
    });
  });
});
```

- [ ] **Step 2: 运行测试验证失败**

Run: `yarn test excalidraw-app/tests/git/GiteeProvider.test.ts`
Expected: FAIL

- [ ] **Step 3: 实现 Gitee Provider**

```typescript
// excalidraw-app/git/GiteeProvider.ts

import type {
  GitProvider,
  GitUser,
  RepoInfo,
  FileEntry,
  CommitResult,
  AuthToken,
} from "./types";

const GITEE_API = "https://gitee.com/api/v5";
const REPO_NAME = "excalidraw-workspace";

interface GiteeRepoResponse {
  owner: { login: string };
  name: string;
  full_name: string;
  private: boolean;
  default_branch: string;
}

interface GiteeContentResponse {
  name: string;
  path: string;
  sha: string;
  size: number;
  type: string;
  content?: string;
  encoding?: string;
}

interface GiteeCommitResponse {
  content: { sha: string };
  commit: { sha: string; html_url: string };
}

function mapRepoInfo(giteeRepo: GiteeRepoResponse): RepoInfo {
  return {
    owner: giteeRepo.owner.login,
    name: giteeRepo.name,
    fullName: giteeRepo.full_name,
    private: giteeRepo.private,
    defaultBranch: giteeRepo.default_branch,
  };
}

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
      const error = new Error(`Gitee API error: ${response.status}`) as any;
      error.status = response.status;
      throw error;
    }
    return response.json();
  }

  getAuthUrl(): string {
    return "";
  }

  async handleCallback(_code: string): Promise<AuthToken> {
    throw new Error("Use oauth.ts exchangeCodeForToken instead");
  }

  async getUser(): Promise<GitUser> {
    const data = await this.request<{ login: string; avatar_url: string }>(
      "/user",
    );
    return { login: data.login, avatarUrl: data.avatar_url };
  }

  async ensureRepo(): Promise<RepoInfo> {
    if (this.repo) {
      return this.repo;
    }

    try {
      const user = await this.request<{ login: string }>("/user");
      const giteeRepo = await this.request<GiteeRepoResponse>(
        `/repos/${user.login}/${REPO_NAME}`,
      );
      this.repo = mapRepoInfo(giteeRepo);
    } catch (error: any) {
      if (error.status === 404) {
        const giteeRepo = await this.request<GiteeRepoResponse>("/user/repos", {
          method: "POST",
          body: JSON.stringify({
            name: REPO_NAME,
            private: true,
            auto_init: true,
          }),
        });
        this.repo = mapRepoInfo(giteeRepo);
      } else {
        throw error;
      }
    }
    return this.repo;
  }

  async listFiles(): Promise<FileEntry[]> {
    const repo = await this.ensureRepo();
    const contents = await this.request<GiteeContentResponse[]>(
      `/repos/${repo.owner}/${repo.name}/contents/`,
    );

    return contents
      .filter((item) => item.type === "file" && item.name.endsWith(".excalidraw"))
      .map((item) => ({
        name: item.name,
        path: item.path,
        sha: item.sha,
        size: item.size,
        lastModified: "",
      }));
  }

  async getFileContent(path: string): Promise<string> {
    const repo = await this.ensureRepo();
    const data = await this.request<GiteeContentResponse>(
      `/repos/${repo.owner}/${repo.name}/contents/${path}`,
    );

    if (data.content && data.encoding === "base64") {
      return decodeURIComponent(
        escape(atob(data.content.replace(/\n/g, ""))),
      );
    }
    throw new Error("Unable to decode file content");
  }

  async deleteFile(path: string, message?: string): Promise<void> {
    const repo = await this.ensureRepo();
    const existing = await this.request<GiteeContentResponse>(
      `/repos/${repo.owner}/${repo.name}/contents/${path}`,
    );

    const url = new URL(
      `${GITEE_API}/repos/${repo.owner}/${repo.name}/contents/${path}`,
    );
    url.searchParams.set("access_token", this.token);

    await fetch(url.toString(), {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        message: message || `Delete ${path}`,
        sha: existing.sha,
      }),
    });
  }

  async commitAndPush(
    filePath: string,
    content: string,
    message: string,
  ): Promise<CommitResult> {
    const repo = await this.ensureRepo();
    const encodedContent = btoa(unescape(encodeURIComponent(content)));

    let sha: string | undefined;
    try {
      const existing = await this.request<GiteeContentResponse>(
        `/repos/${repo.owner}/${repo.name}/contents/${filePath}`,
      );
      sha = existing.sha;
    } catch {
      // File doesn't exist
    }

    const body: Record<string, string> = {
      message,
      content: encodedContent,
    };
    if (sha) {
      body.sha = sha;
    }

    const result = await this.request<GiteeCommitResponse>(
      `/repos/${repo.owner}/${repo.name}/contents/${filePath}`,
      { method: "PUT", body: JSON.stringify(body) },
    );

    return {
      sha: result.commit.sha,
      url: result.commit.html_url,
      message,
    };
  }
}
```

- [ ] **Step 4: 运行测试验证通过**

Run: `yarn test excalidraw-app/tests/git/GiteeProvider.test.ts`
Expected: PASS

- [ ] **Step 5: 提交**

```bash
git add excalidraw-app/git/GiteeProvider.ts excalidraw-app/tests/git/GiteeProvider.test.ts
git commit -m "feat(git): implement Gitee Provider"
```

---

### Task 5: 实现 GitProviderFactory 和状态管理

**Files:**
- Create: `excalidraw-app/git/GitProviderFactory.ts`
- Create: `excalidraw-app/git/gitSyncState.ts`
- Test: `excalidraw-app/tests/git/GitProviderFactory.test.ts`

**Interfaces:**
- Consumes: `GitProvider`, `Platform`, `AuthToken` from `./types`; `GitHubProvider` from `./GitHubProvider`; `GiteeProvider` from `./GiteeProvider`
- Produces: `createGitProvider(platform, token)`, `gitSyncStatusAtom`, `gitProviderAtom`, `gitUserAtom`

- [ ] **Step 1: 编写 GitProviderFactory 测试**

```typescript
// excalidraw-app/tests/git/GitProviderFactory.test.ts

import { describe, it, expect } from "vitest";
import { createGitProvider } from "../../git/GitProviderFactory";
import { GitHubProvider } from "../../git/GitHubProvider";
import { GiteeProvider } from "../../git/GiteeProvider";

describe("GitProviderFactory", () => {
  it("should create GitHubProvider for github platform", () => {
    const provider = createGitProvider("github", "test-token");
    expect(provider).toBeInstanceOf(GitHubProvider);
  });

  it("should create GiteeProvider for gitee platform", () => {
    const provider = createGitProvider("gitee", "test-token");
    expect(provider).toBeInstanceOf(GiteeProvider);
  });
});
```

- [ ] **Step 2: 运行测试验证失败**

Run: `yarn test excalidraw-app/tests/git/GitProviderFactory.test.ts`
Expected: FAIL

- [ ] **Step 3: 实现 GitProviderFactory**

```typescript
// excalidraw-app/git/GitProviderFactory.ts

import { GitHubProvider } from "./GitHubProvider";
import { GiteeProvider } from "./GiteeProvider";
import type { GitProvider, Platform } from "./types";

export function createGitProvider(
  platform: Platform,
  token: string,
): GitProvider {
  if (platform === "github") {
    return new GitHubProvider(token);
  }
  return new GiteeProvider(token);
}
```

- [ ] **Step 4: 实现状态管理 atoms**

```typescript
// excalidraw-app/git/gitSyncState.ts

import { atom } from "../app-jotai";

import type { GitProvider, GitUser } from "./types";

export type SyncStatus =
  | { state: "idle" }
  | { state: "syncing" }
  | { state: "success"; lastSyncTime: number }
  | { state: "error"; message: string };

export const gitSyncStatusAtom = atom<SyncStatus>({ state: "idle" });

export const gitProviderAtom = atom<GitProvider | null>(null);

export const gitUserAtom = atom<GitUser | null>(null);
```

- [ ] **Step 5: 运行测试验证通过**

Run: `yarn test excalidraw-app/tests/git/GitProviderFactory.test.ts`
Expected: PASS

- [ ] **Step 6: 提交**

```bash
git add excalidraw-app/git/GitProviderFactory.ts excalidraw-app/git/gitSyncState.ts excalidraw-app/tests/git/GitProviderFactory.test.ts
git commit -m "feat(git): add GitProviderFactory and sync state atoms"
```

---

### Task 6: 实现 useGitSync Hook

**Files:**
- Create: `excalidraw-app/git/useGitSync.ts`
- Test: `excalidraw-app/tests/git/useGitSync.test.ts`

**Interfaces:**
- Consumes: `gitSyncStatusAtom` from `./gitSyncState`; `GitProvider` from `./types`; `serializeAsJSON` from `@excalidraw/excalidraw/data/json`
- Produces: `useGitSync(excalidrawAPI, provider)` → `{ sync, status }`

- [ ] **Step 1: 编写 useGitSync 测试**

```typescript
// excalidraw-app/tests/git/useGitSync.test.ts

import { describe, it, expect, vi } from "vitest";
import { renderHook, act } from "@testing-library/react";
import { useGitSync } from "../../git/useGitSync";
import { Provider } from "../../app-jotai";
import type { GitProvider } from "../../git/types";

describe("useGitSync", () => {
  it("should not sync when provider is null", () => {
    const { result } = renderHook(
      () => useGitSync(null, null),
      { wrapper: Provider },
    );
    expect(result.current.status).toEqual({ state: "idle" });
  });

  it("should return sync function and status", () => {
    const mockProvider: GitProvider = {
      getAuthUrl: vi.fn(),
      handleCallback: vi.fn(),
      getUser: vi.fn(),
      ensureRepo: vi.fn(),
      listFiles: vi.fn(),
      getFileContent: vi.fn(),
      deleteFile: vi.fn(),
      commitAndPush: vi.fn(),
    };

    const { result } = renderHook(
      () => useGitSync(null, mockProvider),
      { wrapper: Provider },
    );
    expect(typeof result.current.sync).toBe("function");
    expect(result.current.status).toEqual({ state: "idle" });
  });
});
```

- [ ] **Step 2: 运行测试验证失败**

Run: `yarn test excalidraw-app/tests/git/useGitSync.test.ts`
Expected: FAIL

- [ ] **Step 3: 实现 useGitSync Hook**

```typescript
// excalidraw-app/git/useGitSync.ts

import { useCallback, useRef } from "react";

import { serializeAsJSON } from "@excalidraw/excalidraw/data/json";

import { useAtom } from "../app-jotai";

import { gitSyncStatusAtom } from "./gitSyncState";

import type { ExcalidrawImperativeAPI, BinaryFiles } from "@excalidraw/excalidraw/types";
import type { AppState } from "@excalidraw/excalidraw/types";
import type { OrderedExcalidrawElement } from "@excalidraw/element/types";
import type { GitProvider } from "./types";

const GIT_SYNC_DEBOUNCE_MS = 2000;

export function useGitSync(
  excalidrawAPI: ExcalidrawImperativeAPI | null,
  provider: GitProvider | null,
) {
  const [status, setStatus] = useAtom(gitSyncStatusAtom);
  const timerRef = useRef<number | null>(null);

  const sync = useCallback(
    (
      elements: readonly OrderedExcalidrawElement[],
      appState: AppState,
      files: BinaryFiles,
    ) => {
      if (!provider || !excalidrawAPI) {
        return;
      }

      if (timerRef.current) {
        window.clearTimeout(timerRef.current);
      }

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
        } catch (error: any) {
          setStatus({ state: "error", message: error.message });
        }
      }, GIT_SYNC_DEBOUNCE_MS);
    },
    [provider, excalidrawAPI, setStatus],
  );

  return { sync, status };
}
```

- [ ] **Step 4: 运行测试验证通过**

Run: `yarn test excalidraw-app/tests/git/useGitSync.test.ts`
Expected: PASS

- [ ] **Step 5: 提交**

```bash
git add excalidraw-app/git/useGitSync.ts excalidraw-app/tests/git/useGitSync.test.ts
git commit -m "feat(git): implement useGitSync hook with debounce"
```

---

### Task 7: 实现 UI 组件 — 登录按钮和同步状态

**Files:**
- Create: `excalidraw-app/components/GitLoginButton.tsx`
- Create: `excalidraw-app/git/GitSyncStatus.tsx`
- Create: `excalidraw-app/git/GitSyncStatus.scss`

**Interfaces:**
- Consumes: `getAuthUrl`, `generateState`, `exchangeCodeForToken`, `storeToken` from `../git/oauth`; `gitSyncStatusAtom`, `gitProviderAtom`, `gitUserAtom` from `../git/gitSyncState`; `createGitProvider` from `../git/GitProviderFactory`
- Produces: `GitLoginButton` component, `GitSyncStatus` component

- [ ] **Step 1: 实现 GitLoginButton 组件**

```tsx
// excalidraw-app/components/GitLoginButton.tsx

import { useCallback, useEffect } from "react";

import {
  exchangeCodeForToken,
  generateState,
  getAuthUrl,
  storeToken,
  clearToken,
  getStoredToken,
} from "../git/oauth";
import { createGitProvider } from "../git/GitProviderFactory";

import type { Platform } from "../git/types";
import type { Setter } from "jotai";

const OAUTH_STATE_KEY = "excalidraw-oauth-state";

export function initiateOAuth(platform: Platform): void {
  const state = generateState();
  sessionStorage.setItem(OAUTH_STATE_KEY, state);
  const url = getAuthUrl(platform, state);
  window.location.href = url;
}

export function handleOAuthCallback(
  setProvider: Setter,
  setUser: Setter,
): boolean {
  const params = new URLSearchParams(window.location.search);
  const code = params.get("code");
  const returnedState = params.get("state");
  const storedState = sessionStorage.getItem(OAUTH_STATE_KEY);

  if (!code || !returnedState) {
    return false;
  }

  // CSRF check
  if (returnedState !== storedState) {
    console.error("OAuth state mismatch");
    return false;
  }

  // Determine platform from URL or stored token
  const storedToken = getStoredToken();
  const platform: Platform = storedToken?.platform ?? "github";

  exchangeCodeForToken(platform, code, returnedState)
    .then(async (token) => {
      storeToken(token);
      const provider = createGitProvider(token.platform, token.accessToken);
      setProvider(provider);

      const user = await provider.getUser();
      setUser(user);

      // Clean up URL
      window.history.replaceState({}, "", window.location.pathname);
    })
    .catch((error) => {
      console.error("OAuth callback error:", error);
    });

  return true;
}

export function useGitAuth(
  setProvider: Setter,
  setUser: Setter,
): {
  login: (platform: Platform) => void;
  logout: () => void;
  isLoggedIn: boolean;
} {
  useEffect(() => {
    // Check for OAuth callback
    const handled = handleOAuthCallback(setProvider, setUser);
    if (!handled) {
      // Try to restore from stored token
      const storedToken = getStoredToken();
      if (storedToken) {
        const provider = createGitProvider(
          storedToken.platform,
          storedToken.accessToken,
        );
        setProvider(provider);
        provider.getUser().then(setUser).catch(() => clearToken());
      }
    }
  }, [setProvider, setUser]);

  const login = useCallback(
    (platform: Platform) => {
      initiateOAuth(platform);
    },
    [],
  );

  const logout = useCallback(() => {
    clearToken();
    setProvider(null);
    setUser(null);
  }, [setProvider, setUser]);

  const isLoggedIn = !!getStoredToken();

  return { login, logout, isLoggedIn };
}
```

- [ ] **Step 2: 实现 GitSyncStatus 组件**

```tsx
// excalidraw-app/git/GitSyncStatus.tsx

import { useAtomValue } from "../app-jotai";

import { gitSyncStatusAtom, gitUserAtom } from "./gitSyncState";

import "./GitSyncStatus.scss";

function getStatusText(status: { state: string; message?: string }): string {
  switch (status.state) {
    case "syncing":
      return "同步中...";
    case "success":
      return "已同步";
    case "error":
      return `同步失败: ${status.message || "未知错误"}`;
    default:
      return "";
  }
}

export function GitSyncStatus() {
  const status = useAtomValue(gitSyncStatusAtom);
  const user = useAtomValue(gitUserAtom);

  if (!user || status.state === "idle") {
    return null;
  }

  return (
    <div className={`GitSyncStatus GitSyncStatus--${status.state}`}>
      {status.state === "syncing" && (
        <span className="GitSyncStatus__spinner" />
      )}
      {status.state === "success" && (
        <span className="GitSyncStatus__icon">✓</span>
      )}
      {status.state === "error" && (
        <span className="GitSyncStatus__icon">✗</span>
      )}
      <span className="GitSyncStatus__text">{getStatusText(status)}</span>
    </div>
  );
}
```

- [ ] **Step 3: 实现 GitSyncStatus 样式**

```scss
// excalidraw-app/git/GitSyncStatus.scss

.GitSyncStatus {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 4px 8px;
  font-size: 12px;
  border-radius: 4px;

  &--syncing {
    color: var(--color-gray-50);
  }

  &--success {
    color: var(--color-success);
  }

  &--error {
    color: var(--color-danger);
  }

  &__spinner {
    display: inline-block;
    width: 12px;
    height: 12px;
    border: 2px solid currentColor;
    border-right-color: transparent;
    border-radius: 50%;
    animation: git-sync-spin 0.6s linear infinite;
  }

  &__icon {
    font-size: 14px;
  }

  &__text {
    white-space: nowrap;
  }
}

@keyframes git-sync-spin {
  to {
    transform: rotate(360deg);
  }
}
```

- [ ] **Step 4: 提交**

```bash
git add excalidraw-app/components/GitLoginButton.tsx excalidraw-app/git/GitSyncStatus.tsx excalidraw-app/git/GitSyncStatus.scss
git commit -m "feat(git): add GitLoginButton and GitSyncStatus UI components"
```

---

### Task 8: 实现仓库文件浏览对话框

**Files:**
- Create: `excalidraw-app/components/GitRepoDialog.tsx`
- Create: `excalidraw-app/components/GitRepoDialog.scss`

**Interfaces:**
- Consumes: `gitProviderAtom` from `../git/gitSyncState`; `Dialog` from `@excalidraw/excalidraw/components/Dialog`
- Produces: `GitRepoDialog` component

- [ ] **Step 1: 实现 GitRepoDialog 组件**

```tsx
// excalidraw-app/components/GitRepoDialog.tsx

import { useCallback, useEffect, useState } from "react";

import { Dialog } from "@excalidraw/excalidraw/components/Dialog";
import { t } from "@excalidraw/excalidraw/i18n";

import { useAtomValue } from "../app-jotai";
import { gitProviderAtom } from "../git/gitSyncState";

import type { FileEntry } from "../git/types";

import "./GitRepoDialog.scss";

export function GitRepoDialog({
  onClose,
  onLoadFile,
}: {
  onClose: () => void;
  onLoadFile: (content: string, fileName: string) => void;
}) {
  const provider = useAtomValue(gitProviderAtom);
  const [files, setFiles] = useState<FileEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadFiles = useCallback(async () => {
    if (!provider) {
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const fileList = await provider.listFiles();
      setFiles(fileList);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [provider]);

  useEffect(() => {
    loadFiles();
  }, [loadFiles]);

  const handleFileClick = useCallback(
    async (file: FileEntry) => {
      if (!provider) {
        return;
      }
      try {
        const content = await provider.getFileContent(file.path);
        onLoadFile(content, file.name);
        onClose();
      } catch (err: any) {
        setError(`加载文件失败: ${err.message}`);
      }
    },
    [provider, onLoadFile, onClose],
  );

  const handleDelete = useCallback(
    async (file: FileEntry) => {
      if (!provider) {
        return;
      }
      if (!window.confirm(`确定要删除 "${file.name}" 吗？`)) {
        return;
      }
      try {
        await provider.deleteFile(file.path, `Delete ${file.name}`);
        setFiles((prev) => prev.filter((f) => f.path !== file.path));
      } catch (err: any) {
        setError(`删除失败: ${err.message}`);
      }
    },
    [provider],
  );

  const formatFileSize = (bytes: number): string => {
    if (bytes < 1024) {
      return `${bytes} B`;
    }
    return `${(bytes / 1024).toFixed(1)} KB`;
  };

  return (
    <Dialog onCloseRequest={onClose} title="从仓库打开">
      <div className="GitRepoDialog">
        {loading && <div className="GitRepoDialog__loading">加载中...</div>}
        {error && <div className="GitRepoDialog__error">{error}</div>}
        {!loading && !error && files.length === 0 && (
          <div className="GitRepoDialog__empty">仓库中没有 .excalidraw 文件</div>
        )}
        {!loading && files.length > 0 && (
          <div className="GitRepoDialog__list">
            {files.map((file) => (
              <div key={file.path} className="GitRepoDialog__item">
                <button
                  className="GitRepoDialog__item-name"
                  onClick={() => handleFileClick(file)}
                  title={`打开 ${file.name}`}
                >
                  {file.name}
                </button>
                <span className="GitRepoDialog__item-size">
                  {formatFileSize(file.size)}
                </span>
                <button
                  className="GitRepoDialog__item-delete"
                  onClick={() => handleDelete(file)}
                  title={`删除 ${file.name}`}
                >
                  ✕
                </button>
              </div>
            ))}
          </div>
        )}
        <div className="GitRepoDialog__actions">
          <button className="GitRepoDialog__refresh" onClick={loadFiles}>
            刷新
          </button>
        </div>
      </div>
    </Dialog>
  );
}
```

- [ ] **Step 2: 实现 GitRepoDialog 样式**

```scss
// excalidraw-app/components/GitRepoDialog.scss

.GitRepoDialog {
  min-width: 400px;
  max-width: 600px;

  &__loading,
  &__empty {
    padding: 20px;
    text-align: center;
    color: var(--color-gray-50);
  }

  &__error {
    padding: 12px;
    background: var(--color-danger-background);
    color: var(--color-danger);
    border-radius: 4px;
    margin-bottom: 12px;
  }

  &__list {
    max-height: 400px;
    overflow-y: auto;
    border: 1px solid var(--color-gray-20);
    border-radius: 4px;
  }

  &__item {
    display: flex;
    align-items: center;
    padding: 8px 12px;
    border-bottom: 1px solid var(--color-gray-20);
    gap: 12px;

    &:last-child {
      border-bottom: none;
    }

    &:hover {
      background: var(--color-surface-hover);
    }
  }

  &__item-name {
    flex: 1;
    text-align: left;
    background: none;
    border: none;
    cursor: pointer;
    font-size: 14px;
    color: var(--color-primary);
    padding: 0;

    &:hover {
      text-decoration: underline;
    }
  }

  &__item-size {
    font-size: 12px;
    color: var(--color-gray-50);
    white-space: nowrap;
  }

  &__item-delete {
    background: none;
    border: none;
    cursor: pointer;
    color: var(--color-gray-40);
    font-size: 14px;
    padding: 4px;

    &:hover {
      color: var(--color-danger);
    }
  }

  &__actions {
    margin-top: 12px;
    display: flex;
    justify-content: flex-end;
  }

  &__refresh {
    padding: 6px 16px;
    border: 1px solid var(--color-gray-30);
    border-radius: 4px;
    background: none;
    cursor: pointer;
    font-size: 13px;

    &:hover {
      background: var(--color-surface-hover);
    }
  }
}
```

- [ ] **Step 3: 提交**

```bash
git add excalidraw-app/components/GitRepoDialog.tsx excalidraw-app/components/GitRepoDialog.scss
git commit -m "feat(git): add GitRepoDialog for browsing repo files"
```

---

### Task 9: 集成到 App.tsx 和 AppMainMenu.tsx

**Files:**
- Modify: `excalidraw-app/App.tsx`
- Modify: `excalidraw-app/components/AppMainMenu.tsx`
- Modify: `excalidraw-app/app_constants.ts`

**Interfaces:**
- Consumes: 所有前述模块
- Produces: 完整的 Git 同步集成

- [ ] **Step 1: 添加环境变量到 app_constants.ts**

在 `excalidraw-app/app_constants.ts` 的 `STORAGE_KEYS` 对象中添加：

```typescript
LOCAL_STORAGE_GIT_TOKEN: "excalidraw-git-token",
```

- [ ] **Step 2: 添加环境变量到 .env.development**

```env
# Git Sync OAuth
VITE_APP_GITHUB_CLIENT_ID=
VITE_APP_GITEE_CLIENT_ID=
VITE_APP_GITEE_CLIENT_SECRET=
```

- [ ] **Step 3: 添加环境变量到 .env.production**

```env
# Git Sync OAuth
VITE_APP_GITHUB_CLIENT_ID=
VITE_APP_GITEE_CLIENT_ID=
VITE_APP_GITEE_CLIENT_SECRET=
```

- [ ] **Step 4: 修改 AppMainMenu.tsx 添加 Git 菜单项**

在 `excalidraw-app/components/AppMainMenu.tsx` 中添加 Git 相关 props 和菜单项：

- 添加 `onGitLogin`, `onGitLogout`, `onGitRepoOpen`, `isGitLoggedIn`, `gitUsername` props
- 在菜单中添加分隔符和 Git 登录/登出项
- 添加「从仓库打开...」菜单项

- [ ] **Step 5: 修改 App.tsx 集成 Git 同步**

在 `excalidraw-app/App.tsx` 中：

- 导入 `useGitSync`, `gitProviderAtom`, `gitUserAtom`, `GitSyncStatus`, `GitRepoDialog`, `useGitAuth`
- 在组件中初始化 Git auth
- 在 `onChange` 中调用 `gitSync`
- 渲染 `GitSyncStatus` 组件
- 管理 `GitRepoDialog` 的打开/关闭状态
- 处理从仓库加载文件的逻辑

- [ ] **Step 6: 运行所有测试**

Run: `yarn test`
Expected: PASS（所有新增和现有测试通过）

- [ ] **Step 7: 运行 lint 检查**

Run: `yarn test:code`
Expected: PASS

- [ ] **Step 8: 提交**

```bash
git add excalidraw-app/App.tsx excalidraw-app/components/AppMainMenu.tsx excalidraw-app/app_constants.ts .env.development .env.production
git commit -m "feat(git): integrate Git sync into App and main menu"
```

---

### Task 10: 最终验证和清理

- [ ] **Step 1: 运行完整测试套件**

Run: `yarn test`
Expected: 所有测试通过

- [ ] **Step 2: 运行 lint**

Run: `yarn test:code`
Expected: 无 lint 错误

- [ ] **Step 3: 运行构建**

Run: `yarn build`
Expected: 构建成功

- [ ] **Step 4: 手动测试清单**

- [ ] GitHub OAuth 登录流程正常
- [ ] Gitee OAuth 登录流程正常
- [ ] 登录后自动创建仓库
- [ ] 保存画布自动同步到仓库
- [ ] 从仓库对话框列出文件
- [ ] 从仓库加载文件到画布
- [ ] 删除仓库中的文件
- [ ] 登出清除 token
- [ ] 错误场景（网络断开、token 过期）处理正确

- [ ] **Step 5: 最终提交**

```bash
git add -A
git commit -m "feat(git): complete Git repo sync integration"
```
