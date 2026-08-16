import { atom } from "../app-jotai";

import type { GitProvider, GitUser } from "./types";

export type SyncStatus =
  | { state: "idle" }
  | { state: "syncing" }
  | { state: "success"; lastSyncTime: number }
  | { state: "error"; message: string };

export const gitSyncStatusAtom = atom<SyncStatus>({ state: "idle" });

export const gitProviderAtom = atom<GitProvider | null>(null);

export const gitUserAtom = atom<GitUser | null>(null);
