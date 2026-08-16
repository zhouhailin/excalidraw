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
      expect(user).toEqual({
        login: "testuser",
        avatarUrl: "https://avatar.url",
      });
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
          return Promise.resolve({
            ok: true,
            json: () => Promise.resolve(mockUser),
          });
        }
        // getRepo
        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve(mockRepo),
        });
      });

      const repo = await provider.ensureRepo();
      expect(repo.name).toBe("excalidraw-workspace");
      expect(repo.owner).toBe("testuser");
    });

    it("should create repo if not exists", async () => {
      const mockUser = { login: "testuser" };
      const createdRepo = {
        owner: { login: "testuser" },
        name: "excalidraw-workspace",
        full_name: "testuser/excalidraw-workspace",
        private: true,
        default_branch: "master",
      };

      let callCount = 0;
      global.fetch = vi.fn().mockImplementation(() => {
        callCount++;
        if (callCount === 1) {
          // getUser
          return Promise.resolve({
            ok: true,
            json: () => Promise.resolve(mockUser),
          });
        }
        if (callCount === 2) {
          // getRepo returns 404
          return Promise.resolve({ ok: false, status: 404 });
        }
        // create repo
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
      global.fetch = vi
        .fn()
        .mockImplementation((url: string, options: any) => {
          callCount++;
          if (callCount === 1) {
            return Promise.resolve({
              ok: true,
              json: () => Promise.resolve(mockUser),
            });
          }
          if (callCount === 2) {
            return Promise.resolve({
              ok: true,
              json: () => Promise.resolve(mockRepo),
            });
          }
          if (callCount === 3) {
            // file not found
            return Promise.resolve({ ok: false, status: 404 });
          }
          // create file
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
});
