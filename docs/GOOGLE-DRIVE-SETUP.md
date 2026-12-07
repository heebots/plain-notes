# Google Drive sync: one-time setup for maintainers

Plain Notes syncs every device through the user's own Google Drive. There is no Plain Notes server. To let the app sign in to Google, the project needs one Google Cloud project with a web OAuth client. End users never do this.

The app requests only `https://www.googleapis.com/auth/drive.file`: it can create files and use the files it created, and nothing else in the user's Drive. Google lists this scope as non-sensitive.

## 1. Create the project and consent screen

1. In the [Google Cloud console](https://console.cloud.google.com/), create a project, for example `plain-notes`.
2. **APIs & Services → Library**: enable **Google Drive API**.
3. **Google Auth Platform → Branding** (OAuth consent screen): app name `Plain Notes`, support email, logo, home page `https://heebots.github.io/plain-notes/`, privacy policy `https://heebots.github.io/plain-notes/privacy.html`. User type: **External**. (Publish the website with Actions → **Publish official website**.)
4. **Data access**: add the scope `.../auth/drive.file` only.
5. **Audience**: while testing, add your own Google accounts as test users. Before a public release, choose **Publish app** so any Google account can sign in. Brand verification (the app name and logo on Google's consent screen) is recommended.

## 2. Web client

1. **Clients → Create client → Web application**, name `Plain Notes web app`.
2. **Authorized JavaScript origins:** the site that serves the app, for this repository `https://heebots.github.io`. No redirect URIs are needed.
3. Put the client ID in `scripts/web-app.config.json`, or in the `GOOGLE_WEB_CLIENT_ID` repository variable, which overrides the file. The ID is public by design: Google accepts it only from the listed origin. The client secret is not used.

Forks that publish the app on their own GitHub Pages site create their own project and web client with their own origin. The tests never need a client: they use a stand-in Drive.

## 3. Local development

Sign-in works only from an authorized origin. To try sync locally, add `http://127.0.0.1:8080` as a second authorized JavaScript origin and run `npm start`. Without that, everything except sync works locally.

## 4. Publish the app (before a public release)

While the app is **in testing**, only listed test users (up to 100) can sign in and **Google sign-ins expire after seven days**; the app then shows "Google sign-in expired" and needs connecting again. Before giving the app to users:

1. Fill in the home page and privacy policy links on the Branding page and publish the website.
2. **Audience → Publish app.** `drive.file` is a non-sensitive scope, so no review is needed.
3. Optional: request **brand verification** so Google's consent screen shows the app name and logo.

Sign-ins made during testing are not extended automatically; reconnect those devices once after publishing.

## How it behaves

- Drive gets one folder, **Plain Notes**, laid out to be read without the app: each note is `<Title>.md` inside a folder named after its Plain Notes folder (`Work/Plan.md`), notes in Trash are in `Trash/`, attachments are in `Attachments/` under their own names, and folder markers are in `.plain-notes/`. Each file carries its vault path in `appProperties`, so sync never depends on names (see [ARCHITECTURE.md](../ARCHITECTURE.md)).
- Each device keeps all notes (attachments from other devices download when opened) and syncs a few seconds after edits, when the app opens or its window comes back, and while it is open every minute when in use or every 5 minutes when idle. After the first sync it reads only Drive's change log.
- Edits on two devices to the same note never overwrite each other: the newer sync keeps its version and saves the other as a read-only conflict copy that both devices see.
- Deleting forever in the app moves the file in Drive to Drive's trash (restorable there for 30 days), and the other devices delete it too, with unused attachments.
- **Delete Drive copy** deletes the whole folder in Drive; the notes on each device stay.

## This repository's current setup (December 5, 2026)

- Project `plain-notes-516407`, Drive API enabled, only the `drive.file` scope registered.
- Client in use: `Plain Notes web app` (web application, JavaScript origin `https://heebots.github.io`, ID in `scripts/web-app.config.json`). The `Plain Notes desktop` and `Plain Notes Android` clients from the removed Windows and Android apps are unused and can be deleted.
- Branding: home page `https://heebots.github.io/plain-notes/`, privacy policy `…/privacy.html`, authorized domain `heebots.github.io`. No logo (uploading one requires verification).
- Publishing status: **In production**, so any Google account can connect and sign-ins no longer expire after seven days.
