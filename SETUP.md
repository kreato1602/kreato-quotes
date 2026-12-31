# Krëato quote calculator: setup

Three parts, about 20 minutes in total. Do every step signed in with the **Krëato** accounts (GitHub and Google), not a personal one.

| Part | What it gives you |
|---|---|
| 1. GitHub repo + Pages | The live links: `…/index.html` (sales) and `…/owner.html` (owner) |
| 2. Google Sheet + Apps Script | The place "Save quote" writes to |
| 3. GitHub token | Lets the owner view's "Publish rates" button update `rates.json` |

---

## 1. GitHub repository and Pages

1. Sign in to GitHub with the Krëato account.
2. Top right **+** → **New repository**.
   - Name: `kreato-quotes`
   - Visibility: **Public**. Free GitHub Pages only works on public repos. (Read "What is public" below.)
   - Leave "Add a README" unticked → **Create repository**.
3. On the empty repo page click **uploading an existing file**.
4. Drag in **all** of these:
   `index.html, owner.html, calc.js, style.css, rates.json, manifest.webmanifest, manifest-owner.webmanifest, icon-180.png, icon-192.png, icon-512.png`
   (`apps-script.gs` and `SETUP.md` can go in too. They don't affect the site.)
5. **Commit changes**.
6. Repo **Settings** → **Pages** (left sidebar).
   - Source: **Deploy from a branch**
   - Branch: **main**, folder **/ (root)** → **Save**.
7. Wait 1–2 minutes and refresh. The page shows **"Your site is live at https://ACCOUNT.github.io/kreato-quotes/"**.
   - Sales link: `https://ACCOUNT.github.io/kreato-quotes/`
   - Owner link: `https://ACCOUNT.github.io/kreato-quotes/owner.html`

**Default owner passphrase:** `kreato-owner`. Change it straight away (Owner → Rates → "New owner passphrase" → Publish).

### Add to home screen
- **iPhone (Safari):** open the link → Share → **Add to Home Screen**.
- **Android (Chrome):** open the link → ⋮ menu → **Add to Home screen** / **Install app**.

Do the owner link separately on the owner's phone only.

---

## 2. Google Sheet and Apps Script (quote log)

1. Go to sheets.google.com signed in as the Krëato Google account → **Blank spreadsheet**. Name it `Krëato Quotes`.
   You don't need to make a "Quotes" tab. The script creates it and its headers on the first save.
2. In the sheet: **Extensions → Apps Script**.
3. Delete everything in `Code.gs`, paste the whole of `apps-script.gs`, click **Save** (disk icon). Name the project `Krëato Quotes Logger`.
4. **Deploy → New deployment**.
   - Click the gear next to "Select type" → **Web app**.
   - Description: `v1`
   - Execute as: **Me (the Krëato account)**
   - Who has access: **Anyone**
   - **Deploy**.
5. Google asks for permission: **Authorize access** → pick the Krëato account → if you see "Google hasn't verified this app", click **Advanced → Go to Krëato Quotes Logger (unsafe)** → **Allow**. (It's your own script. The warning appears for every personal script.)
6. Copy the **Web app URL**. It ends in `/exec`.
7. Check it: paste the URL in a browser tab. You should see *"Krëato quotes endpoint is live."*
8. Put it in the calculator: open **owner.html → Rates → Lists, sheet and access → Google Sheet web-app URL**, paste, then **Publish rates** (after part 3).
   (Or edit `sheetUrl` in `rates.json` on GitHub directly.)

**If you change the script later:** Deploy → **Manage deployments** → pencil icon → Version: **New version** → Deploy. The URL stays the same. If you make a *New deployment* instead, the URL changes and you must update `sheetUrl`.

"Save quote" can't read Google's reply (a browser limit with this free setup), so it says "Saved" once the request is sent. Check the sheet after your first test.

---

## 3. GitHub token (for "Publish rates")

1. GitHub (Krëato account) → profile picture → **Settings** → **Developer settings** (bottom of the left sidebar) → **Personal access tokens → Fine-grained tokens** → **Generate new token**.
2. Fill in:
   - Name: `kreato-quotes rates`
   - Expiration: 90 days (set a reminder to renew)
   - Resource owner: the Krëato account
   - Repository access: **Only select repositories** → `kreato-quotes`
   - Permissions → Repository permissions → **Contents: Read and write**. Leave everything else as is. (Metadata: Read-only is added automatically.)
3. **Generate token** and copy it. GitHub shows it only once.
4. Open **owner.html → Publish** and enter:
   - GitHub owner: the Krëato account's username
   - Repository: `kreato-quotes`
   - Branch: `main`
   - Token: paste
   → **Save settings**.
5. Change any rate, press **Publish rates**. You should see "Published". The sales link picks it up within 1–10 minutes (GitHub's cache).

The token is saved only in that browser's local storage. Use **Forget token** on any shared device. Never put the token in a file in the repo.

---

## What is public (read this)

- With a public repo on free Pages, **anyone with the link can open `rates.json`** and see team pay, tools, direction cost and margins. The sales view hides these numbers on screen, but a salesperson who opens `…/rates.json` sees them all. The owner passphrase is only a lock screen, not real security.
- The sheet URL is in `rates.json` too, so anyone with it could add junk rows. Low risk, but you'll see it in the sheet if it happens.
- A private repo doesn't fix this: the published site still serves `rates.json` to anyone with the link. The only real fix is to move the floor calculation into the Apps Script, so the browser never sees costs. That is a bigger change.

## Testing locally

Opening `index.html` by double-click works. `rates.json` won't load from a local file, so the page uses the defaults built into `calc.js` and shows "Rates: built-in defaults". To test with `rates.json`, run `python3 -m http.server` in the folder and open http://localhost:8000.

## Changing numbers by hand

Every number lives in `rates.json`. Editing it on GitHub (pencil icon → Commit) works the same as the Publish button. Percentages are decimals: `0.1` = 10%.
