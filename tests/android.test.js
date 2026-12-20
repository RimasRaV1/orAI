import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');
const has = (rel) => existsSync(new URL(`../${rel}`, import.meta.url));

test('Android 3D depth parallax shaders, sensor, and assets are wired consistently', () => {
  const shared = read('android/app/src/main/assets/shared.glsl');
  const clouds = read('android/app/src/main/assets/clouds.glsl');
  const coast = read('android/app/src/main/assets/coast.glsl');
  const lake = read('android/app/src/main/assets/lake.glsl');
  const lakeKt = read('android/app/src/main/java/lt/orai/live/Lake.kt');
  const wallpaperKt = read('android/app/src/main/java/lt/orai/live/LiveWallpaper.kt');

  assert.match(shared, /uniform\s+vec3\s+uParallax;/);
  assert.match(clouds, /uParallax/);
  assert.match(coast, /uDepth[\s\S]*uParallax/);
  assert.match(lake, /uParallax/);
  assert.match(lakeKt, /glUniform3f\(u\("uParallax"\)/);
  assert.match(wallpaperKt, /TiltSensor\(app\)/);
  assert.ok(has('android/app/src/main/java/lt/orai/live/Parallax.kt'));
  assert.ok(has('android/app/src/main/assets/depth.png'));
  assert.ok(has('android/app/src/main/assets/volume.bin'));
});

test('Android compact/expandable widget has alarm, wallpaper, sound, and multi-day forecast resources', () => {
  const manifest = read('android/app/src/main/AndroidManifest.xml');
  const layout = read('android/app/src/main/res/layout/clock_widget.xml');
  const widgetKt = read('android/app/src/main/java/lt/orai/live/ClockWidget.kt');
  const dataKt = read('android/app/src/main/java/lt/orai/live/Data.kt');

  assert.match(manifest, /FOREGROUND_SERVICE_MEDIA_PLAYBACK/);
  assert.match(manifest, /android\.intent\.action\.SHOW_ALARMS/);
  assert.match(manifest, /android:name="\.SoundService"/);
  assert.match(manifest, /lt\.orai\.live\.TOGGLE_SOUND/);
  assert.match(manifest, /lt\.orai\.live\.TOGGLE_EXPAND/);

  assert.match(layout, /@\+id\/clockZone/);
  assert.match(layout, /@\+id\/clockWeather/);
  assert.match(layout, /@\+id\/clockSoundBtn/);
  assert.match(layout, /@\+id\/clockExpandBtn/);
  assert.match(layout, /@\+id\/forecastStrip/);

  assert.match(widgetKt, /AlarmClock\.ACTION_SHOW_ALARMS/);
  assert.match(widgetKt, /SoundService\.toggle/);
  assert.match(dataKt, /daily=weather_code,temperature_2m_max,temperature_2m_min/);

  for (const drawable of [
    'i_sun.xml',
    'i_moon.xml',
    'i_cloud.xml',
    'i_cloudrain.xml',
    'i_snowflake.xml',
    'i_cloudfog.xml',
    'i_cloudstorm.xml',
    'i_volume.xml',
    'i_volumeoff.xml',
    'i_chevrondown.xml',
    'i_chevronup.xml',
    'widget_glass_dark.xml',
    'widget_glass_light.xml',
    'widget_pill_dark.xml',
    'widget_pill_light.xml',
  ]) {
    assert.ok(has(`android/app/src/main/res/drawable/${drawable}`), `Missing drawable ${drawable}`);
  }
});

test('Android CI workflow runs zipalign before v2/v3 apksigner and verifies signatures', () => {
  const workflow = read('.github/workflows/android-release.yml');
  const zipalignIdx = workflow.indexOf('zipalign');
  const signIdx = workflow.indexOf('apksigner" sign');
  const verifyIdx = workflow.indexOf('apksigner" verify');

  assert.ok(zipalignIdx > 0, 'Expected zipalign step');
  assert.ok(signIdx > zipalignIdx, 'apksigner sign must run AFTER zipalign for APK Signature Scheme v2/v3');
  assert.ok(verifyIdx > signIdx, 'apksigner verify must run AFTER signing');
  assert.match(workflow, /--v2-signing-enabled true/);
  assert.match(workflow, /--v3-signing-enabled true/);

  const releaseInfo = read('android/app/src/main/java/lt/orai/live/ReleaseInfo.kt');
  assert.match(releaseInfo, /const val REPO = "RimasRaV1\/orAI"/);
  assert.match(releaseInfo, /api\.github\.com\/repos\/\$REPO\/releases/);
});
