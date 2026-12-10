# Changelog

## 0.5.0-alpha.38

- **Typing on a phone is no longer interrupted.** Once the hour-long Google sign-in ran out, every automatic sync (a few seconds after each edit) tried to renew it with a Google window over the app, which closed the keyboard mid-word. Automatic syncs now never open Google sign-in: the sync status shows **Check sync**, and one tap on **Sync now** renews it. A sign-in problem is no longer shown as being offline.
- **Opening a note no longer selects it.** Selection (Ctrl or Shift click, a long press) is for acting on several notes, and ends once the action is done; a menu opened on one note does not leave it selected. Ctrl-click after opening a note selects both.
- **Folders and tags can be renamed and deleted:** the **⋯** next to each (or a right-click) offers Rename, Delete folder (keeping its notes) and Delete folder and its notes (to Trash, restorable). Renaming to an existing name joins the two.
- **A note's folder is picked from a menu**, with **New folder…** at the end. Typing a folder name saved every half-typed name, which left notes and folders in two places.
- **Notes folder on a computer, faster:** files are written six at a time, folders are opened once instead of for every file, and with Drive sync every attachment is fetched in back-to-back batches instead of 200 per sync. A folder left empty by a rename or delete is removed (unless it holds the person's own files), so it does not come back.

## 0.5.0-alpha.37

- **The website in six languages:** English, Korean, Japanese, Simplified Chinese, Spanish and German. The site opens in English; the 🌐 menu at the top switches language. Translated privacy policies say that the English text is the reference. The English pages stay the only source: translations live in `site/i18n/`, and a test fails when English text has no translation.
- Status on the website: real use with a collection of several gigabytes is now listed under Still to do.
- Publishing the website now runs every CI check (syntax, licenses, types) and only runs from `main`.
- docs/GOOGLE-DRIVE-SETUP.md describes the current, readable Drive layout.

## 0.5.0-alpha.36

- Offline, the sync status shows a hollow grey dot instead of the green one used for "synced".

## 0.5.0-alpha.35

- **Offline is recognised from sync itself.** Safari can report being online in airplane mode; when Google can't be reached at all, the status now says **Offline** instead of a sync problem, and the next successful sync clears it.
- **Attachments open on iPhone and iPad.** A new view opened as an empty page there, so a tap on an attachment now opens a small window whose **Open or save…** button shows the share sheet: open the file, save it to Files or send it to another app.
- **Android home-screen icon back to its earlier size,** which looked right for the installed app. The guide now says to choose **Install** rather than Create shortcut: a shortcut opens in a Chrome tab, and Chrome puts its badge over the icon.

## 0.5.0-alpha.34

- **Opening never waits forever.** Safari on iPhone and iPad can leave the first storage request after a launch or reload unanswered; Plain Notes now wakes it up and asks again. If opening still takes more than 20 seconds, the start screen says at which step it stopped and offers **Try again**.
- **Attachments waiting in the notes folder are no longer hidden.** When the browser may not read the notes folder (its permission lapsed after a restart), attachments kept only there can't be sent to Google Drive, so other devices can't show them. The sync window and the folder notice now say how many are waiting, and that choosing **Allow** sends them with the next sync.
- Roadmap: the website in the main languages before the public announcement, and a two-way notes folder later.

## 0.5.0-alpha.33

- **Connecting again says it is comparing.** After Disconnect and Connect (or when Drive's change log has expired), the first sync compares this device's notes with Drive one by one and transfers only what differs. The status now reads "Syncing… comparing with Google Drive 300 / 1,283" instead of counting notes as if all were being downloaded again.

## 0.5.0-alpha.32

- Website: a favicon on every page, and a slightly smaller disk beside the name.
- README and release readiness brought up to date (headline, why Plain Notes exists, the files in `app/`, devices tested, known limitations).
- The note list's footer and the status bar under the note have the same height, so their top lines meet when each holds one line.

## 0.5.0-alpha.31

- **Sync no longer stays on "Check sync" after the Google token expires.** When a quiet renewal failed (Safari on iPhone and iPad blocks it), the expired token was kept, so **Sync now** never asked Google again. An expired or refused token is now dropped, and **Sync now** opens Google's sign-in.
- **Attachments lost with a deleted Drive copy are no longer reported as sent.** A device that had some attachments only as placeholders (never opened) and then filled a new Drive copy used to count them as uploaded ("attachments 300 / 300") although it had nothing to send. They are now counted apart, and the sync window says how many are on neither this device nor Drive and that syncing the device where they were added brings them back.
- **Shorter first run.** After the name and language, one screen asks where notes are kept: on this device only, in a folder on the computer, or synced with Google Drive (the separate folder screen is gone). The browser-storage warning, here and in Settings, now suggests a notes folder on a computer as well as Drive sync.
- On the first screen, the language menu sits under the name, with a line saying that menus follow the device's language and another can be chosen there.
- A picture that never reached Google Drive from the device where it was added now says so ("not synced yet: open this note on the device where the picture was added") instead of "Attachment unavailable".

## 0.5.0-alpha.30

- **Plain Notes starts in your device's language.** The first visit follows the device (when it is one of the 23 languages; otherwise English), and the first screen has a language menu. In Settings, **Device language** keeps following the device; choosing a language keeps that one.
- **Updates are noticed on iPhone and iPad.** Home Screen apps there stay running in the background for days, so Plain Notes now looks for a new version every time you come back to it (at most once a minute), not only every 15 minutes.
- The bottom of Settings shows which version is running.

## 0.5.0-alpha.29

- **Offline is shown as offline.** Without internet, the sync status says **Offline** and that changes go to Google Drive once the device is back online, instead of "Synced just now".
- **An Evernote file becomes a folder.** Importing one notebook exported from Evernote (`Travel.enex`) puts its notes in a folder named after the file, as importing several at once already did.
- **iPhone and iPad:** attachments that are not pictures open in a new view (to view, share or save to Files), since Safari often ignores downloads; a picture that can't be shown now says so, with the reason, instead of an empty space.
- **Safari dialogs fit their content.** Safari stretched windows such as Sync and Settings to the full height of the screen, spreading their lines apart.
- **Android home-screen icon:** the disk is smaller, so Android's round or rounded-square mask never cuts it. Computer shortcut icons are unchanged.
- **Website:** a new headline ("Simply, your notes."), a one-column homepage with four ways to use Plain Notes, why it was made and an invitation to developers; the features section is gone; a disk icon beside the name; lighter headings; the header wraps on phones. The guide explains how to install the Chrome extension by hand until it is in the Chrome Web Store, and how to join as a developer.

## 0.5.0-alpha.28

- **Identical notes inside one export both come in.** Skipping duplicates on import now compares only with notes already in Plain Notes, so two notes with the same folder, title and text in one export are no longer merged into one.
- Coming back to the window schedules one follow-up check, however often the window gains focus.
- **Website status updated for the public alpha:** what is done (real-device tests on Windows, Mac and Android), what is still to do (iPhone, report forms, Chrome Web Store, a small beta), and what to know now (first sync time, hourly Google confirmation, edits outside the notes folder, Firefox's storage prompt).
- Documentation brought up to date: button names (Delete Drive copy, Download all attachments to this device, Remove downloaded attachments), six transfers at a time, the Drive token kept until it expires, and how to switch notes folders.

## 0.5.0-alpha.27

- **Back stays inside Plain Notes on phones and tablets.** The Back button now closes an open window (Settings, Sync, Export…) first, then goes from a note or the menu to the list. At the list, it asks you to press Back again within two seconds before leaving, instead of leaving at once.
- **Privacy policy updated** to say that the Google access token (about an hour, Plain Notes folder only) is kept in the browser's storage until it expires, as of 0.5.0-alpha.26.

## 0.5.0-alpha.26

- **"Change folder" is gone.** Moving thousands of files between folders took far too long and held up sync. To use another folder, choose **Stop using the folder**, then choose the new one; Plain Notes saves everything there and leaves the old files where they are. Saving into a newly chosen folder no longer holds up sync, and works faster with many files.
- **Fewer Google prompts on phones.** The Drive access token (valid for about an hour, Plain Notes folder only) is kept until it expires, so reopening the app, which phones do often, no longer asks Google again each time.
- **Back on Android returns to the list.** From a note or the menu, the Back button goes back to the note list instead of leaving Plain Notes; an unsaved edit is saved first.
- **Clearer status lines.** The note list footer shows attachments too ("1,270 notes · 579 attachments"). Under the note, the latest message sits on its own line above where notes are saved and how sync is doing, and an old message clears after 20 seconds instead of staying beside a new sync. On a phone, the list shows sync progress and the latest message, which were only visible under a note before.

## 0.5.0-alpha.25

- **Importing the same file again adds nothing.** Notes already in Plain Notes (same folder, title and text) are skipped and counted as unchanged, and notes restored from a backup keep their ids, so importing or restoring the same backup twice no longer makes copies.
- **Import shows progress.** Large imports and backup restores show "Importing… n / total" in the message line.
- **Folder work no longer locks the app.** Changing the folder, writing everything to a new folder, and **Stop using the folder** run beside the app with progress ("Moving your notes to the new folder… n / total"), so Settings and the notes stay usable. The folder buttons and **Sync now** are turned off until it finishes, closing the window asks first, and sync waits for folder work (and folder work for a sync already running), so the two never run at once.
- **Sync counts match Settings.** While syncing, the status line shows notes and attachments apart ("Syncing… notes 300 / 1,270 · attachments 579 / 579") instead of one file count that matched neither number in Settings.
- **Changes from another device show up sooner.** Coming back to the window checks Drive at once and again 20 seconds later (in case the other device was still sending), and keeps checking every minute for ten minutes. Changes that arrive while a dialog is open or a note is being edited now appear once it closes or is saved, instead of waiting for the next change.
- **Faster sync of many files.** Sync sends and fetches six files at a time instead of four. Google Drive allows about three new files per second per account, so a first upload of a large vault still takes a while.

## 0.5.0-alpha.24

- **Fewer checks with Drive when idle.** While Plain Notes is open, it checks for changes from other devices every minute for ten minutes after activity (an edit here, or changes arriving from another device), then every five minutes. Edits still sync a few seconds after they are made; opening the app, returning to its window and coming back online check at once; a hidden window does not check. An idle check is one small request (about 1.5 KB).

## 0.5.0-alpha.23

- **"Use it as an app" moves to the bottom of Settings** and shows how to install right away: one line of what it does, then one line each for Chrome, Edge, Android, iPhone and iPad, and Safari on a Mac. Where the browser offers one-click install, the **Install as an app** button appears too. Once installed, it just says so.

## 0.5.0-alpha.22

- **Choosing the same folder again no longer doubles the notes.** After **Stop using the folder**, choosing that folder again wrote every note and attachment a second time ("Trip (2).md", "beach (2).jpg"), because Plain Notes no longer recognised the files as its own. It now takes back its files (a note file with the same note, an attachment with the same contents) and updates them in place.

## 0.5.0-alpha.21

- **Skip on the first screen.** The name question has **Skip** beside Continue (styled like Later on the next screen), so giving a name never feels required. Skipping moves on without a name.

## 0.5.0-alpha.20

- **Right-click menu on notes.** Right-click a note (or a selection of notes), or long-press on a phone: Move to Trash, Add to / Remove from Favorites, Move to folder…, Add tag…, Export…. In Trash: Restore and Delete forever (after asking). Right-clicking a note outside the selection selects just that note, as in a file manager. **Delete** in the note list moves the selected notes to Trash.
- **Sync is one click away when it is off.** Where the sync status shows above Settings, "Sync with Google Drive" now appears while sync is off and opens the sync window.
- **Darker app icon outside the app.** Taskbar, shortcut, dock and home-screen icons use a dark blue disk that stands out; the disk inside the app is unchanged.

## 0.5.0-alpha.19

- **Clearer sync window.** "Delete synced notes" is now **Delete Drive copy**. The attachments box has one explanation and two buttons side by side: **Download all attachments to this device** (keeps new ones too; the button stays highlighted while on) and **Remove downloaded attachments** (they stay in Drive).
- **Settings:** the bottom button says **Close** and, like the sync window's Close, has no blue background. Secondary buttons have a light outline so they read as buttons; section titles are bold; spacing is even in Settings and the sync windows.
- **Click outside a window to close it**, like pressing Esc (first-run windows excepted).

## 0.5.0-alpha.18

- **Sync progress in the status bar.** The line under the note ("Saved on this device · …") now shows how far a sync has come ("Syncing… 120 / 3,200"), then "Synced to Google Drive". Delete synced notes shows its progress there too, and only its result appears as a message.
- The reminder to back up notes kept only on this device no longer appears.

## 0.5.0-alpha.17

- **After Delete synced notes, other devices stop syncing instead of filling Drive again.** A device that had synced before and finds the "Plain Notes" folder gone no longer makes a new one from its own notes: it turns sync off and says why. Its notes stay; Connect Google Drive puts them back in Drive. This is what the delete window already promised.

## 0.5.0-alpha.16

- **Sync never empties this device because Drive lost files.** If Drive suddenly no longer has many notes that are still here (more than 20, and over a quarter of them), sync no longer deletes them on this device: it puts them back in Drive and says so. Before, a Drive copy deleted halfway (or a folder emptied by mistake in Drive) could make sync delete the same notes here, and then on other devices.
- **Delete synced notes disconnects first, then deletes.** Once attachments that are only in Drive are downloaded, this device stops syncing before anything in Drive is touched, so a delete that stops halfway (window closed, connection lost) cannot remove notes here. While it runs, sync in this tab and in other open tabs waits.
- **Delete synced notes is much faster.** Each Drive folder is deleted in one request, contents and all; only a folder Drive refuses (because it holds files Plain Notes did not create) is opened and emptied file by file. Drive-only attachments download six at a time first.
- **It shows its progress and leaves the app usable.** The message line says what is happening (downloading attachments, then "Deleting from Google Drive… n / m"), and the result at the end. Settings and the rest of the app keep working meanwhile; closing the window asks first.
- Tested: disconnecting and connecting again matches notes with the Drive copy by content; nothing is uploaded twice.

## 0.5.0-alpha.15

- **Delete synced notes works when the Drive folder holds other files.** Drive refused to delete the "Plain Notes" folder at once when it also held files Plain Notes did not create (files you added there, or ones an older version of the app made), and the delete stopped with an error. Plain Notes now deletes its own files one by one, then its folders from the deepest up. Folders that still hold other files stay, with those files, and the message says so.

## 0.5.0-alpha.14

- **Redrawn app icon.** The same soft blue disk, drawn again with rounded corners, a light gradient, a metal shutter with its window, a label with lines, and the write-protect tab. Taskbar and tab sizes (48 px and below) use a simpler, bolder drawing so the disk stays clear. The drawings are in `assets/icon.svg` and `assets/icon-small.svg`; `node scripts/render-icons.mjs` makes the PNGs.

## 0.5.0-alpha.13

- **New app icon for shortcuts and the taskbar.** The disk alone, larger, on a transparent background. The Android home screen and iPhone/iPad keep a version with a background, because they crop or fill icons. Shortcuts made earlier pick up the new icon when the browser next updates the app; making the shortcut again shows it right away.
- **Changing folders moves the notes.** Settings → Change folder copies everything to the new folder, checks each copy, and removes Plain Notes' files and empty folders from the old one. Files you added to the old folder stay. It asks first, and refuses a folder inside the current one (or around it), where copies could overwrite files about to be removed.
- **Settings:** the notes, attachments and space line sits above "Where your notes are".
- **Sync with Google Drive:** the attachments box comes after the explanation of how sync works.
- **Faster with many notes.** List previews are made again only for notes that changed; attachment names during sync and folder saving come from one table instead of a pass over every note for each file; import and export code loads when first used.

## 0.5.0-alpha.12

Fixes from a full code and behaviour review.

- **Typing after bold, italic or code made with a shortcut stays plain.** After `**bold**`, the next words (and the next line) kept coming out bold, and a list typed on the next line did not start.
- **Attachments keep their names in the notes folder.** When sync brought an attachment before the note that uses it, the file could be saved in the folder under its checksum, without its name or extension. It now waits for the note.
- **Every device uses the same Plain Notes folder in Drive.** If two devices made one at the same moment on their first sync, each could keep using its own; all now use the oldest.
- **Lists of stored files are read in one step.** A write from another tab could fall between reading the paths and reading their contents.
- Adding a tag to several notes ignores surrounding spaces and refuses an empty tag.
- Unused interface texts, styles and exports removed. The website deploy retries once when GitHub Pages reports a temporary failure.

## 0.5.0-alpha.11

- **Print or save a note as PDF.** **Print / PDF** at the top of a note opens the browser's print window, where you can print or choose Save as PDF. The page holds only the note: its title, text, pictures and tables, without the app around it. On a phone the button is a printer icon.
- **Backups of any size.**
  - Exports past 4 GB or 65,535 files are written as ZIP64, which Windows, macOS and other ZIP tools open.
  - A large backup (over 300 MB) is restored straight from the file, one note and attachment at a time, so it no longer has to fit in memory. Before, a backup over about 500 MB could be made but not restored.
- ZIP reading is one code path for files in memory and files read piece by piece.

## 0.5.0-alpha.10

- **Restoring a backup twice no longer duplicates notes.** Notes that are already here, unchanged, are left alone, and the message says how many.
- **A backup with a missing attachment still restores.** Before, one attachment that could not be downloaded at export time (kept only in Google Drive while offline) made the whole backup fail to restore. Now the notes come back and the message says how many files were missing. Export says so too, right away.
- **Only a full backup quiets the backup reminder.** Exporting one note or one folder no longer counts as a backup.
- **Attachments stay attachments.** A text or Markdown file attached to a note comes back as an attachment when you import an export, not as a separate note.
- **Clearer export names.** Files carry the date (`Plain-Notes-2026-12-05.zip`), so a new backup does not overwrite the last one. One note is named after the note, and one folder after the folder.
- Import code is split by source (`import-apps.mjs`, `import-docx.mjs`) to keep each importer short.

## 0.5.0-alpha.9

- **Google Keep import.** Import the Google Takeout export (.zip, or the .json files). Plain Notes reads Keep's own data instead of its web pages: checklists stay checklists, labels become tags, pinned notes become favorites, pictures are attached, links are kept, and both dates carry over. Archived notes get an *Archived* tag; notes in Keep's trash are left out.
- **Simplenote, Bear and Day One import.**
  - Simplenote: notes.zip with tags, pinned notes and dates; its trash and duplicate .txt copies are left out.
  - Bear (.bear2bk, .bearbk) and other TextBundle apps (.textbundle, .textpack: Ulysses, Craft, iA Writer): pictures come along, and from Bear also tags, pinned and archived notes and dates. Trashed and locked notes are left out.
  - Day One JSON: each journal becomes a folder, with photos, other media, tags, starred entries and places.
- **Word import.** .docx files come in with headings, bold, italic and struck-through text, bulleted and numbered lists, links, tables and pictures. Page layout, comments and tracked changes are left out.
- **Better exports.**
  - Markdown, text and HTML exports keep folders as folders, name files after their notes (no more id suffixes) and put attachments in `attachments/`.
  - Markdown files start with a header (title, tags, dates, favorite, source) that Obsidian and other apps read, and that Plain Notes reads back on import.
  - The Plain Notes backup now includes folders, so empty folders come back on restore.
- **Calmer note text.** Taller lines, a clear gap between paragraphs, more room above headings, a lighter quote style, tidier code blocks and lists, and a shorter line length on wide screens.
- **Add file** has a paperclip icon, so on a phone it no longer looks like Insert.

## 0.5.0-alpha.8

- **First run in three steps on a computer.** Your name, then **Choose a folder for my notes** (or Later), then Sync with Google Drive or Use this device only. Phones go from the name straight to the last step, with the browser-storage warning.
- **Clearer Settings.**
  - **Where your notes are** is its own section:
    - With a folder, it shows the folder, what it holds, and Change folder / Stop using the folder.
    - Without one, it shows what this browser holds and when its storage can be erased, with **Save notes in a folder on this computer** as the main button.
  - A **×** closes Settings.
  - Window scrollbars use the same soft blue as the note scrollbar.
- **Text size on a slider.** Editor text size goes from small to large on a scale (12 to 22), and the note follows as you drag.
- The install button in **Use it as an app** is now **Install as an app**.

## 0.5.0-alpha.7

- **Notes in a folder on your computer.**
  - On Chrome and Edge on computers, the first-run screen offers **Choose a folder for my notes**; Settings has it too.
  - Notes are saved there as ordinary files (`Title.md`, `Folder/Title.md`, `Trash/`, `Attachments/`), and attachments are kept only in the folder.
  - If the browser's data is cleared, choosing the same folder again brings everything back.
  - Settings shows the folder. You can change it or stop using it, and the app asks once for permission after a browser restart when the browser requires it.
- **Plain words about browser storage.** On phones, and in browsers without folder access, the first-run screen and Settings explain when browser storage can be erased, and recommend Google Drive sync.
- **Deletions can be undone from Drive's trash.** Notes deleted forever (or expired from Trash) now go to Drive's trash for 30 days instead of being deleted at once. Restoring them there brings them back on every device. **Delete synced notes** still deletes the Drive folder permanently.
- The guide explains how to restore from Drive's trash, and how to keep the Drive copy as real files with Google Drive for desktop.

## 0.5.0-alpha.6

- **Several tabs at once.**
  - With Plain Notes open in two tabs, or in a tab and the installed app, each one shows what the other changes.
  - Only one of them syncs at a time.
- **Is your storage protected?** Settings says whether the browser has promised to keep Plain Notes' storage when space runs low. If not, it suggests creating a shortcut or turning on Google Drive sync.
- **No false comfort in the Export window.** When sync is connected but not up to date (the sign-in expired, or the first sync hasn't finished), the window warns that the Drive copy may be missing recent changes. It no longer says the full backup is in Drive.

## 0.5.0-alpha.5

- **One Export window.**
  - **Import / Export → Export…** lets you choose the selected notes, one folder, or all notes, then the format.
  - It starts from what you're looking at: your selection or the open folder.
  - It explains that with Google Drive sync on, the full backup is already in your Drive as files. Without sync, it suggests turning it on.
- **Large exports use less memory.** Files are added to the ZIP one at a time instead of all being held at once. An export past the ZIP limit of 4 GB stops with a clear message to export one folder at a time.
- **Typing no longer redraws the note list.** Each autosave (about once a second while typing) used to rebuild the summaries of all notes and redraw the whole list. Now only the edited note's line is updated.
- **Quieter background work.**
  - The sync status is followed closely only while a sync runs. Otherwise it updates when a sync starts or ends, instead of every 5 seconds.
  - A timer that did nothing every 5 seconds is gone.
  - Returning to the window no longer starts a second sync right after the first.

## 0.5.0-alpha.4

A check for anything that used more data or storage than needed:

- **Updates download only what changed.** Each file of the app is cached with its content hash. A new version reuses unchanged files from the previous one; before, every update downloaded the whole app (about 700 KB).
- **Languages download when chosen.** The 21 language files (320 KB) are no longer downloaded by everyone at install.
- **Fewer update checks.** Returning to the app checks for a new version at most every 15 minutes, instead of on every tab switch.
- **Sync bookkeeping is written as a diff.** It used to be one record of about 1 MB for 2,700 files, rewritten after every change and read every 5 seconds for the status display. It is now one small record per file, and only changed records are written. A quiet sync writes nothing.
- **Removed attachments are cleaned up.** An attachment taken out of a note (and used by no other note) is deleted from the device and from Drive. Before, it stayed in both places forever.
- **Exports don't fill the device.** Attachments that are only in Drive are downloaded for an export without being kept. Importing a Plain Notes backup no longer downloads attachments just to check they exist.

## 0.5.0-alpha.3

- **Ready for gigabytes of notes and attachments.**
  - The app reads only your notes when it opens. Attachments are read when you open them.
  - Counting space and preparing a sync read a small index instead of every file. Before this, every attachment was read into memory at start and every minute.
- **Attachments download when opened.**
  - With sync on, attachments added on your other devices stay in Google Drive until you open them.
  - **Keep all attachments on this device** downloads them all for offline use.
  - **Free up space on this device** removes downloaded attachments that are safely in Drive.
  - Settings shows how many attachments are only in Drive.
  - **Delete synced notes** first downloads what this device is missing, and deletes nothing if it can't.
- **Sync touches only what changed.**
  - After the first sync, Plain Notes reads Google Drive's change log instead of listing the whole folder. It transfers and renames only files that changed.
  - A quiet sync is one small request.
  - Sync falls back to a full comparison if the change log expires or the Drive folder is deleted.
- Existing data on the device is indexed once, on the first start of this version.

## 0.5.0-alpha.2

- **Your Google Drive folder is readable.**
  - Notes in the "Plain Notes" Drive folder are now Markdown files named after their title, inside folders named after your Plain Notes folders.
  - Deleted notes are in `Trash/` and attachments in `Attachments/`, under their own names.
  - Open them in drive.google.com, Google Drive for desktop or any editor.
  - Existing Drive copies are rearranged in place on the first sync; nothing is uploaded again.
- **Every menu in 23 languages.** Languages other than English and Korean previously translated only the main labels. Each now loads its full text when chosen.
- **How much you have.**
  - Settings shows the number of notes and attachments, the space they use, and the room left in this browser, with a warning when space runs low.
  - The sync window shows the files and space in your Drive folder.
- **Update notice.** When a new version is ready, the app says so and offers to reload, saving the open note first.
- **Website for everyone, README for developers.**
  - The website has a full user guide and a status section: what is done, what is left before inviting everyone, and good-to-know limitations.
  - The README covers building, testing, the storage format and forking.
- Issue forms for problems and ideas, which ask people not to include personal notes.

## 0.5.0-alpha.1

- Once there are notes, the empty editor shows the usual hint ("Write down your thoughts…") instead of the first-run storage text.

- **Plain Notes is one web app.** The Windows app (local server, installer, launcher), the Android APK and the MCP server are removed. The app at heebots.github.io/plain-notes/app works on every device, and **Settings → Use it as an app → Create shortcut** gives it its own window and icon.
- **Saving from Chrome and AI apps.**
  - The Chrome extension now hands selections to the web app, and it needs no access to any website.
  - On Android, Plain Notes appears in other apps' **Share** menu after you create the shortcut, so text from AI chat apps opens as a note to review.
- **Clearer status.**
  - The status bar shows both states ("Saved on this device · Synced to Google Drive").
  - The sync window shows a coloured status dot and a plain status line, with buttons in the order **Sync now**, **Disconnect**, **Delete synced notes**, **Close**.
  - **Delete synced notes** asks first and explains that only the Drive copy is deleted.
- **Tidier screens.**
  - Tighter line spacing in the editor.
  - The empty view says exactly what happens to your notes.
  - Settings shows "Where your notes are: On this device, inside this browser's storage. You own the data."
- **Room to write.** On a computer, the menu folds to an icon rail and the note list to a thin strip. Folders and Tags fold away when there are many.
- **Fixes.**
  - An import chosen while another action was finishing could be ignored.
  - The "deleted after 30 days" notice stayed visible after leaving Trash.
- **Tests and docs.**
  - New end-to-end tests cover the published app (editor, panes, Trash, import, export, Drive sync and deletion, sharing, offline, phone layout) and the extension.
  - CI runs on Ubuntu only.
  - All documentation is rewritten for the web app.

## 0.4.0-alpha.2

- **Faster, visible sync for large vaults.** Sync works on four files at once, retries Google's rate limits with backoff, saves its progress every 15 seconds (an interrupted first sync continues instead of starting over), and shows progress ("Syncing… 340 / 2,697 files", and a percentage in the sidebar). Closing the Windows app's window waits for a running sync to finish. Browser sign-in requests can no longer hang.
- **Clearer screens.** The first-run screen and the empty notes view say that no Plain Notes sign-in is needed and that notes are saved on this device (in the browser's storage), with "Saved on this device" in the status bar; Settings shows where your notes are; sync status lines are labelled "Status"; the Drive deletion option says plainly what it deletes. "Install app" became "Desktop shortcut" with a button that always works (install prompt, or the steps for your browser).

## 0.4.0-alpha.1

- **The Plain Notes app runs in your browser.** Open heebots.github.io/plain-notes/app and choose Install app: its own window and icon on Windows, Mac, Linux, Android and iPhone, offline, self-updating, nothing to download and nothing for Smart App Control to block. Notes are stored in the browser on that device; Google Drive sync (Google Identity Services, `drive.file` only) connects it with your other devices. A reminder suggests a backup when notes live only in the browser.
- **Import and export in the browser and Android apps.** Evernote ENEX, Notion and Obsidian ZIPs, Markdown, text and HTML import; ZIP backup, Markdown, text and HTML export. The parsing is shared with the Windows app.
- **The Windows app stops when you close its window** (a few seconds later; a reload keeps it running). It becomes the advanced option for notes as Markdown files on disk, AI capture and MCP.
- Google Drive sync is offered on first run on every device.
- The website leads to the app; the Pages workflow runs the tests before publishing.

## 0.3.0-alpha.3

- **Fixed:** on Windows the app window could open hidden, so starting Plain Notes appeared to do nothing while the app ran in the background. The launcher no longer passes the hidden-window flag to Edge or Chrome.

## 0.3.0-alpha.2

- **Sync you can see.** Settings has a "Sync with Google Drive" section that explains the "Plain Notes" Drive folder and shows the sync state. A sidebar status (Synced · just now / Syncing… / Check sync) opens the details. Notes changed on other devices appear in the list and in the open note without pressing anything; returning to the window catches up immediately. The dialog follows the first sync to the end instead of staying on "Syncing…".
- **Clearer sign-in.** The sign-in steps, the "unverified app" hint and a bilingual return page; an expired Google sign-in now says so instead of showing "Off".
- **Sturdier sync.** Every Google Drive request has a deadline, so a stalled connection cannot block later syncs. Sync-status and heartbeat requests no longer schedule extra syncs.
- **Deletion everywhere.** Delete-forever and Empty Trash confirmations say the deletion reaches other devices and Drive. The Android app clears expired Trash while it stays open. Uninstalling on Windows with "delete my data" also withdraws the Google sign-in. Android app data is excluded from backup and device transfer.
- The portable launcher opens Plain Notes in its own app window.
- Release builds can be code-signed for free through SignPath Foundation once the project is approved (docs/CODE-SIGNING). GitHub Actions updated to Node 24 versions.
- **Supply-chain hardening.** Release files carry GitHub build provenance attestations; CodeQL scans pull requests weekly and on every change; Dependabot proposes npm, Actions and Gradle updates; releases are drafted as pre-releases, never "latest".
- **Signing support.** With SignPath configured, the release workflow signs the uninstaller (two-pass build, scripts/inno-sign.ps1) and the installer, and verifies both.
- Documentation is English-only: the Korean guides were folded into the README and docs (Android emulator testing, code signing, Google app publishing, data and deletion), with a new RELEASE-READINESS.md and an English website including a privacy policy page. The app keeps its full Korean interface. Old alpha-era validation records were removed.

## 0.3.0-alpha.1

- **Sync with Google Drive.** Every device keeps a full copy and syncs through the user's own Google Drive (`drive.file` scope: Plain Notes sees only its own folder). The phone works offline and without the computer. Edits on two devices never overwrite each other; the losing version becomes a read-only conflict copy on every device, which can now be deleted after review.
- **Android app works offline.** The interface and the notes live on the phone; Google sign-in uses Google Play services. Replaces the shell that needed the computer to be on.
- **Complete deletion.** Deleting forever (or emptying Trash, or the 30-day expiry) removes the note, its history and unused attachments on this device, permanently in Google Drive, and on the other devices. Disconnecting can also delete the Drive copy for all devices.
- **Uninstall can delete notes.** The Windows uninstaller asks, defaulting to No, whether to delete notes and settings in `%LOCALAPPDATA%\Plain Notes`. New guide: docs/DATA-AND-DELETION (Korean and English).
- Shared note format module used by the desktop app, the Android app and sync; Google Cloud setup guide for maintainers (docs/GOOGLE-DRIVE-SETUP).
- The browser-based "use this computer from elsewhere" mode remains as an advanced option for iPhone and other computers.

## 0.2.0-alpha.1

- **Use from other devices.** The computer running Plain Notes can serve your phone and other computers through your own HTTPS reverse proxy (Tailscale Serve recommended). Devices pair with a one-time code under Settings → Other devices and can be removed at any time. The app still listens only on loopback; remote requests arrive on a separate port that requires a paired device.
- **Android app.** A thin, signed-APK shell around the web interface: HTTPS-only, restricted to your configured address, with file picker and Downloads support. Replaces the separate offline mobile prototype.
- **Windows installer.** Per-user Inno Setup installer with Start menu and optional desktop shortcuts, optional start at sign-in, upgrade in place and removal from Installed apps. The portable ZIP remains.
- Release workflow builds the installer, portable ZIP and Android APK with SHA-256 files; code signing is applied when certificates are configured.
- Folder imports may be up to 512 MiB per request.
- Removed compatibility code for earlier alpha data (browser-stored preferences, trash without deletion time), the IndexedDB mobile prototype, the unfinished in-app Google sign-in experiment, and the old install/uninstall scripts.

## 0.1.0-alpha.38

- Keep revision history light: autosaves in a 10-minute editing window collapse to its first and latest snapshots, the latest saved version always stays in history for sync recovery, and each note keeps its newest 20. Older excess snapshots are pruned at startup.
- Autosave after one second of inactivity instead of 280 ms, and save immediately when the window is hidden.
- Reuse parsed notes between requests and update the search index row by row. With 3,000 notes, listing after an edit drops from about 660 ms to under 10 ms.
- Permanently deleting a note (or emptying Trash, or Trash expiry) removes attachments that no remaining note or snapshot uses.
- Evernote import keeps checklists as to-do tables and tables as Plain Notes tables.
- Stream exports through single-use download links. Full backups are no longer limited to 160 MB.
- Store interface preferences in preferences.json beside settings.json instead of browser storage, so they survive a port change.
- The browser extension finds the app on port 43147 or 43148.
- The background app stops about 15 minutes after its last window closes.
- The installer keeps only the current and previous program versions. Add Uninstall Plain Notes.cmd.
- Leave development and verification scripts out of the Windows download.

## 0.1.0-alpha.37

- Install each Windows version in a separate directory so an open process cannot block an update by locking an older program directory.
- Point the Start menu shortcut at the new version only after its program files are present.

## 0.1.0-alpha.36

- Open the Windows installation in a dedicated Edge or Chrome app window when available.
- Add an Android debug build project that packages the offline mobile editor.

## 0.1.0-alpha.33

- Focus on Google Drive for desktop folder setup and account sign-in development.
- Keep previously saved vault paths when a retired storage provider is present in older settings.
- Open the app from the Windows Start menu through the bundled runtime, with a minimized launcher.
- Update the public website draft and release instructions.

## 0.1.0-alpha.32

- The optional Start menu installer respects the Windows PowerShell execution policy.
- The Windows portable package contains no self-extracting setup executable.

## 0.1.0-alpha.28

- Split onboarding into a name dialog and a storage choice dialog.
- Save edits before quitting, then stop the local server and close the app window when the browser permits it.
- Include the Windows recovery launcher in the portable package.

## 0.1.0-alpha.27

- Replaced the narrow-layout Menu label with a three-line icon.

## 0.1.0-alpha.26 — 2026-12-01

- Rejected truncated ENEX containers and inconsistent ZIP headers before importing.
- Added regression coverage for malformed and oversized imports and for preservation of the existing vault.

## 0.1.0-alpha.25 — 2026-12-01

- Shared the Windows package file list between the builder and installer.
- Added a dependency license gate, strengthened draft-release checks, and documented the installation and verification steps.
- Rejected pending writes when another window changes the active vault during request upload.

## 0.1.0-alpha.24 — 2026-12-01

- Added a separate mobile browser prototype with an offline app shell and IndexedDB notes and attachments.
- Added an installed-extension smoke test and a mobile offline reopening test to Windows CI.

## 0.1.0-alpha.23 — 2026-12-01

- Added a note history viewer, side-by-side body preview, and recovery as a separate note.
- Recorded revision ancestry and highlighted possible parallel edits when both history branches have arrived.
- Included the Chrome extension in the Windows per-user installer.

## 0.1.0-alpha.22 — 2026-12-01

- Added a Chrome extension for reviewed, local capture of selected web and AI conversation text.
- Limited default MCP access to creating notes. Reading and searching require explicit opt-in.

## 0.1.0-alpha.21 — 2026-12-01

- Added cloud-first onboarding with device-only use, explicit open and create actions for desktop sync folders, and automatic checks for incoming file changes.

## 0.1.0-alpha.20 — 2026-12-01

- Added separate menu, note-list and editor screens at phone widths.
- Persisted pending text edits in the browser for recovery after reconnection and reopening.

## 0.1.0-alpha.19 — 2026-12-01

- Kept the formatting toolbar at the top of the note pane when scrolling.

## 0.1.0-alpha.18 — 2026-12-01

- Moved font family and size to the leading toolbar, grouped additional formatting horizontally, and placed image insertion in the Insert menu.
- Linked typed and pasted web addresses and retained nested formatting in browser clipboard content.
- Imported ENEX files from a folder independently, mapped file names to note folders, and reported individual failures.

## 0.1.0-alpha.17 — 2026-12-01

- Kept the editing toolbar on one row and moved detailed formatting and tables into menus.
- Separated cursor-position image insertion from general file attachment.
- Moved Quit Plain Notes to the bottom of the sidebar and labeled the Settings exit Back to notes.

## 0.1.0-alpha.16 — 2026-12-01

- Added cursor-position image insertion, clipboard and drop support, sizing, and captions.
- Added rich clipboard paste, links, highlighting, paragraph styles, text fonts and sizes, indentation, and inline checklists.
- Added rich tables with formatted cells, horizontal merging, splitting, and adjustable column widths.
- Preserved rich blocks in Markdown, backup ZIP and HTML export through a shared restricted markup schema.

## 0.1.0-alpha.15 — 2026-11-30

- Added Empty Trash to the Trash list with confirmation and an item count.
- Removed the manual AI conversation capture action from the sidebar.

## 0.1.0-alpha.14 — 2026-11-30

- Excluded notes in Trash and empty folders from full exports.
- Added permanent deletion from Trash and a 30-day retention period.

- Group editing controls into text styles, paragraphs and insert tools.
- Replace the text color menu with a swatch palette and a custom color picker.
- Verify the original ENEX creation date appears in the editor footer after import.

## 0.1.0-alpha.13 — 2026-11-30

- Add a general Markdown table with row and column controls.
- Add optional Type and Details columns to to-do tables while keeping legacy Markdown checklist support.
- Add underline, a text color palette and inline clear formatting. Preserve these styles and tables in HTML export.
- Add a Korean checklist comparing the implementation and editor gaps with the initial proposal and later requests.

## 0.1.0-alpha.12 — 2026-11-30

- Add numbered lists, strikethrough, code blocks, dividers and an editable to-do table to the toolbar.
- Store to-do rows as Markdown task list entries and display their completion status in HTML exports.
- Show the note's original creation date in the footer.

## 0.1.0-alpha.11 — 2026-11-30

- Click the display name or app mark to return to the All notes home screen.
- Choose Plain Notes ZIP backup, Markdown, plain text or HTML for selected and full exports.
- Package multiple portable export files or related attachments in a ZIP.

## 0.1.0-alpha.10 — 2026-11-30

- Open the existing file picker directly from the empty editor.
- Use a compact, keyboard-operable scroll indicator at the right edge of the editor.

## 0.1.0-alpha.9 — 2026-11-30

- Remove the first-run and empty-state icon backplates and draw the disk at its display size.
- Revise the empty-state instructions and lift button labels slightly across the app.

## 0.1.0-alpha.8 — 2026-11-30

- Place a small pale-blue favorite star after note titles and use thin, arrowless scrollbars in Chromium.
- Select new and recovered notes consistently, and remove inline references when their last attachment is removed.
- Remove the superseded single-file import route and unused view labels from all locale packs.

## 0.1.0-alpha.7 — 2026-11-30

- Expand Import / Export inline in the sidebar and select notes by clicking their rows.
- Keep the local Windows app running after the launcher exits.
- Add explicit quit and reconnect actions. Reconnection keeps pending edits in the same vault and checks the original file revision before saving.

## 0.1.0-alpha.6 — 2026-11-30

- Add a sidebar Import / Export menu with individual file import, folder import, selected-note export and full vault export.
- Add note checkboxes, Ctrl and Shift selection, and multi-note drops onto folders, tags, Favorites and Trash.
- Export selected notes and their referenced attachments in an independent ZIP.

## 0.1.0-alpha.5 — 2026-11-30

- Add sidebar folder creation and drag-to-move for notes. Empty folders persist in the vault and travel in ZIP backups.
- Add an optional first-run display name that can be changed in Settings.
- Enlarge the floppy-disk mark, remove its header background and tighten sidebar alignment and spacing.

## 0.1.0-alpha.4 — 2026-11-30

- Combine basic rich-text editing and formatted display in one editor while keeping Markdown on disk.
- Default to a smaller editor type scale and offer Small, Medium and Large in Settings.
- Make metadata fields unobtrusive, label the file button and move editor scrolling to the workspace edge.

## 0.1.0-alpha.3 — 2026-11-30

- Refine the typography, spacing, navigation alignment and note list in a light gray and pale blue palette.
- Add a compact floppy-disk mark to the app header and empty screen.

## 0.1.0-alpha.2 — 2026-11-30

- Make English the default and offer 23 languages in Settings. Arabic, Hebrew and Persian use right-to-left layout. Some help and technical messages use English.
- Refresh the editor, navigation, dialogs and dark mode with a white and sky-blue palette and updated typography.
- Require a successful connection before the editor appears. Show launcher instructions when the app HTML is opened as a local file.
- Accept UTF-16 files with a byte order mark. Raise the Evernote ENEX file limit to 120 MiB within the 160 MiB batch limit.
- Exercise both create buttons, the local launcher, Evernote import and ZIP round-trip in browser verification.

## 0.1.0-alpha.1 — 2026-11-30

- First Windows x64 alpha with local Markdown, SQLite FTS5, autosave, trash, favorites, folders, tags and attachments.
- Korean and English interface, system/light/dark appearance and Markdown formatting toolbar with preview.
- ENEX, Markdown, Notion ZIP, TXT and HTML import with attachment handling and ZIP export.
- Local AI capture and optional stdio MCP search, read and create.
- Configurable vault folder, revision checks, retained history and conflict copy handling.
- Windows portable build and install helper, CI checks, manual draft release and Pages workflows.

