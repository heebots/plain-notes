# Private beta validation

## Real-device check — December 4, 2026 (0.3.0-alpha.1 draft release)

- **Release build.** "Create draft release" passed checks, the Windows installer and portable ZIP, and the release-signed Android APK in 19 minutes. The Google desktop client and Android signing secrets were picked up.
- **Windows 11 with Smart App Control on.** The unsigned installer was blocked with no way to continue. The portable ZIP ran. Google sign-in completed and the first sync uploaded all 18 vault items (14 notes, 3 attachments, 1 folder) in about 80 seconds. The sync dialog kept showing "Syncing…" after the sync had finished; fixed in 0.3.0-alpha.2.
- **Android, work-managed Samsung phone.** "Install unknown apps" was blocked by the company's device policy ("Action not allowed"). Android testing moves to the emulator (docs/ANDROID-EMULATOR.md) or a personal phone.
- Open: installer signing (SignPath), Android sync on the emulator, publishing the Google app (test-mode sign-ins expire after seven days).
