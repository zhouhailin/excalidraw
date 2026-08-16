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
      expect(user).toEqual({
        login: "testuser",
        avatarUrl: "https://avatar.url",
      });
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
      const createdRepo = {
        owner: { login: "testuser" },
        name: "excalidraw-workspace",
        full_name: "testuser/excalidraw-workspace",
        private: true,
        default_branch: "main",
      };

      let callCount = 0;
      global.fetch = vi.fn().mockImplementation(() => {
        callCount++;
        if (callCount === 1) {
          return Promise.resolve({ ok: false, status: 404 });
        }
        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve(createdRepo),
        });
      });

      const repo = await provider.ensureRepo();
      expect(repo.name).toBe("excalidraw-workspace");
    });
  });

  describe("commitAndPush", () => {
    it("should create new file when it does not exist", async () => {
      const mockRepo = {
        owner: { login: "testuser" },
        name: "excalidraw-workspace",
        full_name: "testuser/excalidraw-workspace",
        private: true,
        default_branch: "main",
      };
      const commitResult = {
        content: { sha: "abc123" },
        commit: { sha: "def456", html_url: "https://github.com/commit/def456" },
      };

      let callCount = 0;
      global.fetch = vi
        .fn()
        .mockImplementation((url: string, options: any) => {
          callCount++;
          if (callCount === 1) {
            // ensureRepo: get repo
            return Promise.resolve({
              ok: true,
              json: () => Promise.resolve(mockRepo),
            });
          }
          if (callCount === 2) {
            // check file existence (404 = not found)
            return Promise.resolve({ ok: false, status: 404 });
          }
          // create file
          expect(options.method).toBe("PUT");
          return Promise.resolve({
            ok: true,
            json: () => Promise.resolve(commitResult),
          });
        });

      const result = await provider.commitAndPush(
        "test.excalidraw",
        '{"elements":[]}',
        "Update test.excalidraw",
      );
      expect(result.sha).toBe("def456");
    });
  });

  describe("listFiles", () => {
    it("should list .excalidraw files from repo", async () => {
      const mockRepo = {
        owner: { login: "testuser" },
        name: "excalidraw-workspace",
        full_name: "testuser/excalidraw-workspace",
        private: true,
        default_branch: "main",
      };
      const mockContents = [
        {
          name: "drawing1.excalidraw",
          path: "drawing1.excalidraw",
          sha: "sha1",
          size: 1024,
          type: "file",
        },
        {
          name: "README.md",
          path: "README.md",
          sha: "sha2",
          size: 100,
          type: "file",
        },
        {
          name: "drawing2.excalidraw",
          path: "drawing2.excalidraw",
          sha: "sha3",
          size: 2048,
          type: "file",
        },
      ];

      let callCount = 0;
      global.fetch = vi.fn().mockImplementation(() => {
        callCount++;
        if (callCount === 1) {
          // ensureRepo
          return Promise.resolve({
            ok: true,
            json: () => Promise.resolve(mockRepo),
          });
        }
        // listFiles contents
        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve(mockContents),
        });
      });

      const files = await provider.listFiles();
      expect(files).toHaveLength(2);
      expect(files[0].name).toBe("drawing1.excalidraw");
      expect(files[1].name).toBe("drawing2.excalidraw");
    });
  });
});
