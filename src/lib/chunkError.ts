const CHUNK_ERROR = /failed to fetch dynamically imported module|error loading dynamically imported module|loading chunk [\w.-]+ failed|importing a module script failed|dynamically imported module/i;

// 部署后旧页面仍引用上一版带 hash 的 chunk 时，浏览器会报这类错误；原地重试不会恢复，必须刷新页面。
export function isChunkLoadError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error ?? '');
  return CHUNK_ERROR.test(message);
}
