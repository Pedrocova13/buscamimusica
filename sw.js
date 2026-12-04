// Modo offline: la app se abre sin conexión y las portadas ya vistas se guardan.
const SHELL_CACHE = 'sintonia-shell-v3';
const IMG_CACHE = 'sintonia-img-v1';
const SHELL = [
  './',
  'index.html',
  'styles.css',
  'manifest.webmanifest',
  'assets/icon.svg',
  'assets/fonts/bricolage-grotesque-latin.woff2',
  'assets/fonts/bricolage-grotesque-latin-ext.woff2',
  'src/app.js',
  'src/filters.js',
  'src/rank.js',
  'src/engine.js',
  'src/deezer.js',
  'src/spotify.js',
  'src/session.js',
  'src/account.js',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(SHELL_CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== SHELL_CACHE && k !== IMG_CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  // Archivos de la app: primero la red (para recibir cambios), si no hay, la copia guardada.
  // La API de cuentas nunca se guarda en caché.
  if (url.origin === location.origin && !url.pathname.startsWith('/api/')) {
    e.respondWith(
      fetch(req)
        .then((res) => {
          if (res.ok) caches.open(SHELL_CACHE).then((c) => c.put(req, res.clone()));
          return res;
        })
        .catch(() => caches.match(req, { ignoreSearch: true }).then((hit) => hit || caches.match('index.html'))),
    );
    return;
  }

  // Portadas de Deezer: primero la copia guardada.
  // shortcut: la caché de imágenes no tiene límite de tamaño; si crece mucho, recortar por antigüedad.
  if (url.hostname.endsWith('dzcdn.net') && req.destination === 'image') {
    e.respondWith(
      caches.open(IMG_CACHE).then(async (c) => {
        const hit = await c.match(req);
        if (hit) return hit;
        const res = await fetch(req);
        c.put(req, res.clone());
        return res;
      }),
    );
  }
  // Todo lo demás (Spotify, Deezer API, avances de audio) va directo a la red.
});
