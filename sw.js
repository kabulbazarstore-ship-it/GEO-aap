const CACHE_NAME = 'geo-cache-v2';
const ASSETS_TO_CACHE = [
  './',
  './index.html',
  './style.css',
  './app.js',
  './all.min.css',
  './manifest.json',
  './icon-192.png',
  './icon-512.png'
];

// ۱. نصب سرویس ورکر و کش کردن فایل‌های اصلی
self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      return cache.addAll(ASSETS_TO_CACHE);
    }).catch(err => console.log('Cache error:', err))
  );
});

// ۲. فعال‌سازی و پاک کردن کش‌های قدیمی
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((cacheNames) => {
      return Promise.all(
        cacheNames.map((cache) => {
          if (cache !== CACHE_NAME) {
            return caches.delete(cache);
          }
        })
      );
    })
  );
  self.clients.claim();
});

// ۳. استراتژی دریافت (Fetch)
self.addEventListener('fetch', (event) => {
  const url = event.request.url;

  // به هیچ وجه درخواست‌های مربوط به Firebase و API ها را کش نکن (باعث تداخل می‌شود)
  if (url.includes('firebase') || 
      url.includes('googleapis.com') || 
      url.includes('firestore') || 
      url.includes('gstatic.com')) {
    return; // اجازه بده مثل حالت عادی از اینترنت لود شوند
  }

  // برای بقیه فایل‌ها: اول از کش بده، اگر نبود از اینترنت بگیر و کش کن (Cache First)
  event.respondWith(
    caches.match(event.request).then((cachedResponse) => {
      if (cachedResponse) {
        return cachedResponse; // اگر در کش بود، سریع نمایش بده
      }

      return fetch(event.request).then((response) => {
        // اگر درخواست موفق بود و از نوع فایل‌های استاتیک بود، کش کن
        if (response && response.status === 200 && response.type === 'basic') {
          const responseToCache = response.clone();
          caches.open(CACHE_NAME).then((cache) => {
            cache.put(event.request, responseToCache);
          });
        }
        return response;
      }).catch(() => {
        // اگر اینترنت قطع بود و فایلی در کش نبود (مثلاً عکس‌های داینامیک)
        // اینجا می‌تونی یک صفحه خطای آفلاین برگردونی، فعلاً خالی برمی‌گردونیم
        return new Response('', { status: 404, statusText: 'Offline' });
      });
    })
  );
});