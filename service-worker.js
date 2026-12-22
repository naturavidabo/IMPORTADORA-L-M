const OWN='lm-importadora-';
const CACHE=OWN+'v1.6.33';
const BASE='/IMPORTADORA-L-M/';
const CORE=[
  BASE,
  BASE+'index.html',
  BASE+'styles.css',
  BASE+'styles-extra.css',
  BASE+'network.css',
  BASE+'auth-fix.css?v=1.6.5',
  BASE+'theme-v14.css',
  BASE+'theme-v141.css',
  BASE+'theme-v141b.css',
  BASE+'theme-v15.css?v=1.6.33',
  BASE+'app.js?v=1.6.33',
  BASE+'appearance.css?v=1.6.33',
  BASE+'js/appearance.js?v=1.6.33',
  BASE+'vendor/supabase-2.120.1.js',
  BASE+'vendor/jspdf-4.2.1.min.js',
  BASE+'manifest.webmanifest',
  BASE+'js/config.js?v=1.6.11',
  BASE+'js/session-v15.js?v=1.6.19',
  BASE+'js/recovery.js?v=1.6.14',
  BASE+'js/catalog-pdf.js?v=1.6.33',
  BASE+'js/network.js?v=1.6.8',
  BASE+'js/network-dashboard-v15.js?v=1.6.8',
  BASE+'js/pwa.js?v=1.6.33',
  BASE+'js/ui-v141.js?v=1.6.8',
  BASE+'icons/icon-lm.svg',
  BASE+'icons/icon-192.svg',
  BASE+'icons/icon-512.svg',
  BASE+'icons/icon-lm-maskable.svg'
];
self.addEventListener('install',event=>{
  event.waitUntil(caches.open(CACHE).then(c=>c.addAll(CORE)).then(()=>self.skipWaiting()));
});
self.addEventListener('activate',event=>{
  event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith(OWN)&&k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim()));
});
self.addEventListener('fetch',event=>{
  const req=event.request;
  if(req.method!=='GET')return;
  const url=new URL(req.url);
  if(url.origin!==self.location.origin||!url.pathname.startsWith(BASE))return;
  if(req.mode==='navigate'){
    event.respondWith(fetch(req).then(res=>{
      const clone=res.clone();caches.open(CACHE).then(c=>c.put(BASE,clone));return res;
    }).catch(()=>caches.match(BASE)));
    return;
  }
  event.respondWith(caches.match(req).then(cached=>cached||fetch(req).then(res=>{
    const clone=res.clone();caches.open(CACHE).then(c=>c.put(req,clone));return res;
  })));
});