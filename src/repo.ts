// All SQL lives here. Reads take the db directly; writes are called inside mutate().

import type { Database } from 'sql.js';
import { all, newId, one, run, tx } from './db';

export type Kind = 'asset' | 'liability';

/** Liabilities are entered as positive amounts and subtracted in totals. */
export const kindSign = (kind: Kind | null) => (kind === 'liability' ? -1 : 1);

export interface TotalGroup {
  id: number;
  name: string;
  sort_order: number;
  type_count: number;
}

export interface AccountType {
  id: number;
  name: string;
  sort_order: number;
  kind: Kind;
  total_group_id: number | null;
  account_count: number;
}

export interface AccountRow {
  id: number;
  name: string;
  type_id: number | null;
  type_name: string | null;
  kind: Kind | null;
  total_group_id: number | null;
  total_group_name: string | null;
  sort_order: number;
  archived: number;
  last_cents: number | null;
  last_at: string | null;
  entry_count: number;
}

export interface Entry {
  id: number;
  account_id: number;
  amount_cents: number;
  entered_at: string;
  save_batch_id: number | null;
  note: string | null;
}

const nowIso = () => new Date().toISOString();

// ---------------- total groups ----------------

export function listTotalGroups(db: Database): TotalGroup[] {
  return all<TotalGroup>(
    db,
    `SELECT g.id, g.name, g.sort_order,
            (SELECT COUNT(*) FROM account_types t WHERE t.total_group_id = g.id) AS type_count
       FROM total_groups g
      ORDER BY g.sort_order, g.id`,
  );
}

export function addTotalGroup(db: Database, name: string) {
  run(
    db,
    `INSERT INTO total_groups (id, name, sort_order)
     VALUES (?, ?, (SELECT COALESCE(MAX(sort_order), 0) + 1 FROM total_groups))`,
    [newId(), name],
  );
}

export function renameTotalGroup(db: Database, id: number, name: string) {
  run(db, 'UPDATE total_groups SET name = ? WHERE id = ?', [name, id]);
}

export function deleteTotalGroup(db: Database, id: number) {
  const used = one<{ n: number }>(db, 'SELECT COUNT(*) AS n FROM account_types WHERE total_group_id = ?', [id]);
  if (used && used.n > 0) throw new Error('Total group is still used by types.');
  run(db, 'DELETE FROM total_groups WHERE id = ?', [id]);
}

export function moveTotalGroup(db: Database, id: number, dir: -1 | 1) {
  reorder(db, 'total_groups', listTotalGroups(db).map((g) => g.id), id, dir);
}

// ---------------- types ----------------

export function listTypes(db: Database): AccountType[] {
  return all<AccountType>(
    db,
    `SELECT t.id, t.name, t.sort_order, t.kind, t.total_group_id,
            (SELECT COUNT(*) FROM accounts a WHERE a.type_id = t.id) AS account_count
       FROM account_types t
      ORDER BY t.sort_order, t.id`,
  );
}

export function addType(db: Database, name: string, kind: Kind, totalGroupId: number | null) {
  run(
    db,
    `INSERT INTO account_types (id, name, kind, total_group_id, sort_order)
     VALUES (?, ?, ?, ?, (SELECT COALESCE(MAX(sort_order), 0) + 1 FROM account_types))`,
    [newId(), name, kind, totalGroupId],
  );
}

export function setTypeKind(db: Database, id: number, kind: Kind) {
  run(db, 'UPDATE account_types SET kind = ? WHERE id = ?', [kind, id]);
}

export function setTypeTotalGroup(db: Database, id: number, totalGroupId: number | null) {
  run(db, 'UPDATE account_types SET total_group_id = ? WHERE id = ?', [totalGroupId, id]);
}

export function renameType(db: Database, id: number, name: string) {
  run(db, 'UPDATE account_types SET name = ? WHERE id = ?', [name, id]);
}

export function deleteType(db: Database, id: number) {
  const used = one<{ n: number }>(db, 'SELECT COUNT(*) AS n FROM accounts WHERE type_id = ?', [id]);
  if (used && used.n > 0) throw new Error('Type is still used by accounts.');
  run(db, 'DELETE FROM account_types WHERE id = ?', [id]);
}

export function moveType(db: Database, id: number, dir: -1 | 1) {
  const ids = listTypes(db).map((t) => t.id);
  reorder(db, 'account_types', ids, id, dir);
}

// ---------------- accounts ----------------

const ACCOUNT_SELECT = `
  SELECT a.id, a.name, a.type_id, t.name AS type_name, t.kind, t.total_group_id,
         g.name AS total_group_name, a.sort_order, a.archived,
         (SELECT e.amount_cents FROM balance_entries e WHERE e.account_id = a.id
           ORDER BY e.entered_at DESC, e.id DESC LIMIT 1) AS last_cents,
         (SELECT e.entered_at FROM balance_entries e WHERE e.account_id = a.id
           ORDER BY e.entered_at DESC, e.id DESC LIMIT 1) AS last_at,
         (SELECT COUNT(*) FROM balance_entries e WHERE e.account_id = a.id) AS entry_count
    FROM accounts a
    LEFT JOIN account_types t ON t.id = a.type_id
    LEFT JOIN total_groups g ON g.id = t.total_group_id`;

// By total group, then type, then account; anything without a group/type goes last.
const ACCOUNT_ORDER = `ORDER BY g.id IS NULL, g.sort_order, g.id,
                                a.type_id IS NULL, t.sort_order, t.id, a.sort_order, a.id`;

export function listAccounts(db: Database, opts: { archived: boolean }): AccountRow[] {
  return all<AccountRow>(db, `${ACCOUNT_SELECT} WHERE a.archived = ? ${ACCOUNT_ORDER}`, [opts.archived ? 1 : 0]);
}

export function getAccount(db: Database, id: number): AccountRow | undefined {
  return one<AccountRow>(db, `${ACCOUNT_SELECT} WHERE a.id = ?`, [id]);
}

const nextAccountOrder = (db: Database, typeId: number | null) =>
  one<{ n: number }>(
    db,
    'SELECT COALESCE(MAX(sort_order), 0) + 1 AS n FROM accounts WHERE type_id IS ?',
    [typeId],
  )!.n;

export function addAccount(db: Database, name: string, typeId: number | null) {
  run(db, 'INSERT INTO accounts (id, name, type_id, sort_order, created_at) VALUES (?, ?, ?, ?, ?)', [
    newId(),
    name,
    typeId,
    nextAccountOrder(db, typeId),
    nowIso(),
  ]);
}

export function renameAccount(db: Database, id: number, name: string) {
  run(db, 'UPDATE accounts SET name = ? WHERE id = ?', [name, id]);
}

export function setAccountType(db: Database, id: number, typeId: number | null) {
  run(db, 'UPDATE accounts SET type_id = ?, sort_order = ? WHERE id = ?', [typeId, nextAccountOrder(db, typeId), id]);
}

export function setArchived(db: Database, id: number, archived: boolean) {
  run(db, 'UPDATE accounts SET archived = ? WHERE id = ?', [archived ? 1 : 0, id]);
}

export function deleteAccount(db: Database, id: number) {
  tx(db, () => {
    run(db, 'DELETE FROM balance_entries WHERE account_id = ?', [id]);
    run(db, 'DELETE FROM accounts WHERE id = ?', [id]);
  });
}

/** Move an account up/down among accounts of the same type. */
export function moveAccount(db: Database, id: number, dir: -1 | 1) {
  const acct = one<{ type_id: number | null }>(db, 'SELECT type_id FROM accounts WHERE id = ?', [id]);
  if (!acct) return;
  const ids = all<{ id: number }>(
    db,
    'SELECT id FROM accounts WHERE type_id IS ? AND archived = 0 ORDER BY sort_order, id',
    [acct.type_id],
  ).map((r) => r.id);
  reorder(db, 'accounts', ids, id, dir);
}

function reorder(db: Database, table: 'accounts' | 'account_types' | 'total_groups', ids: number[], id: number, dir: -1 | 1) {
  const i = ids.indexOf(id);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= ids.length) return;
  [ids[i], ids[j]] = [ids[j], ids[i]];
  tx(db, () => ids.forEach((rowId, idx) => run(db, `UPDATE ${table} SET sort_order = ? WHERE id = ?`, [idx + 1, rowId])));
}

// ---------------- balance entries ----------------

export function listEntries(db: Database, accountId: number): Entry[] {
  return all<Entry>(
    db,
    'SELECT * FROM balance_entries WHERE account_id = ? ORDER BY entered_at DESC, id DESC',
    [accountId],
  );
}

/** The main Save: one batch, one new entry per changed account, all with the same date. */
export function saveBalances(db: Database, items: { accountId: number; cents: number }[], enteredAt: string) {
  return tx(db, () => {
    const batchId = run(db, 'INSERT INTO save_batches (id, saved_at) VALUES (?, ?)', [newId(), nowIso()]);
    for (const it of items) {
      run(db, 'INSERT INTO balance_entries (id, account_id, amount_cents, entered_at, save_batch_id) VALUES (?, ?, ?, ?, ?)', [
        newId(),
        it.accountId,
        it.cents,
        enteredAt,
        batchId,
      ]);
    }
    return batchId;
  });
}

export function addEntry(db: Database, accountId: number, cents: number, enteredAt: string, note: string | null) {
  tx(db, () => {
    const batchId = run(db, 'INSERT INTO save_batches (id, saved_at) VALUES (?, ?)', [newId(), nowIso()]);
    run(db, 'INSERT INTO balance_entries (id, account_id, amount_cents, entered_at, save_batch_id, note) VALUES (?, ?, ?, ?, ?, ?)', [
      newId(),
      accountId,
      cents,
      enteredAt,
      batchId,
      note,
    ]);
  });
}

export function updateEntry(db: Database, id: number, cents: number, enteredAt: string, note: string | null) {
  run(db, 'UPDATE balance_entries SET amount_cents = ?, entered_at = ?, note = ? WHERE id = ?', [cents, enteredAt, note, id]);
}

export function deleteEntry(db: Database, id: number) {
  run(db, 'DELETE FROM balance_entries WHERE id = ?', [id]);
}

// ---------------- backup ----------------

export function exportJson(db: Database) {
  return {
    exported_at: nowIso(),
    total_groups: all(db, 'SELECT * FROM total_groups ORDER BY id'),
    account_types: all(db, 'SELECT * FROM account_types ORDER BY id'),
    accounts: all(db, 'SELECT * FROM accounts ORDER BY id'),
    save_batches: all(db, 'SELECT * FROM save_batches ORDER BY id'),
    balance_entries: all(db, 'SELECT * FROM balance_entries ORDER BY id'),
  };
}

// ---------------- meta (settings + sync bookkeeping) ----------------

export function getMeta(db: Database, key: string): string | null {
  return one<{ value: string | null }>(db, 'SELECT value FROM meta WHERE key = ?', [key])?.value ?? null;
}

export function setMeta(db: Database, key: string, value: string | null) {
  if (value === null) run(db, 'DELETE FROM meta WHERE key = ?', [key]);
  else run(db, 'INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', [key, value]);
}

export const getMetaNum = (db: Database, key: string) => Number(getMeta(db, key) ?? 0);
