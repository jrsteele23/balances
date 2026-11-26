// Google Sheet sync between devices.
//
// The local SQLite file is each device's working copy; the Google Sheet is the shared hub.
// "Sync" = fetch the sheet → merge it into the local data → write the merged result back.
//
// Merge rules (per row, matched by id):
//   - Every row has updated_at (set by DB triggers on any local change); the newer version wins.
//   - Deletions are kept as tombstones (table, id, deleted_at) so they propagate too.
//   - If a row in the sheet differs from the local row but has the same updated_at, it was edited
//     by hand in the sheet, so the sheet's version wins.
//   - Rows with a blank id or updated_at in the sheet are new/hand-edited and are taken as-is.
//   - A row that is simply missing from the sheet is NOT treated as deleted (it gets written back).
//
// Dates are written as real date cells in the spreadsheet's own time zone, so every device
// reads them back identically regardless of the device's time zone.
//
// Auth uses Google Identity Services with the drive.file scope (only sheets this app created).

import type { Database } from 'sql.js';
import { all, newId, tx } from './db';
import { parseAmount } from './money';
import { getMeta, getMetaNum, kindSign, listAccounts, setMeta } from './repo';
import { getDb, mutate, onDataChange, touch } from './store';

const SCOPE = 'https://www.googleapis.com/auth/drive.file';
const API = 'https://sheets.googleapis.com/v4/spreadsheets';
const nowIso = () => new Date().toISOString();

// ======================= settings =======================

export interface SyncSettings {
  clientId: string | null;
  sheetId: string | null;
  autoSync: boolean;
  lastSyncAt: string | null;
  pending: boolean; // local changes the sheet hasn't seen
}

export function readSettings(db: Database = getDb()): SyncSettings {
  return {
    clientId: getMeta(db, 'google_client_id'),
    sheetId: getMeta(db, 'sheet_id'),
    autoSync: getMeta(db, 'auto_sync') === '1',
    lastSyncAt: getMeta(db, 'last_sync_at'),
    pending: getMetaNum(db, 'change_seq') > getMetaNum(db, 'synced_seq'),
  };
}

export const saveSetting = (key: string, value: string | null) => mutate((db) => setMeta(db, key, value), { track: false });

export function sheetIdFromInput(input: string): string | null {
  const m = /\/spreadsheets\/d\/([a-zA-Z0-9_-]+)/.exec(input) ?? /^([a-zA-Z0-9_-]{20,})$/.exec(input.trim());
  return m ? m[1] : null;
}

export const sheetUrl = (id: string) => `https://docs.google.com/spreadsheets/d/${id}/edit`;

// ---- settings file (to move Client ID + sheet link between devices) ----

const SETTINGS_FILE_TYPE = 'balances-settings';

export function settingsFileContents(): string {
  const s = readSettings();
  return JSON.stringify(
    {
      type: SETTINGS_FILE_TYPE,
      version: 1,
      google_client_id: s.clientId,
      spreadsheet_id: s.sheetId,
      spreadsheet_url: s.sheetId ? sheetUrl(s.sheetId) : null,
      auto_sync: s.autoSync,
    },
    null,
    2,
  );
}

export async function loadSettingsFile(text: string) {
  let data: any;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error("That file isn't a Balances settings file.");
  }
  if (data?.type !== SETTINGS_FILE_TYPE) throw new Error("That file isn't a Balances settings file.");
  const clientId = typeof data.google_client_id === 'string' && data.google_client_id.trim() ? data.google_client_id.trim() : null;
  const rawId = typeof data.spreadsheet_id === 'string' ? data.spreadsheet_id.trim() : '';
  const sheetId =
    (/^[a-zA-Z0-9_-]+$/.test(rawId) ? rawId : null) ??
    (typeof data.spreadsheet_url === 'string' ? sheetIdFromInput(data.spreadsheet_url) : null);
  await mutate((db) => {
    setMeta(db, 'google_client_id', clientId);
    setMeta(db, 'sheet_id', sheetId);
    setMeta(db, 'auto_sync', data.auto_sync ? '1' : null);
  }, { track: false });
}

// ======================= status (in-memory) =======================

export const syncStatus = { busy: false, error: null as string | null };
function setStatus(busy: boolean, error: string | null) {
  syncStatus.busy = busy;
  syncStatus.error = error;
  touch();
}

// ======================= auth =======================

interface TokenResponse { access_token: string; expires_in: number | string; error?: string; error_description?: string }
declare global {
  interface Window {
    google?: {
      accounts: {
        oauth2: {
          initTokenClient(cfg: {
            client_id: string;
            scope: string;
            callback: (r: TokenResponse) => void;
            error_callback?: (e: { type?: string; message?: string }) => void;
          }): { requestAccessToken(o?: { prompt?: string }): void };
        };
      };
    };
  }
}

let token: { value: string; expires: number } | null = null;
let gisPromise: Promise<void> | null = null;

export class NeedsSignIn extends Error {
  constructor() { super('Sign in to Google to sync.'); }
}

/** Load Google's sign-in script ahead of time so the popup opens straight from a click. */
export function preloadGoogle(): Promise<void> {
  if (window.google?.accounts?.oauth2) return Promise.resolve();
  return (gisPromise ??= new Promise<void>((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client';
    s.async = true;
    s.onload = () => resolve();
    s.onerror = () => {
      gisPromise = null;
      reject(new Error('Could not load Google sign-in. Are you online?'));
    };
    document.head.appendChild(s);
  }));
}

export const isSignedIn = () => !!token && token.expires > Date.now() + 60_000;

async function getToken(clientId: string, interactive: boolean): Promise<string> {
  if (isSignedIn()) return token!.value;
  if (!interactive) throw new NeedsSignIn();
  await preloadGoogle();
  return new Promise((resolve, reject) => {
    const client = window.google!.accounts.oauth2.initTokenClient({
      client_id: clientId,
      scope: SCOPE,
      callback: (r) => {
        if (r.error) return reject(new Error(r.error_description || r.error));
        token = { value: r.access_token, expires: Date.now() + Number(r.expires_in) * 1000 };
        resolve(r.access_token);
      },
      error_callback: (e) => reject(new Error(e.message || (e.type === 'popup_closed' ? 'Google sign-in was closed.' : 'Google sign-in failed.'))),
    });
    client.requestAccessToken({ prompt: '' });
  });
}

async function api<T = any>(tok: string, path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  let r: Response;
  try {
    r = await fetch(API + path, {
      method: init.method ?? 'GET',
      headers: { Authorization: `Bearer ${tok}`, 'Content-Type': 'application/json' },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
    });
  } catch {
    throw new Error("Couldn't reach Google. Are you online?");
  }
  if (!r.ok) {
    if (r.status === 401) token = null;
    const body = await r.json().catch(() => null);
    const msg = body?.error?.message ?? `Google Sheets error ${r.status}`;
    if (r.status === 404 || r.status === 403) {
      throw new Error(`${msg} (The sheet must exist and must have been created by this app.)`);
    }
    throw new Error(msg);
  }
  return r.json();
}

// ======================= time zones / dates =======================

const dtfCache = new Map<string, Intl.DateTimeFormat>();
/** Offset of `tz` from UTC at the given instant, in ms (wall clock − UTC). */
function tzOffset(tz: string, utcMs: number): number {
  let f = dtfCache.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit',
    });
    dtfCache.set(tz, f);
  }
  const p = Object.fromEntries(f.formatToParts(new Date(utcMs)).map((x) => [x.type, x.value]));
  const wall = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second);
  return wall - Math.floor(utcMs / 1000) * 1000;
}

// Sheets stores dates as serial days since 1899-12-30 (wall-clock time in the sheet's zone).
function isoToSerial(iso: string, tz: string): number {
  const ms = Date.parse(iso);
  return (ms + tzOffset(tz, ms)) / 86_400_000 + 25569;
}
function serialToIso(serial: number, tz: string): string {
  const wall = Math.round((serial - 25569) * 86_400_000);
  let utc = wall - tzOffset(tz, wall);
  utc = wall - tzOffset(tz, utc); // second pass settles DST edges
  return new Date(utc).toISOString();
}

// ======================= sheet layout =======================

type Tbl = 'total_groups' | 'account_types' | 'accounts' | 'balance_entries';
const TABLES: Tbl[] = ['total_groups', 'account_types', 'accounts', 'balance_entries'];

/** Content columns compared/merged per table (besides id and updated_at). */
const COLS: Record<Tbl, string[]> = {
  total_groups: ['name', 'sort_order'],
  account_types: ['name', 'kind', 'total_group_id', 'sort_order'],
  accounts: ['name', 'type_id', 'sort_order', 'archived', 'created_at'],
  balance_entries: ['account_id', 'amount_cents', 'entered_at', 'save_batch_id', 'note'],
};


const HEADERS: Record<string, string[]> = {
  Totals: ['total_id', 'name', 'sort_order', 'updated_at'],
  Types: ['type_id', 'name', 'kind', 'total_id', 'total_to', 'sort_order', 'updated_at'],
  Accounts: ['account_id', 'name', 'type_id', 'type', 'sort_order', 'archived', 'created_at', 'updated_at'],
  Entries: ['entry_id', 'account_id', 'account', 'amount', 'entered_at', 'note', 'save_batch_id', 'saved_at', 'updated_at'],
  Deleted: ['table', 'id', 'deleted_at'],
};
const CURRENT_HEADERS = ['total_to', 'type', 'kind', 'account', 'balance', 'counts_as', 'entered_at'];
const SYNC_TAB = '_sync';
const READ_TABS = ['Totals', 'Types', 'Accounts', 'Entries', 'Deleted', SYNC_TAB];
const ALL_TABS = ['Current', 'Totals', 'Types', 'Accounts', 'Entries', 'Deleted', SYNC_TAB];

const DATE_COLS: Record<string, number[]> = { Current: [6], Accounts: [6], Entries: [4, 7] };
const MONEY_COLS: Record<string, number[]> = { Current: [4, 5], Entries: [3] };

type Cell = string | number | boolean;
type Row = Record<string, any> & { id: number; updated_at: string };

// ======================= local → sheet =======================

function buildSheetData(db: Database, tz: string, rev: number): Record<string, Cell[][]> {
  const d = (iso: string | null) => (iso ? isoToSerial(iso, tz) : '');
  const totals = all<any>(db, 'SELECT * FROM total_groups ORDER BY sort_order, id');
  const types = all<any>(
    db,
    `SELECT t.*, g.name AS total_to FROM account_types t LEFT JOIN total_groups g ON g.id = t.total_group_id
      ORDER BY t.sort_order, t.id`,
  );
  const accounts = all<any>(
    db,
    `SELECT a.*, t.name AS type FROM accounts a LEFT JOIN account_types t ON t.id = a.type_id
      ORDER BY a.created_at, a.id`,
  );
  const entries = all<any>(
    db,
    `SELECT e.*, a.name AS account, b.saved_at FROM balance_entries e
       LEFT JOIN accounts a ON a.id = e.account_id
       LEFT JOIN save_batches b ON b.id = e.save_batch_id
      ORDER BY e.entered_at, e.id`,
  );
  const tombs = all<any>(db, 'SELECT * FROM tombstones ORDER BY deleted_at');
  const current = listAccounts(db, { archived: false });

  return {
    Current: [
      CURRENT_HEADERS,
      ...current.map((r) => [
        r.total_group_name ?? '', r.type_name ?? '', r.kind ?? '', r.name,
        r.last_cents === null ? '' : r.last_cents / 100,
        r.last_cents === null ? '' : (kindSign(r.kind) * r.last_cents) / 100,
        d(r.last_at),
      ]),
    ],
    Totals: [HEADERS.Totals, ...totals.map((g) => [g.id, g.name, g.sort_order, g.updated_at])],
    Types: [
      HEADERS.Types,
      ...types.map((t) => [t.id, t.name, t.kind, t.total_group_id ?? '', t.total_to ?? '', t.sort_order, t.updated_at]),
    ],
    Accounts: [
      HEADERS.Accounts,
      ...accounts.map((a) => [a.id, a.name, a.type_id ?? '', a.type ?? '', a.sort_order, !!a.archived, d(a.created_at), a.updated_at]),
    ],
    Entries: [
      HEADERS.Entries,
      ...entries.map((e) => [
        e.id, e.account_id, e.account ?? '', e.amount_cents / 100, d(e.entered_at), e.note ?? '',
        e.save_batch_id ?? '', d(e.saved_at), e.updated_at,
      ]),
    ],
    Deleted: [HEADERS.Deleted, ...tombs.map((t) => [t.tbl, t.id, t.deleted_at])],
    [SYNC_TAB]: [['rev', rev], ['note', 'Used by the Balances app to coordinate syncing. Do not edit.']],
  };
}

// ======================= sheet → rows =======================

const str = (v: Cell | undefined) => (v === undefined || v === null ? '' : String(v).trim());
function num(v: Cell | undefined): number | null {
  if (v === undefined || v === null || v === '') return null;
  const n = typeof v === 'number' ? v : Number(String(v).trim());
  return Number.isFinite(n) ? n : null;
}
function centsOf(v: Cell | undefined): number | null {
  if (typeof v === 'number') return Math.round(v * 100);
  const p = parseAmount(str(v));
  return p.kind === 'ok' ? p.cents : null;
}
function dateOf(v: Cell | undefined, tz: string): string | null {
  if (typeof v === 'number') return serialToIso(v, tz);
  const s = str(v);
  if (!s) return null;
  const d = new Date(s);
  return isNaN(d.getTime()) ? null : d.toISOString();
}
const truthy = (v: Cell | undefined) => v === true || ['true', 'yes', 'y', '1', 'x'].includes(str(v).toLowerCase());
const isoOrNull = (v: Cell | undefined) => {
  const s = str(v);
  return s && !isNaN(Date.parse(s)) ? new Date(s).toISOString() : null;
};

interface Remote {
  rows: Record<Tbl, Row[]>;
  batches: Map<number, string>;
  tombs: Map<string, string>; // "tbl:id" -> deleted_at
  rev: number;
  raw: Record<string, Cell[][]>;
}

function readTab(values: Cell[][] | undefined) {
  const v = values ?? [];
  const header = (v[0] ?? []).map((h) => str(h).toLowerCase());
  const rows: { row: number; get: (c: string) => Cell | undefined }[] = [];
  v.slice(1).forEach((cells, i) => {
    if (!cells.some((c) => c !== '' && c !== null && c !== undefined)) return;
    rows.push({
      row: i + 2,
      get: (c) => {
        const j = header.indexOf(c);
        const x = j < 0 ? undefined : cells[j];
        return x === '' || x === null ? undefined : x;
      },
    });
  });
  return rows;
}

function parseRemote(db: Database, raw: Record<string, Cell[][]>, tz: string): Remote {
  const errors: string[] = [];
  const now = nowIso();
  const local = (sql: string) => all<{ id: number; name: string }>(db, sql);
  const findByName = (list: { id: number; name: string }[], name: string) =>
    list.find((x) => x.name.toLowerCase() === name.toLowerCase());

  // Resolve a reference given as an id and/or a name. undefined = intentionally blank.
  const resolve = (
    what: string, where: string, id: number | null, name: string,
    remote: { id: number; name: string }[], localSql: string,
  ): number | null | undefined => {
    if (id !== null) return id;
    if (!name) return undefined;
    const hit = findByName(remote, name) ?? findByName(local(localSql), name);
    if (!hit) errors.push(`${where}: unknown ${what} "${name}"`);
    return hit ? hit.id : null;
  };

  const seenIds = new Set<string>();
  const idFor = (tab: string, row: number, v: Cell | undefined) => {
    const id = num(v) ?? newId();
    const key = `${tab}:${id}`;
    if (seenIds.has(key)) errors.push(`${tab} row ${row}: duplicate id ${id}`);
    seenIds.add(key);
    return id;
  };
  const upd = (v: Cell | undefined) => isoOrNull(v) ?? now; // blank = edited by hand just now

  const totals: Row[] = readTab(raw.Totals).map((r) => {
    const name = str(r.get('name'));
    if (!name) errors.push(`Totals row ${r.row}: name is empty`);
    return { id: idFor('Totals', r.row, r.get('total_id')), name, sort_order: num(r.get('sort_order')) ?? r.row, updated_at: upd(r.get('updated_at')) };
  });

  const types: Row[] = readTab(raw.Types).map((r) => {
    const where = `Types row ${r.row}`;
    const name = str(r.get('name'));
    if (!name) errors.push(`${where}: name is empty`);
    const g = resolve('total', where, num(r.get('total_id')), str(r.get('total_to')), totals as any, 'SELECT id, name FROM total_groups');
    return {
      id: idFor('Types', r.row, r.get('type_id')), name,
      kind: str(r.get('kind')).toLowerCase() === 'liability' ? 'liability' : 'asset',
      total_group_id: g ?? null, sort_order: num(r.get('sort_order')) ?? r.row, updated_at: upd(r.get('updated_at')),
    };
  });

  const accounts: Row[] = readTab(raw.Accounts).map((r) => {
    const where = `Accounts row ${r.row}`;
    const name = str(r.get('name'));
    if (!name) errors.push(`${where}: name is empty`);
    const t = resolve('type', where, num(r.get('type_id')), str(r.get('type')), types as any, 'SELECT id, name FROM account_types');
    return {
      id: idFor('Accounts', r.row, r.get('account_id')), name, type_id: t ?? null,
      sort_order: num(r.get('sort_order')) ?? r.row, archived: truthy(r.get('archived')) ? 1 : 0,
      created_at: dateOf(r.get('created_at'), tz) ?? now, updated_at: upd(r.get('updated_at')),
    };
  });

  const batches = new Map<number, string>();
  const entries: Row[] = readTab(raw.Entries).map((r) => {
    const where = `Entries row ${r.row}`;
    const a = resolve('account', where, num(r.get('account_id')), str(r.get('account')), accounts as any, 'SELECT id, name FROM accounts');
    if (a === undefined) errors.push(`${where}: account is missing`);
    const cents = centsOf(r.get('amount'));
    if (cents === null) errors.push(`${where}: amount is missing or not a number`);
    const at = dateOf(r.get('entered_at'), tz);
    if (!at) errors.push(`${where}: entered_at is missing or not a date`);
    const batch = num(r.get('save_batch_id'));
    if (batch !== null && !batches.has(batch)) batches.set(batch, dateOf(r.get('saved_at'), tz) ?? at ?? now);
    return {
      id: idFor('Entries', r.row, r.get('entry_id')), account_id: a ?? 0, amount_cents: cents ?? 0,
      entered_at: at ?? now, save_batch_id: batch, note: str(r.get('note')) || null, updated_at: upd(r.get('updated_at')),
    };
  });

  const tombs = new Map<string, string>();
  for (const r of readTab(raw.Deleted)) {
    const tbl = str(r.get('table'));
    const id = num(r.get('id'));
    const at = isoOrNull(r.get('deleted_at'));
    if (TABLES.includes(tbl as Tbl) && id !== null && at) tombs.set(`${tbl}:${id}`, at);
  }

  const syncTab = raw[SYNC_TAB] ?? [];
  const rev = num(syncTab[0]?.[1]) ?? 0;

  if (errors.length) {
    const shown = errors.slice(0, 8).join('\n');
    throw new Error(`The sheet has problems, so nothing was synced. Fix these in the sheet:\n${shown}${errors.length > 8 ? `\n…and ${errors.length - 8} more` : ''}`);
  }
  return { rows: { total_groups: totals, account_types: types, accounts, balance_entries: entries }, batches, tombs, rev, raw };
}

// ======================= merge =======================

function norm(v: unknown) {
  if (v === undefined || v === '' || v === null) return null;
  if (typeof v === 'boolean') return v ? 1 : 0;
  return v;
}
const differs = (tbl: Tbl, a: Row, b: Row) => COLS[tbl].some((c) => norm(a[c]) !== norm(b[c]));

function insertRow(db: Database, tbl: Tbl, r: Row) {
  const cols = ['id', ...COLS[tbl], 'updated_at'];
  db.run(`INSERT INTO ${tbl} (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`, cols.map((c) => norm(r[c]) as any));
}
function updateRow(db: Database, tbl: Tbl, r: Row) {
  const cols = [...COLS[tbl], 'updated_at'];
  db.run(`UPDATE ${tbl} SET ${cols.map((c) => `${c} = ?`).join(', ')} WHERE id = ?`, [...cols.map((c) => norm(r[c]) as any), r.id]);
}

/** Merge the sheet into the local DB. Runs with triggers paused. Returns number of local changes. */
function mergeRemote(db: Database, remote: Remote): number {
  const now = nowIso();
  let changed = 0;
  tx(db, () => {
    setMeta(db, 'sync_applying', '1');

    // Union of tombstones (latest deletion wins).
    const tombs = new Map<string, string>();
    for (const t of all<{ tbl: string; id: number; deleted_at: string }>(db, 'SELECT * FROM tombstones')) tombs.set(`${t.tbl}:${t.id}`, t.deleted_at);
    for (const [k, at] of remote.tombs) {
      if (!tombs.has(k) || at > tombs.get(k)!) {
        tombs.set(k, at);
        const [tbl, id] = k.split(':');
        db.run('INSERT OR REPLACE INTO tombstones (tbl, id, deleted_at) VALUES (?, ?, ?)', [tbl, Number(id), at]);
      }
    }
    const dropTomb = (k: string) => {
      tombs.delete(k);
      const [tbl, id] = k.split(':');
      db.run('DELETE FROM tombstones WHERE tbl = ? AND id = ?', [tbl, Number(id)]);
    };

    for (const [id, savedAt] of remote.batches) db.run('INSERT OR IGNORE INTO save_batches (id, saved_at) VALUES (?, ?)', [id, savedAt]);

    for (const tbl of TABLES) {
      const local = new Map(all<Row>(db, `SELECT * FROM ${tbl}`).map((r) => [r.id, r]));
      for (const r of remote.rows[tbl]) {
        const k = `${tbl}:${r.id}`;
        const tomb = tombs.get(k);
        if (tomb && tomb >= r.updated_at) continue; // deleted after this version
        if (tomb) dropTomb(k); // edited after it was deleted: keep it
        const l = local.get(r.id);
        if (!l) {
          insertRow(db, tbl, r);
          changed++;
        } else if (r.updated_at > l.updated_at) {
          updateRow(db, tbl, r);
          changed++;
        } else if (r.updated_at === l.updated_at && differs(tbl, r, l)) {
          updateRow(db, tbl, { ...r, updated_at: now }); // hand-edited in the sheet
          changed++;
        }
      }
      for (const l of local.values()) {
        const k = `${tbl}:${l.id}`;
        const tomb = tombs.get(k);
        if (!tomb) continue;
        if (tomb >= l.updated_at) {
          db.run(`DELETE FROM ${tbl} WHERE id = ?`, [l.id]);
          changed++;
        } else {
          dropTomb(k);
        }
      }
    }

    // Clean up references to things deleted on another device.
    for (const e of all<{ id: number }>(db, 'SELECT id FROM balance_entries WHERE account_id NOT IN (SELECT id FROM accounts)')) {
      db.run('DELETE FROM balance_entries WHERE id = ?', [e.id]);
      db.run('INSERT OR REPLACE INTO tombstones (tbl, id, deleted_at) VALUES (?, ?, ?)', ['balance_entries', e.id, now]);
      changed++;
    }
    db.run(`UPDATE accounts SET type_id = NULL, updated_at = ? WHERE type_id IS NOT NULL AND type_id NOT IN (SELECT id FROM account_types)`, [now]);
    db.run(`UPDATE account_types SET total_group_id = NULL, updated_at = ? WHERE total_group_id IS NOT NULL AND total_group_id NOT IN (SELECT id FROM total_groups)`, [now]);

    setMeta(db, 'sync_applying', null);
  });
  return changed;
}

/** Replace all local data with the sheet (recovery / first-time setup of a device). */
function replaceWithRemote(db: Database, remote: Remote) {
  tx(db, () => {
    setMeta(db, 'sync_applying', '1');
    for (const t of ['balance_entries', 'save_batches', 'accounts', 'account_types', 'total_groups', 'tombstones']) db.run(`DELETE FROM ${t}`);
    for (const [k, at] of remote.tombs) {
      const [tbl, id] = k.split(':');
      db.run('INSERT INTO tombstones (tbl, id, deleted_at) VALUES (?, ?, ?)', [tbl, Number(id), at]);
    }
    for (const [id, savedAt] of remote.batches) db.run('INSERT INTO save_batches (id, saved_at) VALUES (?, ?)', [id, savedAt]);
    for (const tbl of TABLES) for (const r of remote.rows[tbl]) insertRow(db, tbl, r);
    setMeta(db, 'sync_applying', null);
  });
}

// ======================= sheet I/O =======================

async function ensureTabs(tok: string, sheetId: string): Promise<{ tz: string; ids: Record<string, number> }> {
  const meta = await api(tok, `/${sheetId}?fields=properties.timeZone,sheets.properties(sheetId,title)`);
  const ids: Record<string, number> = {};
  for (const s of meta.sheets ?? []) ids[s.properties.title] = s.properties.sheetId;
  const missing = ALL_TABS.filter((t) => !(t in ids));
  if (missing.length) {
    const res = await api(tok, `/${sheetId}:batchUpdate`, {
      method: 'POST',
      body: { requests: missing.map((title) => ({ addSheet: { properties: { title } } })) },
    });
    for (const r of res.replies ?? []) {
      const p = r.addSheet?.properties;
      if (p) ids[p.title] = p.sheetId;
    }
  }
  return { tz: meta.properties?.timeZone || Intl.DateTimeFormat().resolvedOptions().timeZone, ids };
}

async function readSheet(tok: string, sheetId: string): Promise<Record<string, Cell[][]>> {
  const q = READ_TABS.map((t) => `ranges=${encodeURIComponent(`'${t}'`)}`).join('&');
  const res = await api(tok, `/${sheetId}/values:batchGet?${q}&valueRenderOption=UNFORMATTED_VALUE&dateTimeRenderOption=SERIAL_NUMBER`);
  const raw: Record<string, Cell[][]> = {};
  READ_TABS.forEach((t, i) => (raw[t] = res.valueRanges?.[i]?.values ?? []));
  return raw;
}

async function readRev(tok: string, sheetId: string): Promise<number> {
  const res = await api(tok, `/${sheetId}/values/${encodeURIComponent(`'${SYNC_TAB}'!B1`)}?valueRenderOption=UNFORMATTED_VALUE`);
  return num(res.values?.[0]?.[0]) ?? 0;
}

// Sheets drops trailing empty cells, so compare rows with those trimmed.
const trimRow = (r: Cell[]) => {
  const out = r.map((c) => (c === null || c === undefined ? '' : c));
  while (out.length && out[out.length - 1] === '') out.pop();
  return out;
};
const sameTab = (a: Cell[][] = [], b: Cell[][] = []) =>
  JSON.stringify(a.map(trimRow).filter((r) => r.length)) === JSON.stringify(b.map(trimRow).filter((r) => r.length));

function formatRequests(ids: Record<string, number>) {
  const reqs: unknown[] = [];
  const colFormat = (sheetId: number, col: number, numberFormat: { type: string; pattern: string }) => ({
    repeatCell: {
      range: { sheetId, startRowIndex: 1, startColumnIndex: col, endColumnIndex: col + 1 },
      cell: { userEnteredFormat: { numberFormat } },
      fields: 'userEnteredFormat.numberFormat',
    },
  });
  for (const tab of ALL_TABS) {
    const sheetId = ids[tab];
    if (sheetId === undefined) continue;
    reqs.push({
      updateSheetProperties: { properties: { sheetId, gridProperties: { frozenRowCount: 1 } }, fields: 'gridProperties.frozenRowCount' },
    });
    reqs.push({
      repeatCell: {
        range: { sheetId, startRowIndex: 0, endRowIndex: 1 },
        cell: { userEnteredFormat: { textFormat: { bold: true } } },
        fields: 'userEnteredFormat.textFormat.bold',
      },
    });
    for (const c of DATE_COLS[tab] ?? []) reqs.push(colFormat(sheetId, c, { type: 'DATE_TIME', pattern: 'yyyy-mm-dd hh:mm' }));
    for (const c of MONEY_COLS[tab] ?? []) reqs.push(colFormat(sheetId, c, { type: 'NUMBER', pattern: '#,##0.00' }));
  }
  return reqs;
}

async function writeSheet(tok: string, sheetId: string, data: Record<string, Cell[][]>, ids: Record<string, number>) {
  // Write first, then clear leftover rows below, so the sheet is never briefly empty.
  await api(tok, `/${sheetId}/values:batchUpdate`, {
    method: 'POST',
    body: { valueInputOption: 'RAW', data: ALL_TABS.map((t) => ({ range: `'${t}'!A1`, values: data[t] })) },
  });
  await api(tok, `/${sheetId}/values:batchClear`, {
    method: 'POST',
    body: { ranges: ALL_TABS.map((t) => `'${t}'!A${data[t].length + 1}:Z`) },
  });
  await api(tok, `/${sheetId}:batchUpdate`, { method: 'POST', body: { requests: formatRequests(ids) } });
}

// ======================= sync =======================

async function syncWith(tok: string, sheetId: string): Promise<number> {
  for (let attempt = 0; attempt < 3; attempt++) {
    const { tz, ids } = await ensureTabs(tok, sheetId);
    const raw = await readSheet(tok, sheetId);
    const remote = parseRemote(getDb(), raw, tz);
    const seq = getMetaNum(getDb(), 'change_seq');

    const changed = await mutate((db) => mergeRemote(db, remote), { track: false });

    // Write back only if the sheet differs from the merged data.
    const data = buildSheetData(getDb(), tz, remote.rev + 1);
    const needsWrite = ['Totals', 'Types', 'Accounts', 'Entries', 'Deleted'].some((t) => !sameTab(data[t], raw[t]));
    if (needsWrite) {
      if ((await readRev(tok, sheetId)) !== remote.rev) continue; // another device synced meanwhile: merge again
      await writeSheet(tok, sheetId, data, ids);
    }
    await mutate((db) => {
      setMeta(db, 'synced_seq', String(Math.max(seq, getMetaNum(db, 'synced_seq'))));
      setMeta(db, 'last_sync_at', nowIso());
    }, { track: false });
    return changed;
  }
  throw new Error('Another device was syncing at the same moment. Try again.');
}

let running: Promise<unknown> | null = null;
async function exclusive<T>(fn: () => Promise<T>): Promise<T> {
  while (running) await running.catch(() => {});
  const p = (async () => {
    setStatus(true, null);
    try {
      const r = await fn();
      setStatus(false, null);
      return r;
    } catch (e) {
      // Quietly skip automatic syncs that just need a sign-in.
      setStatus(false, e instanceof NeedsSignIn ? syncStatus.error : e instanceof Error ? e.message : String(e));
      throw e;
    }
  })();
  running = p;
  try {
    return await p;
  } finally {
    if (running === p) running = null;
  }
}

function requireClientId(): string {
  const id = readSettings().clientId;
  if (!id) throw new Error('Add your Google Client ID in Settings first.');
  return id;
}

/** Two-way sync with the sheet. interactive=false never opens a sign-in popup. */
export function syncNow(interactive = true) {
  return exclusive(async () => {
    const s = readSettings();
    if (!s.sheetId) throw new Error('No spreadsheet connected.');
    const tok = await getToken(requireClientId(), interactive);
    return syncWith(tok, s.sheetId);
  });
}

export function createSpreadsheet() {
  return exclusive(async () => {
    const tok = await getToken(requireClientId(), true);
    const res = await api(tok, '', {
      method: 'POST',
      body: { properties: { title: 'Balances' }, sheets: ALL_TABS.map((title) => ({ properties: { title } })) },
    });
    await saveSetting('sheet_id', res.spreadsheetId);
    await syncWith(tok, res.spreadsheetId);
    return res.spreadsheetId as string;
  });
}

/** Replace all local data with the sheet's contents. */
export function replaceFromSheet() {
  return exclusive(async () => {
    const s = readSettings();
    if (!s.sheetId) throw new Error('No spreadsheet connected.');
    const tok = await getToken(requireClientId(), true);
    const { tz } = await ensureTabs(tok, s.sheetId);
    const remote = parseRemote(getDb(), await readSheet(tok, s.sheetId), tz);
    await mutate((db) => {
      replaceWithRemote(db, remote);
      setMeta(db, 'synced_seq', String(getMetaNum(db, 'change_seq')));
      setMeta(db, 'last_sync_at', nowIso());
    }, { track: false });
    return { accounts: remote.rows.accounts.length, entries: remote.rows.balance_entries.length };
  });
}

// ======================= automatic sync =======================

function autoReady() {
  const s = readSettings();
  return s.autoSync && !!s.sheetId && !!s.clientId && isSignedIn();
}
const quiet = () => syncNow(false).catch(() => {});

// After a local change (debounced).
let timer: number | undefined;
onDataChange(() => {
  if (!autoReady()) return;
  clearTimeout(timer);
  timer = window.setTimeout(quiet, 1500);
});

// Pick up other devices' changes: when the app comes back to the foreground, and every minute while open.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && autoReady()) quiet();
});
window.setInterval(() => {
  if (document.visibilityState === 'visible' && autoReady()) quiet();
}, 60_000);
