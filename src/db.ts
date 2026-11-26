import initSqlJs, { type Database, type SqlJsStatic, type SqlValue } from 'sql.js';
import wasmUrl from 'sql.js/dist/sql-wasm.wasm?url';

let sqlPromise: Promise<SqlJsStatic> | null = null;
const getSQL = () => (sqlPromise ??= initSqlJs({ locateFile: () => wasmUrl } as unknown as Parameters<typeof initSqlJs>[0]));

// Schema versions are tracked with PRAGMA user_version; add new steps to MIGRATIONS.
const MIGRATIONS: string[] = [
  `
  CREATE TABLE account_types (
    id          INTEGER PRIMARY KEY,
    name        TEXT    NOT NULL,
    sort_order  INTEGER NOT NULL DEFAULT 0
  );
  CREATE TABLE accounts (
    id          INTEGER PRIMARY KEY,
    name        TEXT    NOT NULL,
    type_id     INTEGER REFERENCES account_types(id),
    sort_order  INTEGER NOT NULL DEFAULT 0,
    archived    INTEGER NOT NULL DEFAULT 0,
    created_at  TEXT    NOT NULL
  );
  -- One row per click of Save. saved_at is the real clock time of the click;
  -- entered_at on each entry is the (possibly back/forward-dated) balance date.
  CREATE TABLE save_batches (
    id          INTEGER PRIMARY KEY,
    saved_at    TEXT    NOT NULL
  );
  CREATE TABLE balance_entries (
    id            INTEGER PRIMARY KEY,
    account_id    INTEGER NOT NULL REFERENCES accounts(id),
    amount_cents  INTEGER NOT NULL,
    entered_at    TEXT    NOT NULL,
    save_batch_id INTEGER REFERENCES save_batches(id),
    note          TEXT
  );
  CREATE INDEX ix_entries_account_date ON balance_entries(account_id, entered_at);
  `,
  // v2: asset/liability kind on types, and "total to" groups that types roll up into.
  `
  CREATE TABLE total_groups (
    id          INTEGER PRIMARY KEY,
    name        TEXT    NOT NULL,
    sort_order  INTEGER NOT NULL DEFAULT 0
  );
  ALTER TABLE account_types ADD COLUMN kind TEXT NOT NULL DEFAULT 'asset';  -- 'asset' | 'liability'
  ALTER TABLE account_types ADD COLUMN total_group_id INTEGER REFERENCES total_groups(id);
  `,
  // v3: app settings / sync bookkeeping (Google Sheet id, change counters, ...).
  `
  CREATE TABLE meta (
    key   TEXT PRIMARY KEY,
    value TEXT
  );
  `,
];

function migrate(db: Database) {
  const version = Number(db.exec('PRAGMA user_version')[0]?.values[0][0] ?? 0);
  for (let v = version; v < MIGRATIONS.length; v++) {
    db.exec('BEGIN');
    try {
      db.exec(MIGRATIONS[v]);
      db.exec(`PRAGMA user_version = ${v + 1}`);
      db.exec('COMMIT');
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }
  }
}

export async function openDatabase(bytes?: Uint8Array): Promise<Database> {
  const SQL = await getSQL();
  const db = bytes && bytes.length ? new SQL.Database(bytes) : new SQL.Database();
  try {
    migrate(db);
  } catch (e) {
    db.close();
    throw new Error(`That file can't be used as a Balances database (${(e as Error).message}).`);
  }
  return db;
}

// ---- small query helpers ----

export type Params = SqlValue[];

export function all<T>(db: Database, sql: string, params: Params = []): T[] {
  const stmt = db.prepare(sql);
  try {
    stmt.bind(params);
    const rows: T[] = [];
    while (stmt.step()) rows.push(stmt.getAsObject() as T);
    return rows;
  } finally {
    stmt.free();
  }
}

export function one<T>(db: Database, sql: string, params: Params = []): T | undefined {
  return all<T>(db, sql, params)[0];
}

export function run(db: Database, sql: string, params: Params = []): number {
  db.run(sql, params);
  return Number(db.exec('SELECT last_insert_rowid()')[0].values[0][0]);
}

export function tx<T>(db: Database, fn: () => T): T {
  db.exec('BEGIN');
  try {
    const r = fn();
    db.exec('COMMIT');
    return r;
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}
