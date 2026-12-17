# orAI skirta Windows 11 (Tauri v2 + WebView2)

Lengvas Windows 11 darbalaukio apvalkalas, leidžiantis gyvą **orAI** ežero peizažą už darbalaukio piktogramų su pilnu kelių monitorių palaikymu, automatiniu piešimo stabdymu uždengus darbalaukį ir automatiniu paleidimu kartu su Windows.

## Automatinis `.msi` ir `.exe` surinkimas per GitHub Actions (be Rust diegimo)

1. Įkelkite šios repozitorijos pakeitimus į savo **GitHub Fork** (`git push`).
2. Atverkite savo Fork repozitorijoje skirtuką **Actions** → **Windows 11 Release (.msi & .exe)** → paspauskite **Run workflow** (rankiniam surinkimui) arba sukurkite versijos žymą (pvz., `git tag v1.0.0-win.1 && git push origin v1.0.0-win.1`).
3. GitHub `windows-latest` serveris automatiškai:
   - patikrins `npm test` (orų, garso ir privatumo testus) bei `cargo test` (langų dengimo ir būsenos testus);
   - sukompiliuos React / WebGL2 žiniatinklio dalį ir Rust / Tauri v2 apvalkalą;
   - sukurs abu diegiklius (`.msi` ir `-setup.exe`) bei `SHA256SUMS.txt` kontrolinę sumą.
4. Parsisiųskite gatavą diegiklį iš **Workflow Artifacts** (`orAI-Windows-x64-Installers`) arba (jei paleista per `v*` žymą) tiesiai iš **Releases** puslapio.

> **SmartScreen pranešimas:** Kadangi nekomercinis atvirojo kodo leidimas neturi mokamo EV kodo pasirašymo sertifikato, pirmojo diegimo metu „Windows Defender SmartScreen“ gali parodyti įspėjimą. Patikrinkite `SHA256SUMS.txt`, spustelėkite **More info (Daugiau informacijos)** → **Run anyway (Vis tiek paleisti)**.

## Naudojimas Windows 11 sistemoje

- **Pirmas paleidimas:** programa tyliai pasileidžia be užduočių juostos lango, įsiterpia už darbalaukio piktogramų ir parodo **orAI** garso bangos piktogramą sistemos dėkle (**System Tray**) prie laikrodžio.
- **Interaktyvus valdymas:** paspauskite **`Ctrl + Shift + O`** arba spustelėkite piktogramą sistemos dėkle → **Atverti reguliavimą**. Pagrindinio monitoriaus fonas akimirksniu iškeliamas į priekį — galite peržiūrėti 24 val. prognozę, keisti miestą, reguliuoti garsų mikserį ar įjungti audrą / pašvaistę. Paspaudus **`Esc`**, langas sklandžiai grįžta už darbalaukio piktogramų ir atkuria ankstesnio lango fokusą.
- **Automatinis resursų taupymas (0 FPS):** atidarius naršyklę ar bet kokį išskleistą langą ant monitoriaus, to monitoriaus WebGL2 piešimas automatiškai sustabdomas (kiekvienam monitoriui atskirai), o įjungtas atmosferos garsas nenutrūkstamai groja toliau. Užrakinus ekraną (`Win + L`), pristabdomi visi monitoriai.
- **Keli monitoriai ir automatinis paleidimas:** sistemos dėklo meniu vienu paspaudimu galima įjungti **Rodyti visuose ekranuose** (papildomi monitoriai rodo švarų peizažą, sinchronizuotą su pagrindiniu ekranu) ir **Paleisti kartu su Windows**.
- **Ekrano užsklanda (Screensaver):** pažymėjus **Veikti ir kaip ekrano užsklanda** sistemos dėklo meniu, programa be administratoriaus teisių įdiegia `orAI.scr` ir aktyvuoja jį Windows 11 nustatymuose (jei nebuvo nustatytas kitas laikas — po 5 min.). Užsklanda pasileidžia visuose ekranuose per visą ekraną, paslepia pelės žymeklį ir išsijungia pajudinus pelę ar paspaudus klavišą (tuo metu darbalaukio fonas automatiškai sustabdo piešimą iki 0 FPS). Nuėmus varnelę, atkuriamas ankstesnis vartotojo ekrano užsklandos nustatymas.

## Techninė architektūra

- **Kryžminis tiltelis (`src/App.jsx`):** `window.__oraiDesktop` sąsaja lieka identiška macOS versijai, o `postToNative()` automatiškai aptinka arba macOS `WKWebView`, arba Windows Tauri IPC.
- **Windows 11 21H2–24H2+ suderinamumas (`src-tauri/src/win32_wallpaper.rs`):** pasiunčia `0x052C` pranešimą `Progman` langui ir tikrina abu darbalaukio sluoksnių variantus — tiek klasikinį aukščiausio lygio `WorkerW` už `SHELLDLL_DefView`, tiek naujesnį Windows 11 24H2+ vidinį `Progman → WorkerW` („Raised Desktop“). Pozicionavimui kelių monitorių virtualioje erdvėje naudojamas `ScreenToClient`.
- **Privatumas (`src-tauri/tauri.conf.json`):** griežta turinio saugos politika (CSP) leidžia tinklo užklausas tik į `api.open-meteo.com`, `geocoding-api.open-meteo.com` ir `services.swpc.noaa.gov`. Stabili Tauri vietinė kilmė išsaugo vartotojo miestą `localStorage` atmintyje tarp perkrovimų be jokio atviro TCP prievado.

## Vietinis kompiliavimas (pasirinktinai)

Jei norite kompiliuoti lokaliai Windows 11 kompiuteryje, įdiekite Node.js 22, Rust (`rustup`), Visual Studio C++ Build Tools ir `cargo install tauri-cli --version "^2"`:

```powershell
npm install
npm test
cargo test --manifest-path src-tauri/Cargo.toml
npm run win
```
