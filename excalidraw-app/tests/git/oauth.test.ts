import { describe, it, expect, beforeEach } from "vitest";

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
