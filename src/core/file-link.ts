import { importUsageText } from '@token-goblin/core/importers';
import type { ImportResult } from '@token-goblin/core/types';
import { idbDelete, idbGet, idbSet } from './web-storage';

const HANDLE_KEY = 'linked-file-handle';

interface FileSystemHandleWithPermission {
  name: string;
  getFile(): Promise<File>;
  queryPermission?: (opts: { mode: 'read' }) => Promise<'granted' | 'denied' | 'prompt'>;
  requestPermission?: (opts: { mode: 'read' }) => Promise<'granted' | 'denied' | 'prompt'>;
}

type ShowOpenFilePickerFn = (opts?: {
  multiple?: boolean;
  types?: { description?: string; accept: Record<string, string[]> }[];
}) => Promise<FileSystemHandleWithPermission[]>;

function getPicker(): ShowOpenFilePickerFn | null {
  if (typeof window === 'undefined') return null;
  const fn = (window as unknown as { showOpenFilePicker?: ShowOpenFilePickerFn }).showOpenFilePicker;
  return typeof fn === 'function' ? fn : null;
}

export function isFileLinkSupported(): boolean {
  return getPicker() !== null;
}

export async function getLinkedFileHandle(): Promise<FileSystemHandleWithPermission | null> {
  return idbGet<FileSystemHandleWithPermission>(HANDLE_KEY);
}

export async function clearLinkedFile(): Promise<boolean> {
  return idbDelete(HANDLE_KEY);
}

export async function readHandleAsImport(handle: FileSystemHandleWithPermission): Promise<ImportResult> {
  if (handle.queryPermission) {
    const state = await handle.queryPermission({ mode: 'read' });
    if (state !== 'granted' && handle.requestPermission) {
      const next = await handle.requestPermission({ mode: 'read' });
      if (next !== 'granted') throw new Error('Permission denied');
    }
  }
  const file = await handle.getFile();
  const text = await file.text();
  return importUsageText(text, file.name);
}

export async function pickAndLinkLocalFile(): Promise<{ result: ImportResult; filename: string } | null> {
  const picker = getPicker();
  if (!picker) return null;
  try {
    const [handle] = await picker({
      multiple: false,
      types: [
        {
          description: 'Token Goblin / Usage Data (JSON, CSV, JSONL)',
          accept: {
            'application/json': ['.json', '.jsonl'],
            'text/csv': ['.csv'],
          },
        },
      ],
    });
    if (!handle) return null;
    const result = await readHandleAsImport(handle);
    await idbSet(HANDLE_KEY, handle);
    return { result, filename: handle.name };
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') return null;
    throw err;
  }
}

export async function refreshLinkedLocalFile(): Promise<{ result: ImportResult; filename: string } | null> {
  const handle = await getLinkedFileHandle();
  if (!handle) return null;
  const result = await readHandleAsImport(handle);
  return { result, filename: handle.name };
}
