import { useCallback, useEffect } from "react";

import { useSetAtom } from "../app-jotai";

import { createGitProvider } from "../git/GitProviderFactory";
import {
  exchangeCodeForToken,
  generateState,
  getAuthUrl,
  storeToken,
  clearToken,
  getStoredToken,
} from "../git/oauth";
import { gitProviderAtom, gitUserAtom } from "../git/gitSyncState";

import type { Platform } from "../git/types";
import type { GitProvider, GitUser } from "../git/types";

const OAUTH_STATE_KEY = "excalidraw-oauth-state";

type Setter<T> = (value: T | ((prev: T) => T)) => void;

export function initiateOAuth(platform: Platform): void {
  const state = generateState();
  sessionStorage.setItem(OAUTH_STATE_KEY, state);
  const url = getAuthUrl(platform, state);
  window.location.href = url;
}

function handleOAuthCallback(
  setProvider: Setter<GitProvider | null>,
  setUser: Setter<GitUser | null>,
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

export function useGitAuth(): {
  login: (platform: Platform) => void;
  logout: () => void;
  isLoggedIn: boolean;
} {
  const setProvider = useSetAtom(gitProviderAtom);
  const setUser = useSetAtom(gitUserAtom);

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
        provider
          .getUser()
          .then(setUser)
          .catch(() => clearToken());
      }
    }
  }, [setProvider, setUser]);

  const login = useCallback((platform: Platform) => {
    initiateOAuth(platform);
  }, []);

  const logout = useCallback(() => {
    clearToken();
    setProvider(null);
    setUser(null);
  }, [setProvider, setUser]);

  const isLoggedIn = !!getStoredToken();

  return { login, logout, isLoggedIn };
}
