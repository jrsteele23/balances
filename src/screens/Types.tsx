import { useMemo, useState } from 'preact/hooks';
import { InlineText } from '../components';
import {
  addTotalGroup, addType, deleteTotalGroup, deleteType, listTotalGroups, listTypes, moveTotalGroup, moveType,
  renameTotalGroup, renameType, setTypeKind, setTypeTotalGroup, type Kind, type TotalGroup,
} from '../repo';
import { getDb, mutate, useStore } from '../store';

function KindSelect(props: { value: Kind; onChange: (k: Kind) => void; label: string }) {
  return (
    <select aria-label={props.label} value={props.value} onChange={(e) => props.onChange(e.currentTarget.value as Kind)}>
      <option value="asset">Asset</option>
      <option value="liability">Liability</option>
    </select>
  );
}

function GroupSelect(props: { groups: TotalGroup[]; value: number | null; onChange: (v: number | null) => void; label: string }) {
  return (
    <select
      aria-label={props.label}
      value={props.value === null ? '' : String(props.value)}
      onChange={(e) => {
        const v = e.currentTarget.value;
        props.onChange(v === '' ? null : Number(v));
      }}
    >
      <option value="">(None)</option>
      {props.groups.map((g) => (
        <option key={g.id} value={String(g.id)}>{g.name}</option>
      ))}
    </select>
  );
}

export function Types() {
  const { version } = useStore();
  const types = useMemo(() => listTypes(getDb()), [version]);
  const groups = useMemo(() => listTotalGroups(getDb()), [version]);

  const [name, setName] = useState('');
  const [kind, setKind] = useState<Kind>('asset');
  const [groupId, setGroupId] = useState<number | null>(null);
  const [groupName, setGroupName] = useState('');

  async function add(e: Event) {
    e.preventDefault();
    const n = name.trim();
    if (!n) return;
    await mutate((db) => addType(db, n, kind, groupId));
    setName('');
  }

  async function addGroup(e: Event) {
    e.preventDefault();
    const n = groupName.trim();
    if (!n) return;
    await mutate((db) => addTotalGroup(db, n));
    setGroupName('');
  }

  return (
    <section>
      <h2>Types</h2>
      <p class="muted">
        Types group accounts on the Balances screen, in the order listed here. <strong>Liability</strong> balances are
        entered as positive numbers and subtracted from their total.
      </p>
      <form class="add-form" onSubmit={add}>
        <input type="text" placeholder="Type name" value={name} onInput={(e) => setName(e.currentTarget.value)} aria-label="New type name" />
        <KindSelect label="New type kind" value={kind} onChange={setKind} />
        <label class="inline-label">
          Total to <GroupSelect label="New type total to" groups={groups} value={groupId} onChange={setGroupId} />
        </label>
        <button type="submit" class="primary" disabled={!name.trim()}>Add type</button>
      </form>

      {types.length === 0 ? (
        <p class="muted">No types yet.</p>
      ) : (
        <table class="grid">
          <thead>
            <tr>
              <th>Name</th>
              <th>Kind</th>
              <th>Total to</th>
              <th class="col-num">Accounts</th>
              <th class="col-actions">Order</th>
              <th class="col-actions"></th>
            </tr>
          </thead>
          <tbody>
            {types.map((t, i) => (
              <tr key={t.id}>
                <td><InlineText label="Type name" value={t.name} onSave={(v) => mutate((db) => renameType(db, t.id, v))} /></td>
                <td><KindSelect label="Type kind" value={t.kind} onChange={(k) => mutate((db) => setTypeKind(db, t.id, k))} /></td>
                <td><GroupSelect label="Type total to" groups={groups} value={t.total_group_id} onChange={(g) => mutate((db) => setTypeTotalGroup(db, t.id, g))} /></td>
                <td class="col-num">{t.account_count}</td>
                <td class="col-actions">
                  <button type="button" class="icon" title="Move up" disabled={i === 0} onClick={() => mutate((db) => moveType(db, t.id, -1))}>↑</button>
                  <button type="button" class="icon" title="Move down" disabled={i === types.length - 1} onClick={() => mutate((db) => moveType(db, t.id, 1))}>↓</button>
                </td>
                <td class="col-actions">
                  <button
                    type="button"
                    class="link danger"
                    disabled={t.account_count > 0}
                    title={t.account_count > 0 ? 'Move or delete its accounts first' : 'Delete type'}
                    onClick={() => confirm(`Delete type "${t.name}"?`) && mutate((db) => deleteType(db, t.id))}
                  >
                    Delete
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      <h2 class="section-gap">Totals</h2>
      <p class="muted">
        The Balances screen is grouped first by these, in this order, and each shows a total: assets added, liabilities
        subtracted. Pick one for each type under “Total to” above.
      </p>
      <form class="add-form" onSubmit={addGroup}>
        <input type="text" placeholder="Total name" value={groupName} onInput={(e) => setGroupName(e.currentTarget.value)} aria-label="New total name" />
        <button type="submit" class="primary" disabled={!groupName.trim()}>Add total</button>
      </form>
      {groups.length === 0 ? (
        <p class="muted">No totals yet.</p>
      ) : (
        <table class="grid">
          <thead>
            <tr>
              <th>Name</th>
              <th class="col-num">Types</th>
              <th class="col-actions">Order</th>
              <th class="col-actions"></th>
            </tr>
          </thead>
          <tbody>
            {groups.map((g, i) => (
              <tr key={g.id}>
                <td><InlineText label="Total name" value={g.name} onSave={(v) => mutate((db) => renameTotalGroup(db, g.id, v))} /></td>
                <td class="col-num">{g.type_count}</td>
                <td class="col-actions">
                  <button type="button" class="icon" title="Move up" disabled={i === 0} onClick={() => mutate((db) => moveTotalGroup(db, g.id, -1))}>↑</button>
                  <button type="button" class="icon" title="Move down" disabled={i === groups.length - 1} onClick={() => mutate((db) => moveTotalGroup(db, g.id, 1))}>↓</button>
                </td>
                <td class="col-actions">
                  <button
                    type="button"
                    class="link danger"
                    disabled={g.type_count > 0}
                    title={g.type_count > 0 ? 'Unassign it from its types first' : 'Delete total'}
                    onClick={() => confirm(`Delete total "${g.name}"?`) && mutate((db) => deleteTotalGroup(db, g.id))}
                  >
                    Delete
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
