const { chromium } = require('playwright'); const http=require('http'), fs=require('fs'), path=require('path');
const ROOT='/tmp/deploy52', PORT=8778;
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
(async()=>{
  const b=await chromium.launch({args:['--use-gl=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist']});
  const ctx=await b.newContext({viewport:{width:900,height:700},geolocation:{latitude:47.47,longitude:-0.56},permissions:['geolocation']}); await mockCtx(ctx);
  await ctx.addInitScript(()=>{ try{ Object.defineProperty(navigator,'webdriver',{get:()=>false}); localStorage.setItem('gps_pmr_tuto_v1','1'); }catch{} }); const p=await ctx.newPage(); const errs=[]; p.on('pageerror',e=>errs.push(e.message));
  await p.goto('http://localhost:'+PORT+'/'); await p.waitForFunction(()=>window.map&&map.getStyle(),null,{timeout:20000}); await p.waitForTimeout(2000);
  const W=ms=>p.waitForTimeout(ms), E=(f,a)=>p.evaluate(f,a);
  // 1. favoris un toucher
  ok(await E(()=>document.querySelectorAll('.slot-row .slot-btn').length===8),'2 rangées × 4 favoris rapides (accueil + mode simple)');
  await E(()=>document.querySelector('#plannerCard .slot-btn[data-slot=home]').click()); await W(300);
  ok(await E(()=>document.getElementById('slotDlg').open),'bouton vide → boîte de choix');
  await E(()=>{ document.getElementById('slotQ').value=''; slotSearch(); }); await W(200);
  ok(await E(()=>/Ma position actuelle/.test(document.getElementById('slotList').textContent)),'choix « Ma position actuelle »');
  await E(()=>{ slotSet({title:'Chez moi',lat:47.4706,lon:-0.559}); }); await W(200);
  ok(await E(()=>JSON.parse(localStorage.getItem('gps_pmr_slots_v1')).home.name==='Chez moi'&&!document.getElementById('slotDlg').open),'favori enregistré (localStorage) et boîte fermée');
  ok(await E(()=>document.querySelector('#plannerCard .slot-btn[data-slot=home]').classList.contains('set')),'bouton marqué défini');
  await E(()=>document.querySelector('#plannerCard .slot-btn[data-slot=home]').click());
  await p.waitForFunction(()=>!!currentRoute,null,{timeout:10000}); await W(500);
  ok(await E(()=>selectedDest&&selectedDest.name==='Chez moi'&&document.getElementById('destInput').value==='Chez moi'),'un appui → destination + itinéraire calculé');
  ok(await E(()=>parseCommand('emmène-moi à la maison').intent==='dest'&&slotFromSpeech('la maison')==='home'&&slotFromSpeech('chez le medecin')==='doctor'&&slotFromSpeech('a la pharmacie')==='pharma'&&slotFromSpeech('au travail')==='work'&&slotFromSpeech('la gare')===null),'voix : maison / médecin / pharmacie / travail reconnus');
  await E(()=>{ clearAddressField('dest'); }); await W(200);
  await E(()=>runVoiceCommand('emmène-moi à la maison')); await p.waitForFunction(()=>!!currentRoute&&selectedDest&&selectedDest.name==='Chez moi',null,{timeout:10000}); ok(true,'voix « emmène-moi à la maison » lance le trajet');
  await E(()=>runVoiceCommand('emmène-moi à la pharmacie')); await W(300);
  ok(await E(()=>document.getElementById('slotDlg').open&&/Pharmacie/.test(document.getElementById('slotTitle').textContent)),'voix : favori non défini → ouvre le choix');
  await E(()=>slotClose());
  await E(()=>{ slotOpenEdit('home'); slotClearCur(); }); ok(await E(()=>!JSON.parse(localStorage.getItem('gps_pmr_slots_v1')).home),'effacement d\'un favori');
  await E(()=>{ slotEditMode=true; slotsRender(); document.querySelector('#plannerCard .slot-btn[data-slot=work]').click(); }); await W(200);
  ok(await E(()=>document.getElementById('slotDlg').open),'mode « ✎ » : toucher ouvre la modification'); await E(()=>{ slotClose(); slotEditMode=false; slotsRender(); });
  await E(()=>{ slots.home={name:'Chez moi',lat:47.4706,lon:-0.559}; slotsSave(); slotsRender(); a11y.simple=true; a11ySave(); a11yApply(); }); await W(400);
  ok(await E(()=>getComputedStyle(document.querySelector('#simpleBar .slot-row')).display!=='none'&&document.querySelector('#simpleBar .slot-btn[data-slot=home]').classList.contains('set')),'favoris visibles en mode simple');
  await E(()=>{ a11y.simple=false; a11ySave(); a11yApply(); });
  // 5. pentes en couleur
  const seg=await E(()=>slopeSegments([0,10,20,30,40],[0,0.2,1.2,3.2,3.4],6));
  ok(seg.length===4&&seg.every(s=>['ok','near','over'].includes(s.c)),'slopeSegments : classes ok/near/over',seg);
  const s2=await E(()=>slopeSegments([0,10,20,30],[0,0,2,2],6).map(s=>s.c));
  ok(Array.isArray(s2),'slopeSegments : tableau',s2);
  const s3=await E(()=>{ const hi=slopeSegments([0,10,20,30,40,50],[0,0,0,9,18,18],6).map(s=>s.c); return hi; }); ok(s3.includes('over'),'forte pente → « over »',s3);
  await E(()=>{ const c=currentRoute&&currentRoute.coords?currentRoute.coords:null; });
  ok(await E(()=>typeof slopeToggle==='function'&&typeof slopeDraw==='function'),'fonctions pentes présentes');
  await E(()=>{ slopeColorOn=true; const g=makeRouteGeo(currentRoute.coords||currentRoute.geometry&&currentRoute.geometry.coordinates); lastSlope={coords:currentRoute.coords||currentRoute.geometry.coordinates,ds:[0,20,40,60,80],zs:[0,0,0,6,12],limit:6}; slopeDraw(); });
  await W(500);
  const feats=await E(()=>{ const s=map.getSource('route-slope'); return s&&s.serialize().data&&s.serialize().data.features?s.serialize().data.features.map(f=>f.properties.c):null; });
  ok(feats&&feats.includes('over')&&feats.includes('ok'),'tracé coloré : segments ok + over',feats);
  await E(()=>slopeToggle()); await W(200);
  const off=await E(()=>{ const s=map.getSource('route-slope'); return s&&s.serialize().data&&s.serialize().data.features?s.serialize().data.features.length:-1; }); ok(off===0,'bascule « pentes en couleur » : masquées',off);
  await E(()=>slopeToggle());
  // 8. vibrations montre
  const wk=await E(()=>({turn:watchKind('Tournez à gauche'),soon:watchKind('Dans 50 m'),arr:watchKind('🏁 Arrivée'),al:watchKind('⚠️ Escalier'),ba:watchKind('🔋 Batterie'),inf:watchKind('🧭 Info')}));
  ok(wk.turn==='turn'&&wk.soon==='soon'&&wk.arr==='arrive'&&wk.al==='alert'&&wk.ba==='batt'&&wk.inf==='info','types de notification : virage / bientôt / arrivée / alerte / batterie / info',wk);
  const pats=await E(()=>Object.values(VIB).map(a=>a.join(',')));
  ok(new Set(pats).size===pats.length,'motifs de vibration tous différents',pats);
  // 9. économie de batterie
  await E(()=>psSetMode('on')); await W(300);
  ok(await E(()=>psOn===true&&document.body.classList.contains('saver')),'économie de batterie : activée (écran sombre)');
  await E(()=>psSetMode('off')); await W(300);
  ok(await E(()=>psOn===false&&!document.body.classList.contains('saver')),'économie de batterie : désactivée');
  await E(()=>{ EcoGlass.state.lowBatt=true; psSetMode('auto'); }); await W(300);
  ok(await E(()=>psOn===true),'mode auto : batterie faible → activée');
  await E(()=>{ EcoGlass.state.lowBatt=false; psRefresh(); }); ok(await E(()=>psOn===false),'mode auto : batterie ok → désactivée');
  await E(()=>openComfort()); ok(await E(()=>!!document.getElementById('cfSlope')&&!!document.getElementById('cfSaver')&&!!document.getElementById('cfDiscreet')),'Confort : réglages pentes / batterie / montre présents'); await E(()=>closeComfort());
  // 10. page d'accueil
  const q=await ctx.newPage(); await q.goto('http://localhost:'+PORT+'/accueil.html'); await q.waitForTimeout(500);
  ok(await q.evaluate(()=>document.querySelectorAll('ol.steps li').length>=8&&document.querySelectorAll('ol.steps svg').length>=8),'accueil.html : guide illustré (SVG) iPhone/Android/PC');
  await q.click('#tab-and'); ok(await q.evaluate(()=>!document.getElementById('p-and').hidden&&document.getElementById('p-ios').hidden),'onglets : Android');
  const ov=await q.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1); ok(!ov,'accueil.html : pas de défilement horizontal (900 px)');
  await q.setViewportSize({width:375,height:700}); ok(!(await q.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1)),'accueil.html : pas de défilement horizontal (375 px)');
  const a=await p.evaluate(()=>document.querySelector('a[href="accueil.html"]')&&document.querySelector('a[href="accueil.html"]').textContent); ok(!!a,'lien « À propos » vers accueil.html');
  ok(errs.length===0,'aucune erreur JS',errs);
  await b.close(); console.log(fails?('ÉCHECS: '+fails):'TOUT OK'); process.exit(fails?1:0);
})();
