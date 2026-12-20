# orAI Live Wallpaper for Android

A mountain lake follows the light and weather at your chosen location. The clock is a separate, transparent widget. Place it on one page and the wallpaper stays clear behind your icons on every other page.

[Download the APK](https://github.com/gedasmeskunas-AI/orAI/releases/download/android-v0.1.0-beta.5/orAI-Live-Wallpaper.apk) · [SHA-256](https://github.com/gedasmeskunas-AI/orAI/releases/download/android-v0.1.0-beta.5/SHA256.txt) · [Release notes](https://github.com/gedasmeskunas-AI/orAI/releases/tag/android-v0.1.0-beta.5)

<p>
  <img src="../docs/android-home.png" width="270" alt="A thin clock, date and temperature centered over a mountain lake at night.">
  <img src="../docs/android-widget.png" width="270" alt="The widget editor with visibility, weight and text color controls.">
</p>

## Set up the beta

Requires Android 8.0 or later, OpenGL ES 3.0 and live wallpaper support. Tested on a Xiaomi 14 Ultra with Android 16 and in an Android 15 emulator. Widget placement and resizing depend on the launcher.

1. Download **orAI-Live-Wallpaper.apk**. This standalone beta uses a local Android debug signing key. The beta build has debugging disabled.
2. Open the APK and install it. Open **orAI Live Wallpaper**, tap the city and choose your location.
3. Tap **Set live wallpaper** and confirm the preview in Android.
4. Touch and hold a free area on your home screen. Open **Widgets**, find **orAI Clock** and drag it to the page you want.
5. Tap the clock to show or hide the time, date and temperature. Choose **Light**, **Regular** or **Bold**. Touch and hold the widget to move or resize it.

The clock and compact weather widget are transparent. Tap the clock and choose **Text color > Auto**, **Light** or **Dark**. Auto samples the middle of the orAI wallpaper because launchers do not provide the widget's exact position. Use a fixed color if you move the widget to a brighter or darker area.

Settings apply to all copies of the clock. Each copy can have its own size and position. Narrow layouts use a shorter date. If all rows are off, tap **Edit** to restore them. The clock follows your phone's time zone in 24-hour format. Weather follows the selected place. Nature sounds play inside the app.

**Lietuviškai** - nustatymuose rinkis **General**, tada **Lietuvių**. Paspausk **Nustatyti gyvą foną**. Pradžios ekrano valdiklių sąraše pasirink **orAI Clock**. Paliesk laikrodį, kad pakeistum rodomus duomenis, skaitmenų storį arba teksto spalvą. Režimas „Auto“ vertina fono šviesumą ekrano viduryje. Palaikyk valdiklį, kad jį perkeltum arba pakeistum dydį.

## Updates

Beta 4 users can update in the app. For older versions, install the new APK over the existing installation. The wallpaper, widget or open app can check GitHub for updates once a day while active. To check now, use **Settings > General > Check for updates**. Enable **Notify me about updates** to also receive system notifications.

Choose **Update** to download the APK or **Later** to dismiss the offer. After verification, tap **Install** and confirm in Android. For this step, Android may ask you to allow orAI to install apps. You can turn this permission off afterwards. The app only offers its own signed update from this repository.

The version check requests a small signed file from raw.githubusercontent.com. GitHub receives a network request including your IP address. No weather location or saved preferences are sent with it. Downloads use GitHub Releases.

## Location and weather

The app starts in Šiauliai, Lithuania. City searches send the search text to Open-Meteo Geocoding, which uses GeoNames. Weather requests send the selected coordinates to Open-Meteo. The optional GPS button requests a single location and rounds it to 0.001° before storage and weather requests. Choose a new place manually when you travel.

The wallpaper checks for fresh weather about every 15 minutes while visible. Android schedules widget updates at roughly 30-minute intervals. At refresh, the clock hides temperatures older than an hour. When only temperature is selected and no fresh reading is available, the widget shows **--°**.

## Build and test

Use JDK 21 and Android SDK Platform 36. Set `ANDROID_HOME` to your SDK directory or configure it in Android Studio. From the repository root, run

```sh
cd android
./gradlew --no-configuration-cache testDebugUnitTest assembleBeta lintBeta
```

On Windows use `gradlew.bat`. The output is `app/build/outputs/apk/beta/app-beta.apk`. A local build uses your own debug key. Android requires the same signing key to update an existing installation of `lt.orai.live`.

[MIT license](../LICENSE) · [Data and icon credits](app/src/main/assets/Licencijos.txt) · [CC0 sound sources](app/src/main/assets/Garsu-saltiniai.txt)
