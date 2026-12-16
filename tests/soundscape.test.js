import test from 'node:test';
import assert from 'node:assert/strict';
import { statSync } from 'node:fs';
import { createSimulationWeather as sim, SIMULATION_PRESETS, fetchWeatherForLocation } from '../src/services/weatherApi.js';
import { buildDemo } from '../src/services/landscapeDemos.js';
import { mapWeatherToMusic as map } from '../src/audio/weatherToMusic.js';
import { localPeriod, DEFAULT_MIXER, CHANNELS } from '../src/audio/soundscape.js';
import { Recordings, joinLoop } from '../src/audio/recordings.js';
import { lighting } from '../src/visuals/lighting.js';

const base = { source:'simulation', temperature:18, season:'spring', humidity:89, windSpeed:8 };
const sounds = props => map({ ...base, ...props }).levels;
const magnitude = (mix, ids) => Math.hypot(...ids.map(id => mix[id] || 0));

test('Pianinas iš pradžių išjungtas. Visi 20 įrašų vietiniai', () => {
  assert.equal(DEFAULT_MIXER.music, 0);
  for (const id of [...Object.keys(CHANNELS), 'rumble', 'strike', 'roll', 'piano']) {
    assert.ok(statSync(new URL('../src/audio/recordings/' + id + '.mp3', import.meta.url)).size > 100000);
  }
  assert.deepEqual(map({source:'pending'}).levels, {});
  for (const { weather } of SIMULATION_PRESETS) {
    const mix = map(weather).levels;
    assert.ok(Object.keys(mix).length > 0);
    for (const [id,value] of Object.entries(mix)) {
      assert.ok(value > 0 && value <= 1 && DEFAULT_MIXER[CHANNELS[id]] > 0);
    }
  }
});

test('Kp nekeičia garso, giedrą dieną didelis CAPE nesukuria griaustinio', () => {
  const data = sim('geomagnetic-aurora');
  const a = map({...data,kpIndex:1}), b = map({...data,kpIndex:9});
  assert.deepEqual(a.levels,b.levels);
  assert.deepEqual(a.piano,b.piano);
  assert.notEqual(a.geomagneticIntensity,b.geomagneticIntensity);
  assert.equal(map({...base,cape:3500,weatherCode:0}).thunderIntensity,0);
  assert.equal(map({...base,cape:3500,rain:6,weatherCode:63}).thunderIntensity,0);
  assert.ok(map({weatherCode:95}).thunderIntensity>.5);
  assert.equal(map({weatherCode:95,thunderOverride:0}).thunderIntensity,0);
});

test('Lietaus galia didėja kas 0,5 mm/h, keičiasi lašų ir liūties santykis', () => {
  let last = 0;
  for (let rain = .5; rain <= 20; rain += .5) {
    const mix = map(sim('calm-sun',{rain})).levels;
    const level = magnitude(mix,['rain','drizzle','shower']);
    assert.ok(level > last, rain + ' mm/h');
    last = level;
  }
  const drizzle = sounds({rain:.4}), normal = sounds({rain:3}), shower = sounds({rain:15});
  assert.ok(drizzle.drizzle > drizzle.rain && normal.rain > normal.drizzle && shower.shower > shower.rain);
  assert.equal(shower.birds, undefined);
  assert.ok(sounds({weatherCode:65}).rain > 0);
  assert.equal(sounds({thunderOverride:.8,weatherCode:95}).rain, undefined);
});

test('Sniego, lijundros ir krušos garsai atskiri. WMO neužgožia kiekių', () => {
  const snow = snowfall => map(sim('calm-sun',{snowfall,temperature:-4})).levels.snow;
  assert.ok(snow(.2) < snow(.8) && snow(.8) < snow(3) && snow(3) < snow(6));
  const hail = hail => map(sim('calm-sun',{hail,thunderOverride:.6})).levels.hail;
  assert.ok(hail(.45) < hail(.65) && hail(.65) < hail(.96));
  assert.ok(sounds({temperature:-1,weatherCode:66,rain:2}).sleet > 0);
  const dry = sounds({weatherCode:71,temperature:-9,precipitation:3});
  assert.ok(dry.snow > 0 && !dry.rain && !dry.drizzle && !dry.hail);
});

test('Sustiprėja vėjas ir bangos. Po speigo vanduo nutyla, lietus išlieka', () => {
  const a=sounds({windSpeed:3}), b=sounds({windSpeed:43,windGusts:75});
  assert.ok(b.wind>a.wind && b.gusts>.3 && b.waves>.3);
  const frozen = buildDemo('winter')[14];
  const ice = map(frozen).levels;
  assert.ok(ice.ice > 0 && !ice.water && !ice.waves && !ice.birds && !ice.frogs);
  assert.ok(map({...frozen,rain:4}).levels.rain > 0);
  assert.ok(map(buildDemo('winter')[29]).levels.water > 0);
});

test('Ryto paukščiai, vakaro varlės, sausros ir žiemos tyla', () => {
  const morning = sounds({period:'dawn'}), day = sounds({period:'day'});
  const dusk = sounds({period:'dusk'}), night = sounds({period:'night'});
  assert.ok(morning.birds>day.birds && day.birds>dusk.birds && !night.birds);
  assert.ok(dusk.frogs>night.frogs && !day.frogs);
  assert.ok(!sounds({season:'winter',temperature:-2}).birds);
  assert.ok(!sounds({period:'night',temperature:4}).frogs);
  assert.ok(sounds({season:'autumn'}).leaves > 0);
  assert.ok(sounds({landscape:{dryness:1}}).leaves > 0);
  assert.ok(sounds({visibility:100}).pines<day.pines);
});

test('Pietiniame pusrutulyje sezonai apsikeičia, atogrąžose svarbi vietos šiluma', () => {
  const jan = {timestamp:'2026-01-15T12:00',temperature:22,humidity:73,isDay:true};
  const north=map({...jan,lat:54}), south=map({...jan,lat:-38});
  assert.equal(north.season,'winter');
  assert.equal(south.season,'summer');
  assert.ok(south.levels.birds && !north.levels.birds);
  assert.ok(map({...jan,lat:1,recentMeanTemperature:26}).levels.birds);
  assert.ok(!map({...jan,lat:1,recentMeanTemperature:5}).levels.birds);
});

test('Paros metą lemia pasirinktos vietos saulė ir duomenų laikas', () => {
  const w = {lat:55.93,lon:23.31,utcOffsetSeconds:10800,source:'forecast'};
  for (const [h,period] of [[5,'dawn'],[12,'day'],[21,'dusk'],[1,'night']]) {
    const timestamp = '2026-06-10T'+String(h).padStart(2,'0')+':00';
    const local = {...w,timestamp,isDay:h!==1};
    assert.equal(localPeriod(local), period);
    assert.equal(localPeriod({...local,timestamp:new Date(Date.parse(timestamp+'Z')-10800000).toISOString()}), period);
  }
  assert.ok(lighting({...base,period:'dawn'}).sunX < lighting({...base,period:'dusk'}).sunX);
});

test('15 min krituliai atitinka tokį patį valandos lietaus intensyvumą', async t => {
  const time = Date.parse('2026-06-01T10:00Z') / 1000;
  const current = {time,interval:900,rain:.6,showers:.15,precipitation:.75,temperature_2m:18,weather_code:63};
  const hours = Array.from({length:200},(_,i)=>time+(i-179)*3600);
  const hourly = {time:hours,temperature_2m:hours.map(h=>h>time?33:18),rain:hours.map(()=>3),weather_code:hours.map(()=>63)};
  t.mock.method(globalThis, 'fetch', async url => new Response(JSON.stringify(
    url.includes('open-meteo') ? {current,hourly,timezone:'UTC'} : [{Kp:1}])));
  const r=await fetchWeatherForLocation({lat:51,lon:2});
  assert.equal(r.current.recentMeanTemperature,18);
  assert.equal(r.current.precipitation,3);
  assert.equal(map(r.current).levels.rain,map(r.hourly[0]).levels.rain);
});

test('Kilpos sandūra išlaiko natūralų kito garso mėginio žingsnį abiem kanalams', () => {
  const sr=1000;
  const channels=[.7,.4].map(f=>Float32Array.from({length:20000},(_,i)=>Math.sin(f*i)));
  const {loopStart,loopEnd}=joinLoop({numberOfChannels:2,length:20000,sampleRate:sr,getChannelData:i=>channels[i]});
  for (const [i,ys] of channels.entries()) {
    const before=Math.sin([.7,.4][i]*(loopStart*sr-1));
    assert.ok(Math.abs(ys[loopEnd*sr-1]-before)<.001);
  }
});

test('Greitai kaitaliojant scenas naudojamas tas pats vykstantis įkėlimas', async () => {
  const bank=new Recordings({});
  let count=0;
  bank.load=async id=>{count++;return {id}};
  for(let n=0;n<20;n++) {
    const levels=map(sim(n%2?'fine-drizzle':'calm-sun')).levels;
    for (const key of Object.keys(levels)) bank.get(key);
    bank.retain(levels,false);
  }
  assert.equal(count,bank.cache.size);
  bank.dispose();
  assert.equal(bank.expiry.size,0);
});

test('Apsnigta žemė nuslopina sausų lapų ir žolės šnaresį', () => {
  const mix=sounds({season:'autumn',windSpeed:23,temperature:3,snowDepthCm:6});
  assert.ok(!mix.leaves && !mix.grass && !mix.birds && mix.wind>0);
});

test('Rytą vanduo tylesnis už paukščius, dulksnojant už lašus', () => {
  const dawn = map({...sim('calm-sun'),period:'dawn'}).levels;
  const drizzle = map({...sim('fine-drizzle'),period:'day'}).levels;
  const m=DEFAULT_MIXER;
  assert.ok(dawn.water*m.water < .7*dawn.birds*m.wildlife);
  assert.ok(drizzle.water*m.water < .6*drizzle.drizzle*m.rain);
});
