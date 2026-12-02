# Chess for Android

Your chess game (Vs Friend, Vs AI with Easy / Medium / Hard, all draw rules) packaged as an Android app.
It is a full-screen WebView around the game files in `app/src/main/assets/www/`, works fully offline and asks for no permissions.

Requires Android 7.0 or newer.

## Get the APK

### Option A: Android Studio (on a computer)
1. Install Android Studio and choose **Open** -> select this folder.
2. Wait for the Gradle sync to finish (first time it downloads the Android SDK pieces it needs).
3. **Build -> Build Bundle(s) / APK(s) -> Build APK(s)**.
4. The file is `app/build/outputs/apk/debug/app-debug.apk`.

### Option B: let GitHub build it (nothing to install)
1. Create a new repository on github.com and upload **everything in this folder**, including the hidden `.github` folder (drag the folder contents into the "Add file -> Upload files" page from a computer).
2. Open the repository's **Actions** tab. The *Build Android APK* workflow starts by itself (or press **Run workflow**).
3. When it turns green (a few minutes), open the run and download the **chess-apk** artifact at the bottom. Unzip it to get `app-debug.apk`.

## Install on your phone
1. Copy `app-debug.apk` to the phone (cable, cloud drive, email to yourself...).
2. Open it. When Android asks, allow installing apps from that source ("Install unknown apps").
3. Open **Chess** from the app drawer.

The debug APK is signed with Android's automatic debug key, which is fine for your own devices.
Publishing on Google Play needs a signed *release* build with your own keystore (and your own `applicationId`).

## Changing things
- **The game:** edit/replace `index.html`, `style.css`, `script.js` in `app/src/main/assets/www/`, then rebuild.
- **App name:** `app/src/main/res/values/styles.xml` (`app_name`).
- **Package id:** `applicationId` and `namespace` in `app/build.gradle` (and the `package` line / folder of `MainActivity.java`).
- **Icon:** `app/src/main/res/mipmap-*/ic_launcher.png` and `drawable-nodpi/ic_launcher_foreground.png`.
- The bundled `index.html` has the Google Fonts and favicon links removed because the app is offline-only; the game falls back to the system font.
