const CACHE_NAME = 'hinata-dashboard-v4';
const CDN_HOST = 'cdn.jsdelivr.net';

const urlsToCache = [
    './',
    './index.html',
    './style.css',
    './js/config.js',
    './js/dateUtils.js',
    './js/rankUi.js',
    './js/urlState.js',
    './js/share.js',
    './js/viewport.js',
    './js/groupSummary.js',
    './js/recordStats.js',
    './js/recordRenderers.js',
    './js/periodStats.js',
    './js/store.js',
    './js/calendar.js',
    './js/views.js',
    './js/modal.js',
    './js/main.js'
];

self.addEventListener('install', event => {
    self.skipWaiting();
    event.waitUntil(
        caches.open(CACHE_NAME).then(cache => cache.addAll(urlsToCache))
    );
});

self.addEventListener('activate', event => {
    event.waitUntil(
        caches.keys()
            .then(keys => Promise.all(keys.filter(k => k !== CACHE_NAME).map(k => caches.delete(k))))
            .then(() => self.clients.claim())
    );
});

// ネットワーク・ファースト。オフライン時のみキャッシュを返す
self.addEventListener('fetch', event => {
    const req = event.request;
    if (req.method !== 'GET') return;

    const url = new URL(req.url);
    const sameOrigin = url.origin === self.location.origin;
    if (!sameOrigin && url.hostname !== CDN_HOST) return;

    // ?v=タイムスタンプ付きURLがキャッシュに溜まらないよう、キーからvを除く
    url.searchParams.delete('v');
    const key = url.href;

    // 同一オリジンのJS/JSON等は毎回サーバーに更新確認（変更なしなら304）。
    // ES Modules は main.js だけが ?v= 付きで読まれるため、他モジュールがHTTPキャッシュに残って
    // デプロイ直後に新旧が混ざるのを防ぐ。ページ遷移（navigate）のリクエストには触れない。
    const networkReq = (sameOrigin && req.mode !== 'navigate') ? new Request(req, { cache: 'no-cache' }) : req;

    event.respondWith(
        fetch(networkReq)
            .then(res => {
                const cacheable = sameOrigin
                    ? res.status === 200 && res.type === 'basic'
                    : res.ok || res.type === 'opaque';
                if (cacheable) {
                    const copy = res.clone();
                    event.waitUntil(caches.open(CACHE_NAME).then(cache => cache.put(key, copy)));
                }
                return res;
            })
            .catch(() =>
                caches.match(key).then(hit =>
                    hit || (req.mode === 'navigate' ? caches.match('./index.html') : null) || Response.error()
                )
            )
    );
});
