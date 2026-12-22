const CACHE='warrior-mobile-v0.20.1';
const SHELL=['./notes-live.js?v=0.20.1','./assignment-tools.js?v=0.20.1','./notebook-core.js?v=0.20.1','./notebook-workspace.css?v=0.20.1','./pdf-import.js?v=0.20.1','./vendor/pdf-engine.js?v=5.6.205','./vendor/pdf-worker.js?v=5.6.205','./course_rules.js?v=0.20.1','./','./index.html','./app.css?v=0.20.1','./notes.css?v=0.20.1','./life-forge-client.js?v=0.20.1','./app.js?v=0.20.1','./notes-pdf.js?v=0.20.1','./manifest.webmanifest?v=0.20.1','./icons/icon192.png','./icons/icon512.png'];
self.addEventListener('install',e=>e.waitUntil(caches.open(CACHE).then(c=>c.addAll(SHELL.map(url=>new Request(url,{cache:'reload'})))).then(()=>self.skipWaiting())));
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith('warrior-mobile-')&&k!==CACHE).map(k=>caches.delete(k))))));
self.addEventListener('fetch',e=>{
  const u=new URL(e.request.url);
  if(e.request.method!=='GET'||u.hostname.includes('microsoftonline.com')||u.hostname.includes('graph.microsoft.com'))return;
  if(u.origin===location.origin){
    const req=(e.request.mode==='navigate'||/\/(?:index\.html|assignment-tools\.js|course_rules\.js|app\.js|life-forge-client\.js|notes-pdf\.js|notes-live\.js|notebook-core\.js|pdf-import\.js|notebook-workspace\.css|app\.css|notes\.css|manifest\.webmanifest)$/.test(u.pathname))?new Request(e.request,{cache:'no-store'}):e.request;
    e.respondWith(fetch(req).then(async r=>{
      if(r.ok)try{await(await caches.open(CACHE)).put(e.request,r.clone())}catch(_){}
      return r;
    }).catch(async()=>{
      const cache=await caches.open(CACHE),hit=await cache.match(e.request);
      if(hit)return hit;
      // HTML is a valid fallback only for navigation, never for JS, PDF or images.
      if(e.request.mode==='navigate')return(await cache.match('./index.html'))||Response.error();
      return Response.error();
    }));return;
  }
  e.respondWith(caches.match(e.request).then(hit=>hit||fetch(e.request)));
});
self.addEventListener('push',event=>{let data={};try{data=event.data?event.data.json():{}}catch(_){try{data={body:event.data?.text?.()||''}}catch(__){}}const title=data.title||'Warrior Hub',options={body:data.body||'Your Focus / Break phase finished.',icon:'./icons/icon192.png',badge:'./icons/icon192.png',tag:'warrior-study-phase',renotify:true,data:{url:data.url||'./#study',phase:data.phase||''}};event.waitUntil(self.registration.showNotification(title,options))});
self.addEventListener('notificationclick',event=>{event.notification.close();const target=new URL(event.notification?.data?.url||'./#study',self.registration.scope).href;event.waitUntil(clients.matchAll({type:'window',includeUncontrolled:true}).then(list=>{for(const c of list){if(c.url.startsWith(self.registration.scope)){c.navigate?.(target);return c.focus()}}return clients.openWindow(target)}))});



