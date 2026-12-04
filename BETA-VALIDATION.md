# Private beta validation

## Real-device check — December 4, 2026 (0.3.0-alpha.1 draft release)

- **Release build.** "Create draft release" passed checks, the Windows installer and portable ZIP, and the release-signed Android APK in 19 minutes. The Google desktop client and Android signing secrets were picked up.
- **Windows 11 with Smart App Control on.** The unsigned installer was blocked with no way to continue. The portable ZIP ran. Google sign-in completed and the first sync uploaded all 18 vault items (14 notes, 3 attachments, 1 folder) in about 80 seconds. The sync dialog kept showing "Syncing…" after the sync had finished; fixed in 0.3.0-alpha.2.
- **Android, work-managed Samsung phone.** "Install unknown apps" was blocked by the company's device policy ("Action not allowed"). Android testing moves to the emulator (docs/ANDROID-EMULATOR.md) or a personal phone.
- Open: installer signing (SignPath), Android sync on the emulator, publishing the Google app (test-mode sign-ins expire after seven days).

## Public beta readiness — December 1, 2026

McAfee reported a Windows x64 executable. The exact detection name is unavailable. Alpha 32 removes the execution-policy override from the optional Start menu installer. The removed experimental setup executable is excluded from distribution. McAfee's verdict on the rebuilt package remains a release blocker.

Alpha 31 is a desktop test build. The current source passed 24 automated tests, syntax and dependency checks, TypeScript checking, and browser smoke tests for Windows, the mobile viewport, and the extension.

- Windows portable ZIP. Installed and reinstalled in an isolated profile, confirmed the Start menu shortcut, and verified that the sample note, attachment, both revisions, folder, and search remained intact.
- Windows single-file setup. Windows security blocked the experimental unsigned wrapper. The wrapper was removed. A supported installer and verification on a clean Windows device remain open.
- Mobile. The Chromium preview passed offline reopening, editing, search, and attachment recovery. It uses separate browser storage. Android and iOS installation and syncing with the desktop vault remain open.
- Google Drive. The local OAuth test start page and synthetic Drive tests passed. The live sign-in callback and a real upload/download in the authorized test folder still need verification. The preview does not offer direct account sync.
- Distribution. Keep GitHub and LinkedIn publication pending until the installer, supported mobile install paths, and a two-device Drive save and restore pass. LinkedIn announcements should link to the verified GitHub release rather than attach an installer.

## Earlier validation

Build under test: Plain Notes 0.1.0-alpha.26, December 1, 2026. The table includes earlier alpha checks for unchanged features.

| Area | Evidence | Remaining coverage |
| --- | --- | --- |
| Windows install and update | Verified the alpha.26 ZIP checksum. Upgraded alpha.25 to alpha.26 in a workspace-only Windows profile directory, checked the shortcut and extension payload, and verified the sample vault, attachment, both revisions, folder, and search. Chrome passed startup through the installed batch launcher, editing, disk save, search, import, and export. | Clean Windows 10/11 device, automatic default-browser opening, and signed distribution. |
| Import and recovery | All 18 automated tests passed. Truncated ENEX and ZIP, inconsistent ZIP metadata, and inputs over the size limits were rejected with an existing note intact. Exported and restored 750 synthetic notes, then found the expected note by its unique body text. | A representative real ENEX collection with large attachments. |
| Microsoft Edge | Edge exited before Playwright could open a page in the sandbox. | Repeat with the normal Windows user profile on a clean device. |
| Cloud storage | A Google Drive web round trip restored note files, attachments, both revisions, folders, and search. | Desktop provider clients transferring live edits on two devices. |
| Divergent edits | Two separate vault copies edited the same baseline, then converged to one canonical file and two revision histories. The other branch remained available and was recovered as its own note. | Provider-specific sync behavior when files arrive out of order, and real two-device edits. |
| Mobile offline | The alpha.26 Chrome phone-viewport check passed offline reopening, search, editing, and attachment recovery. An earlier alpha also saved a separate recovery copy from a stale tab. | Physical Android and iOS testing, backup and integration with the desktop vault. |
| Web capture | The real Manifest V3 extension ran in an isolated Chromium profile. Its context-menu handler opened the review tab, cancellation created no note, and saved content and its source link survived reload. | Native Chrome right-click interaction and consumer installation. |
| MCP | The stdio harness checked create-only defaults, explicit read opt-in and rejection of unsupported operations. | Setup and confirmation in a named AI client. |
| macOS | Release constraints are documented in the roadmap. | Mac hardware, the exact Retina model and OS version, and Developer ID signing and notarization. |

The separate offline mobile prototype was removed in 0.2.0-alpha.1. Phones now use the desktop vault through remote access (paired devices behind an HTTPS reverse proxy) and the Android shell app; record physical-device results for that path here.

No files were published to GitHub or a public extension store.
