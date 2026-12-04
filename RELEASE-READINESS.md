# Release readiness

Distribution: open source on GitHub, plus a Windows installer, portable ZIP and Android APK handed out directly (no app stores). Sync goes through each user's own Google Drive; there is no Plain Notes server.

Status: ✅ done · 🟡 in progress · ⬜ open (as of December 4, 2026)

## Stage 1 · Developer alpha on GitHub

| Item | Bar | Status |
| --- | --- | --- |
| Repository | Public, MIT license, third-party notices | ✅ |
| Tests | Unit tests on Windows and Ubuntu, typecheck, browser and extension end-to-end tests in CI | ✅ |
| Code scanning | CodeQL on every pull request and weekly | ✅ |
| Dependencies | Dependabot for npm, GitHub Actions and Gradle | ✅ |
| Builds | CI builds the installer, portable ZIP and release-signed APK into a draft release | ✅ |
| Provenance | Every release file has a SHA-256 checksum and a GitHub build provenance attestation | ✅ |
| Secrets | No keys, certificates or client secrets in the repository | ✅ |
| Repository settings | Private vulnerability reporting, secret scanning with push protection, Dependabot alerts, a ruleset requiring pull requests and passing CI on `main` | ⬜ owner |
| Google app | Published, or developers added as test users (testing mode caps users at 100 and expires sign-ins after seven days) | ⬜ owner, see [docs/GOOGLE-DRIVE-SETUP.md](docs/GOOGLE-DRIVE-SETUP.md) |
| Labeling | Release marked as pre-release, "alpha, keep a backup" in the README | ✅ |

## Stage 2 · General users (beta)

| Item | Bar | Status |
| --- | --- | --- |
| Website and privacy policy | GitHub Pages published, linked from the Google consent screen | 🟡 pages ready |
| Windows signing | Installer and uninstaller signed so Smart App Control allows them | 🟡 pipeline ready, SignPath application open ([docs/CODE-SIGNING.md](docs/CODE-SIGNING.md)) |
| Android signing | Release key, kept offline with a backup | ✅ |
| Windows on real devices | Clean Windows 10 and 11: install, upgrade, uninstall, portable ZIP | 🟡 portable ZIP and first Drive sync confirmed |
| Android on real devices | Emulator or personal phone: connect, edit, attach, delete, conflicts | ⬜ [docs/ANDROID-EMULATOR.md](docs/ANDROID-EMULATOR.md) |
| Deletion | Trash, 30-day purge and permanent deletion reach every device and Drive; uninstall removes data | ✅ automated / ⬜ real devices |
| Data safety | Large ENEX and Obsidian imports, backup restore, conflict copies | 🟡 |
| Support | Issue templates, known limitations, release-notes subscription | ⬜ |
| Private beta | 10 to 30 people for 2 to 4 weeks with no data loss or security issue | ⬜ |

## Stage 3 · 1.0

Independent security review (sync, import parsers, remote access), signed automatic updates, optional end-to-end encryption of the Drive copy, accessibility review, performance with thousands of notes and gigabytes of attachments.

## Known limitations

- Until signing is in place, Smart App Control blocks the installer; use the portable ZIP.
- Work-managed Android phones may block APK installs.
- The Drive copy is plain Markdown (no end-to-end encryption); turn on 2-Step Verification for the Google account.
- The desktop Google sign-in token is stored in the user's profile folder, readable by that Windows account.
- Revision history stays on the computer that made it. No iOS, macOS or Linux builds yet.
- Other Windows accounts on the same PC can reach the running app's local API; do not use it on shared PCs.
