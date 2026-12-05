# Roadmap

## Now (0.5 alpha)

- Interface in 23 languages; Drive folder readable as ordinary files.

- The Plain Notes web app: installable, offline, on any device with a modern browser. No sign-in.
- Notes on the device, with attachments, search, folders, tags, Trash, import and export.
- Sync through the user's own Google Drive (`drive.file`), automatic and visible, with conflict copies and deletion that reaches every device.
- Saving from Chrome (extension) and from Android apps (share menu).

## Before public beta

1. **Device validation.** Install on Windows (Chrome, Edge), Mac, Android and iPhone. On each, sync two devices, check offline use, conflict copies, deletion and **Delete synced notes**, and import and export.
2. Publish the Chrome extension in the Chrome Web Store so it no longer needs Developer mode.
3. A small beta: 10 to 30 people for a few weeks without data loss.

Done for the beta: update notice, issue forms, the known-limitations list on the website, every menu in 23 languages, a readable Drive folder.

## Toward 1.0

- Independent security review of sync and the import parsers; fuzz the ZIP and ENEX readers.
- Optional end-to-end encryption of the Drive copy with user-held recovery.
- Revision history.
- Images inside notes that also show when the Drive file is opened outside Plain Notes.
- Undo and redo across all editor actions; find and replace.
- Performance with thousands of notes and gigabytes of attachments.

## Later

- A Drive-based MCP tool so desktop AI apps can save notes.
- Other sync providers.
