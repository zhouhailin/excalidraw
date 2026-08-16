import { useCallback, useEffect, useState } from "react";

import { Dialog } from "@excalidraw/excalidraw/components/Dialog";

import { useAtomValue } from "../app-jotai";
import { gitProviderAtom } from "../git/gitSyncState";

import "./GitRepoDialog.scss";

import type { FileEntry } from "../git/types";

export function GitRepoDialog({
  onClose,
  onLoadFile,
}: {
  onClose: () => void;
  onLoadFile: (content: string, fileName: string) => void;
}) {
  const provider = useAtomValue(gitProviderAtom);
  const [files, setFiles] = useState<FileEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadFiles = useCallback(async () => {
    if (!provider) {
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const fileList = await provider.listFiles();
      setFiles(fileList);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [provider]);

  useEffect(() => {
    loadFiles();
  }, [loadFiles]);

  const handleFileClick = useCallback(
    async (file: FileEntry) => {
      if (!provider) {
        return;
      }
      try {
        const content = await provider.getFileContent(file.path);
        onLoadFile(content, file.name);
        onClose();
      } catch (err: any) {
        setError(`加载文件失败: ${err.message}`);
      }
    },
    [provider, onLoadFile, onClose],
  );

  const handleDelete = useCallback(
    async (file: FileEntry) => {
      if (!provider) {
        return;
      }
      if (!window.confirm(`确定要删除 "${file.name}" 吗？`)) {
        return;
      }
      try {
        await provider.deleteFile(file.path, `Delete ${file.name}`);
        setFiles((prev) => prev.filter((f) => f.path !== file.path));
      } catch (err: any) {
        setError(`删除失败: ${err.message}`);
      }
    },
    [provider],
  );

  const formatFileSize = (bytes: number): string => {
    if (bytes < 1024) {
      return `${bytes} B`;
    }
    return `${(bytes / 1024).toFixed(1)} KB`;
  };

  return (
    <Dialog onCloseRequest={onClose} title="从仓库打开">
      <div className="GitRepoDialog">
        {loading && <div className="GitRepoDialog__loading">加载中...</div>}
        {error && <div className="GitRepoDialog__error">{error}</div>}
        {!loading && !error && files.length === 0 && (
          <div className="GitRepoDialog__empty">
            仓库中没有 .excalidraw 文件
          </div>
        )}
        {!loading && files.length > 0 && (
          <div className="GitRepoDialog__list">
            {files.map((file) => (
              <div key={file.path} className="GitRepoDialog__item">
                <button
                  className="GitRepoDialog__item-name"
                  onClick={() => handleFileClick(file)}
                  title={`打开 ${file.name}`}
                >
                  {file.name}
                </button>
                <span className="GitRepoDialog__item-size">
                  {formatFileSize(file.size)}
                </span>
                <button
                  className="GitRepoDialog__item-delete"
                  onClick={() => handleDelete(file)}
                  title={`删除 ${file.name}`}
                >
                  ✕
                </button>
              </div>
            ))}
          </div>
        )}
        <div className="GitRepoDialog__actions">
          <button className="GitRepoDialog__refresh" onClick={loadFiles}>
            刷新
          </button>
        </div>
      </div>
    </Dialog>
  );
}
