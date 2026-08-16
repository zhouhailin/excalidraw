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
