const CACHE = 'hit1m-v50';
const SHELL = ['./', 'index.html', 'js/00-nhat-ky-loi.js', 'js/01-co-ban.js', 'js/02-phat-nhac.js', 'js/03-loi-karaoke.js', 'js/04-danh-sach.js', 'js/05-hang-cho.js', 'js/06-tim-kiem.js', 'js/07-khoi-dong.js', 'js/08-giao-dien-mau.js', 'js/09-menu.js', 'js/10-sao-luu.js', 'js/11-thu-am.js', 'js/12-ho-so-chia-se.js', 'lib.js', 'config.js', 'style.css', 'manifest.webmanifest', 'icons/icon-192.png', 'icons/icon-512.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL.map((u) => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  // Dữ liệu bài hát: ưu tiên mạng để luôn mới, mất mạng thì dùng bản đã lưu
  const networkFirst = /\.(json|js|css|html)$/.test(url.pathname) || url.pathname.endsWith('/');
  if (networkFirst) {
    e.respondWith(
      fetch(e.request)
        .then((r) => {
          const copy = r.clone();
          caches.open(CACHE).then((c) => c.put(e.request, copy));
          return r;
        })
        .catch(() => caches.match(e.request))
    );
  } else {
    e.respondWith(
      caches.match(e.request).then((hit) => {
        const fresh = fetch(e.request, { cache: 'no-cache' })
          .then((r) => {
            const copy = r.clone();
            caches.open(CACHE).then((c) => c.put(e.request, copy));
            return r;
          })
          .catch(() => hit);
        return hit || fresh;
      })
    );
  }
});
