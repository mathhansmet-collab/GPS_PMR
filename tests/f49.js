const { chromium } = require('playwright'); const http=require('http'), fs=require('fs'), path=require('path');
const ROOT='/tmp/deploy49', PORT=8775;
const ML=path.resolve('node_modules/maplibre-gl/dist/maplibre-gl.js'), MLCSS=path.resolve('node_modules/maplibre-gl/dist/maplibre-gl.css'), THREEJS='/tmp/three149/package/build/three.min.js';
fs.rmSync(ROOT,{recursive:true,force:true}); fs.mkdirSync(ROOT+'/icons',{recursive:true});
const S=path.resolve('..');
fs.copyFileSync(S+'/gps-pmr.html',ROOT+'/index.html'); fs.copyFileSync(S+'/pwa/sw.js',ROOT+'/sw.js'); fs.copyFileSync(S+'/pwa/manifest.json',ROOT+'/manifest.json');
for(const f of fs.readdirSync(S+'/icons')) fs.copyFileSync(S+'/icons/'+f,ROOT+'/icons/'+f);
http.createServer((q,r)=>{ const u=decodeURIComponent(q.url.split('?')[0]); const f=path.join(ROOT,u==='/'?'index.html':u); if(!fs.existsSync(f)||fs.statSync(f).isDirectory()){r.writeHead(404);return r.end();} r.writeHead(200,{'content-type':{'.html':'text/html','.js':'text/javascript','.json':'application/json','.png':'image/png'}[path.extname(f)]||'text/plain'}); fs.createReadStream(f).pipe(r); }).listen(PORT);
function enc(pts){ const e=n=>{ n=n<0?~(n<<1):(n<<1); let s=''; while(n>=0x20){ s+=String.fromCharCode((0x20|(n&0x1f))+63); n>>=5; } return s+String.fromCharCode(n+63); }; let la=0,lo=0,o=''; for(const [x,y] of pts){ const a=Math.round(y*1e6),b=Math.round(x*1e6); o+=e(a-la)+e(b-lo); la=a;lo=b; } return o; }
const SHAPE=enc([[-0.56,47.47],[-0.5595,47.4703],[-0.559,47.4706]]);
let fails=0; const ok=(c,m,x)=>{ if(!c){fails++;console.log('❌',m,x===undefined?'':JSON.stringify(x));} else console.log('✅',m); };
let vcalls=[], liveFree=3, liveHits=0, curShape=null;
// destination 47.4706,-0.559 ; parking live à ~120 m, place voirie OSM à ~60 m
const DEST={lat:47.4706,lon:-0.559};
async function mockCtx(ctx){ await ctx.route('**/*',async r=>{ const u=r.request().url(); if(u.startsWith('http://localhost:'+PORT)) return r.fallback(); const H={'access-control-allow-origin':'*'};
  if(u.includes('maplibre-gl.js')) return r.fulfill({path:ML,contentType:'application/javascript'}); if(u.includes('maplibre-gl.css')) return r.fulfill({path:MLCSS,contentType:'text/css'});
  if(/three/.test(u)&&/\.js/.test(u)) return r.fulfill({path:THREEJS,contentType:'application/javascript',headers:H});
  if(/valhalla/.test(u)){ try{ const j=JSON.parse(new URL(u).searchParams.get('json')); { const L=j.locations; if(L&&L[1]){ const f=L[0],q=L[1]; curShape=enc([[f.lon,f.lat],[(f.lon+q.lon)/2,(f.lat+q.lat)/2],[q.lon,q.lat]]); } } vcalls.push({c:j.costing,t:j.costing_options&&j.costing_options.pedestrian&&j.costing_options.pedestrian.type,to:j.locations&&j.locations[1]}); }catch{} return r.fulfill({status:200,headers:H,contentType:'application/json',body:JSON.stringify({trip:{summary:{time:300,length:0.1},legs:[{shape:curShape||SHAPE,maneuvers:[{instruction:'Tout droit',length:0.4,type:1,begin_shape_index:0,end_shape_index:2,street_names:['Rue A']},{instruction:'Arrivé',length:0,type:4,begin_shape_index:2,end_shape_index:2}]}]}})}); }
  if(/data\.angers\.fr.*parking-angers/.test(u)){ liveHits++; return r.fulfill({status:200,headers:H,contentType:'application/json',body:JSON.stringify({results:[{id:'P1',nom:'Parking Test',geo_point_2d:{lat:47.4707,lon:-0.5575},disponible:liveFree,capacite:100,places_pmr:4}]})}); }
  if(/overpass|kumi|coffee/.test(u)) return r.fulfill({status:200,headers:H,contentType:'application/json',body:JSON.stringify({elements:[{type:'node',id:7,lat:47.47065,lon:-0.5585,tags:{amenity:'parking_space',parking_space:'disabled',name:'Rue Test'}}]})});
  return r.fulfill({status:200,contentType:'application/json',headers:H,body:'{"version":8,"sources":{},"layers":[{"id":"bg","type":"background","paint":{"background-color":"#cfd8dc"}}],"elements":[],"results":[],"features":[],"resources":[]}'}); }); }
(async()=>{
  const b=await chromium.launch({args:['--use-gl=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist']});
  const ctx=await b.newContext({viewport:{width:900,height:700},geolocation:{latitude:47.47,longitude:-0.56},permissions:['geolocation']}); await mockCtx(ctx);
  const p=await ctx.newPage(); const errs=[]; p.on('pageerror',e=>errs.push(e.message));
  await p.goto('http://localhost:'+PORT+'/'); await p.waitForFunction(()=>window.map&&map.getStyle(),null,{timeout:20000}); await p.waitForTimeout(1500);
  const W=ms=>p.waitForTimeout(ms), calls=()=>vcalls.filter(v=>v.c).length;
  const pos=(la,lo,sp=5)=>p.evaluate(([a,b,s])=>onPositionUpdate(a,b,null,s,5,false),[la,lo,sp]);
  const startMode=async(mode,dest)=>{ await p.evaluate(()=>{ if(isNavigating) stopGuidance(); }); await p.evaluate(([m,d])=>{ switchModeTab(m); routeTo(d[0],d[1],'Test'); },[mode,dest]); await p.waitForFunction(()=>!!currentRoute,null,{timeout:10000}); await W(1500); await p.evaluate(()=>startGuidance(false)); await W(500); await pos(47.47,-0.56); await W(300); };
  // A. FAUTEUIL : 15 m → rien ; 30 m pendant < 3 s → rien ; > 3 s → recalcul ; cooldown 8 s
  await startMode('wheelchair',[47.4706,-0.559]);
  vcalls.length=0; await pos(47.47,-0.5602); await W(3500); await pos(47.47,-0.5602);
  ok(calls()===0,'fauteuil : écart de 15 m ignoré',vcalls);
  await pos(47.47,-0.5604); await W(1000); await pos(47.47,-0.5604);
  ok(calls()===0,'fauteuil : 30 m depuis 1 s → pas encore de recalcul');
  await W(2500); await pos(47.47,-0.5604); await W(1200);
  ok(calls()===1&&vcalls.find(v=>v.c).c==='pedestrian'&&vcalls.find(v=>v.c).t==='wheelchair','fauteuil : > 20 m pendant > 3 s → recalcul pedestrian/wheelchair',vcalls);
  const nav0=await p.evaluate(()=>!!nav);
  await pos(47.4690,-0.5604); await W(300); await p.evaluate(()=>{ nav.offSince=Date.now()-10000; }); await pos(47.4690,-0.5604); await W(500);
  ok(calls()===1,'fauteuil : cooldown 8 s respecté',calls());
  await W(8000); await p.evaluate(()=>{ if(nav) nav.offSince=Date.now()-10000; }); await pos(47.4690,-0.5604); await W(1200);
  ok(calls()===2,'fauteuil : nouveau recalcul après le cooldown',calls());
  // B. VOITURE : 30 m ignoré, 45 m pendant > 2 s → auto
  await startMode('car',[47.4706,-0.559]); await W(800);
  vcalls.length=0; await pos(47.47,-0.5604); await W(2500); await pos(47.47,-0.5604);
  ok(calls()===0,'voiture : 30 m (< 35 m) ignoré',vcalls);
  await pos(47.47,-0.5606); await W(1000); await pos(47.47,-0.5606);
  ok(calls()===0,'voiture : 45 m depuis 1 s → pas encore');
  await W(1500); await pos(47.47,-0.5606); await W(1200);
  ok(calls()===1&&vcalls.find(v=>v.c).c==='auto','voiture : > 35 m pendant > 2 s → recalcul auto',vcalls);
  // C. hors ligne
  await startMode('wheelchair',[47.4706,-0.559]); vcalls.length=0;
  await ctx.setOffline(true); await pos(47.47,-0.5604); await W(3400); await pos(47.47,-0.5604); await W(600);
  const toast=await p.evaluate(()=>document.getElementById('navToast').textContent);
  ok(/Hors ligne : impossible de recalculer, rejoignez le tracé/.test(toast),'hors ligne : message discret',toast);
  ok(calls()===0&&await p.evaluate(()=>!!currentRoute&&!!map.getSource('route')),'hors ligne : tracé conservé, aucun appel');
  await ctx.setOffline(false);
  // D. place occupée → suivante
  await p.evaluate(()=>{ if(isNavigating) stopGuidance(); }); liveFree=3;
  await p.evaluate(()=>{ switchModeTab('car'); routeTo(47.4706,-0.559,'Mairie'); });
  await p.waitForFunction(()=>/Parking Test/.test(document.getElementById('proposalTitle').textContent),null,{timeout:15000});
  await p.click('#proposalGoBtn'); await W(1500); await p.evaluate(()=>startGuidance(false)); await W(800);
  ok(await p.evaluate(()=>!document.getElementById('pkOccBtn').hidden&&getComputedStyle(document.getElementById('pkActions')).display!=='none'),'bouton « Place occupée → Suivante » visible');
  ok(await p.evaluate(()=>!document.getElementById('pkParkedBtn').hidden),'bouton « Je suis garé » visible');
  vcalls.length=0; await p.click('#pkOccBtn'); await W(3000);
  const st=await p.evaluate(()=>({occ:PK.occupied.length,t:PK.target&&PK.target.name,live:PK.target&&PK.target.live,fin:currentRoute.options.finalDestName,pk:currentRoute.options.isParkingRoute,toast:document.getElementById('navToast').textContent,nav:!!nav}));
  ok(st.occ===1&&st.fin==='Mairie'&&st.pk&&st.nav&&!st.live,'occupée : place mémorisée, nouvelle place, destination finale conservée',st);
  ok(/Place occupée\. Nouvel itinéraire vers la place PMR la plus proche à \d+ mètres/.test(st.toast),'message « Place occupée… »',st.toast);
  ok(vcalls.some(v=>v.c==='auto'),'recalcul Valhalla auto');
  // E. garé automatiquement (< 15 m, vitesse < 3 km/h, 4 s)
  const tg=await p.evaluate(()=>({la:currentRoute.destLat,lo:currentRoute.destLon}));
  await pos(tg.la,tg.lo,0); await W(2000); ok(await p.evaluate(()=>activeTransportTab==='car'),'garé : pas de bascule avant 4 s');
  await pos(tg.la,tg.lo,0); await W(2500); await pos(tg.la,tg.lo,0); await W(2500); await pos(tg.la,tg.lo,0); await W(3500);
  ok(await p.evaluate(()=>activeTransportTab==='wheelchair'),'garé auto : bascule en Fauteuil');
  const sv=await p.evaluate(()=>JSON.parse(localStorage.getItem('gps_pmr_parked_v1')||'null'));
  ok(sv&&sv.ts&&sv.label&&Math.abs(sv.lat-tg.la)<0.001,'stationnement sauvegardé (localStorage, horodatage, libellé)',sv);
  ok(await p.evaluate(()=>/Ma voiture garée/.test((document.querySelector('.pk-pin.parked')||{}).textContent||'')),'marqueur « Ma voiture garée »');
  ok(await p.evaluate(()=>currentRoute.destName==='Mairie'&&isNavigating),'guidage fauteuil vers la destination finale lancé');
  // F. bouton « Je suis garé » (autre trajet)
  await p.evaluate(()=>{ localStorage.removeItem('gps_pmr_parked_v1'); stopGuidance(); });
  await p.evaluate(()=>{ switchModeTab('car'); routeTo(47.4706,-0.559,'Mairie'); });
  await p.waitForFunction(()=>/Parking Test/.test(document.getElementById('proposalTitle').textContent),null,{timeout:15000});
  await p.click('#proposalGoBtn'); await W(1500); await p.evaluate(()=>startGuidance(false)); await W(800);
  await p.click('#pkParkedBtn'); await W(3000);
  ok(await p.evaluate(()=>activeTransportTab==='wheelchair'&&!!localStorage.getItem('gps_pmr_parked_v1')),'bouton « Je suis garé » : bascule + mémorisation');
  // G. retour à ma voiture
  await p.evaluate(()=>stopGuidance()); await W(400);
  ok(await p.evaluate(()=>getComputedStyle(document.getElementById('pkReturnBar')).display!=='none'),'bouton « Retour à ma voiture » visible');
  vcalls.length=0; await p.click('#pkReturnBar button:first-child'); await W(2500);
  ok(await p.evaluate(()=>currentRoute.options.isCarReturn&&activeTransportTab==='wheelchair'&&isNavigating),'retour : itinéraire fauteuil vers la voiture, guidage lancé');
  ok(vcalls.some(v=>v.c==='pedestrian'&&v.t==='wheelchair'),'retour : profil PMR conservé');
  await p.evaluate(()=>arriveGuidance()); await W(400);
  ok(await p.evaluate(()=>!document.getElementById('pkReturnDone').hidden),'fin de parcours : proposition de libérer / mode Voiture');
  await p.click('#pkReturnDone button:first-child'); await W(300);
  ok(await p.evaluate(()=>!localStorage.getItem('gps_pmr_parked_v1')&&!document.querySelector('.pk-pin.parked')),'marqueur supprimé, emplacement libéré');
  ok(errs.length===0,'aucune erreur JS',errs);
  await b.close(); process.exit(fails?1:0);
})();
