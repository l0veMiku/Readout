import type { AIResult, Dataset, ProModeOptions } from '../types.ts';

export const SNAPSHOT_TTL_MS = 24 * 60 * 60 * 1000;
const DB_NAME = 'readout-recovery';
const DB_VERSION = 1;
const STORE = 'workspace';
const RECORD_KEY = 'current';

export interface WorkspaceSnapshot {
  version: 1;
  savedAt: number;
  title: string;
  dataset: Dataset;
  aiResults: Record<string, AIResult>;
  pro: ProModeOptions;
  pick: { group: string; compare: string } | null;
  corrVars: string[];
}

// 快照只保留 24 小时；打开、保存和恢复前都用同一个判断，避免时钟回拨时误把旧副本当新副本。
export function isSnapshotFresh(savedAt: number, now = Date.now()) {
  return Number.isFinite(savedAt) && savedAt > 0 && savedAt <= now && now - savedAt < SNAPSHOT_TTL_MS;
}

export function isWorkspaceSnapshot(value: unknown): value is WorkspaceSnapshot {
  if (!value || typeof value !== 'object') return false;
  const s = value as Partial<WorkspaceSnapshot>;
  return (
    s.version === 1 &&
    typeof s.savedAt === 'number' &&
    typeof s.title === 'string' &&
    !!s.dataset &&
    typeof s.dataset.fileName === 'string' &&
    Array.isArray(s.dataset.rows) &&
    Array.isArray(s.dataset.questions) &&
    Array.isArray(s.dataset.groups) &&
    !!s.aiResults &&
    typeof s.aiResults === 'object' &&
    !!s.pro &&
    typeof s.pro === 'object' &&
    (s.pick === null || (!!s.pick && typeof s.pick.group === 'string' && typeof s.pick.compare === 'string')) &&
    Array.isArray(s.corrVars)
  );
}

const hasIndexedDb = () => typeof indexedDB !== 'undefined';

const openDb = () =>
  new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('无法打开本机存储'));
    req.onblocked = () => reject(new Error('本机存储被其他页面占用'));
  });

export async function loadSnapshot(): Promise<WorkspaceSnapshot | null> {
  if (!hasIndexedDb()) return null;
  let db: IDBDatabase | null = null;
  try {
    db = await openDb();
    const record = await new Promise<unknown>((resolve, reject) => {
      const tx = db!.transaction(STORE, 'readonly');
      const req = tx.objectStore(STORE).get(RECORD_KEY);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error ?? new Error('读取本机副本失败'));
    });
    db.close();
    db = null;
    if (!isWorkspaceSnapshot(record)) {
      if (record !== undefined) await clearSnapshot();
      return null;
    }
    if (!isSnapshotFresh(record.savedAt)) {
      await clearSnapshot();
      return null;
    }
    return record;
  } catch {
    return null;
  } finally {
    db?.close();
  }
}

export async function saveSnapshot(snapshot: WorkspaceSnapshot): Promise<void> {
  if (!hasIndexedDb()) throw new Error('当前浏览器不支持本机保留');
  const db = await openDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).put(snapshot, RECORD_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('写入本机副本失败'));
      tx.onabort = () => reject(tx.error ?? new Error('写入本机副本被中止'));
    });
  } finally {
    db.close();
  }
}

export async function clearSnapshot(): Promise<void> {
  if (!hasIndexedDb()) return;
  let db: IDBDatabase | null = null;
  try {
    db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db!.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).delete(RECORD_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('清除本机副本失败'));
      tx.onabort = () => reject(tx.error ?? new Error('清除本机副本被中止'));
    });
  } catch {
    /* 清除失败时不要阻断页面；下一次保存会覆盖旧记录。 */
  } finally {
    db?.close();
  }
}
