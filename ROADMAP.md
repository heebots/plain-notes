# Roadmap

## Now (0.3 alpha)

- Local Markdown notes on Windows and Android, offline, with attachments, search, history, import and export.
- Sync through the user's own Google Drive (`drive.file`), automatic and visible, with conflict copies and deletion that reaches every device.
- Windows installer and portable ZIP; release-signed Android APK; draft releases built by GitHub Actions.

## Before public beta

1. **Publish the Google app** (leave testing mode: 100-user cap and seven-day sign-in expiry) and the website with its privacy policy.
2. **Code-sign the installer and uninstaller** through SignPath Foundation so Smart App Control allows them ([docs/CODE-SIGNING.md](docs/CODE-SIGNING.md)).
3. **Device validation.** Android sync on an emulator and a personal phone ([docs/ANDROID-EMULATOR.md](docs/ANDROID-EMULATOR.md)); clean Windows 10/11 install, upgrade and removal; two-device conflict, offline and deletion checks.
4. **Reach work-managed phones.** Evaluate Google Play internal testing or a web app (PWA) build of the Android interface, since managed phones block APK installs.
5. Issue templates, known-limitations list and release-notes subscription.

## Toward 1.0

- Independent security review of sync, import parsers and remote access; fuzz the ZIP and ENEX readers.
- Optional end-to-end encryption of the Drive copy with user-held recovery.
- Signed automatic updates.
- Undo/redo across all editor actions, find and replace.
- Performance with thousands of notes and gigabytes of attachments.

## Later

- Browser and AI capture: validate the Chrome extension and MCP with named clients.
- macOS and Linux (Tauri wrapper or similar) and iOS once the format and sync have settled. The Node.js 24 runtime requires macOS 13.5 or later.
