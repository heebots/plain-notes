# Security

This is an alpha. Review changes to these controls before sharing the app more widely.

## Implemented controls

- **No server.** GitHub Pages serves the app's static files. Notes never pass through a Plain Notes server, and the website receives no notes.
- **Content Security Policy.** The app page allows scripts only from the site itself and Google's sign-in library, network requests only to the site, Google Drive and Google sign-in, and frames only from Google sign-in. Notes are rendered through DOM nodes with a restricted tag, attribute, URL and CSS schema. Links are limited to HTTP(S), and remote images are never fetched automatically.
- **Imports are untrusted input.** Files are read into memory with size limits. ZIP handling validates paths, compression and CRCs and bounds expansion. ENEX never resolves external entities. Import parsing never runs Markdown, HTML or script contents. HTML is sanitised repeatedly until stable.
- **Integrity.** Note writes carry a SHA-256 revision, so stale writes are refused. Attachments are content-addressed and verified on read and after download.
- **Google Drive** uses only the `drive.file` scope: Plain Notes reaches the folder and files it created and nothing else in the user's Drive.
  - Google Identity Services issues short-lived access tokens (about an hour, `drive.file` only). The current one is kept in the site's browser storage until it expires, so reopening the app does not ask Google again; it is removed on Disconnect or when Google refuses it. The browser stores no refresh token.
  - The web OAuth client accepts only the `https://heebots.github.io` origin, so the public client ID cannot be used from another site.
  - Every Drive request has a deadline. Deletions move files to Drive's trash (restorable for 30 days); **Delete Drive copy** deletes the folder permanently.
- **Notes folder (computers).** Folder access is granted by the person through the browser's picker, only for that folder, and can be withdrawn in the browser's site settings. Plain Notes writes only its own files there and never overwrites a file it did not write.
- **Browser extension.**
  - It has no host permissions; it only receives text the user selects and explicitly sends with the context menu.
  - The capture stays briefly in session storage. The address bar carries only a random ID.
  - Only the Plain Notes app page's top frame can collect it, and the app asks for confirmation before saving.
- **Supply chain.** The app has no runtime dependencies, and development dependencies are pinned in the lockfile and reviewed (`npm run check:licenses`). The Pages workflow runs the unit, web-app and extension tests before publishing. CodeQL scans JavaScript and the workflows on every pull request and weekly. Dependabot proposes npm and Actions updates.

## Trust boundaries and known risks

- **The device and its browser.** Anyone with access to the browser profile can read the notes. Extensions with access to the site can read the page. Notes in IndexedDB and ZIP exports are not encrypted.
- **The browser's storage.** Clearing site data deletes the notes on that device; the Drive copy stays.
- **Google.** With sync on, the user's Google account and Google are inside the trust boundary. The Drive copy is plain Markdown; end-to-end encryption is planned. Protect the account with 2-Step Verification.
- **GitHub.** The app's code is served from this repository by GitHub Pages. The repository owner's account security (two-step verification, protected `main`, pull requests with passing checks) therefore protects every user.
- **Import parsers.** The ZIP and ENEX readers need fuzzing and an independent review before a stable release.

To report a security issue, use GitHub private vulnerability reporting on this repository (Security → Report a vulnerability). Do not open a public issue. Include a synthetic reproducer and avoid sending personal notes.
