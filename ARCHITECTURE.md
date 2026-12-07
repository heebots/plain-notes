# Architecture

Plain Notes is a static web app: HTML, CSS and JavaScript modules with no runtime dependencies and no build step beyond copying files. GitHub Pages serves it at `https://heebots.github.io/plain-notes/app/`. There is no Plain Notes server. Notes are stored in the browser on each device (IndexedDB), and optional sync goes directly from the browser to the user's Google Drive.

| Module | Responsibility |
| --- | --- |
| app/index.html, app/style.css, app/app.mjs | Three-pane UI (menu, note list, editor), autosave, dialogs, panes that fold to a rail, settings, sync status |
| app/boot.mjs | Starts the on-device backend, registers the service worker, then loads the UI |
| app/device-backend.mjs | The on-device vault in IndexedDB. Answers the UI's `fetch('/api/…')` calls inside the page: notes, files, folders, search, Trash, import, export, preferences, sync |
| app/note-format.mjs | Note file format and SHA-256 in pure JavaScript |
| app/markdown.mjs, app/rich-format.mjs, app/table-format.mjs | Markdown rendering and the restricted rich-text schema used by the editor and HTML export |
| app/web-exchange.mjs, app/exchange-shared.mjs, app/import-apps.mjs, app/import-docx.mjs, app/export-render.mjs | Import of Evernote, Notion, Obsidian, Google Keep, Simplenote, Bear and other TextBundle apps, Day One, Word, Markdown, text and HTML; Plain Notes backup and readable exports (folders kept, Markdown front matter) |
| app/web-zip.mjs, app/md5.mjs | Bounded ZIP reading (DecompressionStream) and writing; MD5 for Evernote resource references |
| app/sync-core.mjs, app/drive-client.mjs | Two-way sync engine and a minimal Google Drive v3 client (fetch only) |
| app/web-tokens.mjs | Google sign-in through Google Identity Services (token model; the current token is kept in browser storage until it expires) |
| app/strings.mjs, app/translations.mjs, app/locales/ | Interface text: English and Korean built in, 21 more languages loaded from app/locales/<code>.json when chosen |
| browser-extension/ | Chrome extension that hands a selected excerpt and its link to the app |
| scripts/build-web-app.mjs | Builds `_site`: the website from `site/` and the app under `app/`, with the web manifest (share target) and the service worker |
| site/ | Website pages: home, install guide, privacy policy |

## Storage

IndexedDB has four stores: `files` (path → bytes and hash), `index` (path → hash and size, small), `sync` (one small record per file: `b:<path>` as last synced, `r:<path>` as in Drive, written as a diff) and `meta` (preferences, the rest of the sync state). At start the app reads only `notes/` and `folders/` records; attachments are read when opened or exported. Listing files for sync and counting space use `index`, so neither reads any file. An attachment kept only in Google Drive is a placeholder: its `index` entry is marked `stub`, its record has no bytes, and opening it downloads it from Drive (checked against its SHA-256 name) and keeps it. Databases from earlier versions are indexed once, one record at a time, when the new version first opens.

The vault in IndexedDB uses the same layout as a ZIP backup:

- `notes/<uuid>.md`: one note. The first line holds JSON metadata (title, tags, folder, timestamps, favourite, source link, attachment names, Trash state) in an HTML comment. The rest is the Markdown body.
- `files/<sha256>`: an attachment, content-addressed and checked when read.
- `folders/<sha256>.json`: a folder marker that keeps an empty folder visible.

Every note write carries the revision it was based on (the SHA-256 of the full text). A stale write gets a 409, and the UI keeps the pending edit. Moving to Trash sets a deletion time. Trash older than 30 days is deleted when the app opens and hourly while it stays open. Deleting forever removes the note and any attachments no other note uses. Search runs over the in-memory index of parsed notes.

The browser can clear site storage under pressure or when the user clears site data. The app requests persistent storage (Firefox asks the person to allow it), and Settings explains when browser storage can be erased and suggests a notes folder or Drive sync.

## A notes folder on a computer

On Chrome and Edge on computers, the person can choose a folder (File System Access API). `app/folder-mirror.mjs` writes every change to it in the readable layout used in Drive (`Title.md`, `Folder/Title.md`, `Trash/`, `Attachments/<name>`). It keeps an index (vault path → relative path and hash, `f:` records in the `sync` store), never overwrites a file it did not write, and removes files when notes are deleted. Attachments are kept only in the folder: once written, their browser record becomes a placeholder marked `folder`, and reads go to the folder. IndexedDB keeps the notes' text as the working copy for speed and search. The folder handle is stored in `meta`. After a browser restart the app asks for permission again when the browser requires it, and changes made meanwhile are written once it is granted. If the browser's data is cleared, choosing the same folder again offers to bring the notes back: note files carry their full metadata, and attachments are matched by their SHA-256. Edits made to the files outside Plain Notes are not read back. **Stop using the folder** first copies the attachments kept only in the folder back into the browser (sync waits meanwhile), then forgets the folder; its files stay. To use another folder, the person stops and chooses the new one, which is written in full; moving files between folders was removed because it was too slow with thousands of files. Phones and browsers without the API use browser storage only, and the app explains when that storage can be erased.

## Several tabs

Tabs of Plain Notes share one IndexedDB. Each backend announces the paths it wrote on a `BroadcastChannel`, and the other tabs reload those notes into memory and refresh their list. A Web Lock (`plain-notes-sync`) lets only one tab sync at a time. The others skip that pass and take the result from the channel. Saving a note another tab changed in the meantime is refused by the revision check, and the editor offers to save a copy.

## Offline and install

`build-web-app.mjs` writes `manifest.webmanifest` (standalone display, icons, `share_target`) and `sw.js`, a service worker that caches the app's files under a versioned cache name and serves them cache-first. Every cached file carries its content hash, so installing a new version copies unchanged files from the previous cache and downloads only changed ones. Language files (`locales/`) are cached when first used, not at install. The app therefore opens offline, and a new version replaces the cache on the next visit. When a new version is installed while the app is open, the page shows **A new version of Plain Notes is ready** with a Reload button, which saves the open note first. The page checks for a new version hourly and when it becomes visible again. `share_target` uses GET with `share-title`, `share-text` and `share-url`. The app reads them, removes them from the address bar and opens the capture dialog.

## Import and export

Import parses everything before writing and creates new IDs, even when the same file is imported twice. ENEX supports common ENML formatting, resources, tags, dates and source URLs. Obsidian supports common frontmatter, tags and relative or wiki-style attachments. Notion supports Markdown and HTML pages with local assets. Text formats accept UTF-8 and BOM-marked UTF-16. Limits: 160 MiB per ZIP or ENEX file and 512 MiB per import. A ZIP backup contains the vault layout above. Portable exports render Markdown, text or HTML files.

## Google Drive sync

Every device keeps all notes and folder markers. Attachments from other devices are placeholders until opened, unless the device chooses **Download all attachments to this device**, in which case placeholders are downloaded a batch at a time. **Remove downloaded attachments** turns downloaded attachments that are safely in Drive back into placeholders. **Delete Drive copy** first downloads every placeholder and deletes nothing if that fails, because the Drive copy is then the only copy.

**First sync and after.** The first sync (or one after Drive's change log expired, or after the Plain Notes folder was deleted in Drive) records Drive's change-log position, lists the whole folder, and saves a remote index (path → Drive id, MD5, size, name, folder) and the layout of system folders. Every later sync asks Drive only for changes since the saved position (`changes.list`), applies them to the remote index, and compares local hashes from the `index` store with the base. Only paths that differ are uploaded, downloaded or deleted, and only those are renamed or moved in Drive. An unchanged vault costs one request per sync and reads no file. The saved state is written only when something changed.

For each path, `app/sync-core.mjs` compares the local SHA-256 and the Drive MD5 with the values recorded at that device's last sync.

- **Changes:** a change on one side is copied to the other. When both sides changed, the local version is kept and the remote one is saved as a conflict copy, which is uploaded so every device sees it.
- **Deletions:** a deletion propagates only if the other side is unchanged, and deletions in Drive move files to Drive's trash, restorable for 30 days (only **Delete Drive copy** deletes permanently).
- **Transfers:** six files go at a time (Google Drive allows about three new files per second per account, so a large first upload still takes a while), in the order files, folders, notes. Rate limits and server errors are retried with backoff, every request has a deadline, and progress is saved every 15 seconds so an interrupted first sync continues where it stopped.
- **Readable layout:** in Drive, notes are named after their title inside a folder named after their Plain Notes folder (`Plain Notes/Work/Plan.md`), deleted notes are in `Trash/`, attachments are in `Attachments/` under their own names, and folder markers are in `.plain-notes/`. Each file carries its vault path in `appProperties` (`plainNotesPath`, `plainNotesIn`). After the contents are in sync, a last pass renames and moves Drive files to match titles and folders, keeps names unique within a folder ("Title (2).md"), and moves Drive folders nothing uses any more to Drive's trash. Files from the old layout (`notes/`, `files/` and `folders/` subfolders named by vault path) are still read and are moved into the readable layout by that pass.
- **Access:** Drive access uses only the `drive.file` scope, so the app sees only the "Plain Notes" folder it created.
- **Sign-in:** Google Identity Services issues an access token that lasts about an hour. It is kept in the site's browser storage until it expires (so phones, which close background apps often, do not ask again on every reopen), and the browser holds no refresh token.

## Browser extension

The extension adds **Save selection to Plain Notes** to the context menu. When it is chosen, the extension keeps the selection and page URL briefly in session storage under a random ID, then opens the app with only that ID in the address fragment. A content script that runs only on the app's page asks for the capture. The background worker answers only that page's top frame and deletes the capture. The app shows it for review before saving.
