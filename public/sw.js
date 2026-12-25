/*
 * Service worker của CryptoVision (viết tay, không phụ thuộc thư viện).
 *
 * Mục tiêu: ứng dụng đã cài mở nhanh và vẫn hiện được khung giao diện khi mạng chập chờn.
 * - Tệp tĩnh có mã băm (/_next/static/...): cache-first (không bao giờ đổi nội dung).
 * - Trang HTML và dữ liệu điều hướng của Next: network-first, rớt mạng thì dùng bản đã lưu.
 * - Ảnh, biểu tượng, phông cùng nguồn: stale-while-revalidate.
 * - Gọi tới các nguồn dữ liệu (khác nguồn) và mọi yêu cầu không phải GET: KHÔNG can thiệp – số liệu thị trường luôn đi thẳng lên mạng.
 *
 * `__BUILD_ID__` được scripts/build-pages.mjs thay bằng mã bản build để dọn cache cũ sau mỗi lần phát hành.
 */
const VERSION = "__BUILD_ID__";
const STATIC_CACHE = `cv-static-${VERSION}`;
const PAGE_CACHE = `cv-pages-${VERSION}`;
const ASSET_CACHE = `cv-assets-${VERSION}`;
const SCOPE = new URL(self.registration.scope);

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(PAGE_CACHE)
      .then((cache) => cache.add(new Request(SCOPE.href, { cache: "reload" })))
      .catch(() => undefined)
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith("cv-") && !k.endsWith(`-${VERSION}`)).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

function isCacheable(res) {
  return res && res.status === 200 && res.type === "basic";
}

async function cacheFirst(request, cacheName) {
  const cache = await caches.open(cacheName);
  const hit = await cache.match(request);
  if (hit) return hit;
  const res = await fetch(request);
  if (isCacheable(res)) cache.put(request, res.clone());
  return res;
}

async function networkFirst(request, cacheName, fallbackToShell) {
  const cache = await caches.open(cacheName);
  try {
    const res = await fetch(request);
    if (isCacheable(res)) cache.put(request, res.clone());
    return res;
  } catch (err) {
    const hit = await cache.match(request, { ignoreSearch: fallbackToShell });
    if (hit) return hit;
    if (fallbackToShell) {
      const shell = await cache.match(SCOPE.href);
      if (shell) return shell;
    }
    throw err;
  }
}

async function staleWhileRevalidate(request, cacheName) {
  const cache = await caches.open(cacheName);
  const hit = await cache.match(request);
  const fresh = fetch(request)
    .then((res) => {
      if (isCacheable(res)) cache.put(request, res.clone());
      return res;
    })
    .catch(() => hit);
  return hit || fresh;
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== SCOPE.origin || !url.pathname.startsWith(SCOPE.pathname)) return; // API và nguồn khác: để trình duyệt tự xử lý
  if (url.pathname.endsWith("/sw.js")) return;

  if (url.pathname.includes("/_next/static/")) {
    event.respondWith(cacheFirst(request, STATIC_CACHE));
  } else if (request.mode === "navigate") {
    event.respondWith(networkFirst(request, PAGE_CACHE, true));
  } else if (/\.(png|jpg|jpeg|svg|webp|ico|woff2?)$/i.test(url.pathname)) {
    event.respondWith(staleWhileRevalidate(request, ASSET_CACHE));
  } else {
    event.respondWith(networkFirst(request, PAGE_CACHE, false)); // dữ liệu điều hướng (.txt/RSC), manifest...
  }
});
