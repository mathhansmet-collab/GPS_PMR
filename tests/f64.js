const { chromium } = require('playwright'); const http=require('http'), fs=require('fs'), path=require('path');
const ROOT='/tmp/deploy64', PORT=8798;
const ML=path.resolve('node_modules/maplibre-gl/dist/maplibre-gl.js'), MLCSS=path.resolve('node_modules/maplibre-gl/dist/maplibre-gl.css'), THREEJS='/tmp/three149/package/build/three.min.js';
fs.rmSync(ROOT,{recursive:true,force:true}); fs.mkdirSync(ROOT+'/icons',{recursive:true});
const S=path.resolve('..');
fs.copyFileSync(S+'/gps-pmr.html',ROOT+'/index.html'); fs.copyFileSync(S+'/pwa/sw.js',ROOT+'/sw.js'); fs.copyFileSync(S+'/accueil.html',ROOT+'/accueil.html'); fs.copyFileSync(S+'/pwa/manifest.json',ROOT+'/manifest.json');
for(const f of fs.readdirSync(S+'/icons')) fs.copyFileSync(S+'/icons/'+f,ROOT+'/icons/'+f);
for(const m of ['data-worker.js','transit-engine.js','multimodal-router.js','map-engine.js','street-voice.js','habit-engine.js','nav-plus.js','route-clean.js']) fs.copyFileSync(S+'/'+m,ROOT+'/'+m);
fs.cpSync(S+'/vendor',ROOT+'/vendor',{recursive:true});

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

  // ===== F1 : repères OSM =====
  ovMode='signals'; await E(()=>{ localStorage.removeItem('gps_pmr_landmarks_v1'); NavPlus.reset(); });
  await setup(); await E(()=>npPrefetch()); await p.waitForTimeout(600);
  ok(ovBodies.some(b=>/traffic_signals/.test(b)&&/around:30/.test(b)),'requête Overpass des repères aux carrefours',ovBodies.slice(0,1));
  await walk(0,250); let say=await said();
  ok(say.some(t=>t==='Dans 200 mètres, tournez à droite au feu tricolore sur la rue Tarin'),'« Dans 200 mètres, tournez à droite au feu tricolore sur la rue Tarin »',say);
  await walk(255,285); say=await said();
  ok(say.some(t=>t==='Tournez à droite au feu tricolore sur la rue Tarin.'),'imminent : « Tournez à droite au feu tricolore sur la rue Tarin. »',say);
  ok(!!(await E(()=>localStorage.getItem('gps_pmr_landmarks_v1'))),'repères gardés en cache local');
  // cache : plus de réseau pour les mêmes carrefours
  ovBodies.length=0; await setup(); await E(()=>npPrefetch()); await p.waitForTimeout(400);
  ok(ovBodies.filter(b=>/traffic_signals/.test(b)).length===0,'2e trajet : repères lus dans le cache (aucune requête)',ovBodies);
  ovMode='crossing'; await E(()=>{ localStorage.removeItem('gps_pmr_landmarks_v1'); NavPlus.reset(); });
  await setup(); await E(()=>npPrefetch()); await p.waitForTimeout(600); await walk(0,285); say=await said();
  ok(say.some(t=>t==='Tournez à droite juste après le passage piéton sur la rue Tarin.'),'« Tournez à droite juste après le passage piéton… »',say);
  ovMode='none'; await E(()=>{ localStorage.removeItem('gps_pmr_landmarks_v1'); NavPlus.reset(); }); await setup(); await E(()=>npPrefetch()); await p.waitForTimeout(500); await walk(0,285); say=await said();
  ok(say.includes('Tournez à droite sur la rue Tarin.')&&!say.some(t=>/feu|passage/.test(t)),'sans repère : phrase inchangée',say);

  // ===== F1 : côté d'arrivée =====
  const arr=async(dLat,name)=>{ await setup({dLat,name}); await walk(0,880,10); await E(()=>{ window.__say.length=0; }); await walk(885,990,5); return said(); };
  say=await arr(lat0+0.00008,'Boucherie Lebouc'); ok(say.some(t=>t==='Vous arrivez à destination. Boucherie Lebouc se trouve sur votre gauche.'),'lieu au nord, marche vers l\'est : « … sur votre gauche »',say);
  say=await arr(lat0-0.00008,'Boucherie Lebouc'); ok(say.some(t=>t==='Vous arrivez à destination. Boucherie Lebouc se trouve sur votre droite.'),'lieu au sud : « … sur votre droite »',say);
  await E(()=>NavPlus.Notes.set(47.47-0.00008,-0.56+1000/(111320*Math.cos(47.47*Math.PI/180)),'Lebouc','Petite marche de 3 cm à l\'entrée'));
  await setup({dLat:lat0-0.00008,name:'Boucherie Lebouc'}); await E(()=>{ currentRoute.destLon=-0.56+1000/(111320*Math.cos(47.47*Math.PI/180)); }); await walk(0,880,10); await E(()=>{ window.__say.length=0; }); await walk(885,960,5); say=await said();
  ok(say.some(t=>/sur votre droite\. Votre note : Petite marche de 3 cm à l'entrée\.$/.test(t)),'la note locale est lue à l\'arrivée',say);
  await E(()=>{ isNavigating=false; nav=null; });

  // ===== F2 : jauge de dénivelé =====
  const gauge=async(mode)=>{ elevMode=mode; await E(()=>{ const coords=[]; for(let m=0;m<=600;m+=10) coords.push([-0.56+m/(111320*Math.cos(47.47*Math.PI/180)),47.47]); currentRoute={coords,steps:[],destLat:47.47,destLon:-0.55,destName:'T',options:{}}; document.getElementById('routeBox').style.display='block'; activeTransportTab='wheelchair'; updateRouteElevationAndIrigoFlex(coords,600,false,47.47,-0.55); }); await p.waitForTimeout(1200); return E(()=>({h:document.getElementById('slopeGauge').innerHTML,t:document.getElementById('slopeGauge').textContent})); };
  let g=await gauge('red'); ok(/sg-red/.test(g.h)&&/Pente forte/.test(g.t)&&/Assistance recommandée/.test(g.t)&&/%/.test(g.t),'pente forte : jauge rouge + « assistance recommandée »',g.t);
  g=await gauge('flat'); ok(/sg-green/.test(g.h)&&/Plat/.test(g.t),'plat : jauge verte',g.t);
  ovMode='none'; g=await gauge('none'); ok(/sg-red/.test(g.h)&&/Altimétrie indisponible/.test(g.t)&&/8 %/.test(g.t)&&/Rampe du Quai/.test(g.t),'altimétrie absente : avertissement sur le tronçon « incline » OSM (8 %)',g.t);
  const axeG=await E(async()=>{ const r=await axe.run('#slopeGauge',{runOnly:['wcag2a','wcag2aa']}); return r.violations.map(v=>v.id+':'+v.nodes.map(n=>n.html.slice(0,60)).join('|')); }); ok(axeG.length===0,'axe : jauge sans violation',axeG);
  await E(()=>{ activeTransportTab='car'; updateRouteElevationAndIrigoFlex(currentRoute.coords,600,false,47.47,-0.55); }); ok((await E(()=>document.getElementById('slopeGauge').innerHTML))==='','voiture : pas de jauge');
  await E(()=>{ activeTransportTab='wheelchair'; });

  // ===== F4 : fiche d'accessibilité =====
  const card=async(mode,name)=>{ ovMode=mode; await E(()=>{ localStorage.removeItem('gps_pmr_a11y_v1'); }); await E(([n])=>npDestCard(47.47,-0.56,n),[name]); await p.waitForTimeout(800); return E(()=>({h:document.getElementById('destA11y').innerHTML,t:document.getElementById('destA11y').textContent})); };
  let c=await card('limited','Boucherie Lebouc'); ok(/a11yc-limited/.test(c.h)&&/Accessibilité limitée/.test(c.t)&&/seuil de 3 cm/.test(c.t)&&/Toilettes non accessibles/.test(c.t),'badge orange « Accessibilité limitée » + description OSM',c.t);
  c=await card('yes','Mairie'); ok(/a11yc-yes/.test(c.h)&&/Entrée accessible en fauteuil/.test(c.t)&&/Rampe d'accès/.test(c.t),'badge vert « Entrée accessible en fauteuil »',c.t);
  c=await card('none','Quelque part'); ok(/a11yc-unknown/.test(c.h)&&/Accessibilité non renseignée/.test(c.t),'badge gris « Accessibilité non renseignée »',c.t);
  await E(()=>{ document.getElementById('npNote').value='Petite marche de 3 cm à l\'entrée'; }); await p.click('#npNoteSave');
  ok(/enregistrée/.test(await E(()=>document.getElementById('npNoteMsg').textContent))&&/3 cm/.test(await E(()=>localStorage.getItem('gps_pmr_place_notes_v1'))||''),'note enregistrée en local (localStorage)');
  c=await card('none','Quelque part'); ok((await E(()=>document.getElementById('npNote').value))==='Petite marche de 3 cm à l\'entrée','note relue à la prochaine sélection du lieu');
  const axeC=await E(async()=>{ const r=await axe.run('#destA11y',{runOnly:['wcag2a','wcag2aa']}); return r.violations.map(v=>v.id+':'+v.nodes.map(n=>n.html.slice(0,80)+' '+(n.any[0]&&n.any[0].message||'').slice(0,120)).join('|')); }); ok(axeC.length===0,'axe : fiche sans violation',axeC);
  const lim=await E(()=>{ const q=document.getElementById('destA11y').getBoundingClientRect(); return {r:q.right,vw:innerWidth,sw:document.documentElement.scrollWidth}; }); ok(lim.sw<=lim.vw+1,'pas de débordement horizontal',lim);

  // ===== F3 : obstacle en 1 clic =====
  await E(()=>{ localStorage.removeItem('angers_local_obstacles_v1'); communityObstacles=[]; syncBlockedPoints(); });
  await setup(); await E(()=>{ document.body.classList.add('nav-mode'); nav.progress=120; nav.stepIdx=0; userPos={lat:47.47,lon:-0.56+120/(111320*Math.cos(47.47*Math.PI/180))}; });
  const bb=await E(()=>{ const q=document.getElementById('fabReport').getBoundingClientRect(); return {w:Math.round(q.width),h:Math.round(q.height),vis:getComputedStyle(document.getElementById('fabReport')).display!=='none',txt:document.getElementById('fabReport').textContent,right:q.right,vw:innerWidth}; });
  ok(bb.vis&&bb.h>=56&&bb.w>=100&&/Signaler/.test(bb.txt)&&bb.right<=bb.vw,'bouton flottant « Signaler » visible en navigation (≥ 56 px)',bb);
  await p.click('#fabReport'); await p.click('#fabDlg .fab-act >> nth=0'); await p.waitForTimeout(200); await p.waitForTimeout(200);
  const dlg=await E(()=>({open:document.getElementById('obsDlg').open,btn:[...document.querySelectorAll('#obsOpts button')].map(x=>({t:x.textContent.trim(),h:Math.round(x.getBoundingClientRect().height)})),ttl:[...document.querySelectorAll('input[name=obsTtl]')].map(x=>x.parentElement.textContent.trim()+(x.checked?'*':''))}));
  ok(dlg.open&&dlg.btn.length===3&&dlg.btn.every(x=>x.h>=64)&&/Trottoir bloqué \/ Travaux/.test(dlg.btn[0].t)&&/Bateau de trottoir obstrué \/ Marche/.test(dlg.btn[1].t)&&/Ascenseur \/ Rampe hors service/.test(dlg.btn[2].t),'menu : 3 choix rapides, boutons ≥ 64 px',dlg);
  ok(dlg.ttl.join()==='24 h*,7 jours,Permanent','validité : 24 h (défaut) / 7 jours / Permanent',dlg.ttl);
  const axeD=await E(async()=>{ const r=await axe.run('#obsDlg',{runOnly:['wcag2a','wcag2aa']}); return r.violations.map(v=>v.id); }); ok(axeD.length===0,'axe : menu obstacle sans violation',axeD);
  await p.click('#obsTtl label:has-text("7 jours") input'); vpay.length=0; await E(()=>{ window.__say.length=0; });
  await p.click('#obsOpts button[data-obs="block"]'); await p.waitForTimeout(1800);
  const ob=await E(()=>JSON.parse(localStorage.getItem('angers_local_obstacles_v1')||'[]'));
  ok(ob.length===1&&ob[0].category==='Trottoir bloqué / travaux'&&Math.abs(ob[0].expires-Date.now()-7*864e5)<60000,'obstacle enregistré en local, valable 7 jours',ob);
  const dm=(ob[0]?Math.hypot((ob[0].lat-47.47)*111320,(ob[0].lon+0.56)*111320*Math.cos(47.47*Math.PI/180)):0)-120; ok(Math.abs(dm-8)<2,'point placé ~8 m devant sur le trottoir',dm);
  const ex=vpay.length&&vpay[vpay.length-1].exclude_locations||[]; ok(ex.some(e=>Math.abs(e.lat-ob[0].lat)<1e-6&&Math.abs(e.lon-ob[0].lon)<1e-6),'Valhalla : le point est transmis dans exclude_locations',vpay.slice(-1));
  ok(vpay.length>=1&&vpay[vpay.length-1].locations[0].lat!==undefined,'recalcul immédiat depuis la position actuelle',vpay.length);
  say=await said(); ok(say.some(t=>/Obstacle noté\. Recalcul d'un détour\./.test(t)),'annonce vocale du recalcul',say);
  await p.waitForTimeout(900);
  const ly=await E(()=>({src:!!map.getSource('np-obs'),n:map.getSource('np-obs')&&map.getSource('np-obs').serialize().data&&map.getSource('np-obs').serialize().data.features.length,layer:!!map.getLayer('np-obs-layer'),img:map.hasImage&&map.hasImage('np-alert')})); ok(ly.src&&ly.n===1&&ly.layer&&ly.img,'icône d\'alerte sur la carte MapLibre',ly);
  ok(await E(()=>blockedPoints.some(q=>Math.abs(q.lat-JSON.parse(localStorage.getItem('angers_local_obstacles_v1'))[0].lat)<1e-9)),'obstacle ajouté aux points à éviter pour les prochains calculs');
  ok((await E(()=>document.getElementById('obsDlg').open))===false,'menu refermé');
  // permanent + ascenseur : position actuelle
  await setup(); await E(()=>{ nav.progress=200; userPos={lat:47.47,lon:-0.56+200/(111320*Math.cos(47.47*Math.PI/180))}; }); await p.click('#fabReport'); await p.click('#fabDlg .fab-act >> nth=0'); await p.waitForTimeout(200); await p.click('#obsTtl label:has-text("Permanent") input'); await p.click('#obsOpts button[data-obs="lift"]'); await p.waitForTimeout(1500);
  const ob2=await E(()=>JSON.parse(localStorage.getItem('angers_local_obstacles_v1')||'[]')); ok(ob2.length===2&&ob2[0].category==='Ascenseur / rampe hors service'&&ob2[0].expires-Date.now()>3000*864e5,'ascenseur hors service : permanent, à la position actuelle',ob2[0]);
  ok((await E(()=>NavPlus.obsTtl()))===3650,'durée choisie mémorisée');
  await E(()=>{ isNavigating=false; nav=null; document.body.classList.remove('nav-mode'); });
  ok((await E(()=>getComputedStyle(document.getElementById('navObsBtn')).display))==='none','ancien bouton remplacé par le bouton flottant (masqué)');

  // ===== Export / effacement =====
  await E(()=>{ gid('aboutDlg').showModal(); });
  const [dl]=await Promise.all([p.waitForEvent('download'),p.click('#aboutDlg button:has-text("Exporter mes données")')]); const pth=await dl.path(); const exj=JSON.parse(fs.readFileSync(pth,'utf8'));
  ok(dl.suggestedFilename()==='gps-pmr-mes-donnees.json'&&exj.data.gps_pmr_place_notes_v1&&exj.data.angers_local_obstacles_v1&&exj.data.angers_local_obstacles_v1.length===2,'export JSON : notes + obstacles',Object.keys(exj.data));
  p.once('dialog',d=>d.accept()); await p.click('#aboutDlg button:has-text("Effacer notes, repères et obstacles")'); await p.waitForTimeout(300);
  const left=await E(()=>['gps_pmr_place_notes_v1','gps_pmr_landmarks_v1','gps_pmr_a11y_v1','angers_local_obstacles_v1'].filter(k=>localStorage.getItem(k)!==null));
  ok(left.length===0&&(await E(()=>communityObstacles.length))===0,'effacement : notes, repères, obstacles supprimés',left);
  ok(errs.length===0,'aucune erreur JS',errs);
  console.log(fails?('❌ '+fails+' échec(s)'):'✅ f64 OK'); await b.close(); process.exit(fails?1:0);
})().catch(e=>{ console.log('CRASH',e); process.exit(2); });
