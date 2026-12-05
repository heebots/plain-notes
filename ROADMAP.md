# Roadmap

## Now (0.5 alpha)

- The Plain Notes web app: installable, offline, on any device with a modern browser. No sign-in.
- Notes on the device, with attachments, search, folders, tags, Trash, import and export.
- Sync through the user's own Google Drive (`drive.file`), automatic and visible, with conflict copies and deletion that reaches every device.
- Saving from Chrome (extension) and from Android apps (share menu).

## Before public beta

1. **Device validation.** Install on Windows (Chrome, Edge), Mac, Android and iPhone. On each, sync two devices, check offline use, conflict copies, deletion and **Delete synced notes**, and import and export.
2. Publish the Chrome extension in the Chrome Web Store so it no longer needs Developer mode.
3. A notice when a new version of the app is ready ("Reload to update").
4. Issue templates, a known-limitations list and release notes.

## Toward 1.0

- Independent security review of sync and the import parsers; fuzz the ZIP and ENEX readers.
- Optional end-to-end encryption of the Drive copy with user-held recovery.
- Revision history.
- Undo and redo across all editor actions; find and replace.
- Performance with thousands of notes and gigabytes of attachments.

## Later

- A Drive-based MCP tool so desktop AI apps can save notes.
- Other sync providers.
