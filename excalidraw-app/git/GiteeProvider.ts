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

  private async request<T>(
    endpoint: string,
    options?: RequestInit,
  ): Promise<T> {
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
        const giteeRepo = await this.request<GiteeRepoResponse>(
          "/user/repos",
          {
            method: "POST",
            body: JSON.stringify({
              name: REPO_NAME,
              private: true,
              auto_init: true,
            }),
          },
        );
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
      .filter(
        (item) => item.type === "file" && item.name.endsWith(".excalidraw"),
      )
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
      return decodeURIComponent(escape(atob(data.content.replace(/\n/g, ""))));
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

    const response = await fetch(url.toString(), {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        message: message || `Delete ${path}`,
        sha: existing.sha,
      }),
    });

    if (!response.ok) {
      throw new Error(`Gitee API error: ${response.status}`);
    }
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
