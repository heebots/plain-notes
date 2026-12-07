# Technical decisions and open items

| Decision | Rationale and follow-up |
| --- | --- |
| A web app instead of installers | Unsigned Windows installers are blocked by Smart App Control, and work-managed Android phones block APKs. An installable web app needs no download, runs on Windows, Mac, Linux, Android and iPhone, works offline and updates itself. The Windows app, the Android APK and the MCP server were removed in 0.5. |
| Notes in the browser's storage | IndexedDB keeps notes on the device with no account. The File System Access API (notes in a folder you choose) was considered and not adopted: it works only in Chromium browsers on computers and needs a permission prompt each session. Backups and Drive sync cover recovery. |
| Sync through the user's own Google Drive | No Plain Notes server or account, no hosting costs, and the user owns the copy. `drive.file` limits access to the app's own folder. Other providers (Dropbox, OneDrive) could use the same sync engine. |
| DOM, CSS and checked JavaScript | No front-end framework, bundler or runtime dependency. TypeScript `checkJs` covers the app and scripts. |
| Inline rich-text editing over Markdown | Formatting is shown and edited in one surface. Markdown remains the stored format, and marked HTML blocks carry what Markdown cannot. CommonMark parity and find/replace are open. |
| AI capture without MCP | The Chrome extension covers AI chats in the browser, and the Android share target covers AI apps on Android. iPhone and desktop AI apps use copy and paste. A Drive-based MCP tool that writes notes into the Plain Notes folder is a possible later addition. |
| A readable Drive folder | People should be able to open their notes without Plain Notes. In Drive, files are named after titles and folders; the vault path travels in `appProperties`, so sync never depends on names. The device copy and ZIP backups keep the stable `notes/<uuid>.md` layout, which survives renames and duplicate titles. |
| Languages loaded on demand | English and Korean are built in; the other 21 languages are JSON files fetched when chosen and cached for offline use, so the app stays small. A test keeps every language complete. |
