# Plain Notes

[Release readiness (한국어)](PUBLIC-RELEASE.ko.md) · [시작하기 (한국어)](START-HERE.ko.md) · [Third-party notices](THIRD-PARTY-NOTICES.md) · [Beta validation](BETA-VALIDATION.md)

**Just notes. Connected to AI.** Plain Notes is a local-first, MIT-licensed notes app. Notes are Markdown files you control. The app runs on your own Windows computer, offline, with no account or hosted service. Your phone and other computers can use the same notes through your own computer (see [Use from other devices](#use-from-other-devices)).

## Windows quick start

1. Download **Plain-Notes-Setup-<version>-x64.exe** from the release page and check its SHA-256 against the `.sha256` file next to it.
2. Run the installer. It installs for your user account only (no administrator rights) into `%LOCALAPPDATA%\Programs\Plain Notes` and adds a Start menu entry. Optional: a desktop icon, and starting Plain Notes in the background at sign-in (only needed when other devices use this computer).
3. Open **Plain Notes** from the Start menu. It opens in an Edge or Chrome app window. Choose **Quit Plain Notes** at the bottom of the sidebar to stop it; otherwise it stops by itself about 15 minutes after its last window closes (unless other devices are allowed).
4. Remove it from **Settings → Apps → Installed apps → Plain Notes**. Your notes in `%LOCALAPPDATA%\Plain Notes` are kept.

A portable ZIP (**Plain-Notes-<version>-Windows-x64.zip**, run **Start Plain Notes.cmd**) is also published for people who prefer not to install. Both include the Node.js runtime. Until releases are code-signed, Windows SmartScreen may warn about an unknown publisher. For important notes, keep a separate backup and test an import with a small sample first.

## Using the app

- Select **New note** and type directly in the formatted editor. Edits save automatically as Markdown. The toolbar includes underline, text color, inline clear formatting, an editable Markdown table and a to-do table with optional Type and Details. Existing Markdown task lists can still be opened. The footer shows the original creation date. The note list remains sorted by last edit.
- Import preserves creation dates in Plain Notes backups and Evernote ENEX records, and in Markdown frontmatter with a valid created, created_at or date field. TXT and generic HTML use the import time. Notion ZIP dates are kept when a supported page carries equivalent Markdown frontmatter.
- Select **+** next to **Folders** to create a folder. Click a note to select and open it. Use Ctrl-click or Shift-click to select several notes in the visible list. Drag a selected note onto a folder, tag, Favorites or Trash to apply the action to the whole selection. A tag drop adds the tag. Trash drops can be restored from Trash.
- Use **Insert → Insert image** in the toolbar to place a PNG, JPEG, GIF or WebP at the cursor. Use **Add file** to attach files for download.
- Open **Import / Export** below New note. Use **Import** or **Import existing note** in the empty editor to select TXT, HTML, Markdown, ENEX or ZIP files. Use **Import folder** for an Obsidian vault or an unzipped export with linked files. Original files stay where they are.
- **Export selected notes** and **Export all notes** let you choose ZIP backup, Markdown, plain text or HTML. A ZIP backup keeps note properties and referenced attachments. Exporting all skips Trash and empty folders. Portable formats create a standalone file for a single note without attachments, or a ZIP containing the chosen files and attachments.
- Open a note in **Trash** to restore it or choose **Delete forever** and confirm. The Trash list also has **Empty Trash** for permanently deleting all Trash items, including those hidden by a search. Notes in Trash expire 30 days after they were deleted. Plain Notes checks at startup and once a minute while running. Permanent deletion removes the note file, its local revision history and any attachments that no other note or saved revision uses. Exports and copies kept by sync providers remain outside this cleanup.
- Click the name or icon in the top left to return to **All notes** and clear the selection and search.
- In **Settings**, choose **Language**, **Appearance** or **Editor text size**. English, light mode and Small are the defaults. The interface offers 23 languages, with English fallback for some labels, help and technical errors.
- The first-run display name is optional. Change or clear it under **Settings → Display name**. Interface preferences are saved by the app in `preferences.json` next to `settings.json`.

## Storage and cloud folders

The default vault is **%LOCALAPPDATA%\Plain Notes\vault** on Windows. Settings can open a different absolute local path. To move existing notes, close the app on all devices, copy the entire vault folder, and then open the copied path in Settings. Copying provides a recovery point while you verify the move.

Google Drive for desktop can sync a vault folder you own. Keep the entire vault available offline on every device. Wait for upload and download to finish before editing the same note on another device. Named Markdown conflict files become read-only notes in Plain Notes and can be copied into new notes. If a save detects a changed file, **Save as copy** preserves your edits. The saved history also supports manual recovery. Automatic provider conflict merging and multi-device locking are deferred.

Choose **Google Drive desktop folder** in Settings to configure a synced folder. Direct account sign-in remains experimental. Sign in in the provider's desktop app and select a private, offline-available folder. Choose **Open existing vault** on a second computer after its provider client has downloaded the complete vault. Use **Create new vault** only when starting a separate vault. Plain Notes refreshes changes received by the desktop client while the app is open. The provider app handles sign-in and file transfer. Use multifactor authentication and keep a separate backup.

**History** (in the note's tools menu) compares the current body with saved revisions and can recover one into a separate note. To keep the vault light, autosaves within a 10-minute editing window collapse into two snapshots: the first and the latest. The latest saved version is always in history, so a sync client that overwrites the note cannot lose it. Moving a note to or from Trash starts a new window, and each note keeps its newest 20 snapshots. The app can flag a possible parallel edit when both branches and their common ancestor are present in the vault history.

## Use from other devices

Plain Notes has no cloud service. Instead, the computer that runs Plain Notes serves your phone and other computers, through an HTTPS address that you control. The app itself never listens on the network: a reverse proxy on the same computer receives the HTTPS connection and forwards it to a separate loopback port on which every request must come from a paired device.

The simplest setup uses [Tailscale](https://tailscale.com) (free for personal use), which connects only your own devices and provides a valid HTTPS certificate:

1. Install Tailscale on the computer running Plain Notes and on your phone, and sign in to the same account on both. In the Tailscale admin console, enable **MagicDNS** and **HTTPS certificates**.
2. On the computer, run once in a terminal: `tailscale serve --bg --https=443 http://127.0.0.1:43149`. Tailscale shows the address, for example `https://my-pc.tail1234.ts.net`.
3. In Plain Notes, open **Settings → Other devices**, enter that address, tick **Allow access from other devices**, and choose **Save**. The status line confirms the port (43149) the proxy should point at.
4. Choose **Pair a device**. A code such as `ABCD-2345` appears for 10 minutes.
5. On the phone, install the Plain Notes Android app (below), enter the same address, and type the code. Another computer can simply open the address in a browser and pair the same way.

Paired devices are listed under **Settings → Other devices** and can be removed at any time; a removed device must pair again. Paired devices can read and edit notes, import and export, but cannot change where the vault is stored, see its path, stop the app, or manage other devices. Caddy, nginx or Cloudflare Tunnel also work if they forward HTTPS to `127.0.0.1:43149`; never point a proxy at the local port 43147, which refuses proxied requests. Keep the computer awake and Plain Notes running (the installer's "start at sign-in" option helps) while other devices use it.

### Android app

The Android app (Android 10 or later) is a thin shell around the same web interface: it stores no notes itself, only the address of your computer and its device pairing. Download **Plain-Notes-<version>-android.apk** from the release page, compare its SHA-256 with the published value, allow installation from your browser or file manager when Android asks, and open it. Updates are installed the same way and keep the pairing. See [android/README.md](android/README.md) for building and signing.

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

