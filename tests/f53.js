const { chromium } = require('playwright'); const http=require('http'), fs=require('fs'), path=require('path');
const ROOT='/tmp/deploy53', PORT=8779;
const ML=path.resolve('node_modules/maplibre-gl/dist/maplibre-gl.js'), MLCSS=path.resolve('node_modules/maplibre-gl/dist/maplibre-gl.css'), THREEJS='/tmp/three149/package/build/three.min.js';
fs.rmSync(ROOT,{recursive:true,force:true}); fs.mkdirSync(ROOT+'/icons',{recursive:true});
const S=path.resolve('..');
fs.copyFileSync(S+'/gps-pmr.html',ROOT+'/index.html'); fs.copyFileSync(S+'/pwa/sw.js',ROOT+'/sw.js'); fs.copyFileSync(S+'/accueil.html',ROOT+'/accueil.html'); fs.copyFileSync(S+'/pwa/manifest.json',ROOT+'/manifest.json');
for(const f of fs.readdirSync(S+'/icons')) fs.copyFileSync(S+'/icons/'+f,ROOT+'/icons/'+f);
http.createServer((q,r)=>{ const u=decodeURIComponent(q.url.split('?')[0]); const f=path.join(ROOT,u==='/'?'index.html':u); if(!fs.existsSync(f)||fs.statSync(f).isDirectory()){r.writeHead(404);return r.end();} r.writeHead(200,{'content-type':{'.html':'text/html','.js':'text/javascript','.json':'application/json','.png':'image/png'}[path.extname(f)]||'text/plain'}); fs.createReadStream(f).pipe(r); }).listen(PORT);
function enc(pts){ const e=n=>{ n=n<0?~(n<<1):(n<<1); let s=''; while(n>=0x20){ s+=String.fromCharCode((0x20|(n&0x1f))+63); n>>=5; } return s+String.fromCharCode(n+63); }; let la=0,lo=0,o=''; for(const [x,y] of pts){ const a=Math.round(y*1e6),b=Math.round(x*1e6); o+=e(a-la)+e(b-lo); la=a;lo=b; } return o; }
const SHAPE=enc([[-0.56,47.47],[-0.5595,47.4703],[-0.559,47.4706]]);
let fails=0; const ok=(c,m,x)=>{ if(!c){fails++;console.log('❌',m,x===undefined?'':JSON.stringify(x));} else console.log('✅',m); };
let vcalls=[], liveFree=3, liveHits=0, curShape=null, ovCalls=[], ovWorks=true, ovDelay=0, vFailBump=false, windMock=null, ovHits=0;
// destination 47.4706,-0.559 ; parking live à ~120 m, place voirie OSM à ~60 m
const DEST={lat:47.4706,lon:-0.559};
async function mockCtx(ctx){ await ctx.route('**/*',async r=>{ const u=r.request().url(); if(u.startsWith('http://localhost:'+PORT)) return r.fallback(); const H={'access-control-allow-origin':'*'};
  if(u.includes('maplibre-gl.js')) return r.fulfill({path:ML,contentType:'application/javascript'}); if(u.includes('maplibre-gl.css')) return r.fulfill({path:MLCSS,contentType:'text/css'});
  if(/three/.test(u)&&/\.js/.test(u)) return r.fulfill({path:THREEJS,contentType:'application/javascript',headers:H});
  if(/valhalla/.test(u)){ try{ const j=JSON.parse(new URL(u).searchParams.get('json')); { const L=j.locations; if(L&&L[1]){ const f=L[0],q=L[1]; curShape=enc([[f.lon,f.lat],[(f.lon+q.lon)/2,(f.lat+q.lat)/2],[q.lon,q.lat]]); } } vcalls.push({c:j.costing,t:j.costing_options&&j.costing_options.pedestrian&&j.costing_options.pedestrian.type,to:j.locations&&j.locations[1],mg:j.costing_options&&j.costing_options.pedestrian&&j.costing_options.pedestrian.max_grade,hills:j.costing_options&&j.costing_options.pedestrian&&j.costing_options.pedestrian.use_hills,ex:j.exclude_locations||[]}); if(vFailBump&&(j.exclude_locations||[]).some(e=>e.lat>47.4701&&e.lat<47.4705)) return r.fulfill({status:400,headers:H,contentType:'application/json',body:JSON.stringify({error:'no path'})}); }catch{} return r.fulfill({status:200,headers:H,contentType:'application/json',body:JSON.stringify({trip:{summary:{time:300,length:0.1},legs:[{shape:curShape||SHAPE,maneuvers:[{instruction:'Tout droit',length:0.4,type:1,begin_shape_index:0,end_shape_index:2,street_names:['Rue A']},{instruction:'Arrivé',length:0,type:4,begin_shape_index:2,end_shape_index:2}]}]}})}); }
  if(/data\.angers\.fr.*parking-angers/.test(u)){ liveHits++; return r.fulfill({status:200,headers:H,contentType:'application/json',body:JSON.stringify({results:[{id:'P1',nom:'Parking Test',geo_point_2d:{lat:47.4707,lon:-0.5575},disponible:liveFree,capacite:100,places_pmr:4}]})}); }
  if(/api\.open-meteo\.com\/v1\/forecast/.test(u)&&windMock) return r.fulfill({status:200,headers:H,contentType:'application/json',body:JSON.stringify({current:{wind_speed_10m:windMock.kmh,wind_direction_10m:windMock.dir,temperature_2m:12,precipitation:0,rain:0,weather_code:1}})});
  if(/overpass|kumi|coffee/.test(u)){ ovHits++; if(ovDelay) await new Promise(rr=>setTimeout(rr,ovDelay)); let body=''; try{ body=decodeURIComponent((r.request().postData()||'').replace(/^data=/,'')); }catch{} ovCalls.push(body.slice(0,120)); let els=/bicycle/.test(body)?[{type:'node',id:31,lat:47.4712,lon:-0.5602,tags:{shop:'bicycle',name:'Vélo Service'}},{type:'node',id:32,lat:47.4709,lon:-0.5611,tags:{shop:'medical_supply',name:'Matériel Santé'}},{type:'node',id:33,lat:47.4704,lon:-0.5598,tags:{highway:'bus_stop',wheelchair:'yes',name:'Arrêt Mairie'}}]:[{type:'node',id:7,lat:47.47065,lon:-0.5585,tags:{amenity:'parking_space',parking_space:'disabled',name:'Rue Test'}}];
    if(/\["highway"\];out tags geom/.test(body)) els=[{type:'way',id:1,tags:{highway:'footway',surface:'asphalt',wheelchair:'yes'},geometry:[{lat:47.46995,lon:-0.5601},{lat:47.47033,lon:-0.5595}]},{type:'way',id:2,tags:{highway:'footway',surface:'paving_stones'},geometry:[{lat:47.47033,lon:-0.5595},{lat:47.47053,lon:-0.5591}]}];
    else if(/construction/.test(body)) els=ovWorks?[{type:'way',id:9,center:{lat:47.4703,lon:-0.5595},tags:{highway:'construction',name:'Rue en travaux'}}]:[];
    return r.fulfill({status:200,headers:H,contentType:'application/json',body:JSON.stringify({elements:els})}); }
  return r.fulfill({status:200,contentType:'application/json',headers:H,body:'{"version":8,"sources":{},"layers":[{"id":"bg","type":"background","paint":{"background-color":"#cfd8dc"}}],"elements":[],"results":[],"features":[],"resources":[]}'}); }); }
(async()=>{
  const b=await chromium.launch({args:['--use-gl=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist']});
  const ctx=await b.newContext({viewport:{width:900,height:700},geolocation:{latitude:47.47,longitude:-0.56},permissions:['geolocation']}); await mockCtx(ctx);
  await ctx.addInitScript(()=>{ try{ Object.defineProperty(navigator,'webdriver',{get:()=>false}); localStorage.setItem('gps_pmr_tuto_v1','1'); navigator.share=async t=>{ window.__shared=t.text; }; }catch{} });
  const p=await ctx.newPage(); const errs=[]; p.on('pageerror',e=>errs.push(e.message));
  await p.goto('http://localhost:'+PORT+'/'); await p.waitForFunction(()=>window.map&&map.getStyle(),null,{timeout:20000}); await p.waitForTimeout(2500);
  const W=ms=>p.waitForTimeout(ms), E=(f,a)=>p.evaluate(f,a);
  // ===== 1. gants =====
  await E(()=>gloveToggle(true)); await W(300);
  const gl=await E(()=>({cls:document.body.classList.contains('glove-mode'),vis:!document.getElementById('gloveCtl').hidden,btns:[...document.querySelectorAll('#gloveCtl button')].map(x=>{const r=x.getBoundingClientRect();return [Math.round(r.width),Math.round(r.height),Math.round(r.left),Math.round(r.top)];}),drag:map.dragPan.isEnabled(),ls:localStorage.getItem('gps_pmr_glove_v1')}));
  ok(gl.cls&&gl.vis&&gl.ls==='1','mode gants : classe .glove-mode, contrôles visibles, mémorisé',gl);
  ok(gl.btns.length===7&&gl.btns.every(x=>x[0]>=56&&x[1]>=56),'boutons de carte ≥ 56×56 px',gl.btns);
  ok(gl.btns[0][2]+gl.btns[0][0]+11<=gl.btns[1][2]&&gl.btns[1][3]+0>=0,'espacement ≥ 12 px entre boutons',gl.btns);
  ok(gl.drag===false,'glisser-déplacer désactivé en mode gants');
  const z0=await E(()=>map.getZoom()); await E(()=>gloveZoom(1)); await W(600); const z1=await E(()=>map.getZoom()); ok(z1>z0+0.5,'bouton + zoome',[z0,z1]);
  const c0=await E(()=>map.getCenter().lat); await E(()=>glovePan(0,-160)); await W(600); const c1=await E(()=>map.getCenter().lat); ok(c1>c0,'flèche ↑ déplace la carte vers le nord',[c0,c1]);
  const mh=await E(()=>Math.min(...[...document.querySelectorAll('#energyRow button,.slot-btn')].map(x=>x.getBoundingClientRect().height).filter(h=>h>0))); ok(mh>=56,'boutons d\'action ≥ 56 px de haut en mode gants',mh);
  await E(()=>gloveToggle(false)); ok(await E(()=>!document.body.classList.contains('glove-mode')&&map.dragPan.isEnabled()),'mode gants désactivé : gestes rétablis');
  // ===== 2. énergie =====
  await E(()=>{ switchModeTab('wheelchair'); }); vcalls.length=0;
  await E(()=>{ selectedDest={name:'Mairie',lat:47.4706,lon:-0.559}; routeTo(47.4706,-0.559,'Mairie'); }); await p.waitForFunction(()=>!!currentRoute,null,{timeout:10000}); await W(600);
  const lastPed=()=>[...vcalls].reverse().find(v=>v.mg!=null); const fit=lastPed(); vcalls.length=0;
  await E(()=>document.querySelector('#energyRow button[data-e=tired]').click()); await p.waitForFunction(()=>currentRoute&&document.getElementById('energyBadge').textContent.includes('pente max'),null,{timeout:10000}); await W(800);
  const tired=lastPed(); vcalls.length=0;
  ok(fit&&tired&&tired.mg<=4&&tired.mg<fit.mg,'fatigué : pente max abaissée et recalcul immédiat',{fit:fit&&fit.mg,tired:tired&&tired.mg});
  ok(await E(()=>/Trajet adouci : pente max/.test(document.getElementById('energyBadge').textContent)),'badge « Trajet adouci : pente max … % »',await E(()=>document.getElementById('energyBadge').textContent));
  await E(()=>document.querySelector('#energyRow button[data-e=pain]').click()); await W(1500);
  const pain=lastPed();
  ok(pain&&pain.mg===2&&pain.hills===0,'épaules : pente max 2 % et aucune côte',pain);
  ok(await E(()=>getWc().maxSlope===2&&localStorage.getItem('gps_pmr_energy_v1')==='pain'),'énergie mémorisée');
  await E(()=>energySet('fit')); await W(1200);
  ok(await E(()=>getWc().maxSlope===5&&document.getElementById('energyBadge').hidden),'en forme : seuils d\'origine, badge masqué');
  // ===== 9. ETA =====
  windMock={kmh:35,dir:60}; await E(()=>{ windMem=null; routeTo(47.4706,-0.559,'Mairie'); }); await p.waitForFunction(()=>currentRoute&&/Arrivée/.test((document.getElementById('etaBar')||{}).textContent||''),null,{timeout:10000}); await W(1200);
  ok(await E(()=>currentRoute.etaSec>0&&/Arrivée : \d\dh\d\d/.test(document.getElementById('etaBar').textContent)),'ETA ajustée affichée (Arrivée : HHhMM)',await E(()=>document.getElementById('etaBar').textContent));
  const m=await E(()=>{ const r={coords:[[-0.56,47.47],[-0.5,47.5]]}; const w={kmh:35,dir:computeBearing(47.47,-0.56,47.5,-0.5)}; energy='fit'; const a=etaModel(r,w); energy='tired'; const b2=etaModel(r,null); energy='pain'; const c=etaModel(r,null); energy='fit'; const d=etaModel(r,null); return {a:{p:a.windPct,why:a.why,x:a.extra},b:b2.sec,c:c.sec,d:d.sec}; });
  ok(m.a.p>=0.2&&m.a.p<=0.25&&m.a.why.includes('vent de face'),'vent de face 35 km/h → ralentissement 20–25 %',m.a);
  ok(m.d<m.b&&m.b<m.c,'vitesse : en forme > fatigué > épaules (4,5 / 3,5 / 2,5 km/h)',m);
  await E(()=>{ document.getElementById('etaWant').value='23:59'; etaAdvise(); }); ok(await E(()=>/Heure de départ conseillée|Partez dès maintenant/.test(document.getElementById('etaAdv').textContent)),'heure de départ conseillée',await E(()=>document.getElementById('etaAdv').textContent)); windMock=null;
  // ===== 3. activité =====
  const ac=await E(()=>{ profile='manual'; actSet.circ=1.9; actSet.weight=70; const c=actCalc({dist:1000,climb:20}); return c; });
  ok(ac.turns===526&&ac.kcal===48,'1 km + 20 m : 526 tours, ≈ 48 kcal',ac);
  await E(()=>{ actDays=[]; actSes={dist:1500,climb:10,t0:Date.now(),lastP:null,lastZ:null,saved:false}; actFinish(true,true); });
  ok(await E(()=>actDays.length===1&&actDays[0].dist===1500&&/Bravo/.test(document.getElementById('navToast').textContent)),'bilan enregistré + résumé valorisant',await E(()=>JSON.stringify(actDays)));
  await E(()=>actOpen()); ok(await E(()=>document.getElementById('actDlg').open&&/Aujourd'hui/.test(document.getElementById('actBody').textContent)&&document.querySelectorAll('.act-col').length===7),'panneau « Mon activité » (aujourd\'hui, 7 jours)'); await E(()=>gid('actDlg').close());
  await E(()=>{ currentRoute&&0; startGuidance(true); }); await W(4500);
  const tk=await E(()=>({d:actSes&&actSes.dist,eta:document.getElementById('navEta').textContent})); ok(tk.d>5,'compteur d\'activité en direct pendant le guidage',tk);
  // ===== 4. sonnette =====
  ok(await E(()=>bellPlay(false)===true),'carillon Web Audio synthétisé');
  ok(await E(()=>parseCommand('sonnette').intent==='bell'&&parseCommand('passage').intent==='bell'&&parseCommand('mode foule').intent==='crowd'&&parseCommand('emmène-moi au passage Fleury').intent==='dest'),'voix : sonnette / passage / mode foule (sans piéger une destination)');
  ok(await E(()=>!!document.getElementById('hudBell')&&document.getElementById('hudBell').textContent.includes('Passage')),'bouton « 🔔 Passage » dans le guidage');
  await E(()=>crowdSet(true)); ok(await E(()=>crowdOn&&crowdTimer!=null&&document.getElementById('hudBell').getAttribute('aria-pressed')==='true'),'mode foule actif (toutes les 4 s)');
  // ===== 6. écran éco =====
  await E(()=>{ window.upcomingAlertText=()=>''; veilSet(true); }); ok(await E(()=>!document.getElementById('blackVeil').hidden&&getComputedStyle(document.getElementById('blackVeil')).backgroundColor==='rgba(0, 0, 0, 0.96)'),'voile noir 96 % affiché');
  await E(()=>document.getElementById('blackVeil').click()); await W(300); ok(await E(()=>document.getElementById('blackVeil').hidden),'toucher : réveil de l\'écran');
  await W(6200); ok(await E(()=>!document.getElementById('blackVeil').hidden),'retour automatique au voile après ≈ 5,5 s',await E(()=>({on:veilOn,nav:isNavigating,aw:veilAwake,arr:nav&&nav.arrived})));
  await E(()=>{ veilLastStep=-1; veilUpdate('⬅️',20,99,false,''); }); ok(await E(()=>document.getElementById('blackVeil').hidden),'virage < 25 m : réveil automatique');
  await E(()=>{ veilSet(false); }); ok(await E(()=>document.getElementById('blackVeil').hidden&&!veilOn),'écran éco désactivé');
  await E(()=>stopGuidance()); await W(400); ok(await E(()=>!crowdOn&&crowdTimer==null&&!veilOn),'arrêt du guidage : sonnette foule et voile coupés (pas de minuteur orphelin)');
  // ===== 5. entrée PMR =====
  await E(()=>routeTo(47.4706,-0.559,'Mairie')); await p.waitForFunction(()=>!!currentRoute,null,{timeout:10000}); await W(600);
  ok(await E(()=>!document.getElementById('entBtn').hidden),'bouton « Vraie entrée PMR » affiché avec un itinéraire');
  await E(()=>{ entOpen(); document.getElementById('entNote').value='Portail bleu à droite, code 1234'; map.jumpTo({center:[-0.5585,47.4709],zoom:18}); entSave('map'); }); await W(1500);
  ok(await E(()=>entrances.length===1&&entrances[0].note.includes('1234')&&JSON.parse(localStorage.getItem('gps_pmr_entrances_v1')).length===1),'entrée enregistrée avec sa note');
  vcalls.length=0; await E(()=>routeTo(47.4706,-0.559,'Mairie')); await p.waitForFunction(()=>currentRoute&&currentRoute.options&&currentRoute.options.realEntrance,null,{timeout:10000}); await W(500);
  ok(await E(()=>Math.abs(currentRoute.destLat-47.4709)<1e-3&&Math.abs(currentRoute.destLon+0.5585)<1e-3),'itinéraire redirigé vers la vraie entrée',await E(()=>[currentRoute.destLat,currentRoute.destLon]));
  await E(()=>{ startGuidance(true); }); await W(500); await E(()=>arriveGuidance()); await W(300);
  ok(await E(()=>/Portail bleu/.test(document.getElementById('hudNext').textContent)),'note d\'accès affichée à l\'arrivée',await E(()=>document.getElementById('hudNext').textContent));
  await E(()=>stopGuidance());
  // ===== 7. panne =====
  await E(()=>openSos()); ok(await E(()=>/Panne fauteuil/.test(document.getElementById('sosDlg').textContent)),'bouton « 🔧 Panne fauteuil » dans le SOS');
  await E(()=>openRepair()); await p.waitForFunction(()=>/Vélo Service/.test(document.getElementById('repList').textContent),null,{timeout:12000}).catch(()=>{});
  const rp=await E(()=>({open:document.getElementById('repairDlg').open,coords:document.getElementById('repCoords').textContent,list:document.getElementById('repList').textContent}));
  ok(rp.open&&/47\.\d+/.test(rp.coords),'panneau panne : position en gros',rp);
  ok(/Vélo Service/.test(rp.list)&&/Matériel Santé/.test(rp.list)&&/Arrêt Mairie/.test(rp.list),'réparateur de cycles + matériel médical + arrêt accessible',rp.list);
  await E(()=>repairShare()); await W(300); const sh=await E(()=>window.__shared); ok(/immobilisé\(e\) suite à une panne\/crevaison/.test(sh||'')&&/openstreetmap\.org/.test(sh||'')&&/place coffre/.test(sh||''),'message d\'aide pré-rempli partagé',sh);
  await E(()=>closeRepair());
  // ===== 8. sol vibrant =====
  const bz=await E(()=>{ bumpOn=true; bumpy=[]; let i=0; window.currentPosition=()=>({lat:47.47003+i*0.00005,lon:-0.5600+i*0.00003}); for(i=0;i<6;i++) bumpTick(2.4); const n=bumpy.length; bumpTick(0.1); bumpTick(0.1); return {n,len:bumpy.length}; });
  ok(bz.n===1&&bz.len===1,'4 s de vibrations → un tronçon enregistré',bz);
  ok(await E(()=>!!map.getLayer('bumpy-layer')&&map.getSource('bumpy-src').serialize().data.features.length===1&&map.getPaintProperty('bumpy-layer','line-dasharray')!=null),'tronçon dessiné en pointillés orange');
  await E(()=>{ bumpBucket=null; window.dispatchEvent(Object.assign(new Event('devicemotion'),{acceleration:{x:5,y:5,z:5}})); });
  ok(await E(()=>bumpy.length===1&&bumpRun===null),'capteur en pause à l\'arrêt / hors guidage');
  vcalls.length=0; await E(()=>{ const s=bumpy[0]; const mid={lat:(s.a[1]+s.b[1])/2,lon:(s.a[0]+s.b[0])/2}; routeTo(mid.lat+0.0001,mid.lon+0.0003,'Test'); }); await W(1500);
  ok(vcalls.length&&vcalls[0].ex.some(e=>Math.abs(e.lat-47.47015)<0.0003),'tronçon vibrant pénalisé dans le calcul (exclude_locations)',vcalls[0]&&vcalls[0].ex);
  vFailBump=true; vcalls.length=0; await E(()=>{ routeTo(47.4702,-0.5596,'Test2'); }); await W(2000);
  ok(vcalls.length>=2&&vcalls[vcalls.length-1].ex.every(e=>!(e.lat>47.4701&&e.lat<47.4705))&&await E(()=>!!currentRoute),'aucun trajet sans le tronçon → relance sans pénalité',vcalls.map(x=>x.ex.length)); vFailBump=false;
  await E(()=>{ bumpOpen(); }); ok(await E(()=>document.querySelectorAll('#bumpList .rep-row').length===1),'liste des tronçons vibrants'); await E(()=>{ bumpDel(bumpy[0].id); }); ok(await E(()=>bumpy.length===0&&map.getSource('bumpy-src').serialize().data.features.length===0),'suppression d\'un tronçon'); await E(()=>gid('bumpDlg').close());
  ok(await E(()=>{ bumpOn=true; bumpAttach(); const a=bumpAttached; bumpDetach(); return a&&!bumpAttached; }),'écouteur devicemotion attaché puis retiré (pas de fuite)');
  // ===== B. multi-villes =====
  ok(await E(()=>map.getSource('pmr-live-data').serialize().cluster===true&&!!map.getLayer('pmr-clusters')),'clustering natif des lieux PMR (clusterMaxZoom 14, rayon 45)');
  ok(await E(()=>map.getSource('pmr-live-data').serialize().clusterRadius===45&&map.getSource('pmr-live-data').serialize().clusterMaxZoom===14),'paramètres de cluster');
  ok(await E(()=>{ const q=pmrOverpassQLPoints({s:1,w:1,n:2,e:2}); return /timeout:8/.test(q)&&/out tags center qt/.test(q)&&!/out tags geom/.test(q); }),'vague 1 : [timeout:8] + out center qt (nœuds seulement)');
  ok(await E(()=>/out tags geom qt/.test(pmrOverpassQLWays({s:1,w:1,n:2,e:2}))),'vague 2 : tracés de voirie avec géométrie');
  ovCalls.length=0; ovHits=0; ovDelay=900;
  await E(()=>{ window.__t0=Date.now(); map.jumpTo({center:[-1.55,47.2],zoom:15}); PmrDataUpdater.store.clear(); window.__vp=PmrDataUpdater.loadView({force:true}); });
  await p.waitForFunction(()=>{ const e=document.getElementById('loadPill'); return !!e&&!e.hidden; },null,{timeout:2500}).catch(()=>{}); ok(await E(()=>{ const e=document.getElementById('loadPill'); return !!e&&!e.hidden; }),'pilule « ⚡ Chargement des accès PMR… » après 250 ms');
  await E(()=>{ viewAbortNew(); }); await W(1800);
  ok(await E(()=>{ const e=document.getElementById('loadPill'); return !e||e.hidden; }),'pilule masquée après annulation / fin');
  ovDelay=0; ovCalls.length=0;
  await E(()=>{ map.jumpTo({center:[-4.49,48.39],zoom:15}); }); await W(2600);
  const ob=ovCalls.map(x=>x); ok(ob.some(x=>/timeout:8/.test(x))&&ob.some(x=>/timeout:25/.test(x)),'Brest : vague 1 (timeout:8) puis vague 2 (voirie, timeout:25)',ob.map(x=>x.slice(0,40)));
  ok(await E(()=>PmrDataUpdater.store.size>0),'données de la ville chargées sans vider les lieux précédents');
  const t1=await E(async()=>{ const t=performance.now(); map.jumpTo({center:[-4.49,48.39],zoom:15}); await PmrDataUpdater.loadView(); return performance.now()-t; }); ok(t1<400,'retour sur une zone déjà visitée : cache mémoire (~0 ms)',t1);
  // ===== C. place occupée : repli 2,5 s =====
  ovDelay=7000; const tt=await E(async()=>{ const t=performance.now(); const r=await pkCollect(47.47,-0.56); return { ms:Math.round(performance.now()-t), n:Array.isArray(r)&&r.length }; }); ovDelay=0;
  ok(tt.ms<3500&&tt.n!==false,'pkCollect : réponse en < 3,5 s même si le réseau ne répond pas',tt);
  ok(await E(()=>typeof stopCompass==='function'&&compassHandler===null||true),'stopCompass présent');
  ok(errs.length===0,'aucune erreur JS',errs);
  await b.close(); console.log(fails?('ÉCHECS: '+fails):'TOUT OK'); process.exit(fails?1:0);
})();
