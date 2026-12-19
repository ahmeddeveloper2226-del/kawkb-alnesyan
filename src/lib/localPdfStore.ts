import type { ChapterDefinition } from './types';

const DB_NAME = 'kawkab-al-nisyan-pdf-cache-v2';
const DB_VERSION = 1;
const STORE_NAME = 'officialPdfCache';
const KEY = 'official-novel';

export interface CachedNovelRecord {
  versionId: string;
  fileName: string;
  totalPages: number;
  chapters: ChapterDefinition[];
  bytes: ArrayBuffer;
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function saveCachedOfficialPdf(record: CachedNovelRecord): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(
        { ...record, bytes: record.bytes.slice(0) } satisfies CachedNovelRecord,
        KEY
      );
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // non-fatal if browser blocks IndexedDB
  }
}

export async function loadCachedOfficialPdf(
  expectedVersionId?: string
): Promise<CachedNovelRecord | null> {
  try {
    const db = await openDb();
    const record = await new Promise<CachedNovelRecord | null>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(KEY);
      req.onsuccess = () => resolve((req.result as CachedNovelRecord | undefined) ?? null);
      req.onerror = () => reject(req.error);
    });
    if (!record) return null;
    if (expectedVersionId && record.versionId !== expectedVersionId) return null;
    return record;
  } catch {
    return null;
  }
}

export async function clearCachedOfficialPdf(): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // ignore
  }
}
