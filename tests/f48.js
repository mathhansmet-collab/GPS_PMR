const { chromium } = require('playwright'); const http=require('http'), fs=require('fs'), path=require('path');
const ROOT='/tmp/deploy48', PORT=8774;
const ML=path.resolve('node_modules/maplibre-gl/dist/maplibre-gl.js'), MLCSS=path.resolve('node_modules/maplibre-gl/dist/maplibre-gl.css'), THREEJS='/tmp/three149/package/build/three.min.js';
fs.rmSync(ROOT,{recursive:true,force:true}); fs.mkdirSync(ROOT+'/icons',{recursive:true});
const S=path.resolve('..');
fs.copyFileSync(S+'/gps-pmr.html',ROOT+'/index.html'); fs.copyFileSync(S+'/pwa/sw.js',ROOT+'/sw.js'); fs.copyFileSync(S+'/pwa/manifest.json',ROOT+'/manifest.json');
for(const f of fs.readdirSync(S+'/icons')) fs.copyFileSync(S+'/icons/'+f,ROOT+'/icons/'+f);
http.createServer((q,r)=>{ const u=decodeURIComponent(q.url.split('?')[0]); const f=path.join(ROOT,u==='/'?'index.html':u); if(!fs.existsSync(f)||fs.statSync(f).isDirectory()){r.writeHead(404);return r.end();} r.writeHead(200,{'content-type':{'.html':'text/html','.js':'text/javascript','.json':'application/json','.png':'image/png'}[path.extname(f)]||'text/plain'}); fs.createReadStream(f).pipe(r); }).listen(PORT);
function enc(pts){ const e=n=>{ n=n<0?~(n<<1):(n<<1); let s=''; while(n>=0x20){ s+=String.fromCharCode((0x20|(n&0x1f))+63); n>>=5; } return s+String.fromCharCode(n+63); }; let la=0,lo=0,o=''; for(const [x,y] of pts){ const a=Math.round(y*1e6),b=Math.round(x*1e6); o+=e(a-la)+e(b-lo); la=a;lo=b; } return o; }
const SHAPE=enc([[-0.56,47.47],[-0.5595,47.4703],[-0.559,47.4706]]);
let fails=0; const ok=(c,m,x)=>{ if(!c){fails++;console.log('❌',m,x===undefined?'':JSON.stringify(x));} else console.log('✅',m); };
let vcalls=[], liveFree=3, liveHits=0;
// destination 47.4706,-0.559 ; parking live à ~120 m, place voirie OSM à ~60 m
const DEST={lat:47.4706,lon:-0.559};
async function mockCtx(ctx){ await ctx.route('**/*',async r=>{ const u=r.request().url(); if(u.startsWith('http://localhost:'+PORT)) return r.fallback(); const H={'access-control-allow-origin':'*'};
  if(u.includes('maplibre-gl.js')) return r.fulfill({path:ML,contentType:'application/javascript'}); if(u.includes('maplibre-gl.css')) return r.fulfill({path:MLCSS,contentType:'text/css'});
  if(/three/.test(u)&&/\.js/.test(u)) return r.fulfill({path:THREEJS,contentType:'application/javascript',headers:H});
  if(/valhalla/.test(u)){ try{ const j=JSON.parse(new URL(u).searchParams.get('json')); vcalls.push({c:j.costing,t:j.costing_options&&j.costing_options.pedestrian&&j.costing_options.pedestrian.type,to:j.locations&&j.locations[1]}); }catch{} return r.fulfill({status:200,headers:H,contentType:'application/json',body:JSON.stringify({trip:{summary:{time:300,length:0.4},legs:[{shape:SHAPE,maneuvers:[{instruction:'Tout droit',length:0.4,type:1,begin_shape_index:0,end_shape_index:2,street_names:['Rue A']},{instruction:'Arrivé',length:0,type:4,begin_shape_index:2,end_shape_index:2}]}]}})}); }
  if(/data\.angers\.fr.*parking-angers/.test(u)){ liveHits++; return r.fulfill({status:200,headers:H,contentType:'application/json',body:JSON.stringify({results:[{id:'P1',nom:'Parking Test',geo_point_2d:{lat:47.4707,lon:-0.5575},disponible:liveFree,capacite:100,places_pmr:4}]})}); }
  if(/overpass|kumi|coffee/.test(u)) return r.fulfill({status:200,headers:H,contentType:'application/json',body:JSON.stringify({elements:[{type:'node',id:7,lat:47.47065,lon:-0.5585,tags:{amenity:'parking_space',parking_space:'disabled',name:'Rue Test'}}]})});
  return r.fulfill({status:200,contentType:'application/json',headers:H,body:'{"version":8,"sources":{},"layers":[{"id":"bg","type":"background","paint":{"background-color":"#cfd8dc"}}],"elements":[],"results":[],"features":[],"resources":[]}'}); }); }
(async()=>{
  const b=await chromium.launch({args:['--use-gl=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist']});
  const ctx=await b.newContext({viewport:{width:900,height:700},geolocation:{latitude:47.47,longitude:-0.56},permissions:['geolocation']}); await mockCtx(ctx);
  const p=await ctx.newPage(); const errs=[]; p.on('pageerror',e=>errs.push(e.message));
  await p.goto('http://localhost:'+PORT+'/'); await p.waitForFunction(()=>window.map&&map.getStyle(),null,{timeout:20000}); await p.waitForTimeout(1200);
  const txt=id=>p.evaluate(i=>document.getElementById(i).textContent,id);
  // A. live libre → badge vert
  await p.evaluate(()=>{ switchModeTab('car'); routeTo(47.4706,-0.559,'Mairie'); });
  await p.waitForFunction(()=>/recommandée/.test(document.getElementById('proposalTitle').textContent)&&/min en fauteuil/.test(document.getElementById('proposalLeg').textContent),null,{timeout:15000}).catch(()=>{});
  console.log(await txt('proposalTitle'),'|',await txt('proposalLeg'));
  ok(/Parking Test/.test(await txt('proposalTitle'))&&/3 places libres/.test(await txt('proposalTitle')),'P1 : parking équipé libre proposé',await txt('proposalTitle'));
  ok(/LIBRE/.test(await txt('proposalBadge')),'badge vert « PLACE PMR • LIBRE »');
  ok(/\d+ m • ≈ \d+ min/.test(await txt('proposalLeg')),'dernier tronçon fauteuil : distance + durée',await txt('proposalLeg'));
  ok(vcalls.some(v=>v.c==='pedestrian'&&v.t==='wheelchair'),'Valhalla pedestrian/wheelchair appelé pour le tronçon');
  ok(await p.evaluate(()=>!!map.getLayer('proposed-walk-layer')&&map.getPaintProperty('proposed-walk-layer','line-dasharray')!=null),'ligne pointillée du dernier tronçon');
  ok(await p.evaluate(()=>/P PMR • Libre/.test(document.querySelector('.pk-pin').textContent)),'marqueur « P PMR • Libre »');
  // B. complet → repli voirie (badge bleu)
  liveFree=0;
  await p.evaluate(()=>{ routeTo(47.4706,-0.559,'Mairie'); });
  await p.waitForFunction(()=>/GIG/.test(document.getElementById('proposalBadge').textContent),null,{timeout:15000}).catch(()=>{});
  ok(/GIG\/GIC/.test(await txt('proposalBadge'))&&/Voirie/.test(await txt('proposalTitle')),'P2 : parking complet → voirie GIG/GIC',await txt('proposalTitle'));
  ok(await p.evaluate(()=>/P GIG\/GIC • \d+ m/.test(document.querySelector('.pk-pin').textContent)),'marqueur « P GIG/GIC • N m »');
  // C. redirection + arrivée → bascule fauteuil
  liveFree=3; vcalls.length=0;
  await p.evaluate(()=>{ routeTo(47.4706,-0.559,'Mairie'); });
  await p.waitForFunction(()=>/Parking Test/.test(document.getElementById('proposalTitle').textContent),null,{timeout:15000});
  await p.click('#proposalGoBtn'); await p.waitForTimeout(1500);
  ok(await p.evaluate(()=>currentRoute&&currentRoute.options.isParkingRoute&&currentRoute.options.finalDestName==='Mairie'),'redirection vers la place (route auto, destination finale mémorisée)');
  ok(vcalls.some(v=>v.c==='auto'),'Valhalla auto vers la place');
  await p.evaluate(()=>startGuidance(true)); await p.waitForTimeout(500); await p.evaluate(()=>{ arriveGuidance(); }); await p.waitForTimeout(4500);
  ok(await p.evaluate(()=>activeTransportTab==='wheelchair'),'garé → bascule automatique en Fauteuil');
  ok(await p.evaluate(()=>currentRoute&&currentRoute.destName==='Mairie'),'itinéraire fauteuil vers la destination finale');
  // D. suivi 30 s : place suivante si complet
  await p.evaluate(()=>{ switchModeTab('car'); routeTo(47.4706,-0.559,'Mairie'); });
  await p.waitForFunction(()=>/Parking Test/.test(document.getElementById('proposalTitle').textContent),null,{timeout:15000});
  await p.click('#proposalGoBtn'); await p.waitForTimeout(1200);
  liveFree=0; const h0=liveHits;
  await p.evaluate(()=>pkWatchTick()); await p.waitForTimeout(2500);
  ok(liveHits>h0,'rafraîchissement du flux en direct');
  ok(await p.evaluate(()=>PK.target&&!PK.target.live),'parking complet en route → place suivante (voirie)',await p.evaluate(()=>PK.target&&PK.target.name));
  // E. timers
  await p.evaluate(()=>clearParkingProposal());
  ok(await p.evaluate(()=>PK.timer===null),'minuteur de suivi arrêté');
  ok(errs.length===0,'aucune erreur JS',errs);
  await b.close(); process.exit(fails?1:0);
})();
