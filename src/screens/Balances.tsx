import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { Amount, useFlash } from '../components';
import { fmtDate, fmtTime, fromLocalInput, toLocalInput } from '../dates';
import { formatCents, parseAmount, signedDelta, type Parsed } from '../money';
import { guardLink, setDirty } from '../nav';
import { kindSign, listAccounts, saveBalances, type AccountRow, type Kind } from '../repo';
import { getDb, mutate, useStore } from '../store';

interface TypeGroup {
  key: string;
  name: string;
  kind: Kind | null;
  rows: AccountRow[];
}

interface TotalSection {
  key: string;
  name: string | null; // null = accounts whose type has no "total to"
  types: TypeGroup[];
  rows: AccountRow[];
}

// Rows arrive sorted by total group, then type, so grouping is a single pass.
function groupRows(rows: AccountRow[]): TotalSection[] {
  const sections: TotalSection[] = [];
  for (const r of rows) {
    const sKey = r.total_group_id === null ? 'none' : String(r.total_group_id);
    let sec = sections[sections.length - 1];
    if (!sec || sec.key !== sKey) {
      sec = { key: sKey, name: r.total_group_name, types: [], rows: [] };
      sections.push(sec);
    }
    sec.rows.push(r);
    const tKey = r.type_id === null ? 'none' : String(r.type_id);
    let tg = sec.types[sec.types.length - 1];
    if (!tg || tg.key !== tKey) {
      tg = { key: tKey, name: r.type_name ?? '(No type)', kind: r.kind, rows: [] };
      sec.types.push(tg);
    }
    tg.rows.push(r);
  }
  return sections;
}

/** Assets added, liabilities subtracted. Accounts with no balance yet count as 0. */
function sectionTotal(rows: AccountRow[], amountOf: (r: AccountRow) => number | null) {
  return rows.reduce((sum, r) => sum + kindSign(r.kind) * (amountOf(r) ?? 0), 0);
}

/** "→ 1,900.00 after save (+150.00)" — shown only when the value would change. */
function AfterSave({ saved, pending }: { saved: number; pending: number }) {
  if (pending === saved) return null;
  return <>→ {formatCents(pending)} after save ({signedDelta(pending - saved)})</>;
}

export function Balances() {
  const { version } = useStore();
  const rows = useMemo(() => listAccounts(getDb(), { archived: false }), [version]);
  const sections = useMemo(() => groupRows(rows), [rows]);
  const hasTotals = sections.some((s) => s.name !== null);
  // Accounts in any total (those not in a total are left out of the grand total too).
  const totaledRows = useMemo(() => sections.filter((s) => s.name !== null).flatMap((s) => s.rows), [sections]);

  const [inputs, setInputs] = useState<Record<number, string>>({});
  // Entry date follows the clock until you change it; "Now" puts it back.
  const [dateTouched, setDateTouched] = useState(false);
  const [dateValue, setDateValue] = useState(() => toLocalInput());
  const [saving, setSaving] = useState(false);
  const [flash, showFlash] = useFlash();
  const tableRef = useRef<HTMLTableElement>(null);

  useEffect(() => {
    if (dateTouched) return;
    setDateValue(toLocalInput());
    const t = setInterval(() => setDateValue(toLocalInput()), 10_000);
    return () => clearInterval(t);
  }, [dateTouched]);

  const parsed = new Map<number, Parsed>(rows.map((r) => [r.id, parseAmount(inputs[r.id] ?? '')]));
  const changed = rows.filter((r) => parsed.get(r.id)!.kind === 'ok');
  const invalidCount = rows.filter((r) => parsed.get(r.id)!.kind === 'invalid').length;
  const enteredAtIso = dateTouched ? fromLocalInput(dateValue) : null;
  const dateInvalid = dateTouched && !enteredAtIso;
  const hasEdits = changed.length > 0 || invalidCount > 0;
  const canSave = changed.length > 0 && invalidCount === 0 && !dateInvalid && !saving;

  useEffect(() => setDirty(hasEdits), [hasEdits]);
  useEffect(() => () => setDirty(false), []);

  const pendingOf = (r: AccountRow) => {
    const p = parsed.get(r.id)!;
    return p.kind === 'ok' ? p.cents : r.last_cents;
  };
  const grandSaved = sectionTotal(totaledRows, (r) => r.last_cents);
  const grandPending = sectionTotal(totaledRows, pendingOf);

  async function save() {
    if (!canSave) return;
    setSaving(true);
    try {
      const items = changed.map((r) => ({
        accountId: r.id,
        cents: (parsed.get(r.id) as { cents: number }).cents,
      }));
      const when = enteredAtIso ?? new Date().toISOString();
      await mutate((db) => saveBalances(db, items, when));
      reset();
      showFlash(`Saved ${items.length} balance${items.length === 1 ? '' : 's'}`);
    } finally {
      setSaving(false);
    }
  }

  function reset() {
    setInputs({});
    setDateTouched(false);
  }

  // Ctrl/Cmd+S saves
  const saveRef = useRef(save);
  saveRef.current = save;
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        saveRef.current();
      }
    };
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  }, []);

  function focusNext(current: HTMLInputElement, dir: 1 | -1) {
    const inputs = Array.from(tableRef.current?.querySelectorAll<HTMLInputElement>('input.balance-input') ?? []);
    const next = inputs[inputs.indexOf(current) + dir];
    if (next) {
      next.focus();
      next.select();
    }
  }

  if (rows.length === 0) {
    return (
      <section class="empty">
        <h2>No accounts yet</h2>
        <p>
          Add accounts on the <a href="#/accounts" onClick={guardLink}>Accounts</a> screen. Optionally create{' '}
          <a href="#/types" onClick={guardLink}>Types</a> first to group them.
        </p>
      </section>
    );
  }

  return (
    <section class="balances">
      <table class="grid" ref={tableRef}>
        <thead>
          <tr>
            <th class="col-name">Account</th>
            <th class="col-num">Last saved balance</th>
            <th class="col-date">Entered</th>
            <th class="col-new">New balance</th>
          </tr>
        </thead>
        {sections.map((sec) => {
          const changedHere = sec.rows.some((r) => parsed.get(r.id)!.kind === 'ok');
          const saved = sectionTotal(sec.rows, (r) => r.last_cents);
          const pending = sectionTotal(sec.rows, pendingOf);
          return (
            <tbody key={sec.key} class="section">
              {hasTotals && (
                <tr class="total-row">
                  <th>{sec.name ?? 'Not in a total'}</th>
                  <td class="col-num">{sec.name !== null && <Amount cents={saved} />}</td>
                  <td colSpan={2} class="muted small">
                    {sec.name !== null && changedHere && <AfterSave saved={saved} pending={pending} />}
                  </td>
                </tr>
              )}
              {sec.types.flatMap((g) => [
                (() => {
                  // Subtotal of amounts as entered: for a liability type this is what you owe (positive).
                  const sub = g.rows.reduce((n, r) => n + (r.last_cents ?? 0), 0);
                  const subPending = g.rows.reduce((n, r) => n + (pendingOf(r) ?? 0), 0);
                  return (
                    <tr class="group-row" key={`t${g.key}`}>
                      <th>
                        {g.name}
                        {g.kind === 'liability' && <span class="kind-tag">liability</span>}
                      </th>
                      <td class="col-num subtotal"><Amount cents={sub} /></td>
                      <td colSpan={2} class="muted small">
                        <AfterSave saved={sub} pending={subPending} />
                      </td>
                    </tr>
                  );
                })(),
                ...g.rows.map((r) => {
                  const p = parsed.get(r.id)!;
                  const cls = p.kind === 'ok' ? 'changed' : p.kind === 'invalid' ? 'invalid' : '';
                  return (
                    <tr key={r.id} class={cls}>
                      <td class="col-name">
                        <a href={`#/account/${r.id}`} onClick={guardLink} title="View history">{r.name}</a>
                      </td>
                      <td class="col-num"><Amount cents={r.last_cents} /></td>
                      <td class="col-date">
                        {r.last_at ? (
                          <>
                            {fmtDate(r.last_at)} <span class="muted small">{fmtTime(r.last_at)}</span>
                          </>
                        ) : (
                          <span class="muted">—</span>
                        )}
                      </td>
                      <td class="col-new">
                        <input
                          class="balance-input"
                          type="text"
                          inputMode="decimal"
                          autocomplete="off"
                          spellcheck={false}
                          aria-label={`New balance for ${r.name}`}
                          aria-invalid={p.kind === 'invalid'}
                          value={inputs[r.id] ?? ''}
                          onInput={(e) => {
                            const v = e.currentTarget.value;
                            setInputs((prev) => ({ ...prev, [r.id]: v }));
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              focusNext(e.currentTarget, e.shiftKey ? -1 : 1);
                            }
                          }}
                        />
                      </td>
                    </tr>
                  );
                }),
              ])}
            </tbody>
          );
        })}
        {hasTotals && (
          <tfoot>
            <tr class="grand-row">
              <th>All totals</th>
              <td class="col-num"><Amount cents={grandSaved} /></td>
              <td colSpan={2} class="muted small">
                <AfterSave saved={grandSaved} pending={grandPending} />
              </td>
            </tr>
          </tfoot>
        )}
      </table>

      <div class="actionbar">
        <label class="entry-date">
          <span>Entry date</span>
          <input
            type="datetime-local"
            value={dateValue}
            aria-invalid={dateInvalid}
            onInput={(e) => {
              setDateTouched(true);
              setDateValue(e.currentTarget.value);
            }}
          />
          {dateTouched ? (
            <button type="button" class="link" onClick={() => setDateTouched(false)}>Use now</button>
          ) : (
            <span class="muted small">now</span>
          )}
        </label>

        <div class="status">
          {flash && <span class="flash">{flash}</span>}
          {!flash && invalidCount > 0 && <span class="error-text">{invalidCount} invalid amount{invalidCount === 1 ? '' : 's'}</span>}
          {!flash && invalidCount === 0 && changed.length > 0 && <span>{changed.length} changed</span>}
        </div>

        <div class="buttons">
          <button type="button" onClick={reset} disabled={!hasEdits && !dateTouched}>Reset</button>
          <button type="button" class="primary" onClick={save} disabled={!canSave}>
            {saving ? 'Saving…' : 'Save'}
          </button>
        </div>
      </div>
    </section>
  );
}
