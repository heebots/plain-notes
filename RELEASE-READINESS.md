# Release readiness

Distribution: open source on GitHub, with the Plain Notes web app on GitHub Pages (installable, offline). There are no installers and no app stores. Sync goes through each user's own Google Drive; there is no Plain Notes server.

Status: ✅ done · 🟡 in progress · ⬜ open (as of December 5, 2026 (0.5.0-alpha.6))

## Stage 1 · Developer alpha on GitHub

| Item | Bar | Status |
| --- | --- | --- |
| Repository | Public, MIT license, third-party notices | ✅ |
| Tests | Unit tests, typecheck, end-to-end tests of the published app and the Chrome extension in CI and before every Pages publish | ✅ |
| Code scanning | CodeQL on every pull request and weekly | ✅ |
| Dependencies | No runtime dependencies; Dependabot for npm and GitHub Actions | ✅ |
| Secrets | No keys or client secrets in the repository (the web client ID is public by design) | ✅ |
| Google app | Published (In production) so any Google account can sync | ✅ |
| Repository settings | Private vulnerability reporting, secret scanning with push protection, Dependabot alerts, a ruleset requiring pull requests and passing checks on `main` | ⬜ owner |
| Labeling | "Alpha, keep a backup" in the README and on the website | ✅ |

## Stage 2 · General users (beta)

| Item | Bar | Status |
| --- | --- | --- |
| Website and privacy policy | GitHub Pages, linked from the Google consent screen | ✅ heebots.github.io/plain-notes |
| Real devices | Chrome and Edge on Windows and Mac, Chrome on Android, Safari on iPhone: shortcut, sync between two devices, offline, import and export | 🟡 Windows Chrome checked |
| Deletion | Trash, 30-day purge, delete forever and **Delete synced notes** reach every device and Drive | ✅ automated / ⬜ real devices |
| Data safety | Large ENEX and Obsidian imports, backup restore, conflict copies | 🟡 |
| Scale | Start-up reads only notes; incremental sync via Drive's change log; attachments on demand; tested with request and read counts | ✅ automated / ⬜ real vault of several GB |
| Capture | Chrome extension in the Chrome Web Store; Android share menu checked on a phone | ⬜ |
| Languages | Every interface text in all 23 languages, checked by a test | ✅ |
| Drive format | Notes readable in Drive by title and folder; old layout migrated | ✅ automated / ⬜ real Drive |
| Updates | "New version ready" notice | ✅ |
| Support | Issue forms, known limitations on the website, changelog | ✅ |
| Private beta | 10 to 30 people for 2 to 4 weeks with no data loss or security issue | ⬜ |

## Stage 3 · 1.0

Independent security review (sync, import parsers), optional end-to-end encryption of the Drive copy, revision history, an accessibility review, and performance with thousands of notes and gigabytes of attachments.

## Known limitations

- Notes are saved inside the browser's storage on each device. Clearing site data deletes them; the Drive copy stays.
- Google may ask to confirm sign-in after about an hour when sync needs it ("Check sync").
- The Drive copy is plain Markdown, with no end-to-end encryption. Turn on 2-Step Verification for the Google account.
- No revision history yet. Two edits on different devices are kept as conflict copies, not merged.
- The Chrome extension must be loaded in Developer mode until it is in the Chrome Web Store.
