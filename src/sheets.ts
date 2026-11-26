// Google Sheet sync. The local SQLite file stays the main copy; the sheet is a mirror.
//   push(): overwrite the sheet with the full local data
//   pull(): replace the local data with the sheet's contents (so hand edits in the sheet come back)
// Auth uses Google Identity Services in the browser with the drive.file scope, which only
// grants access to spreadsheets this app created, not the rest of your Drive.

import type { Database } from 'sql.js';
import { all, tx } from './db';
import { parseAmount } from './money';
import { getMeta, getMetaNum, kindSign, listAccounts, setMeta } from './repo';
import { getDb, mutate, onDataChange, touch } from './store';

const SCOPE = 'https://www.googleapis.com/auth/drive.file';
const API = 'https://sheets.googleapis.com/v4/spreadsheets';

// ======================= settings =======================

export interface SyncSettings {
  clientId: string | null;
  sheetId: string | null;
  autoSync: boolean;
  lastPushAt: string | null;
  lastPullAt: string | null;
  pending: boolean; // local changes the sheet hasn't seen
}

export function readSettings(db: Database = getDb()): SyncSettings {
  return {
    clientId: getMeta(db, 'google_client_id'),
    sheetId: getMeta(db, 'sheet_id'),
    autoSync: getMeta(db, 'auto_sync') === '1',
    lastPushAt: getMeta(db, 'last_push_at'),
    lastPullAt: getMeta(db, 'last_pull_at'),
    pending: getMetaNum(db, 'change_seq') > getMetaNum(db, 'synced_seq'),
  };
}

export const saveSetting = (key: string, value: string | null) => mutate((db) => setMeta(db, key, value), { track: false });

export function sheetIdFromInput(input: string): string | null {
  const m = /\/spreadsheets\/d\/([a-zA-Z0-9_-]+)/.exec(input) ?? /^([a-zA-Z0-9_-]{20,})$/.exec(input.trim());
  return m ? m[1] : null;
}

export const sheetUrl = (id: string) => `https://docs.google.com/spreadsheets/d/${id}/edit`;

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

// ======================= sheet layout =======================

// Tabs this app reads back on "Load from sheet". Columns are matched by header name.
const HEADERS = {
  Totals: ['total_id', 'name', 'sort_order'],
  Types: ['type_id', 'name', 'kind', 'total_id', 'total_to', 'sort_order'],
  Accounts: ['account_id', 'name', 'type_id', 'type', 'sort_order', 'archived', 'created_at'],
  Entries: ['entry_id', 'account_id', 'account', 'amount', 'entered_at', 'note', 'save_batch_id', 'saved_at'],
} as const;
type DataTab = keyof typeof HEADERS;
const DATA_TABS = Object.keys(HEADERS) as DataTab[];

// "Current" is a read-only convenience view, rewritten on every sync and ignored on load.
const CURRENT_HEADERS = ['total_to', 'type', 'kind', 'account', 'balance', 'counts_as', 'entered_at'];
const ALL_TABS = ['Current', ...DATA_TABS];

// Column formats applied after each push (0-based column indexes).
const DATE_COLS: Record<string, number[]> = { Current: [6], Accounts: [6], Entries: [4, 7] };
const MONEY_COLS: Record<string, number[]> = { Current: [4, 5], Entries: [3] };

// Sheets stores dates as serial days since 1899-12-30, in local time.
function isoToSerial(iso: string): number {
  const d = new Date(iso);
  return (d.getTime() - d.getTimezoneOffset() * 60_000) / 86_400_000 + 25569;
}
function serialToIso(serial: number): string {
  const u = new Date(Math.round((serial - 25569) * 86_400_000));
  return new Date(
    u.getUTCFullYear(), u.getUTCMonth(), u.getUTCDate(),
    u.getUTCHours(), u.getUTCMinutes(), u.getUTCSeconds(), u.getUTCMilliseconds(),
  ).toISOString();
}

const dollars = (cents: number) => cents / 100;

// ======================= push =======================

type Cell = string | number | boolean;

export function buildSheetData(db: Database): Record<string, Cell[][]> {
  const totals = all<any>(db, 'SELECT * FROM total_groups ORDER BY sort_order, id');
  const types = all<any>(
    db,
    `SELECT t.*, g.name AS total_to FROM account_types t LEFT JOIN total_groups g ON g.id = t.total_group_id
      ORDER BY t.sort_order, t.id`,
  );
  const accounts = all<any>(
    db,
    `SELECT a.*, t.name AS type FROM accounts a LEFT JOIN account_types t ON t.id = a.type_id
      ORDER BY a.id`,
  );
  const entries = all<any>(
    db,
    `SELECT e.*, a.name AS account, b.saved_at FROM balance_entries e
       JOIN accounts a ON a.id = e.account_id
       LEFT JOIN save_batches b ON b.id = e.save_batch_id
      ORDER BY e.entered_at, e.id`,
  );
  const current = listAccounts(db, { archived: false });

  return {
    Current: [
      CURRENT_HEADERS,
      ...current.map((r) => [
        r.total_group_name ?? '',
        r.type_name ?? '',
        r.kind ?? '',
        r.name,
        r.last_cents === null ? '' : dollars(r.last_cents),
        r.last_cents === null ? '' : dollars(kindSign(r.kind) * r.last_cents),
        r.last_at ? isoToSerial(r.last_at) : '',
      ]),
    ],
    Totals: [[...HEADERS.Totals], ...totals.map((g) => [g.id, g.name, g.sort_order])],
    Types: [
      [...HEADERS.Types],
      ...types.map((t) => [t.id, t.name, t.kind, t.total_group_id ?? '', t.total_to ?? '', t.sort_order]),
    ],
    Accounts: [
      [...HEADERS.Accounts],
      ...accounts.map((a) => [a.id, a.name, a.type_id ?? '', a.type ?? '', a.sort_order, !!a.archived, isoToSerial(a.created_at)]),
    ],
    Entries: [
      [...HEADERS.Entries],
      ...entries.map((e) => [
        e.id, e.account_id, e.account, dollars(e.amount_cents), isoToSerial(e.entered_at), e.note ?? '',
        e.save_batch_id ?? '', e.saved_at ? isoToSerial(e.saved_at) : '',
      ]),
    ],
  };
}

async function ensureTabs(tok: string, sheetId: string): Promise<Record<string, number>> {
  const meta = await api(tok, `/${sheetId}?fields=sheets.properties(sheetId,title)`);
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
  return ids;
}

function formatRequests(ids: Record<string, number>) {
  const reqs: unknown[] = [];
  const colFormat = (sheetId: number, col: number, pattern: { type: string; pattern: string }) => ({
    repeatCell: {
      range: { sheetId, startRowIndex: 1, startColumnIndex: col, endColumnIndex: col + 1 },
      cell: { userEnteredFormat: { numberFormat: pattern } },
      fields: 'userEnteredFormat.numberFormat',
    },
  });
  for (const tab of ALL_TABS) {
    const sheetId = ids[tab];
    if (sheetId === undefined) continue;
    reqs.push({
      updateSheetProperties: {
        properties: { sheetId, gridProperties: { frozenRowCount: 1 } },
        fields: 'gridProperties.frozenRowCount',
      },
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

async function pushTo(tok: string, sheetId: string) {
  const db = getDb();
  const data = buildSheetData(db);
  const seq = getMetaNum(db, 'change_seq');
  const ids = await ensureTabs(tok, sheetId);
  await api(tok, `/${sheetId}/values:batchClear`, { method: 'POST', body: { ranges: ALL_TABS.map((t) => `'${t}'`) } });
  await api(tok, `/${sheetId}/values:batchUpdate`, {
    method: 'POST',
    body: {
      valueInputOption: 'RAW', // never interpret text as formulas
      data: ALL_TABS.map((t) => ({ range: `'${t}'!A1`, values: data[t] })),
    },
  });
  await api(tok, `/${sheetId}:batchUpdate`, { method: 'POST', body: { requests: formatRequests(ids) } });
  await mutate((d) => {
    // Only mark as synced up to what we actually sent (a save may have landed meanwhile).
    setMeta(d, 'synced_seq', String(Math.max(seq, getMetaNum(d, 'synced_seq'))));
    setMeta(d, 'last_push_at', new Date().toISOString());
  }, { track: false });
}

async function run<T>(fn: () => Promise<T>): Promise<T> {
  setStatus(true, null);
  try {
    const r = await fn();
    setStatus(false, null);
    return r;
  } catch (e) {
    setStatus(false, e instanceof Error ? e.message : String(e));
    throw e;
  }
}

function requireClientId(): string {
  const id = readSettings().clientId;
  if (!id) throw new Error('Add your Google Client ID in Settings first.');
  return id;
}

/** Send all local data to the sheet. interactive=false never opens a sign-in popup. */
export function push(interactive = true) {
  return run(async () => {
    const s = readSettings();
    if (!s.sheetId) throw new Error('No spreadsheet connected.');
    const tok = await getToken(requireClientId(), interactive);
    await pushTo(tok, s.sheetId);
  });
}

export function createSpreadsheet() {
  return run(async () => {
    const tok = await getToken(requireClientId(), true);
    const res = await api(tok, '', {
      method: 'POST',
      body: {
        properties: { title: 'Balances' },
        sheets: ALL_TABS.map((title) => ({ properties: { title } })),
      },
    });
    await saveSetting('sheet_id', res.spreadsheetId);
    await pushTo(tok, res.spreadsheetId);
    return res.spreadsheetId as string;
  });
}

// ======================= pull =======================

interface ParsedSheet { [tab: string]: { row: number; get: (col: string) => Cell | undefined }[] }

function readTabs(valueRanges: { range: string; values?: Cell[][] }[]): ParsedSheet {
  const out: ParsedSheet = {};
  DATA_TABS.forEach((tab, i) => {
    const values = valueRanges[i]?.values ?? [];
    const header = (values[0] ?? []).map((h) => String(h).trim().toLowerCase());
    out[tab] = [];
    values.slice(1).forEach((cells, idx) => {
      if (!cells.some((c) => c !== '' && c !== null && c !== undefined)) return; // skip blank rows
      out[tab].push({
        row: idx + 2,
        get: (col: string) => {
          const j = header.indexOf(col);
          const v = j < 0 ? undefined : cells[j];
          return v === '' || v === null ? undefined : v;
        },
      });
    });
  });
  return out;
}

const str = (v: Cell | undefined) => (v === undefined ? '' : String(v).trim());
function num(v: Cell | undefined): number | null {
  if (v === undefined) return null;
  const n = typeof v === 'number' ? v : Number(String(v).trim());
  return Number.isFinite(n) ? n : null;
}
function cents(v: Cell | undefined): number | null {
  if (typeof v === 'number') return Math.round(v * 100);
  const p = parseAmount(str(v));
  return p.kind === 'ok' ? p.cents : null;
}
function dateIso(v: Cell | undefined): string | null {
  if (typeof v === 'number') return serialToIso(v);
  const s = str(v);
  if (!s) return null;
  const d = new Date(s);
  return isNaN(d.getTime()) ? null : d.toISOString();
}
const truthy = (v: Cell | undefined) => v === true || ['true', 'yes', 'y', '1', 'x'].includes(str(v).toLowerCase());

/** Assigns ids to rows with a blank id, and rejects duplicates. */
function withIds<T extends { id: number | null; row: number }>(tab: string, rows: T[], errors: string[]): (T & { id: number })[] {
  let max = Math.max(0, ...rows.map((r) => r.id ?? 0));
  const seen = new Set<number>();
  return rows.map((r) => {
    const id = r.id ?? ++max;
    if (seen.has(id)) errors.push(`${tab} row ${r.row}: duplicate id ${id}`);
    seen.add(id);
    return { ...r, id };
  });
}

function byIdOrName<T extends { id: number; name: string }>(list: T[], id: number | null, name: string) {
  if (id !== null) return list.find((x) => x.id === id) ?? null;
  if (name) return list.find((x) => x.name.toLowerCase() === name.toLowerCase()) ?? null;
  return undefined; // blank on purpose
}

function applySheet(db: Database, sheet: ParsedSheet) {
  const errors: string[] = [];
  const now = new Date().toISOString();

  const totals = withIds('Totals', sheet.Totals.map((r) => ({
    row: r.row, id: num(r.get('total_id')), name: str(r.get('name')), sort: num(r.get('sort_order')) ?? r.row,
  })), errors);
  totals.forEach((t) => !t.name && errors.push(`Totals row ${t.row}: name is empty`));

  const types = withIds('Types', sheet.Types.map((r) => ({
    row: r.row, id: num(r.get('type_id')), name: str(r.get('name')),
    kind: str(r.get('kind')).toLowerCase() === 'liability' ? 'liability' : 'asset',
    totalRef: [num(r.get('total_id')), str(r.get('total_to'))] as const,
    sort: num(r.get('sort_order')) ?? r.row,
  })), errors).map((t) => {
    if (!t.name) errors.push(`Types row ${t.row}: name is empty`);
    const g = byIdOrName(totals, ...t.totalRef);
    if (g === null) errors.push(`Types row ${t.row}: unknown total "${t.totalRef[1] || t.totalRef[0]}"`);
    return { ...t, totalId: g ? g.id : null };
  });

  const accounts = withIds('Accounts', sheet.Accounts.map((r) => ({
    row: r.row, id: num(r.get('account_id')), name: str(r.get('name')),
    typeRef: [num(r.get('type_id')), str(r.get('type'))] as const,
    sort: num(r.get('sort_order')) ?? r.row, archived: truthy(r.get('archived')),
    created: dateIso(r.get('created_at')) ?? now,
  })), errors).map((a) => {
    if (!a.name) errors.push(`Accounts row ${a.row}: name is empty`);
    const t = byIdOrName(types, ...a.typeRef);
    if (t === null) errors.push(`Accounts row ${a.row}: unknown type "${a.typeRef[1] || a.typeRef[0]}"`);
    return { ...a, typeId: t ? t.id : null };
  });

  const entries = withIds('Entries', sheet.Entries.map((r) => ({
    row: r.row, id: num(r.get('entry_id')),
    acctRef: [num(r.get('account_id')), str(r.get('account'))] as const,
    cents: cents(r.get('amount')), at: dateIso(r.get('entered_at')), note: str(r.get('note')) || null,
    batch: num(r.get('save_batch_id')), savedAt: dateIso(r.get('saved_at')),
  })), errors).map((e) => {
    const a = byIdOrName(accounts, ...e.acctRef);
    if (!a) errors.push(`Entries row ${e.row}: unknown or missing account "${e.acctRef[1] || e.acctRef[0] || ''}"`);
    if (e.cents === null) errors.push(`Entries row ${e.row}: amount is missing or not a number`);
    if (!e.at) errors.push(`Entries row ${e.row}: entered_at is missing or not a date`);
    return { ...e, accountId: a ? a.id : 0 };
  });

  if (errors.length) {
    const shown = errors.slice(0, 8).join('\n');
    throw new Error(`The sheet has problems, so nothing was loaded:\n${shown}${errors.length > 8 ? `\n…and ${errors.length - 8} more` : ''}`);
  }

  const batches = new Map<number, string>();
  for (const e of entries) if (e.batch !== null && !batches.has(e.batch)) batches.set(e.batch, e.savedAt ?? e.at!);

  tx(db, () => {
    for (const t of ['balance_entries', 'save_batches', 'accounts', 'account_types', 'total_groups']) db.run(`DELETE FROM ${t}`);
    for (const g of totals) db.run('INSERT INTO total_groups (id, name, sort_order) VALUES (?, ?, ?)', [g.id, g.name, g.sort]);
    for (const t of types) {
      db.run('INSERT INTO account_types (id, name, kind, total_group_id, sort_order) VALUES (?, ?, ?, ?, ?)', [t.id, t.name, t.kind, t.totalId, t.sort]);
    }
    for (const a of accounts) {
      db.run('INSERT INTO accounts (id, name, type_id, sort_order, archived, created_at) VALUES (?, ?, ?, ?, ?, ?)', [
        a.id, a.name, a.typeId, a.sort, a.archived ? 1 : 0, a.created,
      ]);
    }
    for (const [id, savedAt] of batches) db.run('INSERT INTO save_batches (id, saved_at) VALUES (?, ?)', [id, savedAt]);
    for (const e of entries) {
      db.run('INSERT INTO balance_entries (id, account_id, amount_cents, entered_at, save_batch_id, note) VALUES (?, ?, ?, ?, ?, ?)', [
        e.id, e.accountId, e.cents, e.at, e.batch, e.note,
      ]);
    }
    // Local now matches the sheet.
    setMeta(db, 'synced_seq', String(getMetaNum(db, 'change_seq')));
    setMeta(db, 'last_pull_at', now);
  });

  return { accounts: accounts.length, entries: entries.length };
}

/** Replace all local data with the sheet's contents. */
export function pull() {
  return run(async () => {
    const s = readSettings();
    if (!s.sheetId) throw new Error('No spreadsheet connected.');
    const tok = await getToken(requireClientId(), true);
    const q = DATA_TABS.map((t) => `ranges=${encodeURIComponent(`'${t}'`)}`).join('&');
    const res = await api(tok, `/${s.sheetId}/values:batchGet?${q}&valueRenderOption=UNFORMATTED_VALUE&dateTimeRenderOption=SERIAL_NUMBER`);
    const parsed = readTabs(res.valueRanges ?? []);
    return mutate((db) => applySheet(db, parsed), { track: false });
  });
}

// ======================= auto-sync =======================

let timer: number | undefined;
onDataChange(() => {
  const s = readSettings();
  if (!s.autoSync || !s.sheetId || !s.clientId || !isSignedIn()) return;
  clearTimeout(timer);
  timer = window.setTimeout(() => push(false).catch(() => {}), 1500);
});
