# Where notes live and how to delete them completely

## Deleting inside the app

- **Move to Trash**: moves the note to Trash on every device. Trash empties itself after 30 days.
- **Delete forever**, **Empty Trash**, or the 30-day expiry: removes the note file, its revision history and attachments no other note uses. When Google Drive sync is on, the file is deleted permanently in Drive (not moved to Drive's trash) and the other devices delete it, with its history and unused attachments, at their next sync.
- **Delete a conflict copy**: removes a reviewed conflict copy on every device.

The app cannot delete exports or backup copies you saved yourself.

## Where notes are

| Location | Contents |
| --- | --- |
| Windows: `%LOCALAPPDATA%\Plain Notes` | `vault` (notes, attachments, history), settings, paired devices, Google Drive connection |
| A vault folder you chose in Settings | That folder |
| Google Drive: **Plain Notes** folder | Everything that syncs |
| Android phone | The app's private storage (excluded from Android backup) |

## Removing the app and the notes

1. **Google Drive copy first** (if you used sync): in the app, **Settings → Sync with Google Drive**, tick **Also permanently delete the copy in Google Drive**, then **Disconnect**. If the app is already gone, delete the **Plain Notes** folder at drive.google.com and empty Drive's trash.
2. **Optional:** remove Plain Notes under [myaccount.google.com/connections](https://myaccount.google.com/connections).
3. **Windows:** Settings → Apps → Installed apps → Plain Notes → Uninstall. At the end the uninstaller asks whether to delete your notes and settings too (default **No**); **Yes** deletes `%LOCALAPPDATA%\Plain Notes`. Delete a vault you moved elsewhere yourself. For the portable ZIP, delete the extracted folder and `%LOCALAPPDATA%\Plain Notes`.
4. **Android:** uninstalling the app deletes the notes on the phone.
5. Repeat on each device.
