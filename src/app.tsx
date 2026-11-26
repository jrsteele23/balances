import { createNewFile, openExistingFile, persist, reopenStoredFile, useStore, type State } from './store';
import { guardLink, useRoute, type Route } from './nav';
import { Balances } from './screens/Balances';
import { History } from './screens/History';
import { Accounts } from './screens/Accounts';
import { Types } from './screens/Types';
import { Settings } from './screens/Settings';
import { isSignedIn, readSettings, syncNow, syncStatus } from './sheets';
import { fmtTime } from './dates';

const ignore = () => {};

function Startup({ s }: { s: State }) {
  if (s.status === 'loading') return <div class="startup"><p class="muted">Loading…</p></div>;
  if (s.status === 'unsupported') {
    return (
      <div class="startup">
        <h1>Balances</h1>
        <p>This app saves to a file on your computer, which needs Chrome or Edge (desktop).</p>
      </div>
    );
  }
  return (
    <div class="startup">
      <h1>Balances</h1>
      {s.status === 'needs-permission' && (
        <>
          <p>Chrome needs your OK to keep using <strong>{s.fileName}</strong>.</p>
          <button type="button" class="primary big" onClick={() => reopenStoredFile().catch(ignore)}>Open {s.fileName}</button>
          <p class="muted small">Tip: choose “Allow on every visit” when Chrome asks, and you won’t see this again.</p>
          <hr />
        </>
      )}
      {s.status === 'needs-file' && <p>Choose where your data lives. Everything is stored in a single SQLite file on your computer.</p>}
      <div class="button-row">
        <button type="button" class={s.status === 'needs-file' ? 'primary big' : ''} onClick={() => createNewFile().catch(ignore)}>
          Create new data file…
        </button>
        <button type="button" onClick={() => openExistingFile().catch(ignore)}>Open existing file…</button>
      </div>
      {s.startupError && <p class="error-text">{s.startupError}</p>}
    </div>
  );
}

const NAV: { route: Route['name']; href: string; label: string }[] = [
  { route: 'balances', href: '#/', label: 'Balances' },
  { route: 'accounts', href: '#/accounts', label: 'Accounts' },
  { route: 'types', href: '#/types', label: 'Types' },
  { route: 'settings', href: '#/settings', label: 'Settings' },
];

function Screen({ route }: { route: Route }) {
  switch (route.name) {
    case 'accounts': return <Accounts />;
    case 'types': return <Types />;
    case 'settings': return <Settings />;
    case 'history': return <History id={route.id} key={route.id} />;
    default: return <Balances />;
  }
}

function SyncIndicator() {
  const sync = readSettings();
  if (!sync.sheetId || !sync.clientId) return null;
  const go = () => syncNow(true).catch(() => {});
  if (syncStatus.busy) return <span class="sync-pill">Syncing…</span>;
  if (syncStatus.error) {
    return <a class="sync-pill warn" href="#/settings" title={syncStatus.error}>Sync problem</a>;
  }
  if (!isSignedIn()) {
    return (
      <button type="button" class="sync-pill warn" title="Sign in to Google and sync with the sheet" onClick={go}>
        {sync.pending ? 'Sync (unsynced changes)' : 'Sign in to sync'}
      </button>
    );
  }
  if (sync.pending) {
    return <button type="button" class="sync-pill warn" title="Sync with the Google Sheet" onClick={go}>Sync now</button>;
  }
  return (
    <button type="button" class="sync-pill ok" title="Synced. Click to check for changes from other devices." onClick={go}>
      Synced{sync.lastSyncAt ? ` ${fmtTime(sync.lastSyncAt)}` : ''} ✓
    </button>
  );
}

export function App() {
  const s = useStore();
  const route = useRoute();
  if (s.status !== 'ready') return <Startup s={s} />;

  const active = route.name === 'history' ? 'balances' : route.name;
  return (
    <div class="app">
      <header class="topbar">
        <span class="brand">Balances</span>
        <nav>
          {NAV.map((n) => (
            <a key={n.route} href={n.href} onClick={guardLink} class={active === n.route ? 'active' : ''}>{n.label}</a>
          ))}
        </nav>
        <SyncIndicator />
        <span class="file-status muted small" title="Data file">
          {s.saving ? 'Writing…' : s.fileName}
        </span>
      </header>
      {s.saveError && (
        <div class="banner">
          <strong>Not written to file:</strong> {s.saveError}{' '}
          <button type="button" onClick={() => persist()}>Retry</button>
        </div>
      )}
      <main>
        <Screen route={route} />
      </main>
    </div>
  );
}
