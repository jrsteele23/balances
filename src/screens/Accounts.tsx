import { useMemo, useState } from 'preact/hooks';
import { Amount, InlineText } from '../components';
import {
  addAccount, deleteAccount, listAccounts, listTypes, moveAccount, renameAccount, setAccountType, setArchived,
  type AccountRow, type AccountType,
} from '../repo';
import { getDb, mutate, useStore } from '../store';

function TypeSelect(props: { types: AccountType[]; value: number | null; onChange: (v: number | null) => void; label: string }) {
  return (
    <select
      aria-label={props.label}
      value={props.value === null ? '' : String(props.value)}
      onChange={(e) => {
        const v = e.currentTarget.value;
        props.onChange(v === '' ? null : Number(v));
      }}
    >
      <option value="">(No type)</option>
      {props.types.map((t) => (
        <option key={t.id} value={String(t.id)}>{t.name}</option>
      ))}
    </select>
  );
}

export function Accounts() {
  const { version } = useStore();
  const db = getDb();
  const types = useMemo(() => listTypes(db), [version]);
  const active = useMemo(() => listAccounts(db, { archived: false }), [version]);
  const archived = useMemo(() => listAccounts(db, { archived: true }), [version]);

  const [name, setName] = useState('');
  const [typeId, setTypeId] = useState<number | null>(null);

  async function add(e: Event) {
    e.preventDefault();
    const n = name.trim();
    if (!n) return;
    await mutate((db) => addAccount(db, n, typeId));
    setName('');
  }

  async function remove(a: AccountRow) {
    const msg =
      a.entry_count > 0
        ? `Permanently delete "${a.name}" and its ${a.entry_count} balance entr${a.entry_count === 1 ? 'y' : 'ies'}? This cannot be undone.\n\n(Archive keeps the history and just hides the account.)`
        : `Delete "${a.name}"?`;
    if (confirm(msg)) await mutate((db) => deleteAccount(db, a.id));
  }

  const isFirstOrLastInType = (rows: AccountRow[], i: number) => ({
    first: i === 0 || rows[i - 1].type_id !== rows[i].type_id,
    last: i === rows.length - 1 || rows[i + 1].type_id !== rows[i].type_id,
  });

  return (
    <section>
      <h2>Accounts</h2>
      <form class="add-form" onSubmit={add}>
        <input type="text" placeholder="Account name" value={name} onInput={(e) => setName(e.currentTarget.value)} aria-label="New account name" />
        <TypeSelect types={types} value={typeId} onChange={setTypeId} label="New account type" />
        <button type="submit" class="primary" disabled={!name.trim()}>Add account</button>
      </form>

      {active.length === 0 ? (
        <p class="muted">No active accounts.</p>
      ) : (
        <table class="grid">
          <thead>
            <tr>
              <th>Name</th>
              <th>Type</th>
              <th class="col-num">Last balance</th>
              <th class="col-actions">Order</th>
              <th class="col-actions"></th>
            </tr>
          </thead>
          <tbody>
            {active.map((a, i) => {
              const pos = isFirstOrLastInType(active, i);
              return (
                <tr key={a.id}>
                  <td><InlineText label="Account name" value={a.name} onSave={(v) => mutate((db) => renameAccount(db, a.id, v))} /></td>
                  <td><TypeSelect label="Account type" types={types} value={a.type_id} onChange={(v) => mutate((db) => setAccountType(db, a.id, v))} /></td>
                  <td class="col-num"><Amount cents={a.last_cents} /></td>
                  <td class="col-actions">
                    <button type="button" class="icon" title="Move up" disabled={pos.first} onClick={() => mutate((db) => moveAccount(db, a.id, -1))}>↑</button>
                    <button type="button" class="icon" title="Move down" disabled={pos.last} onClick={() => mutate((db) => moveAccount(db, a.id, 1))}>↓</button>
                  </td>
                  <td class="col-actions">
                    <a href={`#/account/${a.id}`}>History</a>
                    <button type="button" class="link" onClick={() => mutate((db) => setArchived(db, a.id, true))}>Archive</button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}

      {archived.length > 0 && (
        <>
          <h3>Archived</h3>
          <p class="muted small">Hidden from the Balances screen. History is kept.</p>
          <table class="grid">
            <tbody>
              {archived.map((a) => (
                <tr key={a.id}>
                  <td>{a.name}</td>
                  <td class="muted">{a.type_name ?? '(No type)'}</td>
                  <td class="col-num"><Amount cents={a.last_cents} /></td>
                  <td class="col-actions">
                    <a href={`#/account/${a.id}`}>History</a>
                    <button type="button" class="link" onClick={() => mutate((db) => setArchived(db, a.id, false))}>Unarchive</button>
                    <button type="button" class="link danger" onClick={() => remove(a)}>Delete…</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </section>
  );
}
