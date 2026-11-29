const { chromium } = require('playwright'); const http=require('http'), fs=require('fs'), path=require('path');
const ROOT='/tmp/deploy59', PORT=8794;
const ML=path.resolve('node_modules/maplibre-gl/dist/maplibre-gl.js'), MLCSS=path.resolve('node_modules/maplibre-gl/dist/maplibre-gl.css'), THREEJS='/tmp/three149/package/build/three.min.js';
fs.rmSync(ROOT,{recursive:true,force:true}); fs.mkdirSync(ROOT+'/icons',{recursive:true});
const S=path.resolve('..');
fs.copyFileSync(S+'/gps-pmr.html',ROOT+'/index.html'); fs.copyFileSync(S+'/pwa/sw.js',ROOT+'/sw.js'); fs.copyFileSync(S+'/accueil.html',ROOT+'/accueil.html'); fs.copyFileSync(S+'/pwa/manifest.json',ROOT+'/manifest.json');
for(const f of fs.readdirSync(S+'/icons')) fs.copyFileSync(S+'/icons/'+f,ROOT+'/icons/'+f);
http.createServer((q,r)=>{ const u=decodeURIComponent(q.url.split('?')[0]); const f=path.join(ROOT,u==='/'?'index.html':u); if(!fs.existsSync(f)||fs.statSync(f).isDirectory()){r.writeHead(404);return r.end();} r.writeHead(200,{'content-type':{'.html':'text/html','.js':'text/javascript','.json':'application/json','.png':'image/png'}[path.extname(f)]||'text/plain'}); fs.createReadStream(f).pipe(r); }).listen(PORT);
function enc(pts){ const e=n=>{ n=n<0?~(n<<1):(n<<1); let s=''; while(n>=0x20){ s+=String.fromCharCode((0x20|(n&0x1f))+63); n>>=5; } return s+String.fromCharCode(n+63); }; let la=0,lo=0,o=''; for(const [x,y] of pts){ const a=Math.round(y*1e6),b=Math.round(x*1e6); o+=e(a-la)+e(b-lo); la=a;lo=b; } return o; }
const SHAPE=enc([[-0.56,47.47],[-0.5595,47.4703],[-0.559,47.4706]]);
let fails=0; const ok=(c,m,x)=>{ if(!c){fails++;console.log('❌',m,x===undefined?'':JSON.stringify(x));} else console.log('✅',m); };
let vcalls=[], liveFree=3, liveHits=0, curShape=null, ovCalls=[], ovWorks=true;
// destination 47.4706,-0.559 ; parking live à ~120 m, place voirie OSM à ~60 m
const DEST={lat:47.4706,lon:-0.559};
async function mockCtx(ctx){ await ctx.route('**/*',async r=>{ const u=r.request().url(); if(u.startsWith('http://localhost:'+PORT)) return r.fallback(); const H={'access-control-allow-origin':'*'};
  if(u.includes('maplibre-gl.js')) return r.fulfill({path:ML,contentType:'application/javascript'}); if(u.includes('maplibre-gl.css')) return r.fulfill({path:MLCSS,contentType:'text/css'});
  if(/three/.test(u)&&/\.js/.test(u)) return r.fulfill({path:THREEJS,contentType:'application/javascript',headers:H});
  if(/valhalla/.test(u)){ try{ const j=JSON.parse(new URL(u).searchParams.get('json')); { const L=j.locations; if(L&&L[1]){ const f=L[0],q=L[1]; curShape=enc([[f.lon,f.lat],[(f.lon+q.lon)/2,(f.lat+q.lat)/2],[q.lon,q.lat]]); } } vcalls.push({c:j.costing,t:j.costing_options&&j.costing_options.pedestrian&&j.costing_options.pedestrian.type,to:j.locations&&j.locations[1]}); }catch{} return r.fulfill({status:200,headers:H,contentType:'application/json',body:JSON.stringify({trip:{summary:{time:300,length:0.1},legs:[{shape:curShape||SHAPE,maneuvers:[{instruction:'Tout droit',length:0.4,type:1,begin_shape_index:0,end_shape_index:2,street_names:['Rue A']},{instruction:'Arrivé',length:0,type:4,begin_shape_index:2,end_shape_index:2}]}]}})}); }
  if(/data\.angers\.fr.*parking-angers/.test(u)){ liveHits++; return r.fulfill({status:200,headers:H,contentType:'application/json',body:JSON.stringify({results:[{id:'P1',nom:'Parking Test',geo_point_2d:{lat:47.4707,lon:-0.5575},disponible:liveFree,capacite:100,places_pmr:4}]})}); }
  if(/overpass|kumi|coffee/.test(u)){ let body=''; try{ body=decodeURIComponent((r.request().postData()||'').replace(/^data=/,'')); }catch{} ovCalls.push(body.slice(0,120)); let els=[{type:'node',id:7,lat:47.47065,lon:-0.5585,tags:{amenity:'parking_space',parking_space:'disabled',name:'Rue Test'}}];
    if(/\["highway"\];out tags geom/.test(body)) els=[{type:'way',id:1,tags:{highway:'footway',surface:'asphalt',wheelchair:'yes'},geometry:[{lat:47.46995,lon:-0.5601},{lat:47.47033,lon:-0.5595}]},{type:'way',id:2,tags:{highway:'footway',surface:'paving_stones'},geometry:[{lat:47.47033,lon:-0.5595},{lat:47.47053,lon:-0.5591}]}];
    else if(/construction/.test(body)) els=ovWorks?[{type:'way',id:9,center:{lat:47.4703,lon:-0.5595},tags:{highway:'construction',name:'Rue en travaux'}}]:[];
    return r.fulfill({status:200,headers:H,contentType:'application/json',body:JSON.stringify({elements:els})}); }
  return r.fulfill({status:200,contentType:'application/json',headers:H,body:'{"version":8,"sources":{},"layers":[{"id":"bg","type":"background","paint":{"background-color":"#cfd8dc"}}],"elements":[],"results":[],"features":[],"resources":[]}'}); }); }
const MODS=['data-worker.js','transit-engine.js','multimodal-router.js','map-engine.js','street-voice.js','habit-engine.js','nav-plus.js','route-clean.js']; for(const m of MODS) fs.copyFileSync(S+'/'+m,ROOT+'/'+m);
fs.cpSync(S+'/vendor',ROOT+'/vendor',{recursive:true});

const T0=Date.now()+25*60e3;   // départ du tram dans 25 min
const iso=ms=>new Date(ms).toISOString();
const L=(a,b)=>({points:enc([a,b]),precision:6,length:2});
let planUrls=[], planMode='ok', liftDown=false;
const OV={elements:[
 {type:'node',id:1,lat:47.4705,lon:-0.5600,tags:{name:'Gare Test',wheelchair:'yes',kerb:'raised',speech_output:'yes'}},
 {type:'node',id:2,lat:47.4750,lon:-0.5600,tags:{name:'Milieu Test',wheelchair:'yes'}},
 {type:'node',id:3,lat:47.4800,lon:-0.5600,tags:{name:'Hôpital Test',wheelchair:'yes'}},
 {type:'relation',id:100,tags:{route:'tram',ref:'A',colour:'#e11d48',from:'Gare Test',to:'Hôpital Test',network:'Irigo'},members:[{type:'node',ref:1,role:'platform'},{type:'node',ref:2,role:'platform'},{type:'node',ref:3,role:'platform'},{type:'way',ref:9,role:'',geometry:[{lat:47.4705,lon:-0.56},{lat:47.4750,lon:-0.56},{lat:47.4800,lon:-0.56}]}]}]};
function motis(){ return {itineraries:[{duration:1500,startTime:iso(T0-300e3),endTime:iso(T0+900e3),transfers:0,legs:[
  {mode:'WALK',from:{name:'START',lat:47.47,lon:-0.56},to:{name:'Gare Test',lat:47.4705,lon:-0.56},startTime:iso(T0-300e3),endTime:iso(T0-200e3),duration:100,distance:60,legGeometry:L([-0.56,47.47],[-0.56,47.4705])},
  {mode:'TRAM',routeShortName:'A',routeColor:'E11D48',routeTextColor:'FFFFFF',headsign:'Hôpital Test',agencyName:'Irigo',wheelchairAccessible:'ACCESSIBLE',realTime:true,startTime:iso(T0),endTime:iso(T0+400e3),duration:400,
   from:{name:'Gare Test',lat:47.4705,lon:-0.56,departure:iso(T0)},to:{name:'Hôpital Test',lat:47.48,lon:-0.56,arrival:iso(T0+400e3)},intermediateStops:[{name:'Milieu Test',lat:47.475,lon:-0.56,arrival:iso(T0+200e3)}],
   legGeometry:{points:enc([[-0.56,47.4705],[-0.56,47.475],[-0.56,47.48]]),precision:6,length:3}},
  {mode:'WALK',from:{name:'Hôpital Test',lat:47.48,lon:-0.56},to:{name:'END',lat:47.4806,lon:-0.56},startTime:iso(T0+400e3),endTime:iso(T0+520e3),duration:120,distance:70,legGeometry:L([-0.56,47.48],[-0.56,47.4806])}]}]}; }
(async()=>{
  const b=await chromium.launch({args:['--use-gl=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist']});
  const ctx=await b.newContext({viewport:{width:390,height:800},deviceScaleFactor:2,isMobile:true,hasTouch:true,geolocation:{latitude:47.47,longitude:-0.56},permissions:['geolocation']}); await mockCtx(ctx);
  await ctx.addInitScript(()=>{ try{ Object.defineProperty(navigator,'webdriver',{get:()=>false}); localStorage.setItem('gps_pmr_tuto_v1','1'); }catch{} });
  await ctx.route(/overpass|kumi|coffee/,async r=>{ let body=''; try{ body=decodeURIComponent((r.request().postData()||'').replace(/^data=/,'')); }catch{} if(/rel\["route"~/.test(body)) return r.fulfill({status:200,headers:{'access-control-allow-origin':'*'},contentType:'application/json',body:JSON.stringify(OV)}); return r.fallback(); });
  await ctx.route('**/api.transitous.org/**',async r=>{ planUrls.push(r.request().url()); const H={'access-control-allow-origin':'*'};
    if(planMode==='fail') return r.abort('failed'); return r.fulfill({status:200,headers:H,contentType:'application/json',body:JSON.stringify(motis())}); });
  await ctx.route(/valhalla/,async r=>{ const H={'access-control-allow-origin':'*'}; let j; try{ j=JSON.parse(new URL(r.request().url()).searchParams.get('json')); }catch{ return r.fallback(); } const L=j.locations; if(!L||!L[1]) return r.fallback();
    const f=L[0],q=L[1], km=Math.hypot((q.lat-f.lat)*110.54,(q.lon-f.lon)*111.32*Math.cos(f.lat*Math.PI/180)); const shape=enc([[f.lon,f.lat],[(f.lon+q.lon)/2,(f.lat+q.lat)/2],[q.lon,q.lat]]);
    return r.fulfill({status:200,headers:H,contentType:'application/json',body:JSON.stringify({trip:{summary:{time:Math.round(km*1000/1.1),length:km},legs:[{shape,maneuvers:[{instruction:'Roulez tout droit',length:km,type:1,begin_shape_index:0,end_shape_index:2,street_names:['Rue A']},{instruction:'Vous êtes arrivé',length:0,type:4,begin_shape_index:2,end_shape_index:2}]}]}})}); });
  await ctx.route('**/data.geopf.fr/**',r=>{ const n=(new URL(r.request().url()).searchParams.get('lon')||'').split('|').length; return r.fulfill({status:200,headers:{'access-control-allow-origin':'*'},contentType:'application/json',body:JSON.stringify({elevations:Array.from({length:n},()=>50)})}); });
  await ctx.route('**/geo.api.gouv.fr/**',r=>r.fulfill({status:200,contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:'[]'}));
  const p=await ctx.newPage(); const errs=[]; p.on('pageerror',e=>errs.push(e.message)); const bad404=[]; p.on('response',r=>{ if(r.status()===404&&/localhost/.test(r.url())) bad404.push(r.url()); });
  await p.goto('http://localhost:'+PORT+'/'); await p.waitForFunction(()=>window.map&&map.getStyle(),null,{timeout:20000}); await p.waitForTimeout(2500);
  const E=(f,a)=>p.evaluate(f,a);
  await p.addScriptTag({path:require.resolve('axe-core/axe.min.js')});
  // 0. modules chargés
  const mods=await E(()=>({te:typeof TransitEngine,mr:typeof MultimodalRouter,me:typeof MapEngine,dc:typeof DataCore,ok:MM.ok,reg:TransitEngine.REGISTRY.length}));
  ok(mods.te==='object'&&mods.mr==='object'&&mods.me==='object'&&mods.dc==='object'&&mods.ok&&mods.reg>=25,'4 modules chargés, registre de réseaux',mods);
  // 1. changement de ville : réseau + lignes colorées + arrêts PMR
  await E(()=>TransitEngine.onCity({city:'Lyon',lat:45.764,lon:4.8357})); await p.waitForTimeout(800);
  const lyon=await E(()=>{ const n=TransitEngine.getNetwork(); return {id:n&&n.desc.id,name:n&&n.desc.name,lines:n&&n.stats.lines,acc:n&&n.stats.accessible,rail:map.getLayer('mm-net-rail')&&map.getLayoutProperty('mm-net-rail','visibility'),stops:!!map.getLayer('mm-net-stops'),f:map.getSource('mm-net-lines')&&map.getSource('mm-net-lines').serialize().data.features.length,info:document.getElementById('mmNetInfo').textContent,infoShown:document.getElementById('mmNetInfo').style.display}; });
  ok(lyon.id==='tcl'&&lyon.name==='TCL'&&lyon.lines===1&&lyon.acc===3&&lyon.rail==='visible'&&lyon.stops&&lyon.f===1&&/TCL/.test(lyon.info)&&lyon.infoShown==='block','Lyon → TCL : lignes colorées + arrêts accessibles affichés',lyon);
  const cached=await E(async()=>{ const db=await new Promise((res,rej)=>{ const rq=indexedDB.open('gpspmr_transit',1); rq.onsuccess=()=>res(rq.result); rq.onerror=rej; }); return await new Promise(res=>{ const rq=db.transaction('nets').objectStore('nets').getAll(); rq.onsuccess=()=>res(rq.result.map(x=>x.id)); }); });
  ok(cached.some(i=>/^tcl:/.test(i)),'réseau mis en cache IndexedDB',cached);
  await E(()=>TransitEngine.onCity({city:'Angers',lat:47.4784,lon:-0.5632})); await p.waitForTimeout(800);
  const ang=await E(()=>({id:TransitEngine.getNetwork().desc.id,vis:map.getLayoutProperty('mm-net-rail','visibility')}));
  ok(ang.id==='irigo'&&ang.vis==='none','Angers → Irigo (couches Irigo existantes conservées, pas de doublon)',ang);
  // 2. itinéraire multimodal
  await E(()=>routeTo(47.4806,-0.5600,'Destination test'));
  await p.waitForFunction(()=>variants.list.some(v=>v.key==='multi')&&variants.list.find(v=>v.key==='multi').analysis,null,{timeout:15000}).catch(()=>{});
  const mm=await E(()=>{ const v=variants.list.find(x=>x.key==='multi'); return v?{level:v.level,src:v.source,t:v.timeSec,chair:v.chairSec,ride:v.onboardSec,wait:v.waitSec,n:v.rides.length,rows:[...document.querySelectorAll('.alt-row')].map(r=>r.dataset.k),info:document.getElementById('multiInfo').innerText,steps:v.steps.map(s=>s.instruction)}:null; });
  ok(mm&&mm.level==='full'&&mm.src==='transitous'&&mm.rows.includes('multi'),'variante « Multimodal PMR » ♿ 100 % proposée',mm&&{level:mm.level,src:mm.src,rows:mm.rows});
  if(!mm){console.log('planUrls',planUrls.length,errs);process.exit(1);} ok(/100 % fauteuil/.test(mm.info)&&/Multimodal PMR/.test(mm.info)&&/♿ 100 % accessible/.test(mm.info)&&/à bord/.test(mm.info)&&/correspondance/.test(mm.info),'comparaison côte à côte (durée, fauteuil/à bord, correspondances, ♿ 100 %)',mm.info);
  const url=planUrls[0]||''; ok(/api\/v6\/plan/.test(url)&&/pedestrianProfile=WHEELCHAIR/.test(url)&&/additionalTransferTime=4/.test(url)&&/fromPlace=47\.47/.test(url)&&/toPlace=47\.4806/.test(url),'requête Transitous (v6, profil fauteuil, marge 4 min)',url);
  ok(mm.t>=mm.chair+mm.ride&&mm.wait>=0,'durées : total ≥ fauteuil + à bord',{t:mm.t,c:mm.chair,r:mm.ride,w:mm.wait});
  // 3. sélection : carte + feuille de route
  await p.click('.alt-row[data-k=multi]'); await p.waitForTimeout(900);
  const sel=await E(()=>{ const tr=map.getSource('mm-transit').serialize().data.features; const walk=map.getSource('mm-walk').serialize().data.features; return {sel:variants.sel,multi:!!currentRoute.multi,vis:map.getLayoutProperty('mm-transit-line','visibility'),col:tr[0]&&tr[0].properties.c,walkN:walk.length,walkSolid:walk.filter(f=>f.properties.dash===0).length,routeLine:map.getLayoutProperty('route-line','visibility'),pins:[...document.querySelectorAll('.mm-pin')].map(e=>e.innerText.replace(/\s+/g,' ')),road:[...document.querySelectorAll('#multiInfo .mm-road li')].map(l=>l.innerText.replace(/\s+/g,' ')),steps:document.getElementById('routeSteps').textContent}; });
  ok(sel.sel==='multi'&&sel.multi&&sel.vis==='visible'&&sel.col==='#e11d48','tracé transport aux couleurs officielles de la ligne (#e11d48)',sel);
  ok(sel.walkN>=2&&sel.walkSolid>=2&&sel.routeLine==='none','tronçons fauteuil tracés (continu = pente vérifiée), ligne bleue standard masquée',{n:sel.walkN,solid:sel.walkSolid,rl:sel.routeLine});
  ok(sel.pins.length===2&&/Monter/.test(sel.pins[0])&&/Gare Test/.test(sel.pins[0])&&/Descendre/.test(sel.pins[1])&&/Hôpital Test/.test(sel.pins[1]),'repères Monter / Descendre',sel.pins);
  ok(sel.road.length===4&&/^1\s*♿ Rouler \d+ m.*jusqu'à l'arrêt « Gare Test » \(quai accessible ♿\)/.test(sel.road[0])&&/Prendre le Tram A direction Hôpital Test \(2 arrêts, ~\d+ min/.test(sel.road[1])&&/Descendre à « Hôpital Test »/.test(sel.road[2])&&/Rouler \d+ m.*destination/.test(sel.road[3]),'feuille de route chronologique en 4 étapes',sel.road);
  ok(/Prenez le tram A direction Hôpital Test/.test(sel.steps),'étapes détaillées dans le panneau',sel.steps.slice(0,200));
  const ax=await E(async()=>{ const r=await axe.run(document.getElementById('multiInfo'),{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21aa','best-practice']}}); return r.violations.map(v=>v.id+':'+v.nodes.length); });
  ok(ax.length===0,'axe : 0 violation sur le bloc multimodal',ax);
  const sz=await E(()=>[...document.querySelectorAll('#multiInfo button, #multiInfo select')].map(e=>{const r=e.getBoundingClientRect();return Math.round(r.width)+'x'+Math.round(r.height);}));
  ok(sz.every(s=>{const [w,h]=s.split('x').map(Number);return w>=44&&h>=44;}),'zones tactiles ≥ 44 px',sz);
  // 4. retour : variante standard efface le tracé multimodal
  await p.click('.alt-row[data-k=balanced]'); await p.waitForTimeout(500);
  const back=await E(()=>({tv:map.getLayoutProperty('mm-transit-line','visibility'),rl:map.getLayoutProperty('route-line','visibility'),pins:document.querySelectorAll('.mm-pin').length}));
  ok(back.tv==='none'&&back.rl==='visible'&&back.pins===0,'retour au 100 % fauteuil : tracé multimodal retiré, ligne standard rétablie',back);
  // 5. guidage à bord
  await p.click('.alt-row[data-k=multi]'); await p.waitForTimeout(600);
  await E(()=>{ window.__spk=[]; const o=window.speakFR; window.speakFR=function(t,q,x){ __spk.push(t); return o&&o.apply(this,arguments); }; startGuidance(false); }); await p.waitForTimeout(800);
  const fx=(lat,lon,sp)=>E(([la,lo,s])=>{ lastSpeed=s; processGuidance(la,lo,5); return {phase:MM.hudInfo&&MM.hudInfo.phase,hud:[hudDist.textContent,hudInstr.textContent,hudNext.textContent],btns:!mmHudBtns.hidden}; },[lat,lon,sp]);
  let r;
  r=await fx(47.47,-0.56,1.2); r=await fx(47.4705,-0.56,0.2); await p.waitForTimeout(150);
  ok(r.phase==='wait'&&/À l'arrêt/.test(r.hud[0])&&/Ligne A/.test(r.hud[1])&&r.btns,'à l\'arrêt : HUD « Ligne A → Hôpital Test » + bouton « Je suis monté »',r);
  r=await fx(47.4715,-0.56,6); r=await fx(47.4722,-0.56,7); await p.waitForTimeout(150);
  ok(r.phase==='onboard'&&/arrêts/.test(r.hud[0])&&/descendre à Hôpital Test/.test(r.hud[1]),'montée à bord détectée automatiquement',r);
  const rr=await E(()=>({rer:nav.rerouting,off:nav.offCount}));
  r=await fx(47.4745,-0.5603,7); r=await fx(47.4775,-0.5612,7); await p.waitForTimeout(150);   // écart latéral 25 m : pas de recalcul à bord
  const after=await E(()=>({rer:nav.rerouting,phase:MM.hudInfo.phase,hud:hudDist.textContent,next:hudNext.textContent}));
  ok(!after.rer&&after.phase==='onboard'&&/Prochain arrêt/.test(after.hud),'un arrêt avant la descente : HUD « Prochain arrêt », aucun recalcul à bord',after);
  const spk=await E(()=>__spk.slice());
  ok(spk.some(t=>/Vous êtes à bord/.test(t))&&spk.some(t=>/Prochain arrêt : Hôpital Test\. Préparez-vous à descendre/.test(t)),'annonces vocales : à bord + « Préparez-vous à descendre »',spk);
  r=await fx(47.47995,-0.56,2); r=await fx(47.47999,-0.56,0.2); r=await fx(47.48,-0.56,0.1); await p.waitForTimeout(150);
  const fin=await E(()=>({st:MM.guide.state(),spk:__spk.slice(-4)}));
  ok(fin.st.phase==='final'&&__spkHas(fin.spk),'descente détectée → trajet fauteuil final',fin);
  function __spkHas(a){ return a.some(t=>/Descendez ici|descendu/.test(t)); }
  // 6. repli : Transitous injoignable → calcul local sans horaires
  planMode='fail'; await E(()=>{ stopGuidance&&stopGuidance(); }); await E(()=>routeTo(47.4790,-0.5600,'Destination 2')); 
  await p.waitForFunction(()=>variants.list.some(v=>v.key==='multi'),null,{timeout:15000}).catch(()=>{}); await p.waitForTimeout(600);
  const loc=await E(()=>{ const v=variants.list.find(x=>x.key==='multi'); return v?{src:v.source,est:v.estimated,info:document.getElementById('multiInfo').innerText}:null; });
  ok(loc&&loc.src==='local'&&loc.est&&/≈/.test(loc.info)&&/Durées estimées/.test(loc.info),'Transitous injoignable → repli local, durées estimées signalées',loc);
  // 7. ascenseur en panne : Transitous OK mais arrêt exclu
  planMode='ok'; await E(()=>TransitEngine.setLiftAlerts([{header:'Ascenseur en panne à Gare Test',desc:''}])); await E(()=>routeTo(47.4806,-0.5601,'Destination 3'));
  await p.waitForTimeout(3500);
  const lift=await E(()=>({sources:variants.list.map(v=>v.key+':'+(v.source||'')),notes:MM.notes}));
  ok(!lift.sources.some(s=>s.startsWith('multi:transitous')),'ascenseur en panne signalé → trajet via cet arrêt exclu',lift);
  await E(()=>TransitEngine.setLiftAlerts([]));
  // 8. voiture : aucune variante multimodale
  await E(()=>{ switchModeTab('car'); routeTo(47.4806,-0.5600,'Voiture'); }); await p.waitForTimeout(2500);
  const car=await E(()=>({multi:variants.list.some(v=>v.key==='multi'),box:document.getElementById('multiInfo').style.display}));
  ok(!car.multi&&car.box==='none','mode voiture porte-à-porte inchangé (pas de multimodal)',car);
  ok(errs.length===0,'aucune erreur JS',errs.slice(0,3));
  ok(bad404.length===0,'aucun fichier manquant (404)',bad404);
  console.log(fails?('ÉCHECS: '+fails):'TOUT OK'); await b.close(); process.exit(fails?1:0);
})();
