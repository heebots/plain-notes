# Private beta validation

## Real-device checks

- **December 4, 2026, 0.3.0-alpha.1 (Windows app and APK, since removed).** The unsigned Windows installer was blocked by Smart App Control, and a work-managed Samsung phone refused the APK. The portable Windows build synced with Google Drive. These results led to the web app.
- **December 5, 2026, 0.4.0-alpha.2 web app.** Opened from GitHub Pages on Windows. The first sync of about 2,700 files was slow before parallel transfers; 0.4.0-alpha.2 added parallel transfers, progress and resumable checkpoints.

## Still to check on real devices

The web app on Chrome and Edge (Windows, Mac), Chrome on Android, and Safari on iPhone. On each:
- install it with **Create shortcut**;
- connect Drive and sync with another device;
- check offline use, conflict copies, Trash and the 30-day purge, and **Delete synced notes**;
- check import and export, the Chrome extension, and the Android share menu.
