import { describe, it, expect, vi } from "vitest";
import { renderHook } from "@testing-library/react";

import { useGitSync } from "../../git/useGitSync";
import { Provider } from "../../app-jotai";

import type { GitProvider } from "../../git/types";

describe("useGitSync", () => {
  it("should not sync when provider is null", () => {
    const { result } = renderHook(() => useGitSync(null, null), {
      wrapper: Provider,
    });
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

    const { result } = renderHook(() => useGitSync(null, mockProvider), {
      wrapper: Provider,
    });
    expect(typeof result.current.sync).toBe("function");
    expect(result.current.status).toEqual({ state: "idle" });
  });
});
