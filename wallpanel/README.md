# Yggdrasil WallPanel

A native Android kiosk app for [Yggdrasil Home](https://github.com/Roburmaster/yggdrasil-home) on a wall-mounted tablet. The dashboard fills the screen. The app looks after the hardware: it wakes on movement, goes dark when nobody is there, and recovers by itself.

Made with older tablets in mind: about 2 GB of memory, no Google services and no root. It needs Android 11 or later and contains no native code, so it installs on 32-bit and 64-bit tablets.

This is a personal project, shared as it is. See [Status](#status) for what has been tried on a real tablet, and [TESTPLAN.md](TESTPLAN.md) for trying it on yours.

## Setting up

1. Open **HA Setup** in Yggdrasil Home through Home Assistant, in the browser on the tablet. Choose **App for wall-mounted Android tablets**, download the app and open the file. Android asks once whether the browser may install apps.
2. Open the app and choose **Connect**. Type the tablet address from **HA Setup** in Yggdrasil Home, or scan its QR code.
3. Download `yggdrasil-home-ca.cer` from HA Setup (through Home Assistant), copy it to the tablet, and choose it under **Household certificate**. Compare the SHA-256 fingerprint with the one in HA Setup.
4. Allow the camera under **Camera and motion**.
5. Go back to the panel and type the ten digit pairing code on the dashboard.
6. Set a settings code under **Security**.

Later, open the settings with the small button in the lower right corner. Without a settings code, anyone who taps it can change them.

### Updates

The app comes with Yggdrasil Home. After an update of the add-on, a paired tablet finds the new version by itself, within five minutes.

- **Automatic:** on by default. The app installs the new version when the panel is dark, or after half an hour without touch or movement. This needs Android 12 or later and two choices made once on the tablet. Until then someone must confirm each update.
  - **Allow installation**, under Settings > About. Without it, Android asks every time. The app only installs new versions of itself.
  - **Display over other apps**, on the same page, so that the panel can open itself again. Android refuses this after an update even for the home screen. A device owner needs neither.
- **From Home Assistant:** HA Setup shows the app version of each tablet, with a button to update it. The tablet does it as soon as the panel is dark, or two minutes after the last touch.
- **On the tablet:** Settings > About > **Update now**. Android may ask for a confirmation.

The app needs the paired server for this, and an add-on that brings the app along (v0.1.3-alpha.6 or later). Version 0.1.6 and earlier cannot update themselves: install the new version over the old one once. The pairing and settings are kept.

Before installing, the app checks that the file has the announced size and SHA-256, and is a newer version of itself signed with the same key. After three failures with one version it stops trying alone and says so in HA Setup.

### How long the pairing lasts

Without device keys, Yggdrasil Home keeps tablet sessions in memory and ends them after 24 hours or when the add-on restarts. The app restores the pairing when the *tablet* restarts, but it cannot extend what the server ends.

Versions of Yggdrasil Home with device keys offer **Remember this device** on the pairing page. The tablet then stays paired until it is revoked in HA Setup.

The app forgets the pairing, including the key the dashboard stores in the WebView, when the server address changes or **Remember the pairing after a restart** is off. All other dashboard data stored in the WebView goes with it. The deletion happens when you return to the panel. It does not revoke the tablet on the server: do that in HA Setup.

### Full kiosk lock

Without extra rights, the lock is Android's screen pinning, which can be ended with the navigation buttons. For a complete lock the app must be device owner. That requires a tablet without accounts and one command from a computer:

```
adb shell dpm set-device-owner no.yggdrasil.wallpanel/.system.PanelAdmin
```

A device owner cannot be uninstalled. **Kiosk and startup > Give the tablet back** removes the rights again.

### Starting after a power cut

Android blocks apps from opening themselves unless they are the home screen, device owner, or may display over other apps. **Use as home screen** is the most reliable.

## How it works

| Part | Behaviour |
|---|---|
| Motion | One small brightness picture four times a second, reduced to 32 x 24 cells and compared with a learned background. Room light changes are subtracted. Areas can be ignored. Nothing is stored or sent. |
| Camera | Camera2 first, then the old Camera API, then a pause and a new attempt. Old (LEGACY) devices start with the old API, which uses about a third less processor time there. A camera that stops sending is restarted. |
| Dark | *Black picture* (default): lowest backlight, wakes by touch and movement. *Screen off*: real power off, wakes by movement. Falls back to black if the camera fails. |
| The first touch | A touch that wakes a dark panel is not passed on, so it cannot switch a lamp. The same goes for a touch just after movement woke it. |
| Dashboard | Stays loaded and connected while dark, but is not drawn. |
| Recovery | Probes `/api/info`. Reloads only if the page failed or never got contact. Rebuilds a crashed or frozen WebView. |
| Heat | Fewer pictures and lower brightness when hot. The camera stops when critical. |
| Memory | Reloads at night, and when memory is low, only while dark. |

### Security

- HTTPS only. Certificate errors are never ignored.
- The server certificate must be signed by the imported household authority, match the configured address, be a server certificate and be valid today. Authorities installed in Android are also trusted, as Yggdrasil Home's own guide describes.
- The WebView can only visit the configured address.
- The app's copy of the pairing is encrypted with a key in Android's key store. The dashboard's own copy for a remembered device is in the WebView's private storage, unencrypted.
- The settings code is stored as a salted PBKDF2 hash, with a growing wait after five wrong attempts.

### WebView version

Yggdrasil Home uses Tailwind CSS 4, which needs Chrome 111. The WebView comes with the ROM and cannot be updated separately without Google services. **Diagnostics** shows the version. If it is older than 111, the app needs its own browser engine (GeckoView).

## Building

```
.\build.ps1
```

Needs JDK 17 and the Android SDK (platform 35, build tools 35.0.0). Set `JAVA_HOME` and `ANDROID_HOME`, or `WALLPANEL_TOOLS` to a folder with `jdk` and `sdk`. The script runs the tests and lint, and puts a signed APK in `dist`. It refuses tasks that touch a connected device. On Linux, use `./gradlew testDebugUnitTest lintRelease assembleRelease`.

Without a signing key the release build is unsigned and cannot be installed. `create-signing-key.ps1` makes a key in `signing`, or set `WALLPANEL_SIGNING` to a folder that has one. The key never belongs in the repository. **Back it up:** without it, new versions cannot be installed over the old one. An app you sign yourself cannot be updated by the official one, and the other way round.

### Releasing

1. Raise `versionCode` and `versionName` in `app/build.gradle.kts`, and build.
2. Publish the APK as a GitHub release named `wallpanel-v<version>`.
3. Put its version, size, SHA-256 and address in `yggdrasil_home/wallpanel.json`. The Dockerfile downloads the file and stops if the checksum differs, so the release must exist first.
4. Release a new version of the add-on.

### Testing an update

`e2e/update.mjs` updates a debug build on an Android emulator from a real Yggdrasil Home server. GitHub Actions runs it on Android 12, 13 and 15.

Pictures of every settings page are written to `app/build/screens` by the tests.

To also test against a real server, run an isolated Yggdrasil Home with its own `DATA_DIR`, and set `YGG_LIVE_PORT` and `YGG_LIVE_CA` before running the tests.

## Status

| Function | Implemented | Automatically tested | Needs the tablet |
|---|---|---|---|
| Motion detection | Yes | Simulated rooms, people, light, noise and darkness | Sensitivity, distance, real darkness |
| Camera drivers and restart | Yes | Restart and fallback with a fake camera | Both camera interfaces |
| Dimming, dark, waking | Yes | Timing, first touch, night | Real backlight, touch while black |
| Real screen off | Yes | Only the fallback | All of it |
| Automatic brightness | Yes | Curve and smoothing | Light sensor and levels |
| Certificate check | Yes | With household certificates made for each run | Confirmed on one tablet |
| Server check | Yes | Against a real isolated server | On the home network |
| Restoring and forgetting the pairing | Yes | Storage, scripts and when they run | In the WebView |
| Recovery | Yes | Decisions, and replacing a crashed browser | Real outages |
| Battery report for charging | Yes | Header to the server | Not tested |
| Heat and battery | Yes | Decisions | Real values |
| Kiosk lock, home screen, startup | Yes | No | All of it |
| Settings and diagnostics | Yes | Every page opens. Code, settings button | Touch and readability |
| QR code | Yes | Generated pictures | Focus of the front camera |
| Updating itself | Yes | On Android emulators, from a real server | Updating a wall tablet |
| Home Assistant sensors | No, planned | | |
