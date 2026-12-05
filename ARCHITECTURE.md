# Architecture

Plain Notes is a static web app: HTML, CSS and JavaScript modules with no runtime dependencies and no build step beyond copying files. GitHub Pages serves it at `https://heebots.github.io/plain-notes/app/`. There is no Plain Notes server. Notes are stored in the browser on each device (IndexedDB), and optional sync goes directly from the browser to the user's Google Drive.

| Module | Responsibility |
| --- | --- |
| app/index.html, app/style.css, app/app.mjs | Three-pane UI (menu, note list, editor), autosave, dialogs, panes that fold to a rail, settings, sync status |
| app/boot.mjs | Starts the on-device backend, registers the service worker, then loads the UI |
| app/device-backend.mjs | The on-device vault in IndexedDB. Answers the UI's `fetch('/api/…')` calls inside the page: notes, files, folders, search, Trash, import, export, preferences, sync |
| app/note-format.mjs | Note file format and SHA-256 in pure JavaScript |
| app/markdown.mjs, app/rich-format.mjs, app/table-format.mjs | Markdown rendering and the restricted rich-text schema used by the editor and HTML export |
| app/exchange-shared.mjs, app/web-exchange.mjs, app/export-render.mjs | Import of ENEX, Notion, Obsidian, Markdown, text and HTML; ZIP backup and portable exports |
| app/web-zip.mjs, app/md5.mjs | Bounded ZIP reading (DecompressionStream) and writing; MD5 for Evernote resource references |
| app/sync-core.mjs, app/drive-client.mjs | Two-way sync engine and a minimal Google Drive v3 client (fetch only) |
| app/web-tokens.mjs | Google sign-in through Google Identity Services (token model, tokens in memory) |
| app/strings.mjs, app/translations.mjs, app/locales/ | Interface text: English and Korean built in, 21 more languages loaded from app/locales/<code>.json when chosen |
| browser-extension/ | Chrome extension that hands a selected excerpt and its link to the app |
| scripts/build-web-app.mjs | Builds `_site`: the website from `site/` and the app under `app/`, with the web manifest (share target) and the service worker |
| site/ | Website pages: home, install guide, privacy policy |

## Storage

The vault in IndexedDB uses the same layout as a ZIP backup:

- `notes/<uuid>.md`: one note. The first line holds JSON metadata (title, tags, folder, timestamps, favourite, source link, attachment names, Trash state) in an HTML comment. The rest is the Markdown body.
- `files/<sha256>`: an attachment, content-addressed and checked when read.
- `folders/<sha256>.json`: a folder marker that keeps an empty folder visible.

Every note write carries the revision it was based on (the SHA-256 of the full text). A stale write gets a 409, and the UI keeps the pending edit. Moving to Trash sets a deletion time. Trash older than 30 days is deleted when the app opens and hourly while it stays open. Deleting forever removes the note and any attachments no other note uses. Search runs over the in-memory index of parsed notes.

The browser can clear site storage under pressure or when the user clears site data. The app requests persistent storage, and it reminds the user to sync or export when notes live only on the device.

## Offline and install

`build-web-app.mjs` writes `manifest.webmanifest` (standalone display, icons, `share_target`) and `sw.js`, a service worker that caches the app's files under a versioned cache name and serves them cache-first. The app therefore opens offline, and a new version replaces the cache on the next visit. When a new version is installed while the app is open, the page shows **A new version of Plain Notes is ready** with a Reload button, which saves the open note first. The page checks for a new version hourly and when it becomes visible again. `share_target` uses GET with `share-title`, `share-text` and `share-url`. The app reads them, removes them from the address bar and opens the capture dialog.

## Import and export

Import parses everything before writing and creates new IDs, even when the same file is imported twice. ENEX supports common ENML formatting, resources, tags, dates and source URLs. Obsidian supports common frontmatter, tags and relative or wiki-style attachments. Notion supports Markdown and HTML pages with local assets. Text formats accept UTF-8 and BOM-marked UTF-16. Limits: 160 MiB per ZIP or ENEX file and 512 MiB per import. A ZIP backup contains the vault layout above. Portable exports render Markdown, text or HTML files.

## Google Drive sync

Every device keeps a complete vault. For each path, `app/sync-core.mjs` compares the local SHA-256 and the Drive MD5 with the values recorded at that device's last sync.

- **Changes:** a change on one side is copied to the other. When both sides changed, the local version is kept and the remote one is saved as a conflict copy, which is uploaded so every device sees it.
- **Deletions:** a deletion propagates only if the other side is unchanged, and deletions in Drive are permanent.
- **Transfers:** four files go at a time, in the order files, folders, notes. Rate limits and server errors are retried with backoff, every request has a deadline, and progress is saved every 15 seconds so an interrupted first sync continues where it stopped.
- **Readable layout:** in Drive, notes are named after their title inside a folder named after their Plain Notes folder (`Plain Notes/Work/Plan.md`), deleted notes are in `Trash/`, attachments are in `Attachments/` under their own names, and folder markers are in `.plain-notes/`. Each file carries its vault path in `appProperties` (`plainNotesPath`, `plainNotesIn`). After the contents are in sync, a last pass renames and moves Drive files to match titles and folders, keeps names unique within a folder ("Title (2).md"), and moves Drive folders nothing uses any more to Drive's trash. Files from the old layout (`notes/`, `files/` and `folders/` subfolders named by vault path) are still read and are moved into the readable layout by that pass.
- **Access:** Drive access uses only the `drive.file` scope, so the app sees only the "Plain Notes" folder it created.
- **Sign-in:** Google Identity Services issues an access token that lasts about an hour. It is kept in memory, and the browser holds no refresh token.

## Browser extension

The extension adds **Save selection to Plain Notes** to the context menu. When it is chosen, the extension keeps the selection and page URL briefly in session storage under a random ID, then opens the app with only that ID in the address fragment. A content script that runs only on the app's page asks for the capture. The background worker answers only that page's top frame and deletes the capture. The app shows it for review before saving.
