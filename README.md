# orAI - a live wallpaper for macOS

When it rains in your city, raindrops ripple across the lake on your desktop. Turn on the sound to hear rain on leaves, wind in the pines and distant thunder.

**[Download orAI Beta 2 for Mac (18.5 MB)](https://github.com/gedasmeskunas-AI/orAI/releases/download/v1.0.0-beta.2/orAI-macOS-universal.zip)** · [Release notes and SHA-256](https://github.com/gedasmeskunas-AI/orAI/releases/tag/v1.0.0-beta.2)

macOS 13 or later · Apple silicon and Intel · **Lithuanian interface**

No account, API key or extra software required. Live weather needs an internet connection.

> **Beta release.** This build is signed locally. It has no Developer ID signature or Apple notarization. macOS may block the first launch. Read [Opening the beta](#opening-the-beta) before installing.

![The orAI controls showing drizzle in Šiauliai, Lithuania, at 2.8 °C.](docs/valdymas.jpg)

## What's new in Beta 2

Cover the desktop with other windows and orAI stops drawing. Sound keeps playing if you turned it on. Reveal part of the desktop and the scene resumes at up to 30 fps. Each display pauses independently.

In a two-display test on an M4 Pro Mac with sound on, the covered wallpaper drew **zero frames**. Average CPU use fell from 55.18% to 3.86% of one core, and the combined memory footprint fell from 980.66 to 486.35 MiB.

[Measurements and test conditions](docs/performance.md) · [All changes](CHANGELOG.md)

## Opening the beta

**Updating from Beta 1?** Choose **Išeiti iš orAI** in the menu bar, replace the old app in Applications, then launch the new copy.

1. Download **orAI-macOS-universal.zip** from the link above. GitHub's "Code > Download ZIP" contains the source files for developers.
2. Unzip the download, move **orAI.app** to **Applications** and double-click it. The wallpaper appears behind your windows. Look for the waveform icon in the menu bar. There is no Dock icon.
3. If macOS cannot verify the developer, check the download source and compare the ZIP's SHA-256 with the checksum on the release page. Only if you trust this build, go to **System Settings > Privacy & Security** after attempting to open it. Click **Open Anyway** next to orAI and confirm. If macOS reports malware or a damaged file, do not open it. See [Apple's guidance](https://support.apple.com/en-us/102445).
4. Press **Cmd + Shift + O** or click the waveform icon to open the controls. Click the city name to choose a location. Press **Groti atmosferą** to start the sound. Press **Esc** to return to the desktop. To quit, choose **Išeiti iš orAI** in the menu bar.

<details>
<summary>How to check your download</summary>

If you saved the ZIP to Downloads, run this command in Terminal and compare the output with the SHA-256 on the release page.

```sh
shasum -a 256 ~/Downloads/orAI-macOS-universal.zip
```

</details>

## Things to try

| In the app | What it does |
| --- | --- |
| Prognozė | Preview the next 24 hours of weather and sound. |
| Mikseris | Adjust wind, water, birds and rain separately. Add a little piano if you like. |
| Orų laboratorija | Try a thunderstorm, snowfall or the northern lights. When local weather history is available, replay 30 days in 30 seconds. |
| Švari / Centrinis / Kampe | Show the landscape alone, put the weather in the center or move it to a corner. |

![A calm lake at sunset with the controls hidden.](docs/peizazas.jpg)

The same mountain lake appears in every location. Light, weather and sound change with the place you choose. Ice, vegetation and snow are simulated.

## Privacy and data

The default city is Šiauliai, Lithuania. Live weather normally refreshes every 15 minutes. Your Mac contacts the following services directly.

| Service | What it receives |
| --- | --- |
| [Open-Meteo](https://open-meteo.com/) | Coordinates for the selected location to retrieve weather data. |
| [Open-Meteo Geocoding](https://open-meteo.com/en/docs/geocoding-api) | Your search text as you type, starting at two characters. Place names come from GeoNames. |
| [NOAA SWPC](https://www.swpc.noaa.gov/) | A request for the global Kp index, without location data. |

These services see your IP address. There are no ads, analytics or developer account credentials in the app.

**Mano vieta** ("My location") is optional. If you grant permission, the app rounds GPS coordinates to 0.01° on your device before saving them or requesting weather. It displays "Mano vieta" instead of looking up a street address. To display a city name, select a city in the search results. The last selected location is stored on your Mac and replaced when you choose another one.

To detect a covered desktop, orAI checks window positions and sizes locally. It does not record your screen, store the window list or send it to a server.

The Swift app serves its bundled files on the loopback address `127.0.0.1`. It normally uses port `18475`. If that port is busy, the app chooses a free port and your saved location may be unavailable. The audio and landscape assets are bundled with the app.

## Build from source

On a Mac, install Node.js with npm and Xcode Command Line Tools with Swift 6. The beta was built with Node.js 22.19.

```sh
git clone https://github.com/gedasmeskunas-AI/orAI.git
cd orAI
npm ci
npm test
npm run mac
open macos/build/orAI.app
```

Quit any running copy before rebuilding. The `mac` script builds both CPU architectures and signs the app locally. Use `npm run dev` to preview the interface in a browser.

- `macos/Sources` handles windows, the menu bar, the keyboard shortcut and the local server on macOS.
- `src-tauri/src` provides the lightweight Windows 11 shell (Tauri v2 + WebView2, Win32 `WorkerW` / 24H2+ Raised Desktop wallpaper layer, per-monitor DWM coverage pause, multi-monitor sync, `Ctrl+Shift+O` hotkey, System Tray menu and autostart). See [Windows 11 guide & GitHub Actions `.msi`/`.exe` build](docs/windows-11.md).
- `src/services` handles weather, location search and landscape history.
- `src/visuals` renders the WebGL2 scene. The textures are ready to use. If you change the panoramas, install FFmpeg and run `node tools/alpine-depth.mjs` to rebuild the depth map.
- `src/audio` contains the recordings and the Web Audio mixer.

## Contributing

[Open an issue](https://github.com/gedasmeskunas-AI/orAI/issues) to report a bug or suggest a feature. Include your macOS version, processor type and steps to reproduce the issue. Hide your location and personal details in screenshots. For code changes, fork the project, run `npm test` and include the results in your pull request.

## Licenses and credits

The original orAI code and landscape artwork are available under the [MIT License](LICENSE). Keep the copyright and license notice with copies. The [nature and piano samples](public/Garsu-saltiniai.txt) are sourced from CC0 recordings. See [third-party notices](public/Licencijos.txt) for library licenses and credits.

Weather data from Open-Meteo and place data from GeoNames are used under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The app processes these values to drive the scene and audio. Open-Meteo's free API is for non-commercial use. Check the [service terms and limits](https://open-meteo.com/en/terms) before using it in a commercial product.
