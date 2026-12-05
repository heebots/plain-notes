# Plain Notes

[Open the app](https://heebots.github.io/plain-notes/app/) · [Where notes live and deleting them](docs/DATA-AND-DELETION.md) · [Release readiness](RELEASE-READINESS.md) · [Privacy](site/privacy.html) · [Security](SECURITY.md) · [Third-party notices](THIRD-PARTY-NOTICES.md)

**Just notes.** Plain Notes is a local-first, MIT-licensed notes app that runs in your browser. You don't sign in, and there is no Plain Notes account or server. Notes are saved on your device. Sync is optional and goes through **your own Google Drive**. Each device keeps a full copy, so every device works offline.

Alpha software: keep a separate backup of important notes.

## Get started

Open **[heebots.github.io/plain-notes/app](https://heebots.github.io/plain-notes/app/)**. That is all: no download, no installer, no sign-in.

- **Use it as an app.** Go to **Settings → Use it as an app → Create shortcut**. Plain Notes then gets its own window and an icon on the desktop or home screen.
  - Chrome or Edge on Windows, Mac, Linux and Android: the button opens the browser's install prompt, or shows where the browser's own install menu is.
  - iPhone and iPad: in Safari, tap **Share → Add to Home Screen**.
  - It opens offline and updates itself. Remove it like any other app; the notes on that device go with it.
- **Where notes are.** Notes are saved on this device, inside the browser's storage for the site. Nothing is stored on a website or server. Clearing the browser's site data deletes them, so turn on Google Drive sync or use **Export all notes** now and then. The app reminds you to. Adding the app to the iPhone Home Screen keeps Safari from clearing its storage.
- **Status bar.** The bottom of the window shows both states, for example **Saved on this device · Synced to Google Drive**.

## Using the app

- **Writing**
  - Select **New note** and type in the formatted editor. Edits save automatically as Markdown.
  - The toolbar has headings, lists, to-dos, underline, text colour, clear formatting, editable tables and a to-do table.
  - Markdown shortcuts (`# `, `- `, `**bold**`) work as you type.
  - **Insert → Insert image** places a picture at the cursor. **Add file** attaches any file.
- **Folders, tags, favourites**
  - **+** next to **Folders** creates a folder; add tags in the note's tag field.
  - When there are many, the Folders and Tags groups fold away. Click their headings to open or close them.
  - Ctrl-click or Shift-click selects several notes. Drag them onto a folder, tag, Favorites or Trash.
- **Panes**
  - On a computer, **«** folds the menu to an icon rail and **‹** folds the note list to a thin strip. Plain Notes remembers the choice.
  - On a phone, one pane shows at a time.
- **Import / Export** (below New note)
  - Import: Evernote ENEX, Obsidian or Notion ZIPs, Markdown, text and HTML. **Import folder** takes an Obsidian vault or an unzipped export. Creation dates are kept where the source has them.
  - Export: **Export selected notes** and **Export all notes** offer a ZIP backup (all properties and attachments), Markdown, plain text or HTML.
- **Trash**
  - Deleting moves a note to Trash. Notes in Trash are deleted for good after 30 days.
  - **Delete forever** and **Empty Trash** delete at once, together with attachments no other note uses. With sync on, the deletion also reaches Drive and your other devices.
- **Settings**
  - Display name, language (23 languages), appearance and editor text size.
  - **Where your notes are**.
  - **Use it as an app**.
  - **Sync with Google Drive**.

## Sync with Google Drive

Go to **Settings → Sync with Google Drive → Connect Google Drive** (it's also offered on first run) and sign in to Google. Plain Notes creates one folder, **Plain Notes**, in your Drive. It can see nothing else there, because it uses Google's `drive.file` permission. Connect every device with the same Google account.

- **Automatic**
  - Sync runs a few seconds after an edit, every minute, and when you return to the window.
  - The status in the sidebar opens the sync window. **Status** shows a coloured dot and a line such as **On · last synced just now**.
  - Buttons: **Sync now**, **Disconnect**, **Delete synced notes**, **Close**.
- **No lost edits.** If the same note changes on two devices, one version is kept. The other is saved as a read-only conflict copy that both devices see.
- **Disconnect** stops sync on this device and signs it out of Google. Your notes stay on the device and in Drive.
- **Delete synced notes**
  - Asks first, explaining what happens.
  - It permanently deletes the **Plain Notes** folder in Drive, and that folder is the copy your devices use to exchange notes.
  - It does not delete the notes saved on this device or on your other devices.
  - It turns sync off on this device; other devices stop syncing until they connect again.
- **Google sign-in.** In the browser, a Google sign-in lasts about an hour. Sync continues quietly while Google allows it. When Google wants you to confirm, the status shows **Check sync**, and **Sync now** continues.

## Saving from Chrome and AI apps

- **Chrome extension** (any website, including ChatGPT, Claude or Gemini in the browser):
  1. Download the source ZIP from GitHub and open `chrome://extensions`.
  2. Turn on Developer mode and choose **Load unpacked** on the `browser-extension` folder.
  3. Select text on a page, right-click, and choose **Save selection to Plain Notes**. The app opens with the selection and the page link so you can review before saving.
  - The extension needs no access to any website. It only reads the text you select, when you choose the menu item. It hands the text only to the Plain Notes app page.
- **Android share menu.** After **Create shortcut** in Chrome on Android, Plain Notes appears in the **Share** menu of other apps, including AI chat apps. Shared text opens in Plain Notes for review.
- **iPhone, iPad and desktop AI apps.** Copy the answer and paste it into a note.

## Run, test and build from source

Use the Node version in `.node-version` (24).

~~~text
npm ci
npm start                  # build and serve the app at http://127.0.0.1:8080/plain-notes/app/
npm run check              # syntax
npm run typecheck
npm test                   # unit tests: vault, sync, import/export, sanitizer, extension
npx playwright install chromium
npm run test:web           # the published app in Chromium, with a stand-in Google Drive
npm run test:extension     # the Chrome extension handing a selection to the app
npm run build              # website plus app into _site/
~~~

The app has no runtime dependencies and no build step beyond copying files. `npm run build` writes the website from `site/` and the app from `app/`, with the Google client ID from `scripts/web-app.config.json`, a web app manifest (with a share target) and a service worker. Run **Publish official website** in GitHub Actions to test and publish to GitHub Pages.

Forks need their own Google OAuth web client; see [docs/GOOGLE-DRIVE-SETUP.md](docs/GOOGLE-DRIVE-SETUP.md). [Architecture](ARCHITECTURE.md) · [Decisions](DECISIONS.md) · [Contributing](CONTRIBUTING.md) · [Roadmap](ROADMAP.md) · [Changelog](CHANGELOG.md)
