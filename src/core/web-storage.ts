import type { ImportFormat, TokenGoblinPayload } from '@token-goblin/core/types';

const DB_NAME = 'token-goblin-local';
const DB_VERSION = 1;
const STORE_NAME = 'kv';
const PAYLOAD_KEY = 'saved-payload';

export interface SavedLocalRecord {
  payload: TokenGoblinPayload;
  savedAt: string;
  sourceName: string;
  format: ImportFormat;
}

function openDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise(resolve => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function idbGet<T>(key: string): Promise<T | null> {
  const db = await openDb();
  if (!db) return null;
  return new Promise(resolve => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(key);
      req.onsuccess = () => resolve((req.result as T | undefined) ?? null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    } finally {
      db.close();
    }
  });
}

export async function idbSet(key: string, value: unknown): Promise<boolean> {
  const db = await openDb();
  if (!db) return false;
  return new Promise(resolve => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(value, key);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    } catch {
      resolve(false);
    } finally {
      db.close();
    }
  });
}

export async function idbDelete(key: string): Promise<boolean> {
  const db = await openDb();
  if (!db) return false;
  return new Promise(resolve => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(key);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    } catch {
      resolve(false);
    } finally {
      db.close();
    }
  });
}

export async function saveLocalPayload(
  payload: TokenGoblinPayload,
  sourceName: string,
  format: ImportFormat,
): Promise<boolean> {
  const rec: SavedLocalRecord = {
    payload,
    savedAt: new Date().toISOString(),
    sourceName,
    format,
  };
  return idbSet(PAYLOAD_KEY, rec);
}

export async function loadSavedPayload(): Promise<SavedLocalRecord | null> {
  const rec = await idbGet<SavedLocalRecord>(PAYLOAD_KEY);
  if (!rec || !rec.payload || !Array.isArray(rec.payload.records)) return null;
  return rec;
}

export async function clearSavedPayload(): Promise<boolean> {
  return idbDelete(PAYLOAD_KEY);
}
