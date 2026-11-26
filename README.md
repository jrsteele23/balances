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

Each device keeps its own local `.sqlite` file. A Google Sheet acts as the shared hub between your devices (laptop, phone, …).

**Sync** fetches the sheet, merges it with this device's data, and writes the merged result back:
- Every record has an `updated_at` time, and the newest version wins.
- Deletions are remembered, so they reach the other devices too.
- Edits on different devices merge. If you change Chase on the laptop and Ally on the phone, both changes survive.
- A sync that finds nothing new doesn't touch the sheet.

With **Sync automatically** turned on, a device syncs after each change, when you switch back to the app, and every minute while the app is open. Automatic sync starts once you've signed in to Google in that session. Use **Sync now** or the button in the top bar to sign in. A Google sign-in lasts about an hour; after that the top-bar button asks you to click again.

**Replace this device's data with the sheet…** throws away this device's data and loads the sheet as-is. It downloads a backup first. Use it to set up a new device, or if a device's data is wrong.

### Setting up another device
1. On a device that's already set up: **Settings → Save settings to file**. This saves `balances-settings.json`, which holds the Client ID and spreadsheet link but no balances.
2. Copy that file to the other device by email, Drive, USB, etc.
3. On the other device: create or open a data file, then **Settings → Load settings from file…**, and click **Sync now**.

If the other device already had its own separately entered data, use **Replace this device's data with the sheet…** once instead of **Sync now**. Otherwise you'll end up with duplicates.

### Sheet layout

| Tab | Columns |
|---|---|
| **Current** | Read-only view, rewritten on sync and ignored when reading: latest balance per active account, plus `counts_as` (negative for liabilities) for your own formulas |
| **Entries** | `entry_id, account_id, account, amount, entered_at, note, save_batch_id, saved_at, updated_at` |
| **Accounts** | `account_id, name, type_id, type, sort_order, archived, created_at, updated_at` |
| **Types** | `type_id, name, kind, total_id, total_to, sort_order, updated_at` |
| **Totals** | `total_id, name, sort_order, updated_at` |
| **Deleted** | `table, id, deleted_at`: deletions, so they reach every device |
| **_sync** | Bookkeeping that stops two devices from overwriting each other. Don't edit it. |

Editing in the sheet:
- **Change a value:** just edit it. The app notices the row differs and takes the sheet's version.
- **Add a row:** leave the id and `updated_at` blank. You can refer to things by name instead of id, e.g. an Entries row with only `account` = "Chase", or an Accounts row with only `type`.
- **Delete:** do it in the app. A row that just disappears from the sheet is treated as "not uploaded yet" and gets written back.

Dates are real date cells in the spreadsheet's time zone (File → Settings in Google Sheets). Every device reads them back the same way, wherever it is.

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
5. In the app: **Settings → Google Sheet sync**, paste the Client ID, then **Save Client ID** → **Create a new spreadsheet**. Then turn on **Sync automatically** and use **Save settings to file** for your other devices.

If sign-in says the app "has not completed the Google verification process" and "can only be accessed by developer-approved testers", add the Google account you're signing in with under **Audience → Test users**. Or click **Publish app** on that page; the limited permission this app uses needs no review.

The first time you sign in, Google may say the app isn't verified. That's expected for a personal app: click **Continue**. You can leave the app in "Testing" mode for as long as you like.

Because of the limited permission, the app can only open spreadsheets it created. Every device must use the same Client ID; the settings file takes care of that.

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
tombstones       tbl, id, deleted_at    -- deletions, for sync
-- every synced table also has updated_at (kept current by triggers); ids are random
-- so rows created on different devices never collide
accounts         id, name, type_id (nullable), sort_order, archived, created_at
save_batches     id, saved_at            -- one per click of Save (real clock time)
balance_entries  id, account_id, amount_cents, entered_at, save_batch_id, note
```

Amounts are stored as signed integer cents. To change the schema, append a step to `MIGRATIONS` in `src/db.ts`. Existing files upgrade automatically when opened.
