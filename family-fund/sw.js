const V="ff-v2",FILES=["/","/manifest.webmanifest","/icon-192.png","/icon-512.png","/icon-180.png"];
self.addEventListener("install",e=>{e.waitUntil(caches.open(V).then(c=>c.addAll(FILES)).then(()=>self.skipWaiting()))});
self.addEventListener("activate",e=>{e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(x=>x!==V).map(x=>caches.delete(x)))).then(()=>self.clients.claim()))});
self.addEventListener("fetch",e=>{
  const r=e.request,u=new URL(r.url);
  if(r.method!=="GET"||u.origin!==location.origin||u.pathname==="/sw.js"||u.pathname.startsWith("/sb/"))return;
  const key=r.mode==="navigate"?"/":r;
  e.respondWith(caches.open(V).then(async c=>{
    const hit=await c.match(key);
    const net=fetch(r).then(x=>{if(x.ok)c.put(key,x.clone());return x}).catch(()=>hit);
    return hit||net;
  }));
});
