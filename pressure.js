export const HOUR = 3600000;
export const places = [
  ['sapporo', '札幌', 43.06, 141.35], ['sendai', '仙台', 38.27, 140.87],
  ['tokyo', '東京', 35.68, 139.76], ['nagoya', '名古屋', 35.17, 136.91],
  ['osaka', '大阪', 34.69, 135.50], ['hiroshima', '広島', 34.39, 132.46],
  ['fukuoka', '福岡', 33.59, 130.40], ['naha', '那覇', 26.21, 127.68]
];

export function parseForecast(body, fetchedAt) {
  const { time, pressure_msl: values } = body.hourly ?? {};
  if (body.hourly_units?.pressure_msl !== 'hPa' || !Array.isArray(time) ||
      !Array.isArray(values) || time.length !== values.length) throw new Error('Invalid forecast');
  const currentHour = Math.floor(fetchedAt / HOUR) * HOUR;
  const rows = new Map(time.map((stamp, index) => [
    Date.parse(stamp + '+09:00'), Number.isFinite(values[index]) ? values[index] : null
  ]).filter(([stamp]) => Number.isFinite(stamp) && stamp >= currentHour - 72 * HOUR));
  const last = Math.max(...rows.keys());
  if (!rows.has(currentHour) || last <= currentHour || last > currentHour + 384 * HOUR ||
      ![...rows.values()].some(Number.isFinite)) throw new Error('Incomplete forecast');
  const points = [];
  for (let stamp = currentHour - 72 * HOUR; stamp <= last; stamp += HOUR) {
    points.push({ stamp, value: rows.get(stamp) ?? null,
      kind: stamp <= currentHour ? 'estimated' : 'forecast' });
  }
  return { fetchedAt, points };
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

