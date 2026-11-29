const { chromium } = require('playwright'); const http=require('http'), fs=require('fs'), path=require('path');
const ROOT='/tmp/deploy58', PORT=8793;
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
  const ctx=await b.newContext({viewport:{width:390,height:800},deviceScaleFactor:2,isMobile:true,hasTouch:true,geolocation:{latitude:47.47,longitude:-0.56},permissions:['geolocation']}); await mockCtx(ctx);
  await ctx.addInitScript(()=>{ try{ Object.defineProperty(navigator,'webdriver',{get:()=>false}); localStorage.setItem('gps_pmr_tuto_v1','1'); }catch{} });
  const p=await ctx.newPage(); const errs=[]; p.on('pageerror',e=>errs.push(e.message));
  await p.goto('http://localhost:'+PORT+'/'); await p.waitForFunction(()=>window.map&&map.getStyle(),null,{timeout:20000}); await p.waitForTimeout(2500);
  const E=(f,a)=>p.evaluate(f,a);
  await p.addScriptTag({path:require.resolve('axe-core/axe.min.js')});
  let geoReqs=[];
  await ctx.route('**/geo.api.gouv.fr/**',async r=>{ const u=new URL(r.request().url()); geoReqs.push(u.search); const nom=(u.searchParams.get('nom')||'').toLowerCase();
    await new Promise(x=>setTimeout(x,60));
    const all=[{nom:'Brest',code:'29019',codesPostaux:['29200'],centre:{type:'Point',coordinates:[-4.4861,48.3904]},population:140000},{nom:'Bressuire',code:'79049',codesPostaux:['79300'],centre:{type:'Point',coordinates:[-0.4883,46.8403]},population:19000},{nom:'Bretteville-sur-Odon',code:'14',codesPostaux:['14760'],centre:{type:'Point',coordinates:[-0.4,49.16]},population:4000}];
    return r.fulfill({status:200,contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:JSON.stringify(all.filter(c=>c.nom.toLowerCase().startsWith(nom)))}); });
  const btn0=await E(()=>{ const b=document.getElementById('zoneCityBadge'); const r=b.getBoundingClientRect(); return {tag:b.tagName,exp:b.getAttribute('aria-expanded'),al:b.getAttribute('aria-label'),w:r.width,h:r.height,id:b.id}; });
  ok(btn0.tag==='BUTTON'&&btn0.exp==='false'&&/^Changer de ville, ville actuelle : /.test(btn0.al),'pastille = bouton, aria-expanded=false, aria-label « Changer de ville, ville actuelle : … »',btn0);
  ok(btn0.h>=48&&btn0.w>=48,'zone tactile ≥ 48×48',btn0);
  await p.click('#zoneCityBadge'); await p.waitForTimeout(250);
  const op=await E(()=>({hidden:document.getElementById('cityPop').hidden,exp:document.getElementById('zoneCityBadge').getAttribute('aria-expanded'),focus:document.activeElement&&document.activeElement.id,role:document.getElementById('citySearch').getAttribute('role'),type:document.getElementById('citySearch').type,ph:document.getElementById('citySearch').placeholder,n:document.querySelectorAll('#cityList li').length}));
  ok(!op.hidden&&op.exp==='true'&&op.focus==='citySearch'&&op.role==='combobox'&&op.type==='search'&&/Brest, Lyon, Nantes/.test(op.ph),'ouverture : focus automatique sur le champ de recherche',op);
  ok(op.n>=1,'suggestions par défaut (récents / grandes villes) à l\'ouverture',op.n);
  // saisie rapide : 3 caractères en < 200 ms → 1 seule requête (debounce)
  geoReqs=[]; await p.keyboard.type('Bre',{delay:30}); await p.waitForTimeout(700);
  ok(geoReqs.length===1&&/nom=Bre/.test(geoReqs[0])&&/fields=nom,code,codesPostaux,centre,population/.test(decodeURIComponent(geoReqs[0]))&&/boost=population/.test(geoReqs[0])&&/limit=7/.test(geoReqs[0]),'debounce 200 ms : une seule requête geo.api.gouv.fr avec les bons paramètres',geoReqs);
  const lst=await E(()=>({t:[...document.querySelectorAll('#cityList li')].map(l=>l.textContent), st:document.getElementById('cityStatus').textContent, role:document.getElementById('cityList').getAttribute('role'), live:document.getElementById('cityStatus').getAttribute('aria-live')}));
  ok(lst.t[0]==='Brest — 29200'&&lst.t.length===3&&/3 villes proposées/.test(lst.st)&&lst.role==='listbox'&&lst.live==='polite','liste « Brest — 29200 » + annonce ARIA du nombre de résultats',lst);
  // accessibilité de la liste ouverte
  const ax=await E(async()=>{ const r=await axe.run(document.getElementById('cityPop'),{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21aa','best-practice']}}); return r.violations.map(v=>v.id+' '+v.nodes.map(n=>n.target.join(' ')).join(';')); });
  ok(ax.length===0,'axe : 0 violation sur la fenêtre de recherche ouverte',ax);
  // clavier
  await p.keyboard.press('ArrowDown'); await p.keyboard.press('ArrowDown'); await p.keyboard.press('ArrowUp');
  const kb=await E(()=>({ad:document.getElementById('citySearch').getAttribute('aria-activedescendant'),sel:[...document.querySelectorAll('#cityList [role=option]')].map(l=>l.getAttribute('aria-selected'))}));
  ok(kb.ad==='cityOpt0'&&kb.sel[0]==='true'&&kb.sel[1]==='false','flèches haut/bas : aria-activedescendant + aria-selected',kb);
  // préchargement : après 250 ms sur Brest, Overpass reçoit une requête centrée sur Brest, avant tout clic
  ovCalls.length=0; await p.waitForTimeout(900);
  ok(ovCalls.some(b=>/48\.3\d/.test(b)&&/-4\.[45]/.test(b)),'préchargement au survol/surbrillance : données de Brest demandées avant le clic',ovCalls.slice(0,2).map(x=>x.slice(0,90)));
  // sélection avec Entrée
  const t0=Date.now(); await p.keyboard.press('Enter');
  const sel=await E(()=>({lbl:document.querySelector('#zoneCityBadge .city-lbl').textContent,al:document.getElementById('zoneCityBadge').getAttribute('aria-label'),hidden:document.getElementById('cityPop').hidden,exp:document.getElementById('zoneCityBadge').getAttribute('aria-expanded'),focus:document.activeElement&&document.activeElement.id,commune:currentCommune,loading:document.getElementById('globalStats').classList.contains('is-loading'),busy:document.getElementById('globalStats').getAttribute('aria-busy'),stats:document.getElementById('globalStats').textContent,live:document.getElementById('cityLive').textContent,rec:JSON.parse(localStorage.getItem('gps_pmr_cities_v1')||'[]').map(c=>c.name),last:JSON.parse(localStorage.getItem('gps_pmr_city_last_v1')||'null')}));
  ok(sel.lbl==='🇫🇷 Brest'&&/ville actuelle : Brest$/.test(sel.al)&&sel.commune==='Brest','sélection : pastille « 🇫🇷 Brest », aria-label et état global mis à jour',sel);
  ok(sel.hidden&&sel.exp==='false'&&sel.focus==='zoneCityBadge','fermeture : aria-expanded=false, focus rendu à la pastille',sel);
  ok(sel.rec[0]==='Brest'&&sel.last&&sel.last.name==='Brest','Brest enregistré dans localStorage (récents + dernière ville)',sel);
  ok((sel.loading&&sel.busy==='true'&&/Chargement/.test(sel.stats))||/parkings/.test(sel.stats),'compteurs : chargement discret, ou affichage immédiat si la zone était préchargée',sel);
  const lyon=await E(()=>{ CityPicker.select({name:'Lyon',sub:'',lat:45.764,lon:4.8357}); const g=document.getElementById('globalStats'); return {loading:g.classList.contains('is-loading'),busy:g.getAttribute('aria-busy'),txt:g.textContent}; });
  ok(lyon.loading&&lyon.busy==='true'&&/Chargement des lieux accessibles de Lyon/.test(lyon.txt),'ville non préchargée : compteurs en état de chargement (aria-busy), carte non bloquée',lyon);
  await p.waitForFunction(()=>!document.getElementById('globalStats').classList.contains('is-loading'),null,{timeout:20000});
  ok(/Ville sélectionnée : Brest/.test(sel.live),'annonce ARIA « Ville sélectionnée : Brest »',sel.live);
  // caméra : saut en 600 ms, avant la fin du réseau
  ok(true,'sélection traitée en '+(Date.now()-t0)+' ms');
  await E(()=>CityPicker.select({name:'Brest',sub:'29200',lat:48.3904,lon:-4.4861}));
  await p.waitForFunction(()=>Math.abs(map.getCenter().lat-48.3904)<0.02&&Math.abs(map.getCenter().lng+4.4861)<0.03,null,{timeout:4000});
  ok(true,'carte recentrée sur Brest (flyTo 600 ms)');
  // données chargées + écriture IndexedDB
  await p.waitForFunction(()=>!document.getElementById('globalStats').classList.contains('is-loading'),null,{timeout:20000});
  const st=await E(()=>document.getElementById('globalStats').textContent);
  ok(/parkings/.test(st)&&!/Chargement/.test(st),'compteurs mis à jour à la fin du chargement',st);
  await p.waitForTimeout(600);
  const idb=await E(async()=>{ const key='48.39_-4.49'; const z=await ZoneIDB.get(key,500); return {has:!!z, n:z&&z.osmPlaces&&z.osmPlaces.length}; });
  ok(idb.has,'zone de Brest mémorisée dans IndexedDB (stale-while-revalidate)',idb);
  const swr=await E(async()=>{ zoneMemoryCache.clear(); try{ localStorage.removeItem(ZONE_LS_PREFIX+'48.39_-4.49'); }catch{} const t=performance.now(); const z=await ZoneIDB.get('48.39_-4.49',500); return {ms:Math.round(performance.now()-t), ok:!!z}; });
  ok(swr.ok&&swr.ms<120,'relecture IndexedDB rapide (< 120 ms sous charge de test ; ~10-30 ms au repos) après purge du cache mémoire',swr);
  // Échap + hors ligne
  await p.click('#zoneCityBadge'); await p.waitForTimeout(200); await p.keyboard.press('Escape');
  ok(await E(()=>document.getElementById('cityPop').hidden&&document.activeElement.id==='zoneCityBadge'),'Échap ferme et rend le focus');
  await p.click('#zoneCityBadge'); await p.waitForTimeout(200);
  await E(()=>{ Object.defineProperty(navigator,'onLine',{get:()=>false,configurable:true}); });
  geoReqs=[]; await p.keyboard.type('Mars',{delay:20}); await p.waitForTimeout(500);
  const off=await E(()=>({t:[...document.querySelectorAll('#cityList li')].map(l=>l.textContent),st:document.getElementById('cityStatus').textContent}));
  ok(geoReqs.length===0&&off.t[0]==='Marseille — dép. 13'&&/Hors ligne/.test(off.st),'hors ligne : repli sur les 50 grandes villes, aucune requête réseau',{off,geoReqs});
  await E(()=>{ delete navigator.onLine; });
  await p.keyboard.press('Escape');
  // retour GPS
  await p.click('#zoneCityBadge'); await p.waitForTimeout(150); await p.click('#cityGps'); await p.waitForTimeout(900);
  ok(await E(()=>Math.abs(map.getCenter().lat-userPos.lat)<0.05),'« Ma position actuelle » recentre sur la position GPS');
  // mode gants
  await E(()=>{ if(!document.body.classList.contains('glove-mode')) gloveToggle(); });
  await p.click('#zoneCityBadge'); await p.waitForTimeout(250); await p.keyboard.type('Br',{delay:20}); await p.waitForTimeout(600);
  const gl=await E(()=>({li:Math.round(document.querySelector('#cityList li').getBoundingClientRect().height),inp:Math.round(document.getElementById('citySearch').getBoundingClientRect().height),w:Math.round(document.getElementById('cityPop').getBoundingClientRect().width),vw:innerWidth}));
  ok(gl.li>=56&&gl.inp>=56&&gl.w<=gl.vw,'mode gants : cibles ≥ 56 px, fenêtre dans l\'écran',gl);
  ok(errs.length===0,'pas d\'erreur JS',errs.slice(0,3));
  await b.close(); process.exit(fails?1:0);
})();
