import type { AuthToken, Platform } from "./types";

const GIT_TOKEN_KEY = "excalidraw-git-token";
const GITHUB_CLIENT_ID = import.meta.env.VITE_APP_GITHUB_CLIENT_ID as string;
const GITEE_CLIENT_ID = import.meta.env.VITE_APP_GITEE_CLIENT_ID as string;
const GITEE_CLIENT_SECRET = import.meta.env
  .VITE_APP_GITEE_CLIENT_SECRET as string;

export function generateState(): string {
  const array = new Uint8Array(16);
  window.crypto.getRandomValues(array);
  return Array.from(array, (byte) => byte.toString(16).padStart(2, "0")).join(
    "",
  );
}

export function getAuthUrl(platform: Platform, state: string): string {
  const redirectUri = encodeURIComponent(window.location.origin);

  if (platform === "github") {
    const params = new URLSearchParams({
      client_id: GITHUB_CLIENT_ID,
      redirect_uri: redirectUri,
      scope: "repo",
      state,
    });
    return `https://github.com/login/oauth/authorize?${params.toString()}`;
  }

  // gitee
  const params = new URLSearchParams({
    client_id: GITEE_CLIENT_ID,
    redirect_uri: redirectUri,
    response_type: "code",
    scope: "projects",
    state,
  });
  return `https://gitee.com/oauth/authorize?${params.toString()}`;
}

export async function exchangeCodeForToken(
  platform: Platform,
  code: string,
  state?: string,
): Promise<AuthToken> {
  if (platform === "github") {
    const response = await fetch(
      "https://github.com/login/oauth/access_token",
      {
        method: "POST",
        headers: {
          Accept: "application/json",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          client_id: GITHUB_CLIENT_ID,
          code,
          state,
        }),
      },
    );
    const data = await response.json();
    return {
      accessToken: data.access_token,
      tokenType: data.token_type,
      scope: data.scope,
      platform: "github",
    };
  }

  // gitee
  const response = await fetch("https://gitee.com/oauth/token", {
    method: "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      grant_type: "authorization_code",
      client_id: GITEE_CLIENT_ID,
      client_secret: GITEE_CLIENT_SECRET,
      code,
      redirect_uri: window.location.origin,
    }),
  });
  const data = await response.json();
  return {
    accessToken: data.access_token,
    tokenType: data.token_type,
    scope: data.scope,
    platform: "gitee",
  };
}

export function storeToken(token: AuthToken): void {
  const encoded = btoa(JSON.stringify(token));
  localStorage.setItem(GIT_TOKEN_KEY, encoded);
}

export function getStoredToken(): AuthToken | null {
  const encoded = localStorage.getItem(GIT_TOKEN_KEY);
  if (!encoded) {
    return null;
  }
  try {
    return JSON.parse(atob(encoded)) as AuthToken;
  } catch {
    return null;
  }
}

export function clearToken(): void {
  localStorage.removeItem(GIT_TOKEN_KEY);
}
