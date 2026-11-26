import { exportJson } from '../repo';
import { download, stamp } from './download';
import { SheetSync } from './SheetSync';
import { createNewFile, exportBytes, getDb, openExistingFile, useStore } from '../store';

export function Settings() {
  const s = useStore();
  return (
    <section>
      <h2>Data file</h2>
      <p>
        Currently using <strong>{s.fileName}</strong>. Every change is written to this file immediately.
      </p>
      <div class="button-row">
        <button type="button" onClick={() => openExistingFile().catch(() => {})}>Open a different file…</button>
        <button type="button" onClick={() => createNewFile().catch(() => {})}>Create a new file…</button>
      </div>
      {s.startupError && <p class="error-text">{s.startupError}</p>}

      <h2 class="section-gap">Backups</h2>
      <p class="muted">The .sqlite file itself is the full backup. You can also download copies here.</p>
      <div class="button-row">
        <button type="button" onClick={() => download(`balances-${stamp()}.sqlite`, exportBytes() as unknown as BlobPart, 'application/x-sqlite3')}>
          Download .sqlite copy
        </button>
        <button type="button" onClick={() => download(`balances-${stamp()}.json`, JSON.stringify(exportJson(getDb()), null, 2), 'application/json')}>
          Export JSON
        </button>
      </div>

      <SheetSync />
    </section>
  );
}
