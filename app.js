import { HOUR, places, parseForecast, classify } from './pressure.js';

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
  const top = 16;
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
  labels.fillText('hPa', 10, 10);
  labels.textAlign = 'right';
  for (let value = min; value <= max; value += tick) {
    ctx.fillStyle = '#dce5e6';
    ctx.fillRect(0, Math.round(y(value)), width, 1);
    labels.fillText(value, 40, y(value) + 4);
  }
  ctx.fillStyle = '#4e666e';
  ctx.textAlign = 'center';
  const spacing = [3, 6, 12, 24, 48, 72, 96, 168].find(hours => hours * step >= 92) ?? 168;
  for (let index = first; index <= last; index++) {
    const point = data.points[index];
    const jstHour = point.stamp / HOUR + 9;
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
      latitude, longitude, hourly: 'pressure_msl', past_days: 3,
      forecast_days: 16, timezone: 'Asia/Tokyo'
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
new ResizeObserver(() => layout(centerTime())).observe(scroll);
setInterval(() => { summarize(); scheduleDraw(); }, 60000);
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js').catch(error => console.warn('Service worker:', error));
}
void refresh();

