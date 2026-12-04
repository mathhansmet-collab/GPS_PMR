const { chromium } = require('playwright'); const http=require('http'), fs=require('fs'), path=require('path');
const ROOT='/tmp/deploy42', PORT=8768, BASE='/GPS_PMR/';
const ML=path.resolve('node_modules/maplibre-gl/dist/maplibre-gl.js'), MLCSS=path.resolve('node_modules/maplibre-gl/dist/maplibre-gl.css');
fs.rmSync(ROOT,{recursive:true,force:true}); fs.mkdirSync(ROOT+'/icons',{recursive:true});
const S=path.resolve('..');
fs.copyFileSync(S+'/gps-pmr.html',ROOT+'/index.html'); fs.copyFileSync(S+'/pwa/sw.js',ROOT+'/sw.js'); fs.copyFileSync(S+'/accueil.html',ROOT+'/accueil.html'); fs.copyFileSync(S+'/pwa/manifest.json',ROOT+'/manifest.json'); fs.copyFileSync(S+'/pwa/generateur-icones.html',ROOT+'/generateur-icones.html');
for(const f of fs.readdirSync(S+'/icons')) fs.copyFileSync(S+'/icons/'+f,ROOT+'/icons/'+f);
for(const m of ['data-worker.js','transit-engine.js','multimodal-router.js','map-engine.js','street-voice.js','habit-engine.js','nav-plus.js','route-clean.js','tools.js']) fs.copyFileSync(S+'/'+m,ROOT+'/'+m);
fs.cpSync(S+'/vendor',ROOT+'/vendor',{recursive:true});

const seen404=[], served=[];
const srv=http.createServer((q,r)=>{ const u=decodeURIComponent(q.url.split('?')[0]); if(!u.startsWith(BASE)){ seen404.push(u); r.writeHead(404); return r.end(); }
  const rel=u.slice(BASE.length)||'index.html'; const f=path.join(ROOT,rel); if(!fs.existsSync(f)||fs.statSync(f).isDirectory()){ seen404.push(u); r.writeHead(404); return r.end(); }
  served.push(rel); const ext=path.extname(f); r.writeHead(200,{'content-type':{'.html':'text/html','.js':'text/javascript','.json':'application/manifest+json','.png':'image/png'}[ext]||'text/plain'}); fs.createReadStream(f).pipe(r); }).listen(PORT);
let fails=0; const ok=(c,m,x)=>{ if(!c){fails++;console.log('❌',m,x===undefined?'':JSON.stringify(x));} else console.log('✅',m); };
async function mockCtx(ctx){ await ctx.route('**/*',async r=>{ const u=r.request().url(); if(u.startsWith('http://localhost:'+PORT)) return r.fallback(); const H={'access-control-allow-origin':'*'};
  if(u.includes('maplibre-gl.js')) return r.fulfill({path:ML,contentType:'application/javascript'}); if(u.includes('maplibre-gl.css')) return r.fulfill({path:MLCSS,contentType:'text/css'}); if(/three\.min\.js/.test(u)) return r.fulfill({status:200,contentType:'application/javascript',body:'/* three (mock) */'});
  if(/overpass|kumi|coffee/.test(u)) return r.fulfill({status:200,headers:H,contentType:'application/json',body:JSON.stringify({elements:/construction/.test(decodeURIComponent(r.request().postData()||''))?[{type:'way',id:9,tags:{highway:'footway',footway:'sidewalk',incline:'8%',width:'1.2'},geometry:[{lat:47.4701,lon:-0.5601},{lat:47.4702,lon:-0.5605}]}]:[]})});
  return r.fulfill({status:200,contentType:'application/json',headers:H,body:'{"version":8,"sources":{},"layers":[],"elements":[],"results":[],"features":[],"resources":[]}'}); }); }
(async()=>{
  const b=await chromium.launch({args:['--use-gl=swiftshader','--enable-unsafe-swiftshader']});
  // A. sous-dossier /GPS_PMR/
  { const ctx=await b.newContext({viewport:{width:1000,height:700},geolocation:{latitude:47.47,longitude:-0.56},permissions:['geolocation']}); await mockCtx(ctx); const p=await ctx.newPage(); const errs=[];
    p.on('pageerror',e=>errs.push(e.message)); await p.addInitScript(()=>{ window.__rej=[]; addEventListener('unhandledrejection',e=>window.__rej.push(String(e.reason&&e.reason.message||e.reason))); });
    await p.goto('http://localhost:'+PORT+BASE); await p.waitForFunction(()=>navigator.serviceWorker&&navigator.serviceWorker.controller,null,{timeout:20000}).catch(async()=>{ await p.reload(); await p.waitForFunction(()=>!!navigator.serviceWorker.controller,null,{timeout:15000}).catch(()=>{}); });
    await p.waitForTimeout(3000);
    const info=await p.evaluate(async()=>{ const reg=await navigator.serviceWorker.getRegistration(); const man=await (await fetch(document.querySelector('link[rel=manifest]').href)).json(); const ic=[...document.querySelectorAll('link[rel*=icon]')].map(l=>l.href); return {scope:reg&&reg.scope, man:{start:man.start_url,scope:man.scope,icons:man.icons.map(i=>new URL(i.src,document.querySelector('link[rel=manifest]').href).href),sc:(man.shortcuts||[]).map(s=>s.url)}, ic, caches:await caches.keys()}; });
    ok(info.scope==='http://localhost:'+PORT+BASE,'A1 portée du Service Worker = /GPS_PMR/',info.scope);
    ok(!seen404.length,'A2 aucune erreur 404 (icônes, manifest, sw.js, index)',seen404);
    ok(info.man.icons.every(u=>u.includes(BASE+'icons/')),'A3 icônes du manifest relatives au dossier',info.man.icons);
    ok(info.man.sc.every(u=>!u.startsWith('/')),'A4 raccourcis du manifest relatifs',info.man.sc);
    ok(info.ic.every(u=>u.includes(BASE)),'A5 icônes du <head> relatives',info.ic);
    ok(info.caches.includes('gps-pmr-app-v25'),'A6 cache applicatif gps-pmr-app-v22 créé',info.caches);
    ok((await p.evaluate(()=>window.__rej)).length===0,'A7 aucune promesse rejetée non gérée',await p.evaluate(()=>window.__rej));
    ok(!errs.length,'A8 aucune erreur JS',errs);
    // sw ↔ index : purge
    const pr=await p.evaluate(async()=>{ const c=await caches.open('gps-pmr-data-v1'); await c.put(new Request('https://gps-pmr.local/pmr/zz'),new Response('{}')); const a=new Promise(r=>{navigator.serviceWorker.addEventListener('message',e=>{ if(e.data&&e.data.type==='PMR_DATA_CACHE_CLEARED') r(true); }); setTimeout(()=>r(false),4000);}); await PmrDataUpdater.refresh(); return {ack:await a, gone:!(await (await caches.open('gps-pmr-data-v1')).match(new Request('https://gps-pmr.local/pmr/zz')))}; });
    ok(pr.ack&&pr.gone,'A9 bouton « Actualiser » → CLEAR_PMR_DATA_CACHE → purge + accusé',pr);
    // C. logique PMR : manuel (≤ 5 %) ↔ électrique (≤ 10 %) recolore la carte + autonomie
    await p.evaluate(()=>{ map.jumpTo({center:[-0.5603,47.4701],zoom:16}); setProfile('manual'); }); await p.waitForFunction(()=>PmrDataUpdater.store.has('osm:way/9'),null,{timeout:15000}).catch(()=>{});
    const m1=await p.evaluate(()=>PmrDataUpdater.store.get('osm:way/9')&&PmrDataUpdater.store.get('osm:way/9').properties.status);
    await p.evaluate(()=>setProfile('electric')); await p.waitForTimeout(700);
    const m2=await p.evaluate(()=>PmrDataUpdater.store.get('osm:way/9').properties.status);
    ok(m1==='blocked'&&m2==='warning','C1 pente 8 % : bloquant en manuel (≤ 5 %), difficile en électrique (≤ 10 %)',[m1,m2]);
    const bt=await p.evaluate(()=>({a:batteryRisk({pct:80,rangeKm:30,km:3,ascentM:0,reservePct:15}).one,b:batteryRisk({pct:80,rangeKm:30,km:3,ascentM:60,reservePct:15}).one}));
    ok(bt.b>bt.a,'C2 le dénivelé augmente la consommation estimée',bt);
    const vp=await p.evaluate(async()=>{ let pl=null; const of=window.fetch; window.fetch=(u,o)=>{ if(String(u).includes('valhalla1')&&String(u).includes('/route')) pl=JSON.parse(new URL(u).searchParams.get('json')); return of(u,o); };
      wcSettings={...wcSettings,width:62,slope:4,curb:1}; setAvoidCobbles(true,false); try{ await callValhalla([-0.56,47.47],47.471,-0.559,4,null); }catch{} const cr=pl&&pl.costing_options.pedestrian; pl=null; try{ await calculatePmrRoute([-0.56,47.47],[-0.559,47.471],{}); }catch{} window.fetch=of; return {app:cr, cal:pl&&pl.costing_options.pedestrian}; });
    ok(vp.app&&vp.cal&&vp.app.max_grade===4&&vp.cal.max_grade===4&&vp.app.avoid_bad_surfaces===1&&vp.cal.avoid_bad_surfaces===1&&vp.app.step_penalty===vp.cal.step_penalty,'C3 Valhalla : l\'appli et calculatePmrRoute appliquent les mêmes réglages (pente, pavés, bordure)',vp);
    await ctx.close(); }
  // B. navigation privée : stockage bloqué
  { const ctx=await b.newContext({viewport:{width:1000,height:700},geolocation:{latitude:47.47,longitude:-0.56},permissions:['geolocation'],serviceWorkers:'block'}); await mockCtx(ctx); const p=await ctx.newPage(); const errs=[];
    p.on('pageerror',e=>errs.push(e.message)); await p.addInitScript(()=>{ window.__rej=[]; addEventListener('unhandledrejection',e=>window.__rej.push(String(e.reason&&e.reason.message||e.reason)));
      const boom=()=>{ throw new DOMException('denied','SecurityError'); };
      Object.defineProperty(window,'localStorage',{get(){ boom(); },configurable:true}); Object.defineProperty(window,'indexedDB',{get(){ return undefined; },configurable:true}); Object.defineProperty(window,'caches',{get(){ return undefined; },configurable:true});
      Object.defineProperty(window,'speechSynthesis',{value:undefined,configurable:true}); delete window.SpeechRecognition; delete window.webkitSpeechRecognition; delete window.Notification; Object.defineProperty(navigator,'vibrate',{value:undefined,configurable:true}); Object.defineProperty(navigator,'getBattery',{value:undefined,configurable:true}); });
    await p.goto('http://localhost:'+PORT+BASE); await p.waitForTimeout(4500);
    const up=await p.evaluate(()=>typeof map!=='undefined'&&!!map.getLayer('pmr-points-layer'));
    ok(up,'B1 appli démarre sans localStorage / IndexedDB / Cache API / voix / Notification',errs);
    ok(!errs.length,'B2 aucune erreur JS en mode « stockage bloqué »',errs);
    ok((await p.evaluate(()=>window.__rej)).length===0,'B3 aucune promesse rejetée non gérée',await p.evaluate(()=>window.__rej));
    await ctx.close(); }
  await b.close(); srv.close(); console.log(fails?'ÉCHEC':'TOUT OK'); process.exit(fails?1:0);
})();
