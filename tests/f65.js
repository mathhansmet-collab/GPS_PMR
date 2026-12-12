const { chromium } = require('playwright'); const http=require('http'), fs=require('fs'), path=require('path');
const ROOT='/tmp/deploy65', PORT=8799;
const ML=path.resolve('node_modules/maplibre-gl/dist/maplibre-gl.js'), MLCSS=path.resolve('node_modules/maplibre-gl/dist/maplibre-gl.css'), THREEJS='/tmp/three149/package/build/three.min.js';
fs.rmSync(ROOT,{recursive:true,force:true}); fs.mkdirSync(ROOT+'/icons',{recursive:true});
const S=path.resolve('..');
fs.copyFileSync(S+'/gps-pmr.html',ROOT+'/index.html'); fs.copyFileSync(S+'/pwa/sw.js',ROOT+'/sw.js'); fs.copyFileSync(S+'/accueil.html',ROOT+'/accueil.html'); fs.copyFileSync(S+'/pwa/manifest.json',ROOT+'/manifest.json');
for(const f of fs.readdirSync(S+'/icons')) fs.copyFileSync(S+'/icons/'+f,ROOT+'/icons/'+f);
for(const m of ['data-worker.js','transit-engine.js','multimodal-router.js','map-engine.js','street-voice.js','habit-engine.js','nav-plus.js','route-clean.js']) fs.copyFileSync(S+'/'+m,ROOT+'/'+m);
fs.mkdirSync(ROOT+'/vendor/maplibre',{recursive:true}); for(const f of ['maplibre-gl.js','maplibre-gl.css']) fs.copyFileSync(S+'/vendor/maplibre/'+f,ROOT+'/vendor/maplibre/'+f);

http.createServer((q,r)=>{ const u=decodeURIComponent(q.url.split('?')[0]); const f=path.join(ROOT,u==='/'?'index.html':u); if(!fs.existsSync(f)||fs.statSync(f).isDirectory()){r.writeHead(404);return r.end();} r.writeHead(200,{'content-type':{'.html':'text/html','.js':'text/javascript','.json':'application/json','.png':'image/png'}[path.extname(f)]||'text/plain'}); fs.createReadStream(f).pipe(r); }).listen(PORT);
function enc(pts){ const e=n=>{ n=n<0?~(n<<1):(n<<1); let s=''; while(n>=0x20){ s+=String.fromCharCode((0x20|(n&0x1f))+63); n>>=5; } return s+String.fromCharCode(n+63); }; let la=0,lo=0,o=''; for(const [x,y] of pts){ const a=Math.round(y*1e6),b=Math.round(x*1e6); o+=e(a-la)+e(b-lo); la=a;lo=b; } return o; }
let fails=0; const ok=(c,m,x)=>{ if(!c){fails++;console.log('❌',m,x===undefined?'':JSON.stringify(x));} else console.log('✅',m); };
const lat0=47.47, lon0=-0.56, K=111320, CL=Math.cos(lat0*Math.PI/180), dLon=m=>m/(K*CL);
let ovMode='none', ovBodies=[], vpay=[], elevMode='none';
const H={'access-control-allow-origin':'*'};
(async()=>{
  const b=await chromium.launch({args:['--use-gl=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist']});
  const ctx=await b.newContext({viewport:{width:390,height:800},deviceScaleFactor:2,isMobile:true,hasTouch:true,geolocation:{latitude:47.4739,longitude:-0.5520},permissions:['geolocation'],acceptDownloads:true});
  await ctx.route('**/*',async r=>{ const u=r.request().url(); if(u.startsWith('http://localhost:'+PORT)) return r.fallback();
    if(u.includes('maplibre-gl.js')) return r.fulfill({path:ML,contentType:'application/javascript'}); if(u.includes('maplibre-gl.css')) return r.fulfill({path:MLCSS,contentType:'text/css'});
    if(/three/.test(u)&&/\.js/.test(u)) return r.fulfill({path:THREEJS,contentType:'application/javascript',headers:H});
    return r.fulfill({status:200,contentType:'application/json',headers:H,body:'{"version":8,"sources":{},"layers":[{"id":"bg","type":"background","paint":{"background-color":"#cfd8dc"}}],"elements":[],"results":[],"features":[],"resources":[]}'}); });
  // Overpass : repères / incline / lieu
  let ovMode='lilas', ovCalls=0, adrCalls=0, adrMode='ok';
  await ctx.route(/overpass|kumi|coffee/,async r=>{ let body=''; try{ body=decodeURIComponent((r.request().postData()||'').replace(/^data=/,'')); }catch{} if(/\["name"\]/.test(body)&&/residential/.test(body)) ovCalls++; if(ovMode==='fail') return r.abort('failed');
    let els=[]; if(/\["name"\]/.test(body)&&/residential/.test(body)) els=[{type:'way',id:1,tags:{highway:'residential',name:'Rue des Lilas'},geometry:[{lat:lat0+0.00004,lon:lon0-0.001},{lat:lat0+0.00004,lon:lon0+0.01}]}];
    return r.fulfill({status:200,headers:H,contentType:'application/json',body:JSON.stringify({elements:els})}); });
  await ctx.route('**/api-adresse.data.gouv.fr/**',async r=>{ adrCalls++; if(adrMode==='fail') return r.abort('failed'); return r.fulfill({status:200,headers:H,contentType:'application/json',body:JSON.stringify({features:[{properties:{name:'Rue API',label:'Rue API 49100 Angers',distance:12}}]})}); });
  await ctx.route(/open-meteo|geopf/,r=>r.abort('failed'));
  await ctx.route(/valhalla/,async r=>{ let j; try{ j=JSON.parse(new URL(r.request().url()).searchParams.get('json')); }catch{ return r.fulfill({status:500,headers:H,body:'{}'}); } const L=j.locations; if(!L||!L[1]) return r.fulfill({status:500,headers:H,body:'{}'});
    const shape=enc([0,100,105,405,600].map(m=>[lon0+dLon(m),lat0]));
    const man=[{instruction:"Marchez vers l'est sur la rue Larevellière.",length:0.1,time:90,type:1,begin_shape_index:0,end_shape_index:1,street_names:['Rue Larevellière']},
      {instruction:"Gardez la gauche pour prendre l'allée.",length:0.005,time:4,type:24,begin_shape_index:1,end_shape_index:2},
      {instruction:"Tournez à gauche dans l'allée.",length:0.3,time:260,type:15,begin_shape_index:2,end_shape_index:3},
      {instruction:"Tournez à droite sur Av. Pasteur.",length:0.195,time:150,type:10,begin_shape_index:3,end_shape_index:4,street_names:['Av. Pasteur']},
      {instruction:"Vous êtes arrivé.",length:0,time:0,type:4,begin_shape_index:4,end_shape_index:4}];
    return r.fulfill({status:200,headers:H,contentType:'application/json',body:JSON.stringify({trip:{summary:{time:504,length:0.6},legs:[{shape,maneuvers:man}]}})}); });
  const p=await ctx.newPage(); const errs=[]; p.on('pageerror',e=>errs.push(e.message)); p.on('console',m=>{ if(/np-obs/.test(m.text())) console.log('CONSOLE',m.text()); }); const bad404=[]; p.on('response',r=>{ if(r.status()===404&&/localhost/.test(r.url())) bad404.push(r.url()); });
  await ctx.addInitScript(()=>{ try{ Object.defineProperty(navigator,'webdriver',{get:()=>false}); localStorage.setItem('gps_pmr_tuto_v1','1'); localStorage.setItem('gps_pmr_consent_v1','1'); }catch{} });
  await p.goto('http://localhost:'+PORT+'/'); await p.waitForFunction(()=>window.map&&map.getStyle(),null,{timeout:20000}); await p.waitForTimeout(2000);
  const E=(f,a)=>p.evaluate(f,a);
  await p.addScriptTag({path:require.resolve('axe-core/axe.min.js')});
  ok((await E(()=>typeof NavPlus))==='object','module nav-plus chargé'); ok(bad404.length===0,'aucun 404',bad404);
  const sw=await E(async()=>{ const ks=await caches.keys(); const k=ks.find(x=>/gps-pmr-app-v/.test(x)); const c=await caches.open(k); return {k,np:(await c.keys()).some(r=>/nav-plus\.js/.test(r.url))}; }).catch(()=>null);
  ok(!sw||(sw.k==='gps-pmr-app-v38'&&sw.np),'cache SW v17 contient nav-plus.js',sw);

  const setup=async(o={})=>{ await E(v=>{
      const lat0=47.47, lon0=-0.56, k=111320, cl=Math.cos(lat0*Math.PI/180), dLon=m=>m/(k*cl), idx=m=>m/10;
      const coords=[]; for(let m=0;m<=1000;m+=10) coords.push([lon0+dLon(m),lat0]);
      const steps=[{instruction:'Roulez tout droit',distance:300,type:1,street:'Rue Larevellière',beginIdx:0,endIdx:idx(300)},{instruction:'Tournez à droite sur Rue Tarin.',distance:400,type:10,street:'Rue Tarin',beginIdx:idx(300),endIdx:idx(700),verbalPost:'Continuez 400 mètres.'},{instruction:'Tournez à gauche sur Bd Foch.',distance:300,type:15,street:'Bd Foch',beginIdx:idx(700),endIdx:idx(1000)},{instruction:'Vous êtes arrivé.',distance:0,type:4,beginIdx:100,endIdx:100}];
      window.__say=[]; window.speakFR=(t,q)=>{ window.__say.push(t); tts.lastAt=Date.now(); };
      currentRoute={geojson:{type:'Feature',geometry:{type:'LineString',coordinates:coords}},coords,steps,destLat:v.dLat,destLon:lon0+dLon(1000),destName:v.name||'Test',options:{},timeSec:900,alerts:[],mode:'wheelchair'};
      nav=buildNavState(currentRoute); nav.startedAt=Date.now()-60000; isNavigating=true; profile='electric'; activeTransportTab='wheelchair';
    },{dLat:o.dLat||lat0,name:o.name}); };
  const walk=async(a,bm,s=5)=>{ await E(([a,b,s])=>{ for(let m=a;m<=b;m+=s) processGuidance(47.47,-0.56+m/(111320*Math.cos(47.47*Math.PI/180)),5); },[a,bm,s]); };
  const said=()=>E(()=>window.__say.slice());


  ok((await E(()=>typeof RouteClean))==='object','module route-clean chargé'); 
  const calc=async()=>{ await E(()=>{ localStorage.setItem('gps_pmr_sv_geo','1'); userPos={lat:47.47,lon:-0.56}; selectedOrigin={name:'📍 Ma position actuelle',lat:null,lon:null,isGPS:true}; activeTransportTab='wheelchair'; }); await E(()=>routeTo(47.47,-0.56+600/(111320*Math.cos(47.47*Math.PI/180)),'Test')); await p.waitForTimeout(2500); return E(()=>({txt:document.getElementById('routeSteps').textContent,steps:currentRoute.steps.map(s=>({i:s.instruction,d:s.distance,t:s.time,st:s.street,rc:s.rc}))})); };
  await E(()=>{ localStorage.removeItem('gps_pmr_rcnames_v1'); RouteClean.cacheClear(); StreetVoice.cacheClear(); });
  let r=await calc();
  ok(!/allée/i.test(r.txt),'plus aucun « allée » dans la liste des étapes',r.txt);
  ok(!/Gardez la gauche/.test(r.txt)&&r.steps.length===4,'micro-manœuvre « Gardez la gauche » supprimée (4 étapes)',r.steps);
  ok(r.steps[0].d===105&&r.steps[0].t===94&&/\(105 m\)/.test(r.txt),'distance de l\'étape précédente recalculée : 105 m (et 94 s)',r.steps[0]);
  ok(r.steps.reduce((a,s)=>a+s.d,0)===600,'distance totale inchangée (600 m)');
  ok(/Tournez à gauche sur la rue des Lilas\./.test(r.txt),'« Tournez à gauche sur la rue des Lilas » (nom OSM trouvé via Overpass)',r.txt);
  ok(/Tournez à droite sur l'avenue Pasteur\./.test(r.txt),'« Av. Pasteur » → « l\'avenue Pasteur »',r.txt);
  ok(!!(await E(()=>localStorage.getItem('gps_pmr_rcnames_v1'))),'noms gardés en cache local persistant');
  // hors ligne : plus aucun appel réseau, mêmes noms
  ovMode='fail'; adrMode='fail'; const o0=ovCalls, a0=adrCalls; r=await calc();
  ok(/sur la rue des Lilas/.test(r.txt)&&!/allée/i.test(r.txt),'2e calcul hors réseau : noms relus du cache',r.txt);
  ok(ovCalls===o0&&adrCalls===a0,'aucune requête Overpass / API Adresse refaite',{ovCalls,o0,adrCalls,a0});
  // niveau 2 : Overpass sans résultat → API Adresse
  ovMode='lilas'; adrMode='ok'; await E(()=>{ RouteClean.cacheClear(); StreetVoice.cacheClear(); }); await p.route(/overpass|kumi|coffee/,r=>r.fulfill({status:200,headers:H,contentType:'application/json',body:'{"elements":[]}'}));
  const a1=adrCalls; r=await calc(); ok(adrCalls>a1&&/Tournez à gauche sur la rue API\./.test(r.txt),'niveau 2 : API Adresse quand rien en local / Overpass',r.txt);
  // guidage : voix + « Puis »
  await E(()=>{ window.__say=[]; window.speakFR=(t,q)=>{ window.__say.push(t); tts.lastAt=Date.now(); }; nav=buildNavState(currentRoute); nav.startedAt=Date.now()-60000; isNavigating=true; document.body.classList.add('nav-mode'); profile='electric'; });
  await E(()=>{ for(let m=0;m<=130;m+=5) processGuidance(47.47,-0.56+m/(111320*Math.cos(47.47*Math.PI/180)),5); });
  const say=await E(()=>window.__say.slice()); ok(say.some(t=>/tournez à gauche sur la rue API/i.test(t))&&!say.some(t=>/allée/i.test(t)),'voix : « …tournez à gauche sur la rue API », jamais « allée »',say);
  await E(()=>{ nav.stepIdx=0; nav.progress=60; updateHud(); }); const hn=await E(()=>document.getElementById('hudNext').textContent); ok(!/Gardez|allée/i.test(hn),'« Puis » ne montre pas de raccord de trottoir',hn);
  ok(errs.length===0,'aucune erreur JS',errs);
  console.log(fails?('❌ '+fails+' échec(s)'):'✅ f65 OK'); await b.close(); process.exit(fails?1:0);
})().catch(e=>{ console.log('CRASH',e); process.exit(2); });
