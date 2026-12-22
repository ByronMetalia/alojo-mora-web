// The service worker never caches Drive documents, private catalog, OAuth requests, or metadata.
self.addEventListener('install', e => e.waitUntil(self.skipWaiting()));
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', e => {
  if(e.request.mode!=='navigate'||!e.request.url.startsWith(self.registration.scope))return;
  e.respondWith(fetch(e.request,{cache:'no-cache'}).catch(()=>new Response('<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>ALOJO MORA</title><body style="background:#101411;color:#f5f4eb;padding:24px;font:18px system-ui"><h1>ALOJO MORA</h1><p>Conéctate a Internet para consultar tu biblioteca privada.</p></body>',{status:503,headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'}})));
});
