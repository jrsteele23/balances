// App-wide state: the open database, the file it lives in, and save status.
// Every change goes through mutate(), which updates the in-memory SQLite DB
// and then writes the whole DB back to the file on disk.

import { useEffect, useReducer } from 'preact/hooks';
import type { Database } from 'sql.js';
import { openDatabase } from './db';
import { getMetaNum, setMeta } from './repo';
import {
  fsSupported, getStoredHandle, hasPermission, isAbort, pickExistingFile, pickNewFile,
  readHandle, storeHandle, writeHandle,
} from './file';

export type Status = 'loading' | 'unsupported' | 'needs-file' | 'needs-permission' | 'ready';

export interface State {
  status: Status;
  fileName?: string;
  saving: boolean;
  saveError: string | null;
  startupError: string | null;
  version: number; // bumps on every data change; screens re-query on it
}

let state: State = { status: 'loading', saving: false, saveError: null, startupError: null, version: 0 };
let db: Database | null = null;
let handle: FileSystemFileHandle | null = null;
const listeners = new Set<() => void>();

function setState(patch: Partial<State>) {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
}

export function useStore(): State {
  const [, force] = useReducer((x: number) => x + 1, 0);
  useEffect(() => {
    const l = () => force(0);
    listeners.add(l);
    l(); // catch any change that happened between render and subscribe
    return () => void listeners.delete(l);
  }, []);
  return state;
}

export function getDb(): Database {
  if (!db) throw new Error('Database is not open');
  return db;
}

const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));

export async function init() {
  if (!fsSupported) return setState({ status: 'unsupported' });
  try {
    const h = await getStoredHandle();
    if (!h) return setState({ status: 'needs-file' });
    if (await hasPermission(h)) return await load(h, false);
    setState({ status: 'needs-permission', fileName: h.name });
  } catch (e) {
    setState({ status: 'needs-file', startupError: msg(e) });
  }
}

async function load(h: FileSystemFileHandle, fresh: boolean) {
  const bytes = fresh ? undefined : await readHandle(h);
  const next = await openDatabase(bytes);
  if (fresh || !bytes?.length) await writeHandle(h, next.export());
  db?.close();
  db = next;
  handle = h;
  try {
    await storeHandle(h);
  } catch (e) {
    console.warn('Could not remember the file for next launch', e);
  }
  setState({ status: 'ready', fileName: h.name, saveError: null, startupError: null, version: state.version + 1 });
}

async function guarded(fn: () => Promise<void>) {
  try {
    await fn();
  } catch (e) {
    if (isAbort(e)) return; // user closed the file picker
    setState({ startupError: msg(e) });
    throw e;
  }
}

export const reopenStoredFile = () =>
  guarded(async () => {
    const h = await getStoredHandle();
    if (!h) return setState({ status: 'needs-file' });
    if (await hasPermission(h, true)) await load(h, false);
    else setState({ startupError: 'Permission to use the file was not granted.' });
  });

export const createNewFile = () => guarded(async () => load(await pickNewFile(), true));
export const openExistingFile = () => guarded(async () => load(await pickExistingFile(), false));

/** Apply a change to the database, then write it to disk. */
type ChangeHook = () => void;
const changeHooks = new Set<ChangeHook>();
/** Called after every data change (used by auto-sync). */
export const onDataChange = (h: ChangeHook) => void changeHooks.add(h);

/**
 * Apply a change to the database, then write it to disk.
 * Data changes bump meta.change_seq so sync can tell what the sheet hasn't seen.
 * Pass { track: false } for settings/bookkeeping writes.
 */
export async function mutate<T>(fn: (db: Database) => T, opts: { track?: boolean } = {}): Promise<T> {
  const d = getDb();
  const result = fn(d);
  const track = opts.track !== false;
  if (track) setMeta(d, 'change_seq', String(getMetaNum(d, 'change_seq') + 1));
  setState({ version: state.version + 1 });
  await persist();
  if (track) changeHooks.forEach((h) => h());
  return result;
}

/** Re-render subscribers without changing data (e.g. sync status changed). */
export const touch = () => setState({ version: state.version + 1 });

export async function persist() {
  if (!db || !handle) return;
  setState({ saving: true });
  try {
    if (!(await hasPermission(handle, true))) throw new Error('Chrome did not grant permission to write the file.');
    await writeHandle(handle, db.export());
    setState({ saving: false, saveError: null });
  } catch (e) {
    setState({ saving: false, saveError: msg(e) });
  }
}

export function exportBytes(): Uint8Array {
  return getDb().export();
}
