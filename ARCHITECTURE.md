# Architecture

Plain Notes runs in a regular browser against a local Node.js process. It binds to IPv4 loopback and neither requires internet access nor operates a remote API.

| Module | Responsibility |
| --- | --- |
| app/ | DOM-based three-pane UI, autosave sequencing, accessible controls, basic Markdown preview and localization |
| src/launch.mjs and src/server.mjs | Loopback launcher, API routing, upload bounds and per-launch browser session token |
| src/vault.mjs | Markdown serialization, revision checks, history snapshots, attachment integrity and SQLite FTS5 indexing |
| src/exchange.mjs and src/zip.mjs | Import adapters and bounded ZIP handling |
| src/settings.mjs | Local device settings and selected vault path |
| src/ai.mjs and src/mcp.mjs | Capture validation and optional stdio MCP bridge |
| app/note-format.mjs | Note file format shared by desktop, Android and sync (pure JavaScript, including SHA-256) |
| app/sync-core.mjs, app/drive-client.mjs | Two-way sync engine and minimal Google Drive v3 client (fetch only) |
| app/device-backend.mjs | The Android app's on-device vault (IndexedDB) answering the same /api routes |
| src/sync.mjs, src/google-auth.mjs | Desktop Google sign-in (PKCE, loopback) and sync scheduling |
| src/remote.mjs | Remote access for paired devices: HTTPS reverse-proxy origin, pairing codes, hashed device credentials, per-device session tokens |
| android/ | Android shell app: WebView restricted to the configured HTTPS origin, file chooser, downloads |
| installer/ | Inno Setup script for the per-user Windows installer |
| site/ | Buildless GitHub Pages draft |

## Canonical storage

The browser editor serializes ordinary blocks as Markdown and uses marked HTML blocks for structures that need more attributes, including merged cells, styled text and captioned images. The shared rich-format module restricts tags, attributes, URLs and CSS properties for both the editor and standalone HTML export. Clipboard HTML is parsed in an inert template and rebuilt using that schema. The editor uploads clipboard image bytes and stores local attachment hashes. It does not fetch remote image URLs.

The vault contains notes/<uuid>.md, files/<sha256>, history/<uuid>.<revision>.md and folders/<sha256>.json. The first line of each Markdown file stores JSON metadata in an HTML comment. The rest is the Markdown body. Metadata stores title, tags, logical folder, timestamps, favorite state, source link, attachment display names and trash state. The UUID is independent of title and folder. Attachments are content-addressed and validated when opened or exported. A folder marker stores its logical name and keeps the folder visible even when empty. Moving a note updates its folder metadata using the normal revision check.

A write is staged in the destination directory, flushed and renamed over the old file. Revisions are SHA-256 hashes of the complete text. Every save also writes the new revision to history, and the on-disk revision is kept before it is overwritten. Within a 10-minute editing window only the first and latest snapshots remain: an autosave deletes the previous intermediate snapshot it wrote, and its parentRevision skips over it. Moving a note in or out of Trash starts a new window. Each note keeps its newest 20 snapshots. The in-memory search index is updated row by row; a directory scan reuses parsed notes whose size and modification time are unchanged. If the on-disk revision changes before saving, the API returns 409. The UI retains the pending edit and offers to create a separate note. External writes still have a small check-to-rename race and sync providers can overwrite a canonical file without creating a named copy.

Moving a note to Trash sets its deletion timestamp. Restoration clears it. A successful server start and a one-minute timer check for expired Trash entries. Legacy entries receive a timestamp when first checked. Immediate and automatic permanent deletion verify the canonical note revision and remove its revision files and Markdown file. Attachment blobs can be shared between notes and remain in the vault. Provider copies and backups follow their own retention policies.

The index lives in memory and is recreated from Markdown. On each list/read the vault rescans top-level note files. When revisions change, SQLite updates its FTS5 unicode61 and trigram tables in a transaction. A short literal search fallback covers strings too short for the trigram tokenizer. This favors portability and recovery over performance in very large vaults.

To recover a history version, close the app and copy a history Markdown file to a safe temporary location. Import that copy to create a distinct note. Importing a Plain Notes Markdown file with attachments requires the matching blobs to be present in the active vault or an accompanying ZIP. Alternatively, place the copied Markdown file alongside the vault notes under a distinct non-UUID filename to view it as a read-only sync copy.

## Import and export

Import stages parsing and attachment identification before writing. It never writes to selected source files and creates new IDs even when importing the same file twice. If disk I/O fails partway through, completed notes stay saved. Batch import therefore is not all-or-nothing. Stage any important migration in an empty vault and keep the source export.

- ENEX imports common ENML formatting, resource blobs, tags, timestamps and source URLs. MD5 matches Evernote's resource reference only. Stored blobs use SHA-256.
- Obsidian Markdown supports common scalar frontmatter, inline/list tags and resolvable relative and wiki-style attachments. Dataview, Canvas and full YAML are outside the alpha.
- Notion ZIP supports Markdown and HTML pages, a single additional ZIP level, and resolvable local assets. CSV databases and Notion-specific metadata outside supported page markup are omitted.
- Text formats support UTF-8 and BOM-marked UTF-16. HTML conversion preserves a subset of text, headings, lists, emphasis and links.
- ZIP export streams canonical Markdown and referenced blobs through a single-use download link, so the browser writes large backups straight to disk. Exporting all skips Trash and empty folders. Import still accepts folder markers from older ZIP backups. Copy the vault folder for a byte-for-byte backup that includes history and unreferenced blobs.

## AI integration

The browser form and MCP use the same capture service. An external AI supplies the summary and conversation URL. The stdio subprocess supports the handshake-era MCP tool subset and exposes search, read and create. The note content is treated as data in tool responses. The HTTP UI and MCP use the same physical storage with separately rebuilt indexes. [MCP stdio transport](https://modelcontextprotocol.io/specification/2025-11-25/basic/transports)


## Remote access

The app listens only on loopback. Port 43147 serves the local window and refuses any request that carries reverse-proxy headers. When the user enables access from other devices, a second loopback listener (43149) opens for the user's HTTPS reverse proxy (Tailscale Serve, Caddy, Cloudflare Tunnel). Every request on it must carry a paired device cookie (`HttpOnly; Secure; SameSite=Strict`, 256-bit secret stored as a SHA-256 hash in `remote.json`). Unpaired requests receive only the pairing page. Pairing codes are 8 characters from a 31-symbol alphabet, valid for 10 minutes and for five wrong attempts. The app page served to a device carries a per-device session token (HMAC of the device id) that API calls must echo, and state-changing requests must come from the configured origin. Paired devices cannot change the vault, read its path, quit the app or manage devices. Idle shutdown is disabled while remote access is on.

## Google Drive sync

Every device keeps a complete vault. `app/sync-core.mjs` compares, per path (`notes/*.md`, `files/<sha256>`, `folders/<sha256>.json`), the local SHA-256 and the Drive MD5 with the values recorded at that device's last sync. Changes on one side are copied to the other; changes on both sides keep the local version and save the remote one as a conflict copy (`notes/<id> (conflict from Drive …).md`), which is uploaded so every device sees it; a deletion propagates only if the other side is unchanged. Attachments are content-addressed and verified on download. Deletions in Drive are permanent. The desktop store hashes files with a size/mtime cache and removes local history when a note is deleted elsewhere. The Android app runs the same engine against IndexedDB. Drive access uses only the `drive.file` scope; the desktop app and the Android app must share one Google Cloud project.
