const { chromium } = require('playwright'); const http=require('http'), fs=require('fs'), path=require('path');
const ROOT='/tmp/deploy66', PORT=8802;
const ML=path.resolve('node_modules/maplibre-gl/dist/maplibre-gl.js'), MLCSS=path.resolve('node_modules/maplibre-gl/dist/maplibre-gl.css'), THREEJS='/tmp/three149/package/build/three.min.js';
fs.rmSync(ROOT,{recursive:true,force:true}); fs.mkdirSync(ROOT+'/icons',{recursive:true});
const S=path.resolve('..');
fs.copyFileSync(S+'/gps-pmr.html',ROOT+'/index.html'); fs.copyFileSync(S+'/pwa/sw.js',ROOT+'/sw.js'); fs.copyFileSync(S+'/accueil.html',ROOT+'/accueil.html'); fs.copyFileSync(S+'/pwa/manifest.json',ROOT+'/manifest.json');
for(const f of fs.readdirSync(S+'/icons')) fs.copyFileSync(S+'/icons/'+f,ROOT+'/icons/'+f);
for(const m of ['data-worker.js','transit-engine.js','multimodal-router.js','map-engine.js','street-voice.js','habit-engine.js','nav-plus.js','route-clean.js']) fs.copyFileSync(S+'/'+m,ROOT+'/'+m);
fs.cpSync(S+'/vendor',ROOT+'/vendor',{recursive:true});

http.createServer((q,r)=>{ const u=decodeURIComponent(q.url.split('?')[0]); const f=path.join(ROOT,u==='/'?'index.html':u); if(!fs.existsSync(f)||fs.statSync(f).isDirectory()){r.writeHead(404);return r.end();} r.writeHead(200,{'content-type':{'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json','.png':'image/png'}[path.extname(f)]||'text/plain'}); fs.createReadStream(f).pipe(r); }).listen(PORT);
function enc(pts){ const e=n=>{ n=n<0?~(n<<1):(n<<1); let s=''; while(n>=0x20){ s+=String.fromCharCode((0x20|(n&0x1f))+63); n>>=5; } return s+String.fromCharCode(n+63); }; let la=0,lo=0,o=''; for(const [x,y] of pts){ const a=Math.round(y*1e6),b=Math.round(x*1e6); o+=e(a-la)+e(b-lo); la=a;lo=b; } return o; }
let fails=0; const ok=(c,m,x)=>{ if(!c){fails++;console.log('❌',m,x===undefined?'':JSON.stringify(x));} else console.log('✅',m); };
const lat0=47.47, lon0=-0.56, K=111320, CL=Math.cos(lat0*Math.PI/180), dLon=m=>m/(K*CL);
let ovMode='none', ovBodies=[], vpay=[], elevMode='none';
const H={'access-control-allow-origin':'*'};
(async()=>{
  const b=await chromium.launch({args:['--use-gl=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist']});
  const ctx=await b.newContext({viewport:{width:1280,height:800},geolocation:{latitude:47.4739,longitude:-0.5520},permissions:['geolocation'],acceptDownloads:true});
  await ctx.route('**/*',async r=>{ const u=r.request().url(); if(u.startsWith('http://localhost:'+PORT)) return r.fallback();
    if(u.includes('maplibre-gl.js')) return r.fulfill({path:ML,contentType:'application/javascript'}); if(u.includes('maplibre-gl.css')) return r.fulfill({path:MLCSS,contentType:'text/css'});
    if(/three/.test(u)&&/\.js/.test(u)) return r.fulfill({path:THREEJS,contentType:'application/javascript',headers:H});
    return r.fulfill({status:200,contentType:'application/json',headers:H,body:'{"version":8,"sources":{},"layers":[{"id":"bg","type":"background","paint":{"background-color":"#cfd8dc"}}],"elements":[],"results":[],"features":[],"resources":[]}'}); });
  // Overpass : repères / incline / lieu
  await ctx.route(/overpass|kumi|coffee/,async r=>{ let body=''; try{ body=decodeURIComponent((r.request().postData()||'').replace(/^data=/,'')); }catch{} ovBodies.push(body);
    let els=[];
    if(/traffic_signals/.test(body)){ if(ovMode==='signals') els=[{type:'node',id:1,lat:lat0,lon:lon0+dLon(300),tags:{highway:'traffic_signals'}}]; else if(ovMode==='crossing') els=[{type:'node',id:2,lat:lat0,lon:lon0+dLon(290),tags:{highway:'crossing'}}]; }
    else if(/\["incline"\]/.test(body)){ els=[{type:'way',id:5,center:{lat:lat0,lon:lon0},tags:{highway:'footway',incline:'8%',name:'Rampe du Quai'}}]; }
    else if(/wheelchair/.test(body)&&/around:35/.test(body)){ if(ovMode==='limited') els=[{type:'node',id:7,lat:lat0,lon:lon0,tags:{name:'Boucherie Lebouc',shop:'butcher',wheelchair:'limited','wheelchair:description':'Entrée étroite, seuil de 3 cm','toilets:wheelchair':'no'}}]; else if(ovMode==='yes') els=[{type:'node',id:8,lat:lat0,lon:lon0,tags:{name:'Mairie',amenity:'townhall',wheelchair:'yes',ramp:'yes'}}]; }
    return r.fulfill({status:200,headers:H,contentType:'application/json',body:JSON.stringify({elements:els})}); });
  await ctx.route(/data\.geopf\.fr/,async r=>{ const u0=r.request().url(); if(elevMode==='red') return r.fulfill({status:200,headers:H,contentType:'application/json',body:JSON.stringify({elevations:Array.from({length:(new URL(u0).searchParams.get('lon')||'').split('|').length},(_,i)=>50+Math.min(i,10)*1.6)})}); if(elevMode==='flat') return r.fulfill({status:200,headers:H,contentType:'application/json',body:JSON.stringify({elevations:Array.from({length:(new URL(u0).searchParams.get('lon')||'').split('|').length},(_,i)=>50+i*0.05)})}); return r.abort('failed'); });
  await ctx.route(/open-meteo/,r=>r.abort('failed'));
  await ctx.route(/valhalla/,async r=>{ let j; try{ j=JSON.parse(new URL(r.request().url()).searchParams.get('json')); }catch{ return r.fulfill({status:500,headers:H,body:'{}'}); } const L=j.locations; if(!L||!L[1]) return r.fulfill({status:500,headers:H,body:'{}'});
    vpay.push(j); const f=L[0],q=L[1]; const km=Math.max(0.2,Math.hypot((q.lat-f.lat)*110.54,(q.lon-f.lon)*111.32*Math.cos(f.lat*Math.PI/180))); const shape=enc([[f.lon,f.lat],[(f.lon+q.lon)/2,(f.lat+q.lat)/2],[q.lon,q.lat]]);
    return r.fulfill({status:200,headers:H,contentType:'application/json',body:JSON.stringify({trip:{summary:{time:Math.round(km*1000/1.1),length:km},legs:[{shape,maneuvers:[{instruction:'Roulez tout droit',length:km,type:1,begin_shape_index:0,end_shape_index:1,street_names:['Rue Larevellière']},{instruction:'Vous êtes arrivé.',length:0,type:4,begin_shape_index:2,end_shape_index:2}]}]}}) }); });
  const p=await ctx.newPage(); const errs=[]; p.on('pageerror',e=>errs.push(e.message)); p.on('console',m=>{ if(/np-obs/.test(m.text())) console.log('CONSOLE',m.text()); }); const bad404=[]; p.on('response',r=>{ if(r.status()===404&&/localhost/.test(r.url())) bad404.push(r.url()); });
  await ctx.addInitScript(()=>{ try{ Object.defineProperty(navigator,'webdriver',{get:()=>false}); localStorage.setItem('gps_pmr_tuto_v1','1'); localStorage.setItem('gps_pmr_consent_v1','1'); }catch{} });
  await p.goto('http://localhost:'+PORT+'/'); await p.waitForFunction(()=>window.map&&map.getStyle(),null,{timeout:20000}); await p.waitForTimeout(2000);
  const E=(f,a)=>p.evaluate(f,a);
  await p.addScriptTag({path:require.resolve('axe-core/axe.min.js')});
  ok((await E(()=>typeof NavPlus))==='object','module nav-plus chargé'); ok(bad404.length===0,'aucun 404',bad404);
  const sw=await E(async()=>{ const ks=await caches.keys(); const k=ks.find(x=>/gps-pmr-app-v/.test(x)); const c=await caches.open(k); return {k,np:(await c.keys()).some(r=>/nav-plus\.js/.test(r.url))}; }).catch(()=>null);
  ok(!sw||(sw.k==='gps-pmr-app-v39'&&sw.np),'cache SW v17 contient nav-plus.js',sw);


  await E(()=>{ localStorage.setItem('gps_pmr_legend','1'); });
  const geo=async()=>E(()=>{ const r=e=>{ const q=e.getBoundingClientRect(); return {l:q.left,r:q.right,t:q.top,b:q.bottom,w:q.width,h:q.height}; }; const g=document.querySelector('.maplibregl-ctrl-bottom-right .maplibregl-ctrl-group'); const lg=document.getElementById('legend'); const cs=getComputedStyle(lg); return {z:r(g),lg:r(lg),bg:cs.backgroundColor,rad:cs.borderTopLeftRadius,ov:cs.overflowY,mw:cs.maxWidth,vw:innerWidth,vh:innerHeight,sw:document.documentElement.scrollWidth,btn:r(g.querySelector('button')),col:cs.color}; });
  await E(()=>{ document.getElementById('legend').classList.add('collapsed'); alignLegend(); }); await p.waitForTimeout(500);
  let g=await geo();
  ok(g.lg.r<=g.z.l&&Math.abs((g.z.l-g.lg.r)-10)<=1.5,'pilule repliée à gauche du zoom, écart 10 px',{gap:g.z.l-g.lg.r});
  ok(Math.abs(g.lg.b-g.z.b)<=1.5,'même ligne de base que le bloc + / − (bas)',{lb:g.lg.b,zb:g.z.b});
  ok(Math.abs(g.lg.h-g.btn.h)<=1.5,'hauteur de la pilule = hauteur d\'un bouton de zoom',{h:g.lg.h,btn:g.btn.h});
  ok(g.bg==='rgb(15, 23, 42)'&&g.rad==='20px','pilule #0F172A, rayon 20 px (comme le zoom)',{bg:g.bg,rad:g.rad});
  ok(g.vw-g.z.r>=15&&g.vh-g.z.b>=15,'zoom à ≥ 16 px des bords',{r:g.vw-g.z.r,b:g.vh-g.z.b});
  await p.screenshot({path:'/tmp/leg_collapsed.png',clip:{x:900,y:560,width:380,height:240}});
  await p.click('#legend'); await p.waitForTimeout(500); g=await geo();
  ok(g.lg.w<=240.5&&g.lg.h<=g.vh*0.4+1&&g.ov==='auto','déplié : ≤ 240 px de large, ≤ 40 vh, défilement vertical',{w:g.lg.w,h:g.lg.h,ov:g.ov});
  ok(Math.abs(g.lg.b-g.z.b)<=1.5&&Math.abs((g.z.l-g.lg.r)-10)<=1.5,'ancré en bas à gauche du zoom : s\'ouvre vers le haut et la gauche',{gap:g.z.l-g.lg.r,db:g.lg.b-g.z.b});
  ok(!(g.lg.r>g.z.l&&g.lg.b>g.z.t)&&g.lg.t>g.vh*0.4,'aucun chevauchement avec +/− et centre de la carte dégagé',{top:g.lg.t});
  await p.screenshot({path:'/tmp/leg_open.png',clip:{x:900,y:400,width:380,height:400}});
  await p.setViewportSize({width:1280,height:560}); await p.waitForTimeout(500); g=await geo(); ok(g.lg.h<=560*0.4+1,'écran bas : hauteur limitée à 40 vh',g.lg.h);
  await p.click('#legend'); await p.waitForTimeout(300); g=await geo(); ok(g.lg.r<=g.z.l&&Math.abs(g.lg.b-g.z.b)<=1.5,'repli : toujours aligné',g);
  await p.setViewportSize({width:1280,height:800}); await p.waitForTimeout(500);
  const ax=await E(async()=>{ const r=await axe.run('#legend',{runOnly:['wcag2a','wcag2aa']}); return r.violations.map(v=>v.id); }); ok(ax.length===0,'axe : légende sans violation',ax);
  await p.setViewportSize({width:390,height:800}); await p.waitForTimeout(600); const mo=await E(()=>({d:getComputedStyle(document.getElementById('legend')).display,sw:document.documentElement.scrollWidth,vw:innerWidth})); ok(mo.sw<=mo.vw+1,'mobile : pas de débordement horizontal',mo);
  ok(errs.length===0,'aucune erreur JS',errs);
  console.log(fails?('❌ '+fails+' échec(s)'):'✅ f66 OK'); await b.close(); process.exit(fails?1:0);
})().catch(e=>{ console.log('CRASH',e); process.exit(2); });
