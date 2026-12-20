import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

test('Kryžminis darbalaukio tiltelis palaiko tiek macOS WKWebView, tiek Windows Tauri v2', () => {
  const appSource = readFileSync(new URL('../src/App.jsx', import.meta.url), 'utf8');
  assert.match(appSource, /window\.webkit\?\.messageHandlers\?\.oraiDesktop/);
  assert.match(appSource, /window\.__TAURI_INTERNALS__\?\.invoke/);
  assert.match(appSource, /tauriInvoke\('desktop_message',\s*\{\s*payload\s*\}\)/);
  assert.match(appSource, /window\.__oraiDesktop\s*=/);
});

test('Tauri v2 Windows konfigūracija, piktogramos ir Win32 24H2 palaikymas paruošti surinkimui', () => {
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  const tauriConf = JSON.parse(readFileSync(new URL('../src-tauri/tauri.conf.json', import.meta.url), 'utf8'));
  const capabilities = JSON.parse(readFileSync(new URL('../src-tauri/capabilities/default.json', import.meta.url), 'utf8'));

  assert.match(tauriConf.version, /^\d+\.\d+\.\d+(?:-\d+)?$/);
  assert.equal(tauriConf.version.split('-')[0], pkg.version.split('-')[0]);
  assert.equal(tauriConf.productName, 'orAI');
  assert.equal(tauriConf.app.withGlobalTauri, true);
  assert.deepEqual(tauriConf.bundle.targets, ['msi', 'nsis']);
  assert.deepEqual(capabilities.windows, ['main', 'secondary-*', 'screensaver-*']);

  const requiredIcons = [
    '../src-tauri/icons/icon.ico',
    '../src-tauri/icons/32x32.png',
    '../src-tauri/icons/128x128.png',
    '../src-tauri/icons/128x128@2x.png',
    '../src-tauri/icons/tray-idle.png',
    '../src-tauri/icons/tray-playing.png',
  ];
  for (const rel of requiredIcons) {
    assert.equal(existsSync(new URL(rel, import.meta.url)), true, `Trūksta piktogramos: ${rel}`);
  }

  const wallpaperRs = readFileSync(new URL('../src-tauri/src/win32_wallpaper.rs', import.meta.url), 'utf8');
  assert.match(wallpaperRs, /0x052C/);
  assert.match(wallpaperRs, /ClassicWorkerW/);
  assert.match(wallpaperRs, /RaisedProgmanWorkerW/);
  assert.match(wallpaperRs, /ScreenToClient/);

  const coverageRs = readFileSync(new URL('../src-tauri/src/coverage.rs', import.meta.url), 'utf8');
  assert.match(coverageRs, /DWMWA_CLOAKED/);
  assert.match(coverageRs, /DWMWA_EXTENDED_FRAME_BOUNDS/);

  const screensaverRs = readFileSync(new URL('../src-tauri/src/screensaver.rs', import.meta.url), 'utf8');
  assert.match(screensaverRs, /SCRNSAVE\.EXE/);
  assert.match(screensaverRs, /SPI_SETSCREENSAVEACTIVE/);
  assert.match(screensaverRs, /GetLastInputInfo/);

  const trayRs = readFileSync(new URL('../src-tauri/src/tray.rs', import.meta.url), 'utf8');
  assert.match(trayRs, /Veikti ir kaip ekrano užsklanda/);
  assert.match(trayRs, /MENU_CHECK_UPDATES/);
  assert.match(trayRs, /Tikrinti atnaujinimus/);

  const updatesRs = readFileSync(new URL('../src-tauri/src/updates.rs', import.meta.url), 'utf8');
  assert.match(updatesRs, /https:\/\/api\.github\.com\/repos\/RimasRaV1\/orAI\/releases/);
  assert.match(updatesRs, /https:\/\/github\.com\/RimasRaV1\/orAI\/releases/);
});
