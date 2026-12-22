# All Done!

A small, private, offline-first to-do app. One page, no backend, no tracking, no third-party runtime dependencies.

![All Done!](icon.svg)

## Features

- Tasks with due dates and optional times
- Categories with automatic colors and filtering
- Sub-items with progress and inline editing
- Recurring tasks: daily, weekly, monthly (monthly keeps its anchor day, e.g. the 31st)
- Drag-and-drop reordering plus keyboard reordering
- Search, bulk complete, bulk delete, and undo for deletes
- Light/dark theme, following the OS until you choose
- Rotating motivational quotes
- JSON export/import for backups and moving data
- Due-time reminders (while the page is open)
- Installable PWA with offline caching
- Strict Content-Security-Policy and security headers
- Accessible labels, focus states, and reorder announcements

## Quick start

Do not open `index.html` with `file://` for normal use. Service workers and notifications require a secure context (`https://` or `localhost`).

```sh
# from this folder
python -m http.server 8080
```

Then open <http://localhost:8080>.

## Data and privacy

Everything is stored in the browser's `localStorage` for the site's origin:

| Key | Purpose |
| --- | --- |
| `todos.v2` | Tasks, sub-items, due dates, categories, recurrence |
| `theme` | `light` or `dark` |
| `quoteIndex` | Quote rotation position |
| `reminders` | `on` or `off` |
| `notified.v1` | Which task/due-time pairs have already alerted |

There are no accounts, no network requests, and no analytics. Clearing site data deletes the tasks, so use **Settings → Export JSON** for backups. Import supports replacing the current list or merging by task ID.

If the browser refuses to save, the app shows a warning instead of failing silently. Unreadable saved data is copied to a `todos.corrupt.<timestamp>` key before the app continues.

## Recurrence behavior

- Completing a recurring task creates the next occurrence with the next due date.
- The next occurrence is always strictly after today; missed occurrences are skipped rather than creating a backlog.
- Monthly tasks keep their original day of month. If a month is too short, the task falls on the last day and returns to the anchor day in a later month (Jan 31 → Feb 28 → Mar 31).
- Undoing completion removes the pending occurrence that completion created.
- Sub-items are copied to the next occurrence and reset to incomplete.

## Development

| File | Purpose |
| --- | --- |
| `index.html` | Markup and metadata |
| `styles.css` | Theme variables and all styles |
| `theme-init.js` | Sets the theme before first paint |
| `app.js` | Data model, rendering, interactions, PWA hooks |
| `sw.js` | Offline cache and network-first service worker |
| `manifest.webmanifest` | PWA metadata |
| `tools/make_icons.py` | Reproducible PWA icon generation |

Serve the folder over HTTP while developing (`python -m http.server`).

## Tests

The suite uses Python + Playwright and drives the real app in Edge/Chromium, including CSP, import/export, recurrence, multi-tab sync, storage failure, and offline caching.

```powershell
python -m venv .venv
.\.venv\Scripts\python -m pip install -r requirements-dev.txt
.\.venv\Scripts\python -m unittest discover -s tests -v
```

Windows uses the installed Edge channel by default. On Linux/CI:

```sh
python -m venv .venv
. .venv/bin/activate
pip install -r requirements-dev.txt
playwright install chromium
PLAYWRIGHT_CHANNEL=chromium python -m unittest discover -s tests -v
```

The test server sends the same security headers as `netlify.toml`, so CSP violations fail the console-error check.

## Deployment

The app is static. Deploy the repository root; do not add a build step.

### Netlify (recommended)

`netlify.toml` sets the publish directory and the production headers, including CSP, `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`, and `Cross-Origin-Opener-Policy`.

- Connect the repository in Netlify, or run `netlify deploy --prod`.
- Netlify provides HTTPS automatically.
- Keep `sw.js` uncached (already configured).

### GitHub Pages / other static hosts

Upload the root files and enable HTTPS. The page also carries a CSP `<meta>` tag, but hosts that support custom headers (Netlify, Cloudflare Pages, Vercel) should use the header version in `netlify.toml` because `frame-ancestors` is not honored in `<meta>`.

Never serve the app over plain HTTP: notifications, service workers, and secure-context APIs will not work.

## Browser support

Modern evergreen browsers (Chromium, Firefox, Safari) with support for `dialog`, CSS custom properties, `crypto.randomUUID`, and ES2020. Notifications and PWA installation are optional enhancements; the app works without them.

## Limitations

- Local-only: no accounts, cross-device sync, or shared lists.
- Reminders fire only while the app is open; there is no push backend.
- Data is limited by the browser's `localStorage` quota (roughly 5 MB).
- Multi-tab edits sync through the `storage` event; extremely simultaneous writes still resolve last-write-wins.

## License

MIT. See [LICENSE](LICENSE).
