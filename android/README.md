# Plain Notes for Android

The Android app bundles the Plain Notes interface and keeps notes on the phone, in the same format as the desktop vault, so it works offline and without the computer. **Settings → Sync with Google Drive** connects the user's own Google Drive; the phone, the computer and other devices then keep each other up to date (see the main README).

- Notes live in the app's private storage (WebView IndexedDB) and are excluded from Android backup. Uninstalling the app deletes them; the copy in Google Drive stays until the user deletes it.
- Network access is limited by the page's Content Security Policy to `https://www.googleapis.com`. Google sign-in uses Google Play services (Google Identity Services, scope `drive.file`); the app stores no Google token.
- Native helpers: Google sign-in, the file picker for attachments, saving attachments to Downloads.
- Android 10 (API 29) or later.

The Google Cloud Android OAuth client must list package `org.plainnotes.app` and the SHA-1 of the signing key; see [docs/GOOGLE-DRIVE-SETUP.md](../docs/GOOGLE-DRIVE-SETUP.md).

## Build

JDK 17, Gradle 8.9, Android SDK Platform 35 and Build Tools 35.0.0. The web interface is copied from `app/` first:

```
node scripts/build-android-assets.mjs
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
