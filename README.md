# Plain Notes

**Simply, your notes.** A local-first, MIT-licensed notes web app. There's no sign-in and no server. Notes live in the browser on each device (IndexedDB), optionally also in a folder on the computer, and sync is optional: it goes straight from the browser to the user's own Google Drive (`drive.file` scope), where notes are readable Markdown files.

I made Plain Notes after keeping a couple of thousand text notes in several notes services without ever really owning them. Here your notes stay on your device and in your own storage, as ordinary files. They come in from Evernote, Google Keep, Notion, Obsidian, Bear, Simplenote, Day One, Ulysses, Craft, iA Writer, Word, Markdown, text and HTML, and go out again at any time. If you take notes and build things, you're warmly invited to build on it.

- **Website:** [heebots.github.io/plain-notes](https://heebots.github.io/plain-notes/)
- **Open the app:** [heebots.github.io/plain-notes/app](https://heebots.github.io/plain-notes/app/)
- **Guide:** [heebots.github.io/plain-notes/install.html](https://heebots.github.io/plain-notes/install.html)
- **Developing or forking?** Read on.

Public alpha: the code is tested automatically on every change and has been tried on Windows, Mac, a Chromebook, Android and iPad; iPhone is still to come (see [RELEASE-READINESS.md](RELEASE-READINESS.md)). Keep a backup of notes you can't lose.

Built by heebots, with help from ChatGPT (early code) and Claude.

## Quick start

Use Node from `.node-version` (24).

~~~text
npm ci
npm start                  # build and serve at http://127.0.0.1:8080/plain-notes/app/
npm run check              # syntax
npm run typecheck          # TypeScript checkJs over app/ and scripts/
npm test                   # unit tests
npx playwright install chromium
npm run test:web           # the published app in Chromium, with a stand-in Google Drive
npm run test:extension     # the Chrome extension handing a selection to the app
npm run build              # website + app into _site/
~~~

There are no runtime dependencies and no bundler. `npm run build` copies `site/` and `app/` into `_site/`, writes the translated website pages from `site/i18n/` (`scripts/site-languages.mjs`), inserts the Google client ID from `scripts/web-app.config.json`, and writes the web app manifest (with an Android share target) and a versioned service worker. The tests never touch a real Google account; `test/fake-drive.mjs` stands in for Drive. The app icons are drawn in `assets/icon.svg` (large) and `assets/icon-small.svg` (48 px and below); `node scripts/render-icons.mjs` renders the PNGs in `app/icons/`.

## How it fits together

| Path | What it is |
| --- | --- |
| `app/` | The app. `boot.mjs` starts it and watches for updates; `app.mjs` is the UI. `device-backend.mjs` answers the UI's `fetch('/api/…')` calls inside the page, from IndexedDB. |
| `app/note-format.mjs`, `app/markdown.mjs`, `app/rich-format.mjs`, `app/table-format.mjs` | The note file format, and Markdown rendering and editing in the page. |
| `app/folder-mirror.mjs`, `app/folder-store.mjs` | The notes folder on a computer (File System Access API): every change written as readable files. |
| `app/web-tokens.mjs` | Google sign-in (Google Identity Services, token model). |
| `app/web-zip.mjs` | ZIP reading and writing (ZIP64), one entry at a time. |
| `app/sync-core.mjs`, `app/drive-client.mjs` | Two-way sync and a minimal Drive v3 client. Conflicts become copies; deletions propagate. |
| `app/web-exchange.mjs` | Import and export entry points: unpacks uploads, sends each file to its importer, builds exports. |
| `app/exchange-shared.mjs` | Shared path helpers and the Markdown, HTML, ENEX (Evernote), Notion and Obsidian importers. |
| `app/import-apps.mjs` | Google Keep (Takeout JSON), Simplenote, Day One and TextBundle/Bear importers. |
| `app/import-docx.mjs` | Word (.docx) importer, without DOMParser so Node tests cover it. |
| `app/export-render.mjs` | Markdown (with front matter), plain text and HTML rendering for exports. |
| `app/strings.mjs`, `app/locales/*.json` | English and Korean built in; 21 more languages loaded on demand. The app starts in the device's language. |
| `browser-extension/` | A Manifest V3 extension: "Save selection to Plain Notes" from any page. |
| `site/` | The website: home, user guide, privacy policy. English is the source; `site/i18n/` holds the Korean, Japanese, Simplified Chinese, Spanish and German translations. |
| `test/`, `e2e/` | Unit tests (node:test) and Playwright end-to-end tests. |

More detail is in [ARCHITECTURE.md](ARCHITECTURE.md), [SECURITY.md](SECURITY.md), [DECISIONS.md](DECISIONS.md) and [docs/DATA-AND-DELETION.md](docs/DATA-AND-DELETION.md).

### Storage format

On the device, and in a ZIP backup, the vault is:

- `notes/<uuid>.md`: one note. The first line is an HTML comment holding JSON metadata (title, folder, tags, dates, attachments, Trash state); the rest is the Markdown body.
- `files/<sha256>`: one attachment, content-addressed.
- `folders/<sha256>.json`: a marker that keeps an empty folder.

In Google Drive the same files are laid out for people:

- `Plain Notes/<Title>.md` and `Plain Notes/<Folder>/<Title>.md`: notes.
- `Plain Notes/Trash/`: notes in the app's Trash.
- `Plain Notes/Attachments/<name>`: attachments under their own names.
- `Plain Notes/.plain-notes/`: folder markers.

On a computer with Chrome or Edge, notes are also written to a folder the person chooses, in the same readable layout as Drive, and attachments are kept only there (`app/folder-mirror.mjs`). Edits made to those files outside Plain Notes are not read back; to use another folder, the person stops using the current one and chooses the new one. On the device, IndexedDB also keeps a small index (path → hash, size). The app reads only notes at start, and attachments when opened. Attachments from other devices are placeholders until opened. After the first sync, sync reads Drive's change log instead of listing the folder, and touches only files that changed. Exports are built one file at a time (ZIP, ZIP64 past 4 GB), and a large backup is restored straight from the file, one entry at a time (`openZip` in `app/web-zip.mjs`, `restoreBackup` in `app/web-exchange.mjs`).

Each Drive file carries its vault path in `appProperties`, so renaming never confuses sync. Drive copies from versions before 0.5.0-alpha.2 (with `notes/`, `files/` and `folders/` subfolders) are moved into this layout on the first sync.

## Fork and publish your own

1. Create a Google Cloud project with a **Web application** OAuth client, with your Pages origin (for example `https://you.github.io`) as the authorized JavaScript origin. See [docs/GOOGLE-DRIVE-SETUP.md](docs/GOOGLE-DRIVE-SETUP.md).
2. Put the client ID in `scripts/web-app.config.json`, or in the `GOOGLE_WEB_CLIENT_ID` repository variable. The ID is public by design.
3. In **Settings → Pages**, set the source to **GitHub Actions**. Then run **Publish official website** in Actions; it runs the tests and deploys.
4. To use the extension with your copy, change `APP` in `browser-extension/background.js` and the match pattern in `browser-extension/manifest.json`.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). Issues use the forms in `.github/ISSUE_TEMPLATE`. Report security problems privately under **Security → Report a vulnerability**. Further reading: [Roadmap](ROADMAP.md) · [Changelog](CHANGELOG.md) · [Third-party notices](THIRD-PARTY-NOTICES.md) · [Privacy policy](site/privacy.html).
