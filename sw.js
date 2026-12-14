/* 练声平台 Service Worker
 * 缓存优先 + 后台更新（stale-while-revalidate）：
 *   - 命中缓存立刻返回，断网/弱网/GitHub Pages 打不开时也能秒开继续练声；
 *   - 同时后台静默拉取新版写回缓存，下次打开即升级。
 * 只在 http(s) 下注册；file:// 双击打开时不需要它也能运行。
 * 修改任何前端文件后，请同步把 CACHE 版本号 +1，否则老用户看不到新版。
 */
const CACHE = 'liansheng-v2';
const SHELL = [
  './', './index.html', './styles.css', './app.js', './lib/core.js',
  './manifest.webmanifest', './icon.svg',
  './icon-192.png', './icon-512.png', './apple-touch-icon.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

async function refresh(req) {
  try {
    const res = await fetch(req);
    if (res && res.ok && res.type === 'basic') {
      const copy = res.clone();
      caches.open(CACHE).then((c) => c.put(req, copy));
    }
    return res;
  } catch { /* 离线时静默失败，缓存照常可用 */ }
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // 不代理任何外部请求
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const cached = await cache.match(req);
    const network = refresh(req); // 不 await：后台更新，不阻塞首屏
    if (cached) return cached;
    const res = await network;
    if (res) return res;
    if (req.mode === 'navigate') {
      const shell = await cache.match('./index.html');
      if (shell) return shell;
    }
    return new Response('离线且未缓存：' + url.pathname, { status: 503, statusText: 'Offline' });
  })());
});
