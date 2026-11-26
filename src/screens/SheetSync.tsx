import { useEffect, useState } from 'preact/hooks';
import { fmtDate, fmtTime } from '../dates';
import {
  createSpreadsheet, preloadGoogle, pull, push, readSettings, saveSetting, sheetIdFromInput, sheetUrl, syncStatus,
} from '../sheets';
import { exportBytes, useStore } from '../store';
import { download, stamp } from './download';

const when = (iso: string | null) => (iso ? `${fmtDate(iso)} ${fmtTime(iso)}` : 'never');
const ignore = () => {};

export function SheetSync() {
  useStore(); // re-render on any change
  const s = readSettings();
  const [clientId, setClientId] = useState(s.clientId ?? '');
  const [link, setLink] = useState('');
  const [linkError, setLinkError] = useState<string | null>(null);
  const [flash, setFlash] = useState<string | null>(null);

  useEffect(() => {
    if (s.clientId) preloadGoogle().catch(ignore);
  }, [s.clientId]);

  async function connect(e: Event) {
    e.preventDefault();
    const id = sheetIdFromInput(link);
    if (!id) return setLinkError("That doesn't look like a Google Sheets link.");
    setLinkError(null);
    await saveSetting('sheet_id', id);
    setLink('');
  }

  async function load() {
    if (!confirm(
      'Replace ALL data in this app with the contents of the Google Sheet?\n\n' +
      'A backup copy of your current data will be downloaded first.',
    )) return;
    download(`balances-before-load-${stamp()}.sqlite`, exportBytes() as unknown as BlobPart, 'application/x-sqlite3');
    const r = await pull();
    setFlash(`Loaded ${r.accounts} accounts and ${r.entries} entries from the sheet.`);
  }

  return (
    <>
      <h2 class="section-gap">Google Sheet sync</h2>
      <p class="muted">
        Your data stays in the local file. Syncing copies it to a Google Sheet, and “Load from sheet” brings sheet edits
        back. Setup steps are in the README.
      </p>

      <form
        class="add-form"
        onSubmit={(e) => {
          e.preventDefault();
          saveSetting('google_client_id', clientId.trim() || null);
        }}
      >
        <input
          type="text"
          class="wide"
          placeholder="Google OAuth Client ID (…apps.googleusercontent.com)"
          aria-label="Google OAuth Client ID"
          value={clientId}
          onInput={(e) => setClientId(e.currentTarget.value)}
        />
        <button type="submit" disabled={clientId.trim() === (s.clientId ?? '')}>Save Client ID</button>
      </form>

      {s.clientId && !s.sheetId && (
        <div class="sync-box">
          <button type="button" class="primary" disabled={syncStatus.busy} onClick={() => createSpreadsheet().catch(ignore)}>
            Create a new spreadsheet
          </button>
          <span class="muted">or connect one this app created earlier (e.g. on another computer):</span>
          <form class="add-form" onSubmit={connect}>
            <input type="text" class="wide" placeholder="Paste spreadsheet link" aria-label="Spreadsheet link" value={link} onInput={(e) => setLink(e.currentTarget.value)} />
            <button type="submit" disabled={!link.trim()}>Connect</button>
          </form>
          {linkError && <p class="error-text">{linkError}</p>}
        </div>
      )}

      {s.clientId && s.sheetId && (
        <div class="sync-box">
          <p>
            Connected to <a href={sheetUrl(s.sheetId)} target="_blank" rel="noopener">your spreadsheet ↗</a>{' '}
            <button type="button" class="link" onClick={() => confirm('Disconnect this spreadsheet? The sheet itself is not deleted.') && saveSetting('sheet_id', null)}>
              Disconnect
            </button>
          </p>
          <p class="muted small">
            Last synced to sheet: {when(s.lastPushAt)} · Last loaded from sheet: {when(s.lastPullAt)} ·{' '}
            {s.pending ? <strong class="pending-text">changes not yet synced</strong> : 'up to date'}
          </p>
          <div class="button-row">
            <button type="button" class="primary" disabled={syncStatus.busy} onClick={() => push(true).then(() => setFlash('Synced to sheet.')).catch(ignore)}>
              {syncStatus.busy ? 'Working…' : 'Sync to sheet now'}
            </button>
            <button type="button" disabled={syncStatus.busy} onClick={() => load().catch(ignore)}>Load from sheet…</button>
          </div>
          <label class="check">
            <input type="checkbox" checked={s.autoSync} onChange={(e) => saveSetting('auto_sync', e.currentTarget.checked ? '1' : null)} />
            Sync automatically after each change (once you've signed in to Google this session)
          </label>
        </div>
      )}

      {syncStatus.error && <p class="error-text pre">{syncStatus.error}</p>}
      {flash && !syncStatus.error && <p class="flash">{flash}</p>}
    </>
  );
}
