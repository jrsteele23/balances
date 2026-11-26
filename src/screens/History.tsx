import { useMemo, useState } from 'preact/hooks';
import { Amount, useFlash } from '../components';
import { fmtDate, fmtTime, fromLocalInput, isoToLocalInput, toLocalInput } from '../dates';
import { centsToInput, parseAmount, signedDelta } from '../money';
import { addEntry, deleteEntry, getAccount, listEntries, updateEntry, type Entry } from '../repo';
import { getDb, mutate, useStore } from '../store';

interface Draft {
  amount: string;
  date: string;
  note: string;
}

function validate(d: Draft): { cents: number; iso: string; note: string | null } | string {
  const p = parseAmount(d.amount);
  if (p.kind !== 'ok') return 'Enter a valid amount.';
  const iso = fromLocalInput(d.date);
  if (!iso) return 'Enter a valid date.';
  return { cents: p.cents, iso, note: d.note.trim() || null };
}

function EntryFields(props: { draft: Draft; set: (d: Draft) => void; onEnter: () => void }) {
  const { draft, set } = props;
  const key = (e: KeyboardEvent) => e.key === 'Enter' && props.onEnter();
  return (
    <>
      <td>
        <input type="datetime-local" value={draft.date} onInput={(e) => set({ ...draft, date: e.currentTarget.value })} onKeyDown={key} />
      </td>
      <td class="col-num">
        <input
          class="balance-input"
          type="text"
          inputMode="decimal"
          autocomplete="off"
          placeholder="Amount"
          aria-invalid={parseAmount(draft.amount).kind === 'invalid'}
          value={draft.amount}
          onInput={(e) => set({ ...draft, amount: e.currentTarget.value })}
          onKeyDown={key}
        />
      </td>
      <td></td>
      <td>
        <input type="text" placeholder="Note (optional)" value={draft.note} onInput={(e) => set({ ...draft, note: e.currentTarget.value })} onKeyDown={key} />
      </td>
    </>
  );
}

export function History({ id }: { id: number }) {
  const { version } = useStore();
  const account = useMemo(() => getAccount(getDb(), id), [id, version]);
  const entries = useMemo(() => listEntries(getDb(), id), [id, version]);

  const blankDraft = (): Draft => ({ amount: '', date: toLocalInput(), note: '' });
  const [newDraft, setNewDraft] = useState<Draft>(blankDraft);
  const [editId, setEditId] = useState<number | null>(null);
  const [editDraft, setEditDraft] = useState<Draft>(blankDraft);
  const [error, setError] = useState<string | null>(null);
  const [flash, showFlash] = useFlash();

  if (!account) {
    return (
      <section class="empty">
        <h2>Account not found</h2>
        <p><a href="#/">Back to balances</a></p>
      </section>
    );
  }

  async function add() {
    const v = validate(newDraft);
    if (typeof v === 'string') return setError(v);
    setError(null);
    await mutate((db) => addEntry(db, id, v.cents, v.iso, v.note));
    setNewDraft(blankDraft());
    showFlash('Entry added');
  }

  function startEdit(e: Entry) {
    setEditId(e.id);
    setEditDraft({ amount: centsToInput(e.amount_cents), date: isoToLocalInput(e.entered_at), note: e.note ?? '' });
    setError(null);
  }

  async function saveEdit() {
    if (editId === null) return;
    const v = validate(editDraft);
    if (typeof v === 'string') return setError(v);
    setError(null);
    await mutate((db) => updateEntry(db, editId, v.cents, v.iso, v.note));
    setEditId(null);
    showFlash('Entry updated');
  }

  async function remove(e: Entry) {
    if (!confirm(`Delete the ${fmtDate(e.entered_at)} entry of ${centsToInput(e.amount_cents)}? This cannot be undone.`)) return;
    await mutate((db) => deleteEntry(db, e.id));
    showFlash('Entry deleted');
  }

  return (
    <section class="history">
      <p class="crumb"><a href="#/">← Balances</a></p>
      <h2>
        {account.name} <span class="muted">· {account.type_name ?? '(No type)'}{account.kind === 'liability' ? ' (liability)' : ''}{account.archived ? ' · archived' : ''}</span>
      </h2>
      <p class="muted">
        {entries.length} entr{entries.length === 1 ? 'y' : 'ies'}. Entries are ordered by entry date; the newest one is what the Balances screen shows.
      </p>

      <table class="grid history-grid">
        <thead>
          <tr>
            <th>Entry date</th>
            <th class="col-num">Balance</th>
            <th class="col-num">Change</th>
            <th>Note</th>
            <th class="col-actions"></th>
          </tr>
        </thead>
        <tbody>
          <tr class="add-row">
            <EntryFields draft={newDraft} set={setNewDraft} onEnter={add} />
            <td class="col-actions">
              <button type="button" class="primary" onClick={add}>Add entry</button>
            </td>
          </tr>
          {entries.map((e, i) => {
            const prev = entries[i + 1];
            if (editId === e.id) {
              return (
                <tr key={e.id} class="editing">
                  <EntryFields draft={editDraft} set={setEditDraft} onEnter={saveEdit} />
                  <td class="col-actions">
                    <button type="button" class="primary" onClick={saveEdit}>Save</button>
                    <button type="button" onClick={() => { setEditId(null); setError(null); }}>Cancel</button>
                  </td>
                </tr>
              );
            }
            return (
              <tr key={e.id}>
                <td>
                  {fmtDate(e.entered_at)} <span class="muted small">{fmtTime(e.entered_at)}</span>
                </td>
                <td class="col-num"><Amount cents={e.amount_cents} /></td>
                <td class="col-num muted">{prev ? signedDelta(e.amount_cents - prev.amount_cents) : '—'}</td>
                <td>{e.note}</td>
                <td class="col-actions">
                  <button type="button" class="link" onClick={() => startEdit(e)}>Edit</button>
                  <button type="button" class="link danger" onClick={() => remove(e)}>Delete</button>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {error && <p class="error-text">{error}</p>}
      {flash && <p class="flash">{flash}</p>}
    </section>
  );
}
