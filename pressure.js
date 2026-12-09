export const HOUR = 3600000;
export const places = [
  ['sapporo', '札幌', 43.06, 141.35],
  ['asahikawa', '旭川', 43.77, 142.36],
  ['obihiro', '帯広', 42.922, 143.212],
  ['kushiro', '釧路', 42.98, 144.38],
  ['hakodate', '函館', 41.77, 140.73],
  ['aomori', '青森', 40.82, 140.74],
  ['morioka', '盛岡', 39.70, 141.15],
  ['sendai', '仙台', 38.27, 140.87],
  ['niigata', '新潟', 37.92, 139.04],
  ['saitama', 'さいたま', 35.86, 139.65],
  ['tokyo', '東京', 35.68, 139.76],
  ['chiba', '千葉', 35.61, 140.12],
  ['yokohama', '横浜', 35.44, 139.64],
  ['nagano', '長野', 36.65, 138.18],
  ['kanazawa', '金沢', 36.56, 136.66],
  ['shizuoka', '静岡', 34.98, 138.38],
  ['nagoya', '名古屋', 35.17, 136.91],
  ['kyoto', '京都', 35.01, 135.77],
  ['osaka', '大阪', 34.69, 135.50],
  ['kobe', '神戸', 34.69, 135.20],
  ['okayama', '岡山', 34.66, 133.93],
  ['hiroshima', '広島', 34.39, 132.46],
  ['takamatsu', '高松', 34.34, 134.05],
  ['matsuyama', '松山', 33.84, 132.77],
  ['fukuoka', '福岡', 33.59, 130.40],
  ['kumamoto', '熊本', 32.80, 130.71],
  ['kagoshima', '鹿児島', 31.60, 130.56],
  ['naha', '那覇', 26.21, 127.68]
];

export function parseForecast(body, fetchedAt) {
  const { time, pressure_msl: values, weather_code, wind_speed_10m, wind_direction_10m } = body.hourly ?? {};
  const metricWind = body.hourly_units?.wind_speed_10m === 'm/s';
  if (body.hourly_units?.pressure_msl !== 'hPa' || !Array.isArray(time) ||
      !Array.isArray(values) || time.length !== values.length) throw new Error('Invalid forecast');
  const currentHour = Math.floor(fetchedAt / HOUR) * HOUR;
  const rows = new Map(time.map((stamp, index) => [
    Date.parse(stamp + '+09:00'), {
      value: Number.isFinite(values[index]) ? values[index] : null,
      weather: weatherStyle(weather_code?.[index]) ? weather_code[index] : null,
      speed: metricWind && Number.isFinite(wind_speed_10m?.[index]) && wind_speed_10m[index] >= 0
        ? wind_speed_10m[index] : null,
      direction: Number.isFinite(wind_direction_10m?.[index])
        ? wind_direction_10m[index] : null
    }
  ]).filter(([stamp]) => Number.isFinite(stamp) && stamp >= currentHour - 72 * HOUR));
  const last = Math.max(...rows.keys());
  if (!rows.has(currentHour) || last <= currentHour || last > currentHour + 384 * HOUR ||
      ![...rows.values()].some(row => Number.isFinite(row.value))) throw new Error('Incomplete forecast');
  const points = [];
  for (let stamp = currentHour - 72 * HOUR; stamp <= last; stamp += HOUR) {
    points.push({ stamp, value: null, ...rows.get(stamp),
      kind: stamp <= currentHour ? 'estimated' : 'forecast' });
  }
  return { fetchedAt, points };
}

const weatherStyles = [
  [[0], '快晴', 'open', '#a65316', '#fff0df'],
  [[1], '晴れ', 'vertical', '#a65316', '#fff0df'],
  [[2, 3], 'くもり', 'double', '#5f6c73', '#eef0f1'],
  [[45, 48], '霧', 'center-dot', '#5f6c73', '#eef0f1'],
  [[51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 80, 81, 82], '雨', 'solid', '#24799c', '#24799c'],
  [[71, 73, 75, 77, 85, 86], '雪', 'cross', '#42576a', '#fff'],
  [[95, 96, 99], '雷雨', 'bolt', '#705381', '#f1e8f4']
];

export function weatherStyle(code) {
  return weatherStyles.find(([codes]) => codes.includes(code));
}

export function classify(points, hours, threshold) {
  const bands = { rise: [], fall: [], unknown: [] };
  for (let end = hours; end < points.length; end++) {
    const start = end - hours;
    const observed = points[start].kind === 'observed';
    const window = points.slice(start, end + 1);
    let type;
    if (window.some((point, index) => !Number.isFinite(point.value) ||
        (point.kind === 'observed') !== observed || point.stamp !== points[start].stamp + index * HOUR)) {
      type = 'unknown';
    } else {
      const difference = points[end].value - points[start].value;
      const magnitude = Math.round(Math.abs(difference) * 1000) / 1000;
      if (magnitude < threshold) continue;
      type = difference > 0 ? 'rise' : 'fall';
    }
    const intervals = bands[type];
    const previous = intervals.at(-1);
    if (previous && start <= previous[1]) previous[1] = end;
    else intervals.push([start, end]);
  }
  return bands;
}

