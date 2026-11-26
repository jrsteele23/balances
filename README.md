# Balances

A small installable web app (PWA) for recording account balances over time.
All data lives in **one SQLite file on your own computer** (e.g. `finances.sqlite`).
Nothing is sent to a server.

## Using it

- **Balances**: every active account, grouped by type. Each row shows the last saved balance and when it was entered. Type a new balance in the right-hand column for any account that changed.
  - **Save** (or Ctrl+S) records a new entry for every account you filled in, even if the amount matches the last one.
  - **Reset** clears what you typed.
  - **Entry date** defaults to *now*. Change it to back-date or forward-date that save. Click "Use now" to go back to the current time.
  - Enter moves to the next box and Shift+Enter to the previous one. Amounts can be `1234.56`, `1,234.56`, `$1,234.56`, `-50` or `(50)`.
- **Click an account name** to see its full history. You can add, edit or delete individual entries there. The newest entry *by entry date* is the one shown on the Balances screen.
- **Accounts**: add, rename, change type, reorder, archive. Archived accounts keep their history. Deleting is only possible after archiving.
- **Types**: free-form groups. Add, rename, reorder, or delete (only when no accounts use it). Each type has:
  - **Kind**: *Asset* or *Liability*. Enter liability balances as positive numbers (what you owe). They are subtracted in totals.
  - **Total to**: which total the type rolls up into.
- **Totals** (on the Types screen): free-form names such as "Monthly" or "Retirement", in the order you choose. The Balances screen is grouped by total first, then by type. Each type's header row shows a subtotal of its accounts, as entered, so a liability type's subtotal is what you owe. Each total adds its assets and subtracts its liabilities, using the last saved balances. While you're typing, it also shows what the total will be after you save. Types with no "Total to" appear last, without a total. An **All totals** row at the bottom adds up every total. Accounts not in a total are left out of it.
- **Settings**: switch or create data files, and download a `.sqlite` copy or a JSON export.

Every change is written to the file immediately. If a write fails, a red banner appears with a Retry button.

Requires Chrome or Edge on desktop or ChromeOS. The app uses the File System Access API to save to your file.

## Google Sheet sync (optional)

The local `.sqlite` file stays the main copy. Sync copies everything to a Google Sheet in your account:

- **Sync to sheet** overwrites the sheet with your local data. Run it from Settings, or from the "Sync to sheet" button in the top bar when there are unsynced changes. You can also turn on **Sync automatically after each change**. Auto-sync only runs once you've signed in to Google during that session, so it never pops up a sign-in window by itself.
- **Load from sheet…** replaces all local data with the sheet's contents, so edits you make in the sheet come back into the app. It downloads a backup `.sqlite` of your current data first. If the sheet has problems (unknown account, bad amount or date), nothing is loaded and the app lists the rows to fix.

### Sheet layout

| Tab | Columns |
|---|---|
| **Current** | Read-only view, rewritten on every sync and ignored on load: each active account's latest balance, plus `counts_as` (negative for liabilities) for your own formulas |
| **Entries** | `entry_id, account_id, account, amount, entered_at, note, save_batch_id, saved_at` |
| **Accounts** | `account_id, name, type_id, type, sort_order, archived, created_at` |
| **Types** | `type_id, name, kind, total_id, total_to, sort_order` |
| **Totals** | `total_id, name, sort_order` |

Editing in the sheet:
- Add a row with the **id column left blank** and it gets a new id on load.
- References can be by id or by name. For example, an Entries row can leave `account_id` blank and just name the `account`, and an Accounts row can name its `type`.
- Amounts are plain numbers. Dates are real date cells.
- Deleting a row in the sheet deletes it locally on the next load.

### One-time Google setup (about 10 minutes)

The app signs in with your own free Google Cloud "Client ID". It asks only for access to spreadsheets **it creates** (`drive.file` scope), not the rest of your Drive.

1. Go to <https://console.cloud.google.com/> and create a project (e.g. "Balances").
2. **APIs & Services → Library** → search **Google Sheets API** → **Enable**.
3. **Google Auth Platform** (also labelled "OAuth consent screen") → **Get started**:
   - App name "Balances", your email as the support and contact email, Audience **External**.
   - Under **Audience → Test users**, add your own Google address.
4. **Clients → Create client** → type **Web application**.
   - **Authorized JavaScript origins**: add `http://localhost:4173`, plus your GitHub Pages address (e.g. `https://<you>.github.io`) if you use it. Origins only, with no path.
   - Create it and copy the **Client ID** (ends in `.apps.googleusercontent.com`).
5. In the app: **Settings → Google Sheet sync**, paste the Client ID, then **Save Client ID** → **Create a new spreadsheet**.

The first time you sign in, Google may say the app isn't verified. That's expected for a personal app: click **Continue**. You can leave the app in "Testing" mode for as long as you like.

**Another computer:** use the same Client ID, then paste the spreadsheet's link into **Connect** and use **Load from sheet…**. Because of the limited permission, the app can only open spreadsheets that it created.

## Hosting (no local build needed)

The repo includes a GitHub Actions workflow that builds the app and publishes it to GitHub Pages.

1. Push this project to a GitHub repo on the `main` branch.
2. In the repo, go to **Settings → Pages → Build and deployment → Source** and choose **GitHub Actions**.
3. Open the **Actions** tab and wait for "Deploy to GitHub Pages" to finish. The site URL looks like `https://<you>.github.io/<repo>/`.
4. Open that URL in Chrome, then use **Install** (the icon in the address bar, or ⋮ → Cast, save and share → Install page as app).
5. In the app, choose **Create new data file…** and save it somewhere like *My files*.

GitHub hosts only the app code. Your data file never leaves your machine. After the first visit the app works offline. A new version takes effect the next time you fully close and reopen the app, never in the middle of an edit.

> GitHub Pages on a **private** repo requires a paid GitHub plan. On the free plan the repo must be public. That's fine here: the code is public, but your data isn't in it. `.gitignore` excludes `*.sqlite` files so a data file can't be committed by accident.

## Developing (Codespaces)

Open the repo in a Codespace. The dev container installs dependencies automatically. Then:

```bash
npm run dev      # dev server on port 5173 (Codespaces forwards it)
npm run build    # type-check + production build into dist/
```

Note: in a Codespace the app runs in your browser, so "Create new data file" saves to your local machine. Use a separate test file there, not your real one.

## Layout

```
src/
  db.ts         SQLite (sql.js/WASM) setup, schema migrations, query helpers
  file.ts       File System Access API: pick/read/write the .sqlite file
  store.ts      app state, mutate() = change DB then write file
  repo.ts       all SQL queries
  sheets.ts     Google sign-in + sync to/from a Google Sheet
  money.ts      amount parsing/formatting (integer cents)
  dates.ts      date helpers (stored as UTC ISO strings)
  nav.ts        hash router + unsaved-changes guard
  screens/      Balances, History, Accounts, Types, Settings
```

### Data model

```
total_groups     id, name, sort_order
account_types    id, name, sort_order, kind ('asset'|'liability'), total_group_id
meta             key, value             -- settings + sync bookkeeping
accounts         id, name, type_id (nullable), sort_order, archived, created_at
save_batches     id, saved_at            -- one per click of Save (real clock time)
balance_entries  id, account_id, amount_cents, entered_at, save_batch_id, note
```

Amounts are stored as signed integer cents. To change the schema, append a step to `MIGRATIONS` in `src/db.ts`. Existing files upgrade automatically when opened.
