import { useEffect, useRef, useState } from 'preact/hooks';
import { fmtDate, fmtTime } from '../dates';
import {
  createSpreadsheet, isSignedIn, loadSettingsFile, preloadGoogle, readSettings, replaceFromSheet, saveSetting,
  settingsFileContents, sheetIdFromInput, sheetUrl, syncNow, syncStatus,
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
  const [localError, setLocalError] = useState<string | null>(null);
  const [flash, setFlash] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  useEffect(() => setClientId(s.clientId ?? ''), [s.clientId]);
  useEffect(() => {
    if (s.clientId) preloadGoogle().catch(ignore);
  }, [s.clientId]);

  async function connect(e: Event) {
    e.preventDefault();
    const id = sheetIdFromInput(link);
    if (!id) return setLocalError("That doesn't look like a Google Sheets link.");
    setLocalError(null);
    await saveSetting('sheet_id', id);
    setLink('');
  }

  async function replace() {
    if (!confirm(
      "Replace ALL data on this device with the Google Sheet's contents?\n\n" +
      "Use this to set up a new device, or if this device's data is wrong. " +
      'A backup copy of the current data will be downloaded first.',
    )) return;
    download(`balances-before-replace-${stamp()}.sqlite`, exportBytes() as unknown as BlobPart, 'application/x-sqlite3');
    const r = await replaceFromSheet();
    setFlash(`Loaded ${r.accounts} accounts and ${r.entries} entries from the sheet.`);
  }

  async function sync() {
    const changed = await syncNow(true);
    setFlash(changed ? `Synced. ${changed} change${changed === 1 ? '' : 's'} came in from the sheet.` : 'Synced.');
  }

  async function onSettingsFile(e: Event) {
    const input = e.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    try {
      await loadSettingsFile(await file.text());
      setLocalError(null);
      setFlash('Settings loaded.');
    } catch (err) {
      setLocalError((err as Error).message);
    }
  }

  return (
    <>
      <h2 class="section-gap">Google Sheet sync</h2>
      <p class="muted">
        Each device keeps its own local file. Syncing merges this device's changes with the Google Sheet, which keeps all
        your devices in step. Setup steps are in the README.
      </p>

      <div class="button-row">
        <button type="button" onClick={() => fileInput.current?.click()}>Load settings from file…</button>
        <button
          type="button"
          disabled={!s.clientId && !s.sheetId}
          onClick={() => download('balances-settings.json', settingsFileContents(), 'application/json')}
        >
          Save settings to file
        </button>
        <input ref={fileInput} type="file" accept=".json,application/json" hidden onChange={onSettingsFile} />
      </div>
      <p class="muted small">The settings file holds the Client ID and spreadsheet link (no balances), for setting up another device.</p>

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
          <span class="muted">or connect the one you already use on another device:</span>
          <form class="add-form" onSubmit={connect}>
            <input type="text" class="wide" placeholder="Paste spreadsheet link" aria-label="Spreadsheet link" value={link} onInput={(e) => setLink(e.currentTarget.value)} />
            <button type="submit" disabled={!link.trim()}>Connect</button>
          </form>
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
            Last synced: {when(s.lastSyncAt)} · {s.pending ? <strong class="pending-text">this device has unsynced changes</strong> : 'no unsynced changes'}
            {!isSignedIn() && ' · not signed in to Google yet'}
          </p>
          <div class="button-row">
            <button type="button" class="primary" disabled={syncStatus.busy} onClick={() => sync().catch(ignore)}>
              {syncStatus.busy ? 'Syncing…' : 'Sync now'}
            </button>
            <button type="button" disabled={syncStatus.busy} onClick={() => replace().catch(ignore)}>
              Replace this device's data with the sheet…
            </button>
          </div>
          <label class="check">
            <input type="checkbox" checked={s.autoSync} onChange={(e) => saveSetting('auto_sync', e.currentTarget.checked ? '1' : null)} />
            Sync automatically: after each change, when you return to the app, and every minute while it's open
          </label>
          <p class="muted small">
            Automatic sync starts once you've signed in to Google (click “Sync now” or the button in the top bar). Google
            sign-ins last about an hour; after that, click it again.
          </p>
        </div>
      )}

      {(syncStatus.error || localError) && <p class="error-text pre">{localError ?? syncStatus.error}</p>}
      {flash && !syncStatus.error && !localError && <p class="flash">{flash}</p>}
    </>
  );
}
