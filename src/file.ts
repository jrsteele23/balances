// Binds the app to a .sqlite file on disk via the File System Access API (Chrome/Edge).
// The file handle is remembered in IndexedDB so the same file reopens next launch.

import { get, set } from 'idb-keyval';

const HANDLE_KEY = 'dbFileHandle';

export const fsSupported = typeof window !== 'undefined' && 'showSaveFilePicker' in window;

const pickerTypes: FilePickerAcceptType[] = [
  {
    description: 'SQLite database',
    accept: { 'application/x-sqlite3': ['.sqlite', '.sqlite3', '.db'] },
  },
];

export const getStoredHandle = () => get<FileSystemFileHandle>(HANDLE_KEY);
export const storeHandle = (h: FileSystemFileHandle) => set(HANDLE_KEY, h);

export async function hasPermission(h: FileSystemFileHandle, request = false): Promise<boolean> {
  const opts: FileSystemHandlePermissionDescriptor = { mode: 'readwrite' };
  if ((await h.queryPermission(opts)) === 'granted') return true;
  if (request && (await h.requestPermission(opts)) === 'granted') return true;
  return false;
}

export async function readHandle(h: FileSystemFileHandle): Promise<Uint8Array> {
  const f = await h.getFile();
  return new Uint8Array(await f.arrayBuffer());
}

// Writes are serialized so two quick saves can't interleave.
let chain: Promise<void> = Promise.resolve();
export function writeHandle(h: FileSystemFileHandle, data: Uint8Array): Promise<void> {
  const p = chain.then(async () => {
    // createWritable writes to a temp file and swaps it in on close(), so a
    // crash mid-write leaves the previous file intact.
    const w = await h.createWritable();
    await w.write(data as unknown as BufferSource);
    await w.close();
  });
  chain = p.catch(() => {});
  return p;
}

export const pickNewFile = () =>
  window.showSaveFilePicker({ suggestedName: 'finances.sqlite', types: pickerTypes });

export async function pickExistingFile() {
  const [h] = await window.showOpenFilePicker({ types: pickerTypes, multiple: false });
  return h;
}

export const isAbort = (e: unknown) => e instanceof DOMException && e.name === 'AbortError';
