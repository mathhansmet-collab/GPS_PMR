const { chromium } = require('playwright'); const http=require('http'), fs=require('fs'), path=require('path');
const ROOT='/tmp/deploy61', PORT=8797;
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


let adresseMode='ok', adresseCalls=[], vcalls2=[];
(async()=>{
  const b=await chromium.launch({args:['--use-gl=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist']});
  const ctx=await b.newContext({viewport:{width:360,height:800},deviceScaleFactor:2,isMobile:true,hasTouch:true,geolocation:{latitude:47.4739,longitude:-0.5520},permissions:['geolocation']}); await mockCtx(ctx);
  await ctx.addInitScript(()=>{ try{ Object.defineProperty(navigator,'webdriver',{get:()=>false}); localStorage.setItem('gps_pmr_tuto_v1','1'); localStorage.setItem('gps_pmr_consent_v1','1'); }catch{} });
  await ctx.route('**/api-adresse.data.gouv.fr/**',async r=>{ adresseCalls.push(r.request().url()); const H={'access-control-allow-origin':'*'};
    if(adresseMode==='fail') return r.abort('failed');
    const u=new URL(r.request().url()); const t=u.searchParams.get('type');
    const props=t==='housenumber'?{label:'140 Rue Larevellière 49100 Angers',name:'140 Rue Larevellière',distance:9}:{name:'Rue Tarin',label:'Rue Tarin 49100 Angers',distance:12};
    return r.fulfill({status:200,headers:H,contentType:'application/json',body:JSON.stringify({features:[{properties:props}]})}); });
  await ctx.route(/valhalla/,async r=>{ const H={'access-control-allow-origin':'*'}; let j; try{ j=JSON.parse(new URL(r.request().url()).searchParams.get('json')); }catch{ return r.fallback(); } const L=j.locations; if(!L||!L[1]) return r.fallback();
    const f=L[0],q=L[1]; vcalls2.push(q); const km=Math.max(0.5,Math.hypot((q.lat-f.lat)*110.54,(q.lon-f.lon)*111.32*Math.cos(f.lat*Math.PI/180))); const shape=enc([[f.lon,f.lat],[(f.lon+q.lon)/2,(f.lat+q.lat)/2],[q.lon,q.lat]]);
    return r.fulfill({status:200,headers:H,contentType:'application/json',body:JSON.stringify({trip:{summary:{time:Math.round(km*1000/1.1),length:km},legs:[{shape,maneuvers:[{instruction:'Roulez tout droit',length:km,type:1,begin_shape_index:0,end_shape_index:1,street_names:['Rue Larevellière']},{instruction:'Vous êtes arrivé.',length:0,type:4,begin_shape_index:2,end_shape_index:2}]}]}}) }); });
  await ctx.route('**/geo.api.gouv.fr/**',r=>r.fulfill({status:200,contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:'[]'}));
  const p=await ctx.newPage(); const errs=[]; p.on('pageerror',e=>errs.push(e.message)); const bad404=[]; p.on('response',r=>{ if(r.status()===404&&/localhost/.test(r.url())) bad404.push(r.url()); });
  await p.goto('http://localhost:'+PORT+'/'); await p.waitForFunction(()=>window.map&&map.getStyle(),null,{timeout:20000}); await p.waitForTimeout(2000);
  const E=(f,a)=>p.evaluate(f,a);
  await p.addScriptTag({path:require.resolve('axe-core/axe.min.js')});
  const mods=await E(()=>({sv:typeof StreetVoice,he:typeof HabitEngine}));
  ok(mods.sv==='object'&&mods.he==='object','modules street-voice + habit-engine chargés',mods);
  ok(bad404.length===0,'aucun 404 (modules en cache SW)',bad404);
  const sw=await E(async()=>{ const ks=await caches.keys(); const k=ks.find(x=>/gps-pmr-app-v/.test(x)); const c=await caches.open(k); const reqs=await c.keys(); return {k,sv:reqs.some(r=>/street-voice\.js/.test(r.url)),he:reqs.some(r=>/habit-engine\.js/.test(r.url))}; }).catch(()=>null);
  ok(!sw||(sw.k==='gps-pmr-app-v21'&&sw.sv&&sw.he),'cache SW v16 contient les 2 modules',sw);

  // ===== F1 : annonces de guidage =====
  const lat0=47.47, lon0=-0.56, k=111320, cl=Math.cos(lat0*Math.PI/180), dLon=m=>m/(k*cl);
  const setup=async(variant)=>{ await E(v=>{
      const lat0=47.47, lon0=-0.56, k=111320, cl=Math.cos(lat0*Math.PI/180), dLon=m=>m/(k*cl);
      const coords=[]; for(let m=0;m<=1000;m+=10) coords.push([lon0+dLon(m),lat0]);
      const idx=m=>m/10;
      const base=[{instruction:'Roulez tout droit',distance:300,type:1,street:'Rue Larevellière',beginIdx:0,endIdx:idx(300)},
        {instruction:'Tournez à droite sur Rue Tarin.',distance:400,type:10,street:v.s1,beginIdx:idx(300),endIdx:idx(700),verbalPost:'Continuez 400 mètres.'},
        {instruction:'Tournez à gauche sur Bd Foch.',distance:300,type:15,street:v.s2,beginIdx:idx(700),endIdx:idx(1000)},
        {instruction:'Vous êtes arrivé.',distance:0,type:4,beginIdx:100,endIdx:100}];
      if(v.noSuffix){ base[1].instruction='Tournez à droite.'; base[2].instruction='Tournez à gauche.'; }
      if(v.ring){ base[1]={instruction:'Entrez dans le rond-point et prenez la 2e sortie sur Avenue Pasteur.',distance:400,type:26,street:'Avenue Pasteur',exit:2,beginIdx:idx(300),endIdx:idx(700)}; }
      window.__say=[]; window.speakFR=(t,q)=>{ window.__say.push(t); tts.lastAt=Date.now(); };
      currentRoute={geojson:{type:'Feature',geometry:{type:'LineString',coordinates:coords}},coords,steps:base,destLat:lat0,destLon:lon0+dLon(1000),destName:'Test',options:{},timeSec:900,alerts:v.alerts||[],mode:'wheelchair'};
      nav=buildNavState(currentRoute); nav.startedAt=Date.now()-60000; isNavigating=true; profile='electric'; activeTransportTab='wheelchair';
    },variant); };
  const walk=async(from,to,step=5)=>{ await E(([a,b,s])=>{ const lat0=47.47, lon0=-0.56, k=111320, cl=Math.cos(lat0*Math.PI/180); for(let m=a;m<=b;m+=s){ processGuidance(lat0,lon0+m/(k*cl),5); } },[from,to,step]); };
  const said=()=>E(()=>window.__say.slice());

  await setup({s1:'Rue Tarin',s2:'Bd Foch',alerts:[{id:'bt1',along:300,voice:'Attention, bateau de trottoir',short:'Bateau',severity:2}]});
  await walk(0,250); let say=await said();
  ok(say.some(t=>t==='Dans 200 mètres, tournez à droite sur la rue Tarin'),'approche à 200 m : « Dans 200 mètres, tournez à droite sur la rue Tarin »',say);
  ok(!say.some(t=>/bateau/i.test(t)),'alerte PMR légère non dite avant la manœuvre',say);
  await walk(255,285);  say=await said();
  ok(say.some(t=>t==='Tournez à droite sur la rue Tarin. Attention, bateau de trottoir.'),'imminent à ~35 m + alerte PMR : « Tournez à droite sur la rue Tarin. Attention, bateau de trottoir. »',say);
  await walk(290,330); say=await said();
  ok(say.some(t=>t==='Continuez sur la rue Tarin pendant 400 mètres.'),'confirmation : « Continuez sur la rue Tarin pendant 400 mètres. »',say.slice(-3));
  await walk(335,520); say=await said();
  ok(say.some(t=>t==='Dans 200 mètres, tournez à gauche sur le boulevard Foch'),'« Bd Foch » dit « le boulevard Foch »',say.slice(-3));
  ok(!say.some(t=>/undefined|null|inconnu|\bBd\b/.test(t)),'jamais « undefined / inconnu / Bd »',say);
  const cnt1=say.filter(t=>/^(Dans 200 mètres, tournez à droite sur la rue Tarin|Tournez à droite sur la rue Tarin|Continuez sur la rue Tarin pendant)/.test(t)).length; ok(cnt1===3,'3 annonces pour la 1re manœuvre (approche, imminent, confirmation)',cnt1);

  // Mode fauteuil lent : approche à 100 m (profil manuel + allure < 0,9 m/s)
  await setup({s1:'Rue Tarin',s2:'Bd Foch'}); await E(()=>{ profile='manual'; nav.startedAt=Date.now()-60000; nav.progress=40; nav.stepIdx=0; });
  await walk(40,250); say=await said();
  ok(say.some(t=>/^Dans 100 mètres, tournez à droite sur la rue Tarin$/.test(t))&&!say.some(t=>/^Dans 200 mètres/.test(t)),'fauteuil lent : approche à 100 m',say);

  // Rue inconnue hors ligne : repli propre
  adresseMode='fail'; await E(()=>StreetVoice.cacheClear());
  await setup({s1:'',s2:'',noSuffix:true}); await walk(0,300); say=await said();
  ok(say.includes('Dans 200 mètres, tournez à droite')&&say.includes('Tournez à droite.'),'rue inconnue hors ligne : « Dans 200 mètres, tournez à droite »',say);
  ok(!say.some(t=>/undefined|null|inconnu|sans nom/i.test(t)),'jamais « undefined » / « rue inconnue »',say);
  // Reverse-geocoding (API Adresse) : nom retrouvé → « vers la rue Tarin », mis en cache
  adresseMode='ok'; adresseCalls.length=0; await E(()=>StreetVoice.cacheClear());
  await setup({s1:'',s2:'',noSuffix:true}); await walk(0,40); await p.waitForTimeout(700); await walk(45,300); say=await said();
  ok(say.some(t=>t==='Dans 200 mètres, tournez à droite vers la rue Tarin'),'nom manquant → API Adresse → « vers la rue Tarin »',say);
  ok(adresseCalls.length>=1&&/type=street/.test(adresseCalls[0])&&/lat=47\.47/.test(adresseCalls[0]),'requête api-adresse reverse (type=street)',adresseCalls.slice(0,2));
  const cacheTxt=await E(()=>localStorage.getItem('gps_pmr_streetcache_v1')); ok(/Rue Tarin/.test(cacheTxt||''),'résultat gardé en cache local');
  // option coupée : plus aucune requête
  await E(()=>{ localStorage.setItem('gps_pmr_sv_geo','0'); StreetVoice.cacheClear(); }); adresseCalls.length=0;
  await setup({s1:'',s2:'',noSuffix:true}); await walk(0,300); await p.waitForTimeout(300);
  ok(adresseCalls.length===0,'option « noms de rues manquants » coupée : aucun appel réseau',adresseCalls); await E(()=>localStorage.removeItem('gps_pmr_sv_geo'));
  // Rond-point
  await setup({ring:true,s1:'',s2:''}); await walk(0,300); say=await said();
  ok(say.includes('Dans 200 mètres, au rond-point, prenez la deuxième sortie sur l\'avenue Pasteur')&&say.includes('Au rond-point, prenez la deuxième sortie sur l\'avenue Pasteur.'),'rond-point : « Au rond-point, prenez la deuxième sortie sur l\'avenue Pasteur »',say);
  await E(()=>{ isNavigating=false; nav=null; });

  // ===== F2 : trajets habituels =====
  await E(()=>{ HabitEngine.reset(); });
  await E(()=>{
    const HOME={lat:47.4739,lon:-0.5520,name:'140 rue Larevellière',addr:'140 Rue Larevellière 49100 Angers'};
    const B={lat:47.4701,lon:-0.5561,name:'Boucherie Lebouc',addr:'12 Rue Tarin 49100 Angers'}, P={lat:47.4721,lon:-0.5499,name:'Pathé Angers',addr:'Place Mendès France 49100 Angers'};
    ['2026-10-31T09:30:00','2026-11-07T10:05:00','2026-11-14T09:50:00'].forEach(d=>HabitEngine.record({from:HOME,to:B,mode:'wheelchair',variant:'balanced',ts:new Date(d).getTime()}));
    ['2026-10-30T20:10:00','2026-11-06T19:45:00','2026-11-13T20:30:00'].forEach(d=>HabitEngine.record({from:HOME,to:P,mode:'wheelchair',variant:'balanced',ts:new Date(d).getTime()}));
    userPos={lat:47.4739,lon:-0.5520}; HabitEngine.show(true);
  });
  const ban=await E(()=>{ const b=document.getElementById('habitBanner'); const r=b.getBoundingClientRect(); const bs=[...b.querySelectorAll('.habit-go')].map(x=>{const q=x.getBoundingClientRect(); return {t:x.querySelector('.habit-t').textContent,h:Math.round(q.height),w:Math.round(q.width)}}); return {hidden:b.hidden,title:b.querySelector('h3')&&b.querySelector('h3').textContent,bs,right:Math.round(r.right),vw:innerWidth,sw:document.documentElement.scrollWidth,region:b.getAttribute('role')}; });
  ok(!ban.hidden&&/Trajets habituels depuis ici/.test(ban.title)&&ban.bs.length===2,'bandeau « Trajets habituels depuis ici » : 2 destinations',ban);
  ok(ban.bs.every(x=>x.h>=52),'gros boutons ≥ 52 px',ban.bs);
  ok(ban.right<=ban.vw&&ban.sw<=ban.vw+1,'aucun débordement horizontal (360 px)',{right:ban.right,sw:ban.sw});
  ok(ban.bs.map(x=>x.t).includes('Boucherie Lebouc (Rue Tarin)')&&ban.bs.map(x=>x.t).includes('Pathé Angers (Place Mendès France)'),'titres lisibles (nom + rue)',ban.bs);
  await E(()=>{ document.body.classList.add('glove-mode'); }); const gl=await E(()=>[...document.querySelectorAll('.habit-go')].map(x=>Math.round(x.getBoundingClientRect().height))); ok(gl.every(h=>h>=64),'mode gants : boutons ≥ 64 px',gl); await E(()=>document.body.classList.remove('glove-mode'));
  const axe=await E(async()=>{ const r=await axe.run('#habitBanner',{runOnly:['wcag2a','wcag2aa']}); return r.violations.map(v=>v.id); }); ok(axe.length===0,'axe : bandeau sans violation WCAG A/AA',axe);
  // ordre selon le moment (samedi matin / vendredi soir)
  const ordA=await E(()=>HabitEngine.suggest({pos:{lat:47.4739,lon:-0.5520},now:new Date('2026-11-28T09:40:00')}).map(x=>x.trip.to.name));
  const ordB=await E(()=>HabitEngine.suggest({pos:{lat:47.4739,lon:-0.5520},now:new Date('2026-11-27T20:00:00')}).map(x=>x.trip.to.name));
  ok(ordA[0]==='Boucherie Lebouc'&&ordB[0]==='Pathé Angers','tri : samedi matin → boucherie, vendredi soir → cinéma',[ordA,ordB]);
  // masquer / rouvrir en cliquant dans la recherche
  await p.click('.habit-x'); ok(await E(()=>document.getElementById('habitBanner').hidden),'✕ masque le bandeau');
  await p.click('#destInput'); ok(!(await E(()=>document.getElementById('habitBanner').hidden)),'clic dans la barre de recherche → bandeau');
  await p.fill('#destInput','ang'); ok(await E(()=>document.getElementById('habitBanner').hidden),'saisie en cours → bandeau masqué'); await p.fill('#destInput','');
  // 1 clic « Y aller »
  await E(()=>HabitEngine.show(true));
  const before=await E(()=>HabitEngine.list().find(t=>t.to.name==='Pathé Angers').n);
  vcalls2.length=0;
  await p.click('.habit-go:has-text("Pathé")');
  await p.waitForFunction(()=>window.isNavigating===true||(typeof isNavigating!=='undefined'&&isNavigating),null,{timeout:15000}).catch(()=>{});
  const go=await E(()=>({nav:isNavigating,dest:currentRoute&&currentRoute.destName,n:HabitEngine.list().find(t=>t.to.name==='Pathé Angers').n,mode:HabitEngine.list().find(t=>t.to.name==='Pathé Angers').modes,hidden:document.getElementById('habitBanner').hidden}));
  ok(go.nav&&go.dest==='Pathé Angers'&&Math.abs(vcalls2[0].lat-47.4721)<1e-6,'« Y aller » en 1 clic : route calculée + guidage démarré',{go,v:vcalls2[0]});
  ok(go.n===before+1&&go.hidden,'trajet enregistré (compteur +1), bandeau masqué',{before,go});
  await E(()=>{ stopGuidance(); });
  // voix
  vcalls2.length=0; await E(()=>{ userPos={lat:47.4739,lon:-0.5520}; });
  const vr=await E(async()=>({h:await HabitEngine.voice('aller à la boucherie')})); await p.waitForTimeout(800);
  ok(vr.h===true&&vcalls2.length>=1&&Math.abs(vcalls2[0].lat-47.4701)<1e-6,'voix « aller à la boucherie » → route vers Boucherie Lebouc',{vr,v:vcalls2[0]});
  await E(()=>{ stopGuidance(); });
  const vr2=await E(async()=>({h:await HabitEngine.voice('trajet habituel')})); ok(vr2.h===true&&!(await E(()=>document.getElementById('habitBanner').hidden)),'voix « trajet habituel » → bandeau affiché');
  const vr3=await E(async()=>({h:await HabitEngine.voice('aller à la pharmacie')})); ok(vr3.h===false,'voix inconnue → recherche normale (non interceptée)');
  // gestion : liste, suppression, réinitialisation
  await E(()=>{ gid('aboutDlg').showModal(); }); await p.click('#aboutDlg button:has-text("Trajets appris")');
  const mg=await E(()=>({open:gid('habitDlg').open,rows:document.querySelectorAll('#habitMgrList .habit-row').length,txt:document.getElementById('habitMgrList').textContent}));
  ok(mg.open&&mg.rows===2&&/Boucherie Lebouc/.test(mg.txt)&&/fois/.test(mg.txt),'À propos → « Trajets appris » : liste des trajets',mg);
  const axe2=await E(async()=>{ const r=await axe.run('#habitDlg',{runOnly:['wcag2a','wcag2aa']}); return r.violations.map(v=>v.id); }); ok(axe2.length===0,'axe : écran de gestion sans violation',axe2);
  await p.click('#habitMgrList button[data-habit="del"] >> nth=0'); ok((await E(()=>HabitEngine.list().length))===1,'suppression d\'un trajet appris');
  p.once('dialog',d=>d.accept()); await p.click('#habitDlg button[data-habit="reset"]');
  ok((await E(()=>HabitEngine.list().length))===0&&(await E(()=>localStorage.getItem('gps_pmr_habits_v1')))===null,'réinitialisation : plus rien en mémoire locale');
  await p.uncheck('#habitOn'); await E(()=>{ HabitEngine.record({from:{lat:47.47,lon:-0.56},to:{lat:47.48,lon:-0.55},mode:'wheelchair'}); }); ok((await E(()=>HabitEngine.list().length))===0,'apprentissage désactivé : rien n\'est enregistré'); await p.check('#habitOn');
  // enregistrement automatique au démarrage du guidage (vrai itinéraire, non simulé)
  await E(()=>{ userPos={lat:47.4739,lon:-0.5520}; selectedOrigin={name:'📍 Ma position actuelle',lat:null,lon:null,isGPS:true}; });
  await E(()=>routeTo(47.4701,-0.5561,'Boucherie Lebouc')); await E(()=>startGuidance(false)); await p.waitForTimeout(900);
  const rec=await E(()=>HabitEngine.list().map(t=>({to:t.to.name,n:t.n,from:t.from.addr,toAddr:t.to.addr,modes:t.modes})));
  ok(rec.length===1&&rec[0].n===1&&rec[0].modes.wheelchair===1,'« Y aller » classique : trajet enregistré (zone de départ + destination + mode)',rec);
  ok(/Larevellière/.test(rec[0].from||''),'adresse de départ lisible (API Adresse, en cache)',rec);
  ok(errs.length===0,'aucune erreur JS',errs);
  console.log(fails?('❌ '+fails+' échec(s)'):'✅ f61 OK'); await b.close(); process.exit(fails?1:0);
})().catch(e=>{ console.log('CRASH',e); process.exit(2); });
