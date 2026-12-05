# Google Drive sync: one-time setup for maintainers

Plain Notes syncs every device through the user's own Google Drive. There is no Plain Notes server. To ship builds that can sign in to Google, the project needs one Google Cloud project with two OAuth clients. End users never do this.

The app requests only `https://www.googleapis.com/auth/drive.file`: it can create files and use the files it created, and nothing else in the user's Drive. Google lists this scope as non-sensitive.

## 1. Create the project and consent screen

1. In the [Google Cloud console](https://console.cloud.google.com/), create a project, for example `plain-notes`.
2. **APIs & Services → Library**: enable **Google Drive API**.
3. **Google Auth Platform → Branding** (OAuth consent screen): app name `Plain Notes`, support email, logo, home page `https://heebots.github.io/plain-notes/`, privacy policy `https://heebots.github.io/plain-notes/privacy.html`. User type: **External**. (Publish the website with Actions → **Publish official website**.)
4. **Data access**: add the scope `.../auth/drive.file` only.
5. **Audience**: while testing, add your own Google accounts as test users. Before a public release, choose **Publish app** so any Google account can sign in. Brand verification (the app name and logo on Google's consent screen) is recommended.

## 2. Desktop client (Windows app)

1. **Clients → Create client → Desktop app**, name `Plain Notes desktop`.
2. Copy the client ID and secret. For installed apps the secret is not confidential, but keep it out of the repository anyway.
3. Add GitHub repository secrets `GOOGLE_DESKTOP_CLIENT_ID` and `GOOGLE_DESKTOP_CLIENT_SECRET`. The release workflow writes them to `src/google-client.json` (ignored by git) inside the build.
4. For local development, set `PLAIN_NOTES_GOOGLE_CLIENT_ID` and `PLAIN_NOTES_GOOGLE_CLIENT_SECRET` before `node src/launch.mjs --open`.

Sign-in uses PKCE and a loopback redirect to `http://127.0.0.1:<port>/oauth/callback`, which Desktop clients accept on any port.

## 3. Android client

1. **Clients → Create client → Android**, package name `org.plainnotes.app`.
2. SHA-1 certificate fingerprint of the signing key: `keytool -list -v -keystore plain-notes-release.jks -alias plain-notes`. Create a second Android client with the SHA-1 of the debug key (`~/.android/debug.keystore`, password `android`) to test debug builds.
3. Nothing goes into the app: Google Play services matches the app by package name and signing certificate.

Both clients must be in the **same project**: files created with `drive.file` belong to the project, so the phone sees the folder the computer created and the other way round.

## Browser app client

Create a **Web application** client with **Authorized JavaScript origins** set to the site that serves the app (for this repository `https://heebots.github.io`; no redirect URIs). Put its client ID in `scripts/web-app.config.json` or the `GOOGLE_WEB_CLIENT_ID` repository variable. The ID is public by design: Google only accepts it from the listed origin, and the client secret is not used.

## 4. Publish the app (before a public release)

While the app is **in testing**, only listed test users (up to 100) can sign in and **Google sign-ins expire after seven days**; the app then shows "Google sign-in expired" and needs connecting again. Before giving the app to users:

1. Fill in the home page and privacy policy links on the Branding page and publish the website.
2. **Audience → Publish app.** `drive.file` is a non-sensitive scope, so no review is needed.
3. Optional: request **brand verification** so Google's consent screen shows the app name and logo.

Sign-ins made during testing are not extended automatically; reconnect those devices once after publishing.

## How it behaves

- Drive gets one folder, **Plain Notes**, with `notes/`, `files/` and `folders/` inside, in the same Markdown format as the vault on disk.
- Each device keeps a full copy and syncs every minute, a few seconds after edits, and when the app opens.
- Edits on two devices to the same note never overwrite each other: the newer sync keeps its version and saves the other as a read-only conflict copy that both devices see.
- Deleting forever in the app deletes the file in Drive permanently (not to Drive's trash), and the other devices delete it too, with its history and unused attachments.

## This repository's current setup (December 4, 2026)

- Project `plain-notes-516407`, Drive API enabled, only the `drive.file` scope registered.
- Clients: `Plain Notes web app` (web application, JavaScript origin `https://heebots.github.io`, ID in `scripts/web-app.config.json`), `Plain Notes desktop` (desktop app) and `Plain Notes Android` (package `org.plainnotes.app`, release-key SHA-1 `15:C5:38:…:89:FB`).
- Branding: home page `https://heebots.github.io/plain-notes/`, privacy policy `…/privacy.html`, authorized domain `heebots.github.io`. No logo (uploading one requires verification).
- Publishing status: **In production**, so any Google account can connect and sign-ins no longer expire after seven days.
