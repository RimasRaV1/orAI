# orAI – Android (gyvas fonas su 3D paralaksu ir išskleidžiamu valdikliu)

## Kas įdiegta

- **3D gylio paralaksas (giroskopas)**: `LiveWallpaper` naudoja `TYPE_GAME_ROTATION_VECTOR` jutiklį (su automatiniu centravimu pagal telefono laikymo kampą) ir `depth.png` gylio žemėlapį OpenGL ES 3.0 šeideriuose. Kreipiant telefoną artimiausias krantas, pušys, kalnų viršūnės, debesys ir krituliai juda skirtinguose gylio sluoksniuose. Jutiklis automatiškai išjungiamas užrakinus ekraną arba perjungus programėlę, todėl nenaudoja baterijos fone. Galima išjungti **Nustatymai → Bendrieji → Gylio paralaksas (3D)**.
- **Kompaktiškas ir išskleidžiamas laikrodžio + orų + garso valdiklis (`orAI Clock & Weather`)**:
  - **Paspaudus ant laikrodžio / datos** – atveria telefono **žadintuvo nustatymus** (`AlarmClock.ACTION_SHOW_ALARMS`).
  - **Paspaudus ant orų prognozės** – atveria **orAI gyvo fono valdymą**.
  - **Paspaudus garsiakalbio piktogramą** – tiesiai iš pradžios ekrano paleidžia arba sustabdo gyvą gamtos garsą (per `mediaPlayback` paslaugą).
  - **Paspaudus rodyklę žemyn/aukštyn** (arba patempus valdiklį aukštyn) – išskleidžia arba sutraukia **4 dienų prognozę į priekį** (savaitės diena, ikona, maks./min. temperatūra).
- **Teisingas APK v1/v2/v3 pasirašymas (Android 11–17 / Pixel 7 Pro)**:
  - GitHub Actions darbas `.github/workflows/android-release.yml` pirmiausia vykdo `zipalign -p -f 4`, tik tada pasirašo per `apksigner sign` su v1 + v2 + v3 schemomis ir patikrina per `apksigner verify`. Tai visiškai pašalina `INSTALL_PARSE_FAILED_NO_CERTIFICATES` klaidą diegiant į Pixel 7 Pro (Android 17).

## Automatinis APK surinkimas per GitHub Actions

1. Įkėlus pakeitimus į GitHub Fork, atsidaryk **Actions → Android APK Release (Signed v2/v3)** (arba paleisk rankiniu būdu per **Run workflow**).
2. Pasibaigus darbui, **Artifacts** skiltyje parsisiųsk `orAI-Android-APK` ir išskleisk `orAI-Live-Wallpaper.apk`.
3. Telefone tiesiog bakstelėk `.apk` failą per įprastą **Files** programėlę (nereikia Split APKs Installer).

### Neprivaloma: pastovus parašo raktas (kad naujinimai įsidiegtų neištrinant senos versijos)

Jei nori, kad kiekvienas naujas GitHub Actions surinktas `.apk` atnaujintų programėlę telefone neištrinant senosios, vieną kartą susigeneruok `.p12` raktą ir pridėk 4 **Repository Secrets** (`Settings → Secrets and variables → Actions`):

- `ANDROID_KEYSTORE_BASE64`
- `ANDROID_KEYSTORE_PASSWORD`
- `ANDROID_KEY_ALIAS`
- `ANDROID_KEY_PASSWORD`

Jei šių paslapčių nepridėsi, workflow automatiškai sugeneruos galiojantį RSA-2048 raktą kiekvienam surinkimui (diegiant naujesnį leidimą reikės tik ištrinti ankstesnę versiją).
