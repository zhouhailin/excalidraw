import { useCallback, useRef } from "react";

import { serializeAsJSON } from "@excalidraw/excalidraw/data/json";

import type {
  ExcalidrawImperativeAPI,
  BinaryFiles,
} from "@excalidraw/excalidraw/types";
import type { AppState } from "@excalidraw/excalidraw/types";
import type { OrderedExcalidrawElement } from "@excalidraw/element/types";

import { useAtom } from "../app-jotai";

import { gitSyncStatusAtom } from "./gitSyncState";

import type { GitProvider } from "./types";

const GIT_SYNC_DEBOUNCE_MS = 2000;

export function useGitSync(
  excalidrawAPI: ExcalidrawImperativeAPI | null,
  provider: GitProvider | null,
) {
  const [status, setStatus] = useAtom(gitSyncStatusAtom);
  const timerRef = useRef<number | null>(null);

  const sync = useCallback(
    (
      elements: readonly OrderedExcalidrawElement[],
      appState: AppState,
      files: BinaryFiles,
    ) => {
      if (!provider || !excalidrawAPI) {
        return;
      }

      if (timerRef.current) {
        window.clearTimeout(timerRef.current);
      }

      timerRef.current = window.setTimeout(async () => {
        setStatus({ state: "syncing" });
        try {
          const json = serializeAsJSON(elements, appState, files, "local");
          const fileName = `${appState.name || "untitled"}.excalidraw`;

          await provider.commitAndPush(
            fileName,
            json,
            `Update ${fileName} - ${new Date().toISOString()}`,
          );

          setStatus({ state: "success", lastSyncTime: Date.now() });
        } catch (error: any) {
          setStatus({ state: "error", message: error.message });
        }
      }, GIT_SYNC_DEBOUNCE_MS);
    },
    [provider, excalidrawAPI, setStatus],
  );

  return { sync, status };
}
