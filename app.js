import { HOUR, places, parseForecast, classify, weatherStyle } from './pressure.js';

const byId = id => document.getElementById(id);
const place = byId('place');
const scroll = byId('scroll');
const plot = byId('plot');
const axis = byId('axis');
const dialog = byId('dialog');
const periodButtons = [...document.querySelectorAll('[data-days]')];
const dates = new Intl.DateTimeFormat('ja-JP', {
  timeZone: 'Asia/Tokyo', month: 'numeric', day: 'numeric',
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
});
const kinds = { estimated: 'モデル推定値', forecast: 'モデル予報値', observed: '実測値' };
const strokes = { estimated: [2, 4], forecast: [8, 5], observed: [] };

function read(key, fallback) {
  try { return JSON.parse(localStorage.getItem(key)) ?? fallback; }
  catch { return fallback; }
}
function write(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); return true; }
  catch { return false; }
}

const prefs = { place: 'tokyo', favorites: [], days: '3', hours: 6, threshold: 5,
  ...read('pressure:prefs', {}) };
if (!places.some(([id]) => id === prefs.place)) prefs.place = 'tokyo';
let data, bands, request, frame;
let step = 1;
const inset = 12;
const weatherHeight = 48;
const directions = ['北', '北北東', '北東', '東北東', '東', '東南東', '南東', '南南東',
  '南', '南南西', '南西', '西南西', '西', '西北西', '北西', '北北西'];
let hasWeather = false;
const spacer = document.createElement('div');
spacer.className = 'plot-space';
plot.replaceWith(spacer);
spacer.append(plot);

function savePrefs() {
  if (!write('pressure:prefs', prefs)) byId('status').textContent = '端末に設定を保存できませんでした。';
}

function fillPlaces() {
  place.replaceChildren();
  for (const [label, favorite] of [['お気に入り', true], ['地点一覧', false]]) {
    const group = document.createElement('optgroup');
    group.label = label;
    for (const [id, name] of places) {
      if (prefs.favorites.includes(id) === favorite) group.append(new Option(name, id));
    }
    if (group.children.length) place.append(group);
  }
  place.value = prefs.place;
  const active = prefs.favorites.includes(prefs.place);
  byId('favorite').textContent = active ? '★' : '☆';
  byId('favorite').setAttribute('aria-pressed', active);
}

function summarize() {
  const point = data?.points.find(item => item.stamp === Math.floor(Date.now() / HOUR) * HOUR);
  byId('pressure').textContent = Number.isFinite(point?.value) ? point.value.toFixed(1) : '—';
  byId('sample').textContent = Number.isFinite(point?.value)
    ? kinds[point.kind] + ' · ' + dates.format(point.stamp) + ' JST' : '現在時刻の値なし';
  byId('updated').textContent = data ? '最終取得 ' + dates.format(data.fetchedAt) + ' JST' : '最終取得 —';
}

function layout(center) {
  periodButtons.forEach(button => button.setAttribute('aria-pressed', button.dataset.days === prefs.days));
  const count = data?.points.length ?? 1;
  const intervals = prefs.days === 'all' ? count - 1 : Number(prefs.days) * 24;
  step = Math.max(1, scroll.clientWidth - inset * 2) / Math.max(1, intervals);
  spacer.style.width = Math.max(scroll.clientWidth, Math.ceil((count - 1) * step + inset * 2)) + 'px';
  if (center !== undefined) {
    scroll.scrollLeft = data ? inset + (center - data.points[0].stamp) / HOUR * step - scroll.clientWidth / 2 : 0;
  }
  scheduleDraw();
}

function scheduleDraw() {
  cancelAnimationFrame(frame);
  frame = requestAnimationFrame(draw);
}

function canvasContext(canvas, width, height) {
  const scale = Math.min(devicePixelRatio || 1, 2);
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  canvas.style.width = width + 'px';
  canvas.style.height = height + 'px';
  const ctx = canvas.getContext('2d');
  ctx.scale(scale, scale);
  ctx.font = '11px system-ui, sans-serif';
  return ctx;
}

function weatherSpacing() {
  return [3, 6, 12, 24, 48, 72].find(hours => hours * step >= 32) ?? 72;
}

function drawWind(ctx, point, x, y) {
  if (!Number.isFinite(point.speed)) return;
  const knots = Math.round(point.speed * 1.943844 / 5) * 5;
  ctx.save();
  ctx.translate(x, y);
  ctx.strokeStyle = ctx.fillStyle = '#294451';
  ctx.lineWidth = 1.15;
  ctx.beginPath();
  if (knots === 0) {
    ctx.arc(0, 0, 9, 0, Math.PI * 2);
    ctx.stroke();
  } else if (Number.isFinite(point.direction)) {
    ctx.rotate(point.direction * Math.PI / 180);
    const flags = Math.floor(knots / 50);
    const full = Math.floor(knots % 50 / 10);
    const half = knots % 10 === 5;
    const gap = Math.min(3.3, 14 / Math.max(1, flags + full + Number(half)));
    let end = -21;
    ctx.moveTo(0, -6.5);
    ctx.lineTo(0, end);
    for (let i = 0; i < full; i++) {
      const offset = end + (flags + i) * gap;
      ctx.moveTo(0, offset);
      ctx.lineTo(7, offset + 3);
    }
    if (half) {
      const offset = end + Math.max(1, flags + full) * gap;
      ctx.moveTo(0, offset);
      ctx.lineTo(4, offset + 2);
    }
    ctx.stroke();
    for (let i = 0; i < flags; i++) {
      ctx.beginPath();
      ctx.moveTo(0, end);
      ctx.lineTo(8, end + gap);
      ctx.lineTo(0, end + gap);
      ctx.fill();
      end += gap;
    }
  }
  ctx.restore();
}

function drawWeather(ctx, point, x) {
  const style = weatherStyle(point.weather);
  ctx.save();
  ctx.translate(x, weatherHeight / 2);
  ctx.scale(.72, .72);
  drawWind(ctx, point, 0, 0);
  if (!style) {
    ctx.fillStyle = '#788990';
    ctx.fillRect(-3, -0.7, 6, 1.4);
    ctx.restore();
    return;
  }
  const [, , shape, ink, fill] = style;
  ctx.strokeStyle = ink;
  ctx.fillStyle = fill;
  ctx.lineWidth = 1.65;
  ctx.beginPath();
  ctx.arc(0, 0, 6.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.beginPath();
  switch (shape) {
    case 'vertical':
      ctx.moveTo(0, -6.5);
      ctx.lineTo(0, 6.5);
      break;
    case 'double':
    case 'center-dot':
      ctx.arc(0, 0, 3.1, 0, Math.PI * 2);
      if (shape === 'center-dot') {
        ctx.fillStyle = ink;
        ctx.fill();
      }
      break;
    case 'cross':
      ctx.moveTo(-4.5, -4.5);
      ctx.lineTo(4.5, 4.5);
      ctx.moveTo(4.5, -4.5);
      ctx.lineTo(-4.5, 4.5);
      break;
    case 'bolt':
      ctx.moveTo(1, -4.5);
      ctx.lineTo(-2, 0);
      ctx.lineTo(2, 0);
      ctx.lineTo(-1, 4.5);
      break;
  }
  ctx.stroke();
  ctx.restore();
}

function draw() {
  const width = scroll.clientWidth;
  const height = scroll.clientHeight;
  if (!width || !height) return;
  const ctx = canvasContext(plot, width, height);
  const labels = canvasContext(axis, 46, height);
  const values = data?.points.map(point => point.value).filter(Number.isFinite) ?? [];
  if (!values.length) {
    ctx.fillStyle = '#4e666e';
    ctx.fillText('表示できる気圧データがありません', inset, 26);
    return;
  }
  const lowest = Math.min(...values);
  const highest = Math.max(...values);
  const tick = Math.max(2, Math.ceil((highest - lowest) / 25) * 5);
  const min = Math.floor((lowest - 1) / tick) * tick;
  const max = Math.ceil((highest + 1) / tick) * tick;
  const top = hasWeather ? weatherHeight + 8 : 16;
  const bottom = height - 32;
  const x = index => inset + index * step - scroll.scrollLeft;
  const y = value => bottom - (value - min) / (max - min) * (bottom - top);
  const first = Math.max(0, Math.floor(-x(0) / step));
  const last = Math.min(data.points.length - 1, Math.ceil((width - x(0)) / step));

  for (const [type, color, startY, endY] of [
    ['rise', '#d5e4f0', top, (top + bottom) / 2],
    ['fall', '#efd9d9', (top + bottom) / 2, bottom],
    ['unknown', '#6b777a', bottom - 7, bottom]
  ]) {
    ctx.fillStyle = color;
    ctx.strokeStyle = color;
    for (const [start, end] of bands[type]) {
      const left = Math.max(0, x(start));
      const right = Math.min(width, x(end));
      if (right <= left) continue;
      if (type !== 'unknown') {
        ctx.fillRect(left, startY, right - left, endY - startY);
        continue;
      }
      ctx.save();
      ctx.beginPath();
      ctx.rect(left, startY, right - left, endY - startY);
      ctx.clip();
      ctx.beginPath();
      for (let mark = left - 7; mark < right; mark += 5) {
        ctx.moveTo(mark, endY);
        ctx.lineTo(mark + 7, startY);
      }
      ctx.stroke();
      ctx.restore();
    }
  }

  ctx.fillStyle = labels.fillStyle = '#4e666e';
  labels.fillText('hPa', 10, top - 6);
  labels.textAlign = 'right';
  for (let value = min; value <= max; value += tick) {
    ctx.fillStyle = '#dce5e6';
    ctx.fillRect(0, Math.round(y(value)), width, 1);
    labels.fillText(value, 40, y(value) + 4);
  }
  ctx.fillStyle = '#4e666e';
  ctx.textAlign = 'center';
  const spacing = [3, 6, 12, 24, 48, 72, 96, 168].find(hours => hours * step >= 92) ?? 168;
  const symbolSpacing = weatherSpacing();
  for (let index = first; index <= last; index++) {
    const point = data.points[index];
    const jstHour = point.stamp / HOUR + 9;
    if (hasWeather && jstHour % symbolSpacing === 0 && x(index) >= 16 && x(index) <= width - 16) {
      drawWeather(ctx, point, x(index));
    }
    if (jstHour % spacing === 0 && x(index) >= 35 && x(index) <= width - 35) {
      ctx.fillText(dates.format(point.stamp), x(index), bottom + 20);
    }
  }
  const nowX = x((Date.now() - data.points[0].stamp) / HOUR);
  if (nowX >= 0 && nowX <= width) {
    ctx.fillStyle = '#115b61';
    ctx.fillRect(nowX, top, 1.5, bottom - top);
  }

  ctx.strokeStyle = ctx.fillStyle = '#235461';
  ctx.lineWidth = 2;
  for (const [kind, dash] of Object.entries(strokes)) {
    ctx.setLineDash(dash);
    ctx.beginPath();
    let connected = false;
    for (let index = Math.max(1, first); index <= last; index++) {
      const before = data.points[index - 1];
      const point = data.points[index];
      if (point.kind !== kind || !Number.isFinite(before.value) || !Number.isFinite(point.value) ||
          (before.kind === 'observed') !== (kind === 'observed')) {
        connected = false;
        continue;
      }
      if (!connected) ctx.moveTo(x(index - 1), y(before.value));
      ctx.lineTo(x(index), y(point.value));
      connected = true;
    }
    ctx.stroke();
  }
  for (let index = first; index <= last; index++) {
    const point = data.points[index];
    if (!Number.isFinite(point.value)) continue;
    if (Number.isFinite(data.points[index - 1]?.value) || Number.isFinite(data.points[index + 1]?.value)) continue;
    ctx.fillRect(x(index) - 2, y(point.value) - 2, 4, 4);
  }
}

function updateChart(center = Date.now()) {
  bands = classify(data?.points ?? [], prefs.hours, prefs.threshold);
  hasWeather = data?.points.some(point => weatherStyle(point.weather) || Number.isFinite(point.speed)) ?? false;
  byId('weather-detail').textContent = hasWeather
    ? '天気・風をタップすると詳細表示。矢羽根の軸は風が吹いてくる方向を示します。'
    : data ? 'この取得データには天気・風の情報がありません。' : '';
  summarize();
  layout(center);
}

async function refresh() {
  request?.abort();
  const controller = new AbortController();
  request = controller;
  const [id, , latitude, longitude] = places.find(([key]) => key === prefs.place);
  const key = 'pressure:data:' + id;
  data = read(key, undefined) ?? (data?.id === id ? data : undefined);
  const status = byId('status');
  status.textContent = data ? '更新中 · 保存済みデータを表示しています' : '気圧データを取得中…';
  updateChart();
  const timeout = setTimeout(() => controller.abort(), 10000);
  try {
    const params = new URLSearchParams({
      latitude, longitude, hourly: 'pressure_msl,weather_code,wind_speed_10m,wind_direction_10m',
      wind_speed_unit: 'ms', past_days: 3, forecast_days: 16, timezone: 'Asia/Tokyo'
    });
    const response = await fetch('https://api.open-meteo.com/v1/forecast?' + params, {
      signal: controller.signal, cache: 'no-store'
    });
    if (!response.ok) throw new Error('Forecast unavailable');
    const next = parseForecast(await response.json(), Date.now());
    if (request !== controller) return;
    data = { ...next, id };
    status.textContent = write(key, data) ? '' : '取得したデータを端末に保存できませんでした。';
    updateChart();
  } catch {
    if (request !== controller) return;
    status.textContent = data
      ? '更新できませんでした。前回取得したデータを表示しています。'
      : '気圧データを取得できませんでした。通信状況を確認し、更新してください。';
  } finally {
    clearTimeout(timeout);
  }
}

function centerTime() {
  return data ? data.points[0].stamp + (scroll.scrollLeft + scroll.clientWidth / 2 - inset) / step * HOUR
    : Date.now();
}

function showWeather(localX) {
  if (!hasWeather) return;
  const spacing = weatherSpacing();
  const left = scroll.scrollLeft;
  const visible = data.points.filter((point, index) => {
    const x = inset + index * step - left;
    return x >= 16 && x <= scroll.clientWidth - 16 && (point.stamp / HOUR + 9) % spacing === 0;
  });
  const target = data.points[0].stamp + (left + localX - inset) / step * HOUR;
  const point = visible.reduce((nearest, item) =>
    !nearest || Math.abs(item.stamp - target) < Math.abs(nearest.stamp - target) ? item : nearest, null);
  if (!point) return;
  const weather = weatherStyle(point.weather)?.[1] ?? '天気データなし';
  const heading = Number.isFinite(point.direction)
    ? directions[Math.round(((point.direction % 360) + 360) / 22.5) % 16] + 'の風 ' : '風速 ';
  const wind = Number.isFinite(point.speed)
    ? (point.speed === 0 ? '静穏 ' : heading) + point.speed.toFixed(1) + ' m/s' : '風データなし';
  byId('weather-detail').textContent =
    [dates.format(point.stamp) + ' JST', weather, wind, kinds[point.kind]].join(' · ');
}

fillPlaces();
place.addEventListener('change', () => {
  prefs.place = place.value;
  fillPlaces();
  void refresh();
  savePrefs();
});
byId('favorite').addEventListener('click', () => {
  prefs.favorites = prefs.favorites.includes(prefs.place)
    ? prefs.favorites.filter(id => id !== prefs.place) : [...prefs.favorites, prefs.place];
  fillPlaces();
  savePrefs();
});
byId('refresh').addEventListener('click', refresh);
byId('now').addEventListener('click', () => layout(Date.now()));
periodButtons.forEach(button => button.addEventListener('click', () => {
  const center = centerTime();
  prefs.days = button.dataset.days;
  savePrefs();
  layout(center);
}));
byId('settings').addEventListener('click', () => {
  byId('hours').value = prefs.hours;
  byId('threshold').value = prefs.threshold;
  dialog.showModal();
});
byId('cancel').addEventListener('click', () => dialog.close());
byId('criteria').addEventListener('submit', event => {
  event.preventDefault();
  prefs.hours = byId('hours').valueAsNumber;
  prefs.threshold = byId('threshold').valueAsNumber;
  savePrefs();
  updateChart(centerTime());
  dialog.close();
});
scroll.addEventListener('scroll', scheduleDraw, { passive: true });
plot.addEventListener('click', event => {
  if (event.offsetY < weatherHeight) showWeather(event.offsetX);
});
scroll.addEventListener('keydown', event => {
  if (event.key === 'Enter') showWeather(scroll.clientWidth / 2);
});
new ResizeObserver(() => layout(centerTime())).observe(scroll);
setInterval(() => { summarize(); scheduleDraw(); }, 60000);
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js').catch(error => console.warn('Service worker:', error));
}
void refresh();

