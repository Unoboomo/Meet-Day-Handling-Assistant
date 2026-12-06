# Meet Day Handler

Plan attempts, warm-ups and timing for powerlifting meets, track the day live,
and check USAPL qualifying totals. Runs entirely in the browser: no server and no
account. It works offline once it has been opened.

## Put it on GitHub Pages

1. **Create a repository.** On github.com, click **+ → New repository**, name it
   (e.g. `meet-day`), make it **Public**, and click **Create repository**.
   (Pages on a *private* repo needs a paid GitHub plan.)
2. **Upload the files.** On the new repo's page, click **uploading an existing file**.
   Drag in *everything in this folder*, including the `css`, `js` and `tests`
   folders, then click **Commit changes**. Make sure `index.html` ends up at the
   top level of the repo, not inside another folder.
3. **Turn on Pages.** Go to **Settings → Pages**. Under *Build and deployment*,
   set **Source: Deploy from a branch**, **Branch: `main`**, folder **`/ (root)`**,
   and click **Save**.
4. **Wait a minute or two** and refresh that page. It shows
   *"Your site is live at `https://<your-username>.github.io/<repo-name>/`"*.
   Open that link on your phone, then use **Add to Home Screen** (iPhone, from Safari's
   Share menu) or **Install app** (Android Chrome).

**Updating later:** upload the changed files the same way, overwriting the old ones.
Pages republishes in about a minute. Open the site once with signal and phones pick up
the new version. Saved plans are kept (see *Saved data* below).

**Optional:** to pre-load a plan on any new device, export it (Save / Load → Export plan),
rename the file to `data.json`, and upload it next to `index.html`. It's public if the
repo is public.

## How the code is organised

Plain HTML/CSS/JavaScript with no build step. The scripts share one global scope and
load in the order listed in `index.html`:

| File | What it does |
|---|---|
| `index.html` | Page shell; loads the CSS and scripts |
| `css/styles.css` | All styling (theme colours at the top) |
| `js/util.js` | General helpers: parsing numbers/attempts, time formatting, CSV, downloads |
| `js/units.js` | kg ↔ lb notes, warm-up rounding, plates per side |
| `js/storage.js` | **The plan's data format**, saving, backups and upgrades of old plans |
| `js/schedule.js` | Flight timing, attempt times, live-tracking maths, warm-up times |
| `js/results.js` | Totals, meet-day projection, qualifying badges |
| `js/qualifying.js` | Reads USAPL qualifying totals from the published Google Sheet |
| `js/csv.js` | Pasting lifters from a spreadsheet; CSV exports |
| `js/events.js` | The combined list of warm-ups and attempts, and overlap detection |
| `js/morph.js` | Updates the page in place, so the box you're typing in is never replaced (keeps the phone keyboard steady) |
| `js/ui.js` | Form-field builders and `render()` |
| `js/view-*.js` | One file per tab: Now, Lifters, Meet & Flights, Timeline, Info, Save / Load, Rulebook, Guide |
| `js/device-store.js` | Big files kept on the device (rulebook PDF, Info-tab screenshots); not part of plans or backups |
| `js/report.js` | The printable plan (PDF) |
| `js/actions.js` | What every button does; typing in fields; offline copy |
| `js/main.js` | Start-up |
| `sw.js` | Offline support (caches the files listed in it) |

**If you add a new `.js` or `.css` file:** add it to `index.html` *and* to the `CORE`
list in `sw.js`, or it won't be available offline.

## Saved data: keeping old plans working

Plans live in the browser (`localStorage`) and in exported `.json` files. Rules (also at
the top of `js/storage.js`):

- **Adding a field?** Give it a default in `newLifter()` / `newSession()` / `defaultState()`.
  Older plans get it filled in automatically.
- **Renaming, moving or changing the meaning of a field?** Increase `SCHEMA` and add a
  step to `MIGRATIONS` that converts the old shape. Old plans are upgraded on load, and a
  copy of the original is kept under *Save / Load → Backups*.
- **Never rename `STORAGE_KEY`**, and don't delete fields the UI stops using. Unknown
  fields are kept, so nothing is lost if an older copy of the app opens a newer plan.

The app also keeps a daily backup (last 7 days) and one before every import, upgrade,
example load or erase, and you can save named backups yourself (never removed automatically).
Restore, download or delete them from *Save / Load*. There's a how-to in the app's **Guide** tab.

## Tests

```
pip install playwright
python -m playwright install chromium
python tests/run_tests.py
```

The suite runs the real app in a headless browser (246 checks): the maths, every feature,
upgrading old and damaged saved plans, offline mode and app updates. It uses
`tests/mock-usapl-sheet.csv` instead of the live USAPL sheet. Run it after any change.
