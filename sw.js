const prefix = 'pressure:' + self.registration.scope + ':';
const version = prefix + '0.2.1';
const shell = ['./', './index.html', './style.css', './app.js', './pressure.js',
  './manifest.webmanifest', './icon-192.png', './icon-512.png'];
self.addEventListener('install', event => {
  event.waitUntil(caches.open(version).then(cache => cache.addAll(
    shell.map(path => new Request(path, { cache: 'reload' }))
  )));
});
self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(
    keys.filter(key => key.startsWith(prefix) && key !== version).map(key => caches.delete(key))
  )).then(() => self.clients.claim()));
});
self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  const scope = self.registration.scope;
  if (request.mode === 'navigate' && url.origin + url.pathname === new URL(scope).origin + new URL(scope).pathname) {
    event.respondWith(caches.open(version).then(cache => cache.match(scope)));
  } else if (shell.some(path => new URL(path, scope).href === request.url)) {
    event.respondWith(caches.open(version).then(async cache => (await cache.match(request)) || fetch(request)));
  }
});

