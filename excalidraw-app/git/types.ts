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
