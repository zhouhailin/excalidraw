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

  private async request<T>(
    endpoint: string,
    options?: RequestInit,
  ): Promise<T> {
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
      .filter(
        (item) => item.type === "file" && item.name.endsWith(".excalidraw"),
      )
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
      return decodeURIComponent(escape(atob(data.content.replace(/\n/g, ""))));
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
