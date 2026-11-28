# Balances
 
**A simple, private app for keeping track of your account balances over time.**
 
Every so often (weekly, monthly, whenever you like) you open Balances, type in the current balance of each of your accounts, and click Save. The app keeps every balance you've ever saved, so you can see what each account looked like at any point. It also adds your accounts up into totals you define, such as "Monthly", "Retirement" or "Net worth".
 
Balances is deliberately simple:
 
- **It doesn't connect to your bank.** You type the numbers yourself, so no passwords or bank access is involved.
- **It doesn't budget or categorise transactions.** It tracks balances only.
- **It doesn't decide how you organise things.** Accounts, groups and totals are all names you choose: checking, savings, a 401(k), a mortgage, a car loan, cash in a jar, a friend who owes you money, anything.
### Where your data lives
 
All of your data is stored in **one file on your own computer** (for example `finances.sqlite`). The app saves every change to that file immediately. There's no account to create and no server that holds your data. You can back the file up, move it or delete it like any other file.
 
**Optionally**, you can sync that data to a **Google Sheet in your own Google account**. That's useful to view or chart your numbers in a spreadsheet, or to keep several devices in step. See [Syncing with Google Sheets](#syncing-with-google-sheets-optional).
 
### What it does
 
- **Balances page:** all your accounts, grouped by total and type. Each row shows the last saved balance and when it was entered, with a box next to it for the new balance. Rows you change are highlighted. Click **Save** to record them all at once, or **Reset** to clear what you typed.
- **Full history** for every account. Click an account's name to see each balance with the change from the one before. You can add, correct or delete individual entries.
- **Back-dating:** record a balance as of an earlier (or later) date and time.
- **Assets and liabilities:** enter what you owe as a positive number. Account groups marked *Liability* are subtracted in totals.
- **Subtotals and totals:** a subtotal for each group, a total for each set of groups, and a grand total. While you're typing, it shows what each total will be after you save.
- **Installable and works offline.** It installs like a regular app and opens without an internet connection.
- **Optional Google Sheets sync** across devices (laptop, Chromebook, …).
### Requirements
 
The app needs a browser that can save directly to a file on your computer: **Google Chrome or Microsoft Edge** on Windows, Mac, Linux or **ChromeOS (Chromebooks)**. Other browsers can't do this yet. If yours isn't supported, the app says so when it starts.
 
---
 
## Getting started
 
Balances is a web page that you host yourself and then install from Chrome. Hosting it doesn't put your data online: only the app's code is published, and your data stays in your file. Pick one of these options:
 
| Option | Good for | Needs |
|---|---|---|
| **A. Your own copy on GitHub Pages** (recommended) | Using it on any computer, with free automatic updates | A free GitHub account |
| **B. Run it on your own computer** | Not using GitHub at all | Python or Node.js |
| **C. Someone else's hosted copy** | Trying it quickly | The web address from whoever hosts it |
 
### Option A: Host your own copy on GitHub Pages
 
1. Sign in to [GitHub](https://github.com) and open this project's repository page.
2. Click **Fork → Create fork**. This makes your own copy of the project under your account. It needs to be a **public** repository; the free GitHub plan only hosts websites from public repositories. Only the code is public. Your balances never go to GitHub.
3. In your fork, go to **Settings → Pages**. Under **Build and deployment → Source**, choose **GitHub Actions**.
4. Open the **Actions** tab. If GitHub asks, click **I understand my workflows, go ahead and enable them**.
5. Click **Deploy to GitHub Pages** in the list on the left, then **Run workflow → Run workflow**. After a minute or two it turns green.
6. Your app is now at **`https://<your-github-username>.github.io/<repository-name>/`**, e.g. `https://janedoe.github.io/balances/`.
> **Not forking?** You can also create a new empty repository and upload the project files. If you use GitHub's web upload, make sure the hidden `.github` folder is included; it holds the instructions that build and publish the site. The easiest way is to open the new repo in a **Codespace** (green **Code** button → **Codespaces**), drag the project zip into it, and run:
> ```bash
> unzip -o balances.zip && shopt -s dotglob && cp -r balances/* . && rm -rf balances balances.zip
> git add -A && git commit -m "Add Balances" && git push
> ```
> Then do steps 3–6 above.
 
**Getting updates:** when the original project changes, open your fork on GitHub and click **Sync fork → Update branch**. The site rebuilds itself.
 
### Option B: Run it on your own computer
 
**With Node.js** (version 20 or newer):
```bash
npm ci
npm start          # builds the app and serves it at http://localhost:4173
```
 
**Without Node.js:** you need a pre-built copy of the app. That's the `dist` folder produced by `npm run build`, or a ready-built `balances-app` folder if someone gave you one; it contains `index.html` and `start.sh`. Serve it with Python, which is already installed on Macs, most Linux systems and the Chromebook Linux environment:
```bash
cd balances-app            # or: cd dist
sh start.sh                # same as: python3 -m http.server 4173 --bind 127.0.0.1
```
 
Then open **`http://localhost:4173`** in Chrome. Use `localhost` exactly; other addresses won't let the app save to a file.
 
**On a Chromebook:** turn on Linux first (**Settings → About ChromeOS → Developers → Linux development environment**), put the files in *Linux files*, and run the commands in the Terminal app.
 
Once you've installed the app (next step), it keeps working even when this server isn't running. You only need to start the server again to install a newer version.
 
### Option C: Use someone else's hosted copy
 
If a friend hosts Balances and gives you the address, just open it. Your data is still saved to a file on **your** computer and is never shared with them. For Google Sheets sync, see the note in [Step 1](#step-1-create-a-google-client-id-one-time-about-10-minutes).
 
### Install it as an app
 
Open the app's address in Chrome, then click the **Install** icon at the right end of the address bar. Or use **⋮ → Cast, save and share → Install page as app**. After that it opens in its own window from your app launcher, works offline, and updates itself. A new version takes effect the next time you fully close and reopen the app, never in the middle of an edit.
 
---
 
## Setting up your data
 
### 1. Create your data file
 
The first time the app opens, it asks where to keep your data:
 
- **Create new data file…:** choose a folder and a name, for example `finances.sqlite` in *Documents* or *My files*.
- **Open existing file…:** pick a Balances file you already have, for example one copied from another computer.
Each time you reopen the app, Chrome asks once whether Balances may keep using the file. Choose **Allow on every visit** and it won't ask again.
 
You can switch to a different file, or start a new one, at any time under **Settings → Data file**.
 
### 2. Set up your totals, groups and accounts
 
Everything here is up to you. A typical order:
 
**Totals** (optional, on the **Types** page, lower section)
These are the big buckets the Balances page is organised by, and each gets its own total. Examples: *Monthly* / *Retirement*, or *Short term* / *Long term*, or just *Net worth*.
 
**Types** (the **Types** page)
Groups of similar accounts. Each type has:
- a **Name**, e.g. *Checking*, *Savings*, *Credit cards*, *401(k)*, *Loans*;
- a **Kind**, either *Asset* (counts as plus) or *Liability* (counts as minus);
- a **Total to**, which says the total this type adds into (or *None*).
**Accounts** (the **Accounts** page)
Your actual accounts, e.g. *Chase checking*, *Ally savings*, *Visa*. Each belongs to a type. Use the ↑ ↓ buttons to set their order.
 
Example:
 
| Total | Type (kind) | Accounts |
|---|---|---|
| Monthly | Checking (asset) | Chase checking |
| Monthly | Savings (asset) | Ally savings, Emergency fund |
| Monthly | Credit cards (liability) | Visa, Amex |
| Retirement | 401(k) (asset) | Fidelity 401k |
| Retirement | IRA (asset) | Vanguard Roth |
 
On the Balances page, *Monthly* then shows checking + savings − credit cards, *Retirement* shows its own total, and **All totals** adds both together.
 
### 3. Record balances
 
On the **Balances** page:
 
1. Type the new balance in the **New balance** box for each account that changed. Leave the others empty.
   - Amounts can be written `1234.56`, `1,234.56`, `$1,234.56`, `-50` or `(50)`.
   - For a **liability**, type what you owe as a positive number. Type a negative number if, say, you've overpaid a card.
   - **Enter** jumps to the next box and **Shift+Enter** to the previous one.
2. Optional: change the **Entry date** at the bottom to back-date or forward-date this save. It defaults to *now*; click **Use now** to go back.
3. Click **Save** (or press **Ctrl+S**). Every filled-in account gets a new history entry, even if the amount hasn't changed, so the record shows you checked it on that date.
**Reset** clears everything you typed without saving. If you try to leave the page with unsaved numbers, the app asks first.
 
### 4. History and corrections
 
Click any account's name to see its history: every balance, its date, and the change from the previous one. From there you can:
- **Edit** an entry's amount, date or note;
- **Delete** an entry;
- **Add entry** to fill in an old balance you didn't record at the time.
The Balances page always shows the entry with the **latest entry date** for each account.
 
### 5. Archiving and deleting accounts
 
On the **Accounts** page, **Archive** hides an account from the Balances page but keeps its history. You can unarchive it later. Permanently deleting an account, together with its history, is only possible after archiving it.
 
### 6. Backups
 
Your `.sqlite` file *is* your data, so backing it up is just copying that file. **Settings → Backups** can also download a copy of the file, or a JSON export of everything.
 
---
 
## Syncing with Google Sheets (optional)
 
Connect the app to a Google Sheet in your own Google account and you get:
 
- **A live copy of your data in a spreadsheet:** view it, chart it, or use it in your own formulas.
- **Several devices kept in step:** each device keeps its own file, and the sheet passes changes between them.
The app only asks Google for access to **spreadsheets that it creates itself**. It can't see or touch anything else in your Google Drive.
 
Setup has three steps: get a free "Client ID" from Google (once), connect the app, and add your other devices.
 
### Step 1: Create a Google Client ID (one time, about 10 minutes)
 
A Client ID is how Google knows which app is asking you to sign in. It's free, and it isn't a password or a secret. Each person usually creates their own.
 
1. Go to **<https://console.cloud.google.com/>** and sign in with your Google account.
2. **Create a project:** click the project picker at the top → **New project** → name it e.g. *Balances* → **Create**. Make sure the new project is selected at the top of the page.
3. **Turn on the Sheets API:** open the menu (☰) → **APIs & Services → Library**, search for **Google Sheets API**, open it and click **Enable**.
4. **Set up the sign-in screen:** open the menu → **Google Auth Platform**. Older consoles call it **APIs & Services → OAuth consent screen**. Click **Get started** and fill in:
   - **App name:** *Balances*;
   - **User support email** and **contact email:** your email;
   - **Audience:** *External*.
   Then finish the wizard.
5. **Allow your own Google account to sign in:** go to **Audience**. Either
   - under **Test users**, click **+ Add users** and add **every Google address that will use the app**, then **Save**; or
   - click **Publish app**. This lets any Google account sign in. Because the app only uses the limited "files it created" permission, Google doesn't require a review.
6. **Create the Client ID:** go to **Clients → + Create client**:
   - **Application type:** *Web application*;
   - **Name:** anything, e.g. *Balances web*;
   - **Authorized JavaScript origins:** add the address you open the app at, **without** any path after it:
     | You open the app at | Add this origin |
     |---|---|
     | `https://janedoe.github.io/balances/` | `https://janedoe.github.io` |
     | `http://localhost:4173` | `http://localhost:4173` |
     Add one line per address if you use more than one.
   - Click **Create** and copy the **Client ID**. It ends in `.apps.googleusercontent.com`.
> **Using someone else's hosted copy (Option C)?** Either ask them for their Client ID and ask them to add your Google address as a test user (or publish their app), or create your own Client ID as above and add *their site's* address as the origin.
 
### Step 2: Connect the app
 
1. In Balances, go to **Settings → Google Sheet sync**.
2. Paste the Client ID and click **Save Client ID**.
3. Click **Create a new spreadsheet**. A Google sign-in window opens; choose your account and allow access.
   - Google may show *"Google hasn't verified this app"*. That's normal for a personal app: click **Continue** (or **Advanced → Go to Balances**).
4. The app creates a spreadsheet called **Balances** in your Google Drive and copies your data into it. **Connected to your spreadsheet ↗** opens it.
5. Tick **Sync automatically** so you don't have to remember to sync.
### Step 3: Add your other devices
 
1. On the device you just set up, click **Settings → Save settings to file**. This downloads `balances-settings.json`, which contains only the Client ID and the spreadsheet link, no balances.
2. Get that file onto the other device by email, Google Drive, a USB stick, etc.
3. On the other device, open Balances and **create a new data file** (see [Setting up your data](#1-create-your-data-file)).
4. Go to **Settings → Load settings from file…** and pick `balances-settings.json`.
5. Click **Sync now**. Your accounts and history appear.
If that device **already has its own data** that was typed in separately, click **Replace this device's data with the sheet…** once instead of *Sync now*. Otherwise the two sets of accounts would be combined into duplicates. The app downloads a backup of the replaced data first.
 
If you open the app at a new address on that device, e.g. GitHub Pages instead of localhost, remember to add that address to the Client ID's origins (Step 1.6).
 
### How syncing works
 
- **Sync** gets the sheet, merges it with the device's data, and writes the merged result back.
- **Changes from different devices are combined.** If you update one account on your laptop and another on your Chromebook, both changes end up everywhere. If the *same* item was changed on two devices, the most recent change wins.
- **Deletions carry over** to the other devices.
- **Automatic sync** (when turned on) runs after every change, when you switch back to the app, and every minute while the app is open.
- **Sign-in:** syncing needs you to be signed in to Google in that session. Click the button in the top bar, which says **Sign in to sync**. A sign-in lasts about an hour, then the button asks again. The app never opens a sign-in window by itself.
- **The top bar** shows the sync state: **Synced ✓** (with the time), **Sync now** (this device has unsynced changes), **Sign in to sync**, or **Sync problem** (click it for details).
- **Offline:** you can keep using the app offline. Your changes are saved to the file and sync the next time you're online and signed in.
### Editing your data in the spreadsheet
 
You can make changes directly in the Google Sheet. They come into the app on the next sync.
 
- **Change a value:** just edit the cell, e.g. fix an amount or rename an account.
- **Add a row:** leave the `…_id` and `updated_at` cells **blank**. You can refer to things by name instead of id. For example, an *Entries* row only needs `account` (e.g. *Chase checking*), `amount` and `entered_at`; an *Accounts* row only needs `name` and `type`.
- **Delete something:** do it **in the app**. A row that's simply removed from the sheet is treated as not uploaded yet and gets written back on the next sync.
- If something in the sheet can't be understood, like an unknown account name or text in an amount cell, the sync stops **without changing anything** and lists the rows to fix.
### What's in the spreadsheet
 
| Tab | What it holds |
|---|---|
| **Current** | Each active account's latest balance, with its total and type, plus `counts_as` (negative for liabilities). Handy for your own formulas and charts. Rewritten on every sync; edits here are ignored. |
| **Entries** | Every saved balance: `entry_id, account_id, account, amount, entered_at, note, save_batch_id, saved_at, updated_at` |
| **Accounts** | `account_id, name, type_id, type, sort_order, archived, created_at, updated_at` |
| **Types** | `type_id, name, kind, total_id, total_to, sort_order, updated_at` |
| **Totals** | `total_id, name, sort_order, updated_at` |
| **Deleted** | A record of deletions, so they reach every device. |
| **_sync** | Bookkeeping that stops two devices from overwriting each other. Don't edit it. |
 
Dates are real date cells in the spreadsheet's time zone (**File → Settings** in Google Sheets), so every device reads them the same way wherever it is.
 
---
 
## Troubleshooting
 
| What you see | What to do |
|---|---|
| *"This app saves to a file on your computer, which needs Chrome or Edge"* | Open the app in Chrome or Edge on a computer or Chromebook. |
| Chrome asks to **Open finances.sqlite** every time | When Chrome asks, choose **Allow on every visit**. |
| A red **Not written to file** banner | The file was moved, renamed or its permission was removed. Click **Retry**, or reopen the file under **Settings → Data file**. |
| *"Balances has not completed the Google verification process… can only be accessed by developer-approved testers"* | The Google account you signed in with isn't a test user. In Google Cloud → **Google Auth Platform → Audience**, add that address under **Test users**, or click **Publish app**. On a Chromebook, check which account you picked: the main Chromebook account may not be the one you added. |
| *"Error 400: origin_mismatch"* or *"redirect_uri_mismatch"* | The address you opened the app at isn't in the Client ID's **Authorized JavaScript origins**. Add it without any path, e.g. `https://janedoe.github.io` (Step 1.6), save, and wait a few minutes. |
| The sign-in window doesn't appear | Chrome may have blocked the popup. Click the blocked-popup icon in the address bar, allow popups for this site, and try again. |
| *"…must have been created by this app"* | The app can only open spreadsheets it created itself, using the same Client ID. Use the settings file from your first device, which has the right Client ID and link, or **Disconnect** and **Create a new spreadsheet**. |
| *"The sheet has problems, so nothing was synced"* | Fix the listed rows in the spreadsheet (see [Editing your data in the spreadsheet](#editing-your-data-in-the-spreadsheet)), then sync again. |
| Work or school Google account can't sign in | Your organisation may block apps like this. Use a personal Google account. |
| Accounts appear twice after setting up a second device | That device had its own separate data. On the device with the correct data, click **Sync now**. On the other, use **Replace this device's data with the sheet…**. |
 
---
 
## For developers
 
The app is a [Vite](https://vitejs.dev/) + [Preact](https://preactjs.com/) + TypeScript single-page app. It uses [sql.js](https://sql.js.org/) (SQLite compiled to WebAssembly) and the File System Access API to read and write the `.sqlite` file, and `vite-plugin-pwa` to make it installable and offline-capable.
 
```bash
npm ci
npm run dev        # dev server on http://localhost:5173
npm run build      # type-check + production build into dist/
npm start          # build + serve dist/ on http://localhost:4173
```
 
The repo includes a **Codespaces** dev container (dependencies install automatically) and a **GitHub Actions** workflow (`.github/workflows/deploy.yml`) that builds and deploys to GitHub Pages on every push to `main`.
 
When you develop in a Codespace, the app still runs in your own browser, so a data file you create there is saved to your computer. Use a separate test file, not your real one. To test Google sync from the dev server, add `http://localhost:5173` (or the Codespace's forwarded address) to your Client ID's origins.
 
### Code layout
 
```
src/
  db.ts         SQLite (sql.js/WASM) setup, schema migrations, query helpers
  file.ts       File System Access API: pick/read/write the .sqlite file
  store.ts      app state; mutate() = change the DB, then write the file
  repo.ts       all SQL queries
  sheets.ts     Google sign-in + two-way sync with a Google Sheet
  money.ts      amount parsing/formatting (integer cents)
  dates.ts      date helpers (stored as UTC ISO strings)
  nav.ts        hash router + unsaved-changes guard
  screens/      Balances, History, Accounts, Types, Settings, SheetSync
```
 
### Data model
 
```
total_groups     id, name, sort_order
account_types    id, name, kind ('asset'|'liability'), total_group_id, sort_order
accounts         id, name, type_id (nullable), sort_order, archived, created_at
save_batches     id, saved_at                 -- one per click of Save (real clock time)
balance_entries  id, account_id, amount_cents, entered_at, save_batch_id, note
meta             key, value                   -- settings + sync bookkeeping
tombstones       tbl, id, deleted_at          -- deletions, for sync
```
 
- Amounts are signed integer cents.
- The four synced tables also have `updated_at`, kept current by SQLite triggers.
- IDs are random, so rows created on different devices never collide.
- To change the schema, append a step to `MIGRATIONS` in `src/db.ts`. Existing files upgrade automatically when opened.
### Sync design
 
Sync (`src/sheets.ts`) works like this:
 
1. Read all tabs.
2. Merge them row by row. The newer `updated_at` wins; tombstones beat older versions; a sheet row that differs but has the same `updated_at` was hand-edited, so the sheet wins.
3. Write the result back only if it differs from what's in the sheet.
A revision number in the `_sync` tab is checked just before writing. If another device synced in the meantime, the merge is redone. Dates are converted using the spreadsheet's time zone, so devices in different time zones agree exactly.
 
