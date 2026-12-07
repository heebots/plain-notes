# Where notes live and how to delete them completely

## Where notes are

| Location | Contents |
| --- | --- |
| A computer, in the folder you chose (Chrome or Edge) | Notes as `Title.md` / `Folder/Title.md`, `Trash/`, `Attachments/` (attachments are kept only here) |
| Each device, inside the browser's storage for `heebots.github.io` | Notes, settings and sync bookkeeping; on phones also the attachments |
| Your Google Drive: the **Plain Notes** folder (only if you connect sync) | The copy your devices use to exchange notes, as ordinary files: `<Title>.md` and `<Folder>/<Title>.md` for notes, `Trash/` for notes in Trash, `Attachments/` for attachments, `.plain-notes/` for folder markers |

With sync on, attachments that came from your other devices stay in Drive until you open them (or until you choose **Download all attachments to this device**). **Remove downloaded attachments** in the sync window removes downloaded attachments that are safely in Drive; they download again when opened. The website and GitHub never receive your notes. Each note in Drive is Markdown; its first line is a comment with the note's details (title, folder, tags, dates), which Markdown viewers hide. Images inside a note point to the attachment by its ID, so they show as links outside Plain Notes; the files themselves are in `Attachments/`. If you installed the app with **Install as an app**, it still uses the same browser storage (and the same notes folder, if you chose one).

## Deleting inside the app

- **Delete** moves the note to Trash on every synced device, where it can be restored. Notes in Trash are deleted for good after 30 days. The app checks when it opens and hourly while it stays open.
- **Delete forever**, **Empty Trash** and the 30-day expiry remove the note and any attachments no other note uses. With sync on, the files in Drive go to **Drive's trash** (Google deletes them for good after 30 days), and your other devices delete the note at their next sync. To undo, restore the files from drive.google.com → Trash; the note comes back on every device.
- **Delete a conflict copy** removes a reviewed conflict copy on every device.

The app cannot delete exports or backups you saved yourself.

## Turning sync off

- **Disconnect** stops sync on this device and signs it out of Google. The notes stay on this device and in Drive.
- **Delete Drive copy** first shows a confirmation that explains what happens. It deletes Plain Notes' own files one by one, then its folders from the deepest up. With the `drive.file` scope the app cannot see or delete files it did not create, and Drive refuses to delete a folder that still holds such files; those files and the folders around them stay, and the app says so.
  - It permanently deletes the **Plain Notes** folder in your Drive.
  - The notes saved on this device stay, and sync turns off here.
  - Notes on your other devices stay there too, but those devices stop syncing.
  - Connecting again starts a new Drive folder from that device's notes.
  - The Drive copy cannot be restored, so export a backup first if you want one.
  - Attachments a device never opened exist only in Drive. This device downloads its missing ones before deleting, and deletes nothing if it cannot; other devices lose the attachments they never opened.

## Removing everything

1. **Drive copy:** in the app, open **Settings → Sync with Google Drive → Delete Drive copy** and confirm. If the app is already gone, delete the **Plain Notes** folder at drive.google.com and empty Drive's trash.
2. **Google access:** **Disconnect** signs the device out. To remove the app's access to your account completely, remove Plain Notes under [myaccount.google.com/connections](https://myaccount.google.com/connections).
3. **A notes folder on a computer:** delete the folder yourself; Plain Notes never deletes it. **Settings → Stop using the folder** stops writing to it.
4. **Each device:**
   - Uninstall the app if you created a shortcut (Windows Settings → Apps, or long-press the icon on a phone).
   - Clear the site data for `heebots.github.io`: in Chrome or Edge, open Settings → Privacy → Site data, search for the site and delete it; in Safari, use Settings → Safari → Advanced → Website Data.
   - This deletes the notes saved on that device.
