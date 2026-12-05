# Plain Notes

[Release readiness](RELEASE-READINESS.md) · [Where notes live and deleting them](docs/DATA-AND-DELETION.md) · [Android emulator testing](docs/ANDROID-EMULATOR.md) · [Code signing](docs/CODE-SIGNING.md) · [Privacy](site/privacy.html) · [Third-party notices](THIRD-PARTY-NOTICES.md)

**Just notes.** Plain Notes is a local-first, MIT-licensed notes app. Notes stay on your devices, with no Plain Notes account or server. Optional sync goes through **your own Google Drive**: every device keeps a full copy, so each one works offline and on its own (see [Sync with Google Drive](#sync-with-google-drive)). [Where notes live and how to delete them](docs/DATA-AND-DELETION.md).

## Get started: the Plain Notes app

Open **[heebots.github.io/plain-notes/app](https://heebots.github.io/plain-notes/app/)** and choose **Install app** (Chrome or Edge on Windows, Mac, Linux and Android; on iPhone and iPad, Safari → Share → **Add to Home Screen**). It gets its own icon and window without an address bar, opens offline, and updates itself. It runs in your browser — nothing to download, no installer for Windows to block.

- Notes are saved **on your device** (inside that browser's storage), not on a website or server. Without sync, clearing the browser's site data deletes them, so turn on **Sync with Google Drive** or export a ZIP backup now and then; the app reminds you. Installing the app (or adding it to the Home Screen) keeps Safari from clearing its storage.
- Google sign-in in the browser lasts about an hour at a time. Sync continues quietly while Google allows it; when Google wants you to confirm, the sync status shows **Check sync** and one tap on **Sync now** continues.
- Uninstall it like any other app (Windows Settings → Apps, or long-press the icon on a phone). The notes saved on that device go with it; the copy in your Drive stays until you delete it.

The Android APK on the release page is the same app as a native wrapper, for people who prefer an APK.

## Advanced: the Windows app

For developers and people who want their notes as **Markdown files in a folder** on disk, plus AI capture and MCP, there is a Windows build on the [release page](https://github.com/heebots/plain-notes/releases). It runs a small local server with the bundled Node.js runtime and shows the same interface in an Edge or Chrome app window.

1. Download **Plain-Notes-Setup-<version>-x64.exe** or the portable **Plain-Notes-<version>-Windows-x64.zip** (unblock the ZIP in its Properties before extracting, then run **Start Plain Notes.cmd**). Check the SHA-256 against the `.sha256` file or run `gh attestation verify <file> --repo heebots/plain-notes`.
2. The installer installs for your user account only (no administrator rights) into `%LOCALAPPDATA%\Programs\Plain Notes` and adds a Start menu entry. It is not code-signed yet, so SmartScreen warns (**More info → Run anyway**) and **Smart App Control blocks it outright**; use the portable ZIP there or the browser app ([docs/CODE-SIGNING.md](docs/CODE-SIGNING.md)).
3. The app opens at a `127.0.0.1` address, which only exists on your computer. **Closing its window stops it** a few seconds later (a reload keeps it running); **Quit Plain Notes** in the sidebar stops it immediately.
4. Remove it from **Settings → Apps → Installed apps → Plain Notes**. The uninstaller asks whether to delete your notes too (default No); Yes also signs this computer out of Google Drive.

For important notes, keep a separate backup and test an import with a small sample first.

## Using the app

- Select **New note** and type directly in the formatted editor. Edits save automatically as Markdown. The toolbar includes underline, text color, inline clear formatting, an editable Markdown table and a to-do table with optional Type and Details. Existing Markdown task lists can still be opened. The footer shows the original creation date. The note list remains sorted by last edit.
- Import preserves creation dates in Plain Notes backups and Evernote ENEX records, and in Markdown frontmatter with a valid created, created_at or date field. TXT and generic HTML use the import time. Notion ZIP dates are kept when a supported page carries equivalent Markdown frontmatter.
- Select **+** next to **Folders** to create a folder. Click a note to select and open it. Use Ctrl-click or Shift-click to select several notes in the visible list. Drag a selected note onto a folder, tag, Favorites or Trash to apply the action to the whole selection. A tag drop adds the tag. Trash drops can be restored from Trash.
- Use **Insert → Insert image** in the toolbar to place a PNG, JPEG, GIF or WebP at the cursor. Use **Add file** to attach files for download.
- Open **Import / Export** below New note. Use **Import** or **Import existing note** in the empty editor to select TXT, HTML, Markdown, ENEX or ZIP files. Use **Import folder** for an Obsidian vault or an unzipped export with linked files. Original files stay where they are.
- **Export selected notes** and **Export all notes** let you choose ZIP backup, Markdown, plain text or HTML. A ZIP backup keeps note properties and referenced attachments. Exporting all skips Trash and empty folders. Portable formats create a standalone file for a single note without attachments, or a ZIP containing the chosen files and attachments.
- Open a note in **Trash** to restore it or choose **Delete forever** and confirm. The Trash list also has **Empty Trash** for permanently deleting all Trash items, including those hidden by a search. Notes in Trash expire 30 days after they were deleted. The Windows app checks at startup and once a minute while running; the browser and Android apps when they open and hourly while open. Permanent deletion removes the note file, its local revision history and any attachments that no other note or saved revision uses; with Google Drive sync it also deletes them permanently in Drive and on your other devices. Exports you saved and copies kept by other sync providers remain outside this cleanup.
- Click the name or icon in the top left to return to **All notes** and clear the selection and search.
- In **Settings**, choose **Language**, **Appearance** or **Editor text size**. English, light mode and Small are the defaults. The interface offers 23 languages, with English fallback for some labels, help and technical errors.
- The first-run display name is optional. Change or clear it under **Settings → Display name**. Interface preferences are saved by the app in `preferences.json` next to `settings.json`.

## Storage and cloud folders (Windows app)

The default vault is **%LOCALAPPDATA%\Plain Notes\vault** on Windows. Settings can open a different absolute local path. To move existing notes, close the app on all devices, copy the entire vault folder, and then open the copied path in Settings. Copying provides a recovery point while you verify the move.

Google Drive for desktop can sync a vault folder you own. Keep the entire vault available offline on every device. Wait for upload and download to finish before editing the same note on another device. Named Markdown conflict files become read-only notes in Plain Notes and can be copied into new notes. If a save detects a changed file, **Save as copy** preserves your edits. The saved history also supports manual recovery. Automatic provider conflict merging and multi-device locking are deferred.

Choose **Use a Google Drive desktop app folder (advanced)** in Settings to configure a synced folder. You do not need this when you use [Sync with Google Drive](#sync-with-google-drive). Direct account sign-in remains experimental. Sign in in the provider's desktop app and select a private, offline-available folder. Choose **Open existing vault** on a second computer after its provider client has downloaded the complete vault. Use **Create new vault** only when starting a separate vault. Plain Notes refreshes changes received by the desktop client while the app is open. The provider app handles sign-in and file transfer. Use multifactor authentication and keep a separate backup.

**History** (in the note's tools menu, Windows app) compares the current body with saved revisions and can recover one into a separate note. To keep the vault light, autosaves within a 10-minute editing window collapse into two snapshots: the first and the latest. The latest saved version is always in history, so a sync client that overwrites the note cannot lose it. Moving a note to or from Trash starts a new window, and each note keeps its newest 20 snapshots. The app can flag a possible parallel edit when both branches and their common ancestor are present in the vault history.

## Sync with Google Drive

Open **Settings → Sync with Google Drive → Connect Google Drive** (or choose it on first run) and sign in to Google. Plain Notes creates one folder, **Plain Notes**, in your Drive and can see nothing else there (it uses Google's `drive.file` permission). Every device keeps a full copy of the notes, so each device works offline and the computer does not need to stay on.

Sync is automatic, with no button to press: a few seconds after an edit, every minute, and when you come back to the window. The status at the bottom of the sidebar (**Synced · just now**, **Syncing…**, **Check sync**) opens the sync details; changes from other devices appear in the list and in the open note on their own. **Sync now** is there for an immediate check.

- Editing the same note on two devices never loses either version: one is kept and the other is saved as a read-only conflict copy that both devices see. Copy what you need, then delete the copy.
- Deleting a note forever deletes it everywhere: on this device, permanently in Drive, and on your other devices, together with its history and unused attachments.
- **Disconnect** (under **Manage sync**) stops sync on this device and withdraws its Google sign-in. Tick **Also permanently delete the copy in Google Drive** to remove the Drive folder for all devices; the notes on each device stay.
- Revision history stays in the Windows app that made it; the browser and Android apps show the latest version.

Your own builds and forks need their own Google Cloud OAuth clients (web, desktop, Android); see [docs/GOOGLE-DRIVE-SETUP.md](docs/GOOGLE-DRIVE-SETUP.md). The browser app is built with `node scripts/build-web-app.mjs` (client ID in `scripts/web-app.config.json`) and tested with `npm run test:web`.

### Android app

The Android app (Android 10 or later) bundles the same interface and stores notes on the phone, so it works offline. Connect Google Drive in its Settings to share notes with your computer. Download **Plain-Notes-<version>-android.apk** from the release page, compare its SHA-256 with the published value, allow installation from your browser or file manager when Android asks, and open it. Updates install over the old version and keep the notes. Uninstalling the app deletes the notes stored on the phone; they are excluded from Android backup and device transfer. Work-managed phones often block APK installs ("Action not allowed"); test with a personal phone or the [Android emulator](docs/ANDROID-EMULATOR.md) instead. See [android/README.md](android/README.md) for building and signing.

### Advanced: use this computer from a browser elsewhere

Without Google Drive, the computer running Plain Notes can also serve another computer's browser or an iPhone through an HTTPS reverse proxy you control (for example [Tailscale](https://tailscale.com) Serve: `tailscale serve --bg --https=443 http://127.0.0.1:43149`). Enter that address under **Settings → Other devices**, allow access, and choose **Pair a device**; the other device opens the address and enters the 10-minute code. Paired devices can read and edit notes but cannot change the vault location, stop the app or manage devices, and can be removed at any time. The app itself never listens on the network; the proxy must point at port 43149, never at 43147. This mode needs the computer to be on.

## AI capture and MCP

The bundled Chrome extension saves selected text and a source link from ordinary websites and web-based AI conversations. Start Plain Notes on its default address, open `chrome://extensions`, enable Developer mode, and use **Load unpacked** on the extracted **browser-extension** folder. Select text on a webpage, right-click **Save selection to Plain Notes**, and review it before saving. The capture is held briefly in the extension's session storage. The browser address contains only an opaque request ID.

A compatible **local stdio MCP client** can create notes from summaries it supplies. Add a local server like this, adapting the paths to your machine and the configuration format to your client.

~~~json
{
  "mcpServers": {
    "plain-notes": {
      "command": "C:\\Plain Notes\\runtime\\node.exe",
      "args": ["C:\\Plain Notes\\src\\mcp.mjs"],
      "env": { "PLAIN_NOTES_VAULT": "C:\\My Vault" }
    }
  }
}
~~~

Source checkouts can use the absolute path of a system Node 24 executable. **save_conversation** accepts **scope** (excerpt or thread), **summary**, **source**, and optional **title**, with **excerpt** required for excerpt scope. Enable **search_notes** and **read_note** separately by setting `PLAIN_NOTES_MCP_READ=1`. An AI client can receive notes it reads, so use a test vault to verify the configuration. Integration tests exercise stdio directly. Client-specific compatibility needs validation.

## Run and build from source

Use the Node version pinned in **.node-version**. On Windows, **Start Plain Notes.cmd** also works if Node 24 is already on PATH.

~~~powershell
node src/launch.mjs --open
npm ci
npm run check
npm run typecheck
npm test
pwsh -NoProfile -File scripts/build-windows.ps1
~~~

Run the commands from the project folder. The runtime uses only Node built-ins. npm installs development tooling. The Windows build verifies the pinned Node archive SHA-256 and produces the portable ZIP and its checksum under **dist/**. For an offline build, pass **-NodeArchive** with a previously verified Node Windows x64 ZIP. The Windows build also produces the installer when Inno Setup 6 is installed (`choco install innosetup`), and signs it when `WINDOWS_CERTIFICATE_PATH` and `WINDOWS_CERTIFICATE_PASSWORD` are set. The application uses port 43147 by default (43148 if another program holds it) and 43149 for other devices. `node src/launch.mjs --background` starts the app without opening a window.

For the browser smoke tests, run **npx playwright install chromium** once, then **npm run test:e2e** and **npm run test:extension**. They use isolated temporary vaults and block non-loopback requests. GitHub Actions builds the Windows installer, the portable ZIP and the Android APK; **Create draft release** attaches them, with SHA-256 files, to a draft release.

The draft website is in **site/**. Open its index.html in a browser or run **node scripts/site.mjs** for a local preview. [Architecture](ARCHITECTURE.md) · [Decisions and open items](DECISIONS.md) · [Contributing and first GitHub setup](CONTRIBUTING.md) · [Security](SECURITY.md) · [Roadmap](ROADMAP.md)

