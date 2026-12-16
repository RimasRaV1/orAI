import { createSimulationWeather } from './weatherApi.js';
import { HISTORY_DAYS, initialLandscape, simulateDay } from './landscape.js';

export const DEMO_TITLES = { summer: 'Sausra ir lietus', winter: 'Speigas ir atodrėkis' };

// Sąmoningai paliekame saulėtų dienų abipus kritulių, kad būtų galima
// palyginti paviršių esant tam pačiam apšvietimui.
function summer(day) {
  const wet = [18, 20, 21, 23, 25, 27].includes(day);
  const heat = day <= 16;
  return {
    season: 'summer', temperature: heat ? Math.min(34, 21 + day * 2) : wet ? 17 : 22,
    humidity: heat ? 31 : wet ? 89 : 67, windSpeed: wet ? 16 : 8,
    rain: wet ? (day === 18 ? 4 : 3) : 0, snowfall: 0,
    cloudCover: wet ? 90 : 16,
  };
}

function winter(day) {
  const snow = [12, 14, 15, 16, 18].includes(day);
  const temperatures = [4, 2, -1, -2, -4, -6, -7, -8, -8, -10, -12, -14, -17, -15, -16,
    -13, -12, -8, -3, 3, 3, 5, 6, 8, 10, 12, 12, 14, 14, 15];
  return {
    season: day <= 23 ? 'winter' : 'spring', temperature: temperatures[day - 1],
    humidity: snow ? 88 : day < 8 ? 86 : 68, windSpeed: snow ? 18 : day === 17 ? 25 : 7,
    snowfall: snow ? 1.25 : 0, rain: day === 23 ? 1.3 : 0,
    cloudCover: snow || day === 23 ? 88 : 16,
  };
}

export function buildDemo(id) {
  let landscape = initialLandscape();
  return Array.from({ length: HISTORY_DAYS }, (_, index) => {
    const conditions = (id === 'winter' ? winter : summer)(index + 1);
    landscape = simulateDay(landscape, conditions);
    const weather = createSimulationWeather('calm-sun', {
      ...conditions, locationName: DEMO_TITLES[id], isDay: true,
      apparentTemperature: conditions.temperature, snowDepthCm: landscape.snowCm,
      windGusts: conditions.windSpeed * 1.4, shortwaveRadiation: 810 - conditions.cloudCover * 7,
      dewPoint: conditions.temperature - (100 - conditions.humidity) / 5,
    });
    return { ...weather, landscape };
  });
}
