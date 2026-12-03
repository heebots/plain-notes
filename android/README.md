# Plain Notes for Android

A thin app around the Plain Notes web interface served by **your own computer**. The phone keeps no notes of its own: it opens the HTTPS address of the computer running Plain Notes (see "Use from other devices" in the main README), pairs once with a code, and then shows the same vault as the computer.

- HTTPS only, system certificates only. Invalid certificates are refused.
- Navigation stays on the configured address; other links open in the browser.
- Native helpers: file picker for attachments and imports, Downloads for exports and attachments.
- No analytics, no third-party services, no backup of app data (`allowBackup="false"`).
- Android 10 (API 29) or later.

## Build

JDK 17, Gradle 8.9, Android SDK Platform 35 and Build Tools 35.0.0.

```
gradle -p android :app:assembleDebug     # android/app/build/outputs/apk/debug/app-debug.apk
```

### Signed release APK

Create a signing key once and keep it safe; every update must be signed with the same key.

```
keytool -genkeypair -v -keystore plain-notes-release.jks -alias plain-notes -keyalg RSA -keysize 4096 -validity 10000
```

Local build:

```
PLAIN_NOTES_KEYSTORE=/path/plain-notes-release.jks PLAIN_NOTES_KEYSTORE_PASSWORD=... \
PLAIN_NOTES_KEY_ALIAS=plain-notes PLAIN_NOTES_KEY_PASSWORD=... gradle -p android :app:assembleRelease
```

In GitHub Actions, add repository secrets `ANDROID_KEYSTORE_BASE64` (the .jks file in base64), `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS` and `ANDROID_KEY_PASSWORD`. The **Create draft release** workflow then attaches the signed APK and its SHA-256 checksum to a draft release.

Publish the SHA-256 fingerprint of the signing certificate (`keytool -list -v -keystore plain-notes-release.jks`) on the release page so people installing the APK can verify it.
