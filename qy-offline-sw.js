// Static files only. Never cache API requests, customer links, quote data or Stripe responses.
const CACHE="quotesya-staging-static-20261228-team-v6";
self.addEventListener("install",e=>{e.waitUntil(caches.open(CACHE).then(c=>c.addAll(["./index.html","./qy-upgrade.js","./qy-team.js","./offline-draft.html"])).then(()=>self.skipWaiting()))});
self.addEventListener("activate",e=>{e.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith("quotesya-staging-static-")&&k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim()))});
self.addEventListener("fetch",e=>{
 const r=e.request,u=new URL(r.url);if(r.method!=="GET"||u.origin!==self.location.origin||u.search||u.pathname.endsWith("/quote.html"))return;
 if(r.mode==="navigate"&&(u.pathname.endsWith("/")||u.pathname.endsWith("/index.html")||u.pathname.endsWith("/offline-draft.html"))){e.respondWith(fetch(r).catch(()=>caches.match(u.pathname.endsWith("/offline-draft.html")?"./offline-draft.html":"./index.html")));return;}
 if(u.pathname.endsWith("/qy-upgrade.js")||u.pathname.endsWith("/qy-team.js"))e.respondWith(fetch(r).catch(()=>caches.match("./"+u.pathname.split("/").pop())));
});
