const V="ff-v3",FILES=["/","/manifest.webmanifest","/icon-192.png","/icon-512.png","/icon-180.png"];
self.addEventListener("install",e=>{e.waitUntil(caches.open(V).then(c=>c.addAll(FILES)).then(()=>self.skipWaiting()))});
self.addEventListener("activate",e=>{e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(x=>x!==V).map(x=>caches.delete(x)))).then(()=>self.clients.claim()))});
self.addEventListener("fetch",e=>{
  const r=e.request,u=new URL(r.url);
  if(r.method!=="GET"||u.origin!==location.origin||u.pathname==="/sw.js"||u.pathname.startsWith("/sb/"))return;
  const key=r.mode==="navigate"?"/":r;
  e.respondWith(caches.open(V).then(async c=>{
    const hit=await c.match(key);
    const net=fetch(r).then(x=>{if(x.ok){const a=hit&&hit.headers.get("etag"),b2=x.headers.get("etag");c.put(key,x.clone());if(a&&b2&&a!==b2&&r.mode==="navigate")self.clients.matchAll().then(cs=>cs.forEach(k=>k.postMessage("updated")))}return x}).catch(()=>hit);
    return hit||net;
  }));
});
