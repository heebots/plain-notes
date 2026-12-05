# Roadmap

## Now (0.3 alpha)

- Local Markdown notes on Windows and Android, offline, with attachments, search, history, import and export.
- Sync through the user's own Google Drive (`drive.file`), automatic and visible, with conflict copies and deletion that reaches every device.
- The browser app (installable PWA) on the website as the main way to use Plain Notes on any device; Windows build and Android APK for advanced use.

## Before public beta

1. **Code-sign the Windows build's installer and uninstaller** through SignPath Foundation so Smart App Control allows them ([docs/CODE-SIGNING.md](docs/CODE-SIGNING.md)).
2. **Device validation.** the browser app installed on Windows, Android and iPhone; the Android APK on an emulator ([docs/ANDROID-EMULATOR.md](docs/ANDROID-EMULATOR.md)); clean Windows 10/11 install, upgrade and removal; two-device conflict, offline and deletion checks.
3. Issue templates, known-limitations list and release-notes subscription.

## Toward 1.0

- Independent security review of sync, import parsers and remote access; fuzz the ZIP and ENEX readers.
- Optional end-to-end encryption of the Drive copy with user-held recovery.
- Signed automatic updates.
- Undo/redo across all editor actions, find and replace.
- Revision history in the browser and Android apps.
- Performance with thousands of notes and gigabytes of attachments.

## Later

- Browser and AI capture: validate the Chrome extension and MCP with named clients.
- macOS and Linux (Tauri wrapper or similar) and iOS once the format and sync have settled. The Node.js 24 runtime requires macOS 13.5 or later.
