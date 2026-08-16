import { useAtomValue } from "../app-jotai";

import { gitSyncStatusAtom, gitUserAtom } from "./gitSyncState";

import "./GitSyncStatus.scss";

function getStatusText(status: { state: string; message?: string }): string {
  switch (status.state) {
    case "syncing":
      return "同步中...";
    case "success":
      return "已同步";
    case "error":
      return `同步失败: ${status.message || "未知错误"}`;
    default:
      return "";
  }
}

export function GitSyncStatus() {
  const status = useAtomValue(gitSyncStatusAtom);
  const user = useAtomValue(gitUserAtom);

  if (!user || status.state === "idle") {
    return null;
  }

  return (
    <div className={`GitSyncStatus GitSyncStatus--${status.state}`}>
      {status.state === "syncing" && (
        <span className="GitSyncStatus__spinner" />
      )}
      {status.state === "success" && (
        <span className="GitSyncStatus__icon">✓</span>
      )}
      {status.state === "error" && (
        <span className="GitSyncStatus__icon">✗</span>
      )}
      <span className="GitSyncStatus__text">{getStatusText(status)}</span>
    </div>
  );
}
