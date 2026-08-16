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
