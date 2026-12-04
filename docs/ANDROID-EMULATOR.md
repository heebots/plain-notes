# Testing the Android app on a PC (emulator)

Use this when you cannot install an APK on a phone (for example a work-managed phone). It creates a virtual phone on Windows to test the Plain Notes Android app and Google Drive sync. The first setup takes 30 to 60 minutes.

## You need

- Windows 10/11 64-bit, 8 GB RAM or more (16 GB recommended), 15 GB free disk
- **Plain-Notes-<version>-android.apk** from the release page (signed with the release key; CI debug APKs cannot sign in to Google)
- A Google account for testing (added as a test user in Google Cloud while the app is in testing)

## 1. Turn on virtualization

1. Open **Start → "Turn Windows features on or off"**.
2. Tick **Windows Hypervisor Platform**, confirm and restart.
3. After restarting, check Task Manager → Performance → CPU shows **Virtualization: Enabled**. If not, enable Intel VT-x or AMD-V/SVM in the PC's BIOS/UEFI settings.

## 2. Install Android Studio

1. Download Android Studio from [developer.android.com/studio](https://developer.android.com/studio) and install it (it is signed by Google, so Smart App Control allows it).
2. Choose **Standard** in the first-run wizard. It installs the Android SDK and the emulator.

## 3. Create a virtual phone

1. Android Studio start screen → **More Actions → Virtual Device Manager**.
2. **+ (Create Virtual Device)** → pick a phone such as **Pixel 8** → Next.
3. Pick a system image marked **Google Play** (for example API 35, x86_64) and download it. Google sign-in needs Google Play services, so use a "Google Play" or "Google APIs" image.
4. Finish, then press ▶ to start the virtual phone.
5. On the virtual phone, sign in to the test Google account under **Settings → Google**.

## 4. Install the APK

Easiest: **drag the APK file onto the running virtual phone's screen.** Plain Notes appears in the app list after a moment.

From PowerShell:

```powershell
& "$env:LOCALAPPDATA\Android\Sdk\platform-tools\adb.exe" install -r "$env:USERPROFILE\Downloads\Plain-Notes-<version>-android.apk"
```

## 5. Test sync

1. Open Plain Notes on the virtual phone → **Settings → Sync with Google Drive → Connect Google Drive**.
2. Choose the account and allow access. Use the **same Google account** as on the computer.
3. Check that notes made on the computer appear within a minute and edits made on the phone reach the computer.

| Check | Expected |
| --- | --- |
| New note on the computer → phone | Appears within a minute or when the app comes back to the front |
| Edit on the phone → computer | Shows in the computer's list and open note within seconds to a minute |
| Photo attachment | Image visible on the other device |
| Same note edited on both at once | One kept plus a "conflict copy", nothing lost |
| Move to Trash → other device | In Trash there too |
| Delete forever → other device and Drive | Gone from the other device and from Drive's Plain Notes folder |
| Edit in airplane mode → reconnect | Syncs automatically after reconnecting |
| Disconnect with "delete the copy in Google Drive" | Drive folder removed, notes on each device stay |

## Troubleshooting

- **Emulator very slow or will not start**: check step 1. Work PCs may block virtualization by policy.
- **Google sign-in closes with an error**: use the release APK (not a debug APK), a Google Play system image, and an account listed as a test user.
- **"App not installed"**: an APK with the same package but a different signing key (for example an earlier debug APK) is installed; uninstall it first.

Delete the virtual phone in Virtual Device Manager afterwards to free the disk space.
