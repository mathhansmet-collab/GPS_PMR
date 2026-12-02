const { chromium } = require('playwright'); const http=require('http'), fs=require('fs'), path=require('path');
const ROOT='/tmp/deploy50', PORT=8776;
const ML=path.resolve('node_modules/maplibre-gl/dist/maplibre-gl.js'), MLCSS=path.resolve('node_modules/maplibre-gl/dist/maplibre-gl.css'), THREEJS='/tmp/three149/package/build/three.min.js';
fs.rmSync(ROOT,{recursive:true,force:true}); fs.mkdirSync(ROOT+'/icons',{recursive:true});
const S=path.resolve('..');
fs.copyFileSync(S+'/gps-pmr.html',ROOT+'/index.html'); fs.copyFileSync(S+'/pwa/sw.js',ROOT+'/sw.js'); fs.copyFileSync(S+'/pwa/manifest.json',ROOT+'/manifest.json');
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
  await ctx.addInitScript(()=>{ try{ Object.defineProperty(navigator,'webdriver',{get:()=>false}); }catch{} }); const p=await ctx.newPage(); const errs=[]; p.on('pageerror',e=>errs.push(e.message));
  await p.goto('http://localhost:'+PORT+'/'); await p.waitForFunction(()=>window.map&&map.getStyle(),null,{timeout:20000}); await p.waitForTimeout(2500);
  const W=ms=>p.waitForTimeout(ms), E=(f,a)=>p.evaluate(f,a);
  // 0. tutoriel au premier lancement
  ok(await E(()=>document.getElementById('profDlg').open),'assistant de profil affiché au premier lancement');
  await p.click('#profSkip'); await W(1200);
  ok(await E(()=>document.getElementById('tutoDlg').open),'tutoriel affiché après l\'assistant');
  await E(()=>tutoStep(1)); ok((await E(()=>document.getElementById('tutoTitle').textContent)).includes('Trouver'),'tutoriel : étape suivante');
  await E(()=>closeTuto()); ok(await E(()=>localStorage.getItem('gps_pmr_tuto_v1')==='1'&&!document.getElementById('tutoDlg').open),'tutoriel fermé et mémorisé');
  await E(()=>openHelpObstacle()); ok(await E(()=>document.getElementById('helpObsDlg').open&&/Signaler un obstacle/.test(document.getElementById('helpObsDlg').textContent)),'aide « signaler un obstacle »'); await E(()=>document.getElementById('helpObsDlg').close());
  // 1. commandes vocales : analyse
  const pc=t=>E(t=>parseCommand(t),t);
  ok((await pc('quitte le mode simple')).on===false&&(await pc('mode simple')).on===true,'voix : activer / quitter le mode simple');
  const cases=[['place occupée','occupied'],['Je suis garé','parked'],['retour à ma voiture','returnCar'],['SOS','sos'],['au secours','sos'],['arrête','stop'],['répète','repeat'],['recentre la carte','recenter'],['on y va','go'],['partage mon trajet','share'],['mode simple','simple'],['quitte le mode simple','simple'],['mode voiture','mode'],['contraste','contrast'],['plus gros','textUp'],['détour','detour'],['aide','help'],['emmène-moi à la gare','dest'],['aller à la mairie d\'Angers','dest']];
  for(const [t,i] of cases){ const r=await pc(t); ok(r.intent===i,'voix « '+t+' » → '+i,r); }
  ok((await pc('emmène-moi à la gare')).arg==='gare','voix : « la gare » reste une destination (pas « garé »)',await pc('emmène-moi à la gare'));
  ok((await pc('Mairie d\'Angers')).intent==='dest-free','voix : nom seul = destination');
  // 2. réglages d'accessibilité
  await E(()=>{ a11y.text=2; a11y.hc=true; a11y.big=true; a11y.one=true; a11y.hand='l'; a11ySave(); a11yApply(); });
  ok(await E(()=>['txt-xl','large-mode','hc','big-btn','one-hand','one-left'].every(c=>document.body.classList.contains(c))),'texte très grand + contraste + gros boutons + une main gauche appliqués');
  await p.reload(); await p.waitForFunction(()=>window.map&&map.getStyle(),null,{timeout:20000}); await W(1500);
  ok(await E(()=>['txt-xl','hc','big-btn','one-hand','one-left'].every(c=>document.body.classList.contains(c))),'réglages conservés après rechargement');
  ok(await E(()=>!document.getElementById('tutoDlg').open),'tutoriel non réaffiché');
  await E(()=>{ a11y.text=0; a11y.hc=false; a11y.big=false; a11y.one=false; a11ySave(); a11yApply(); });
  ok(await E(()=>!document.body.classList.contains('large-mode')&&!document.body.classList.contains('hc')),'réglages désactivés');
  // 3. mode simplifié
  await E(()=>runVoiceCommand('mode simple')); await W(300);
  ok(await E(()=>document.body.classList.contains('simple')&&getComputedStyle(document.getElementById('simpleBar')).display!=='none'&&getComputedStyle(document.querySelector('.sidebar')).display==='none'),'mode simple : seule la barre simplifiée est visible');
  await E(()=>{ document.getElementById('simpleInput').value='Mairie'; applyPickedSuggestion('dest',{title:'Mairie',lat:47.4706,lon:-0.559}); });
  await p.waitForFunction(()=>!!currentRoute,null,{timeout:10000}); await W(800);
  ok(await E(()=>!document.getElementById('simpleGo').hidden&&/Mairie/.test(document.getElementById('simpleSummary').textContent)),'mode simple : résumé + gros bouton « Y aller »');
  await E(()=>document.getElementById('simpleGo').click()); await W(800);
  ok(await E(()=>isNavigating&&getComputedStyle(document.getElementById('simpleBar')).display==='none'),'« Y aller » lance le guidage, barre simple masquée');
  await E(()=>stopGuidance()); await W(500);
  ok(await E(()=>getComputedStyle(document.getElementById('simpleBar')).display!=='none'&&document.getElementById('simpleGo').hidden),'retour au mode simple propre après le guidage');
  await E(()=>runVoiceCommand('quitte le mode simple')); await W(300);
  ok(await E(()=>!document.body.classList.contains('simple')),'sortie du mode simple');
  // 4. fiabilité + vérifications avant départ
  await E(()=>{ window.__sawWorks=false; setInterval(()=>{ const t=(document.getElementById('preCheckBar')||{}).textContent||''; if(/Travaux signalés/.test(t)&&/risque de ne pas passer/.test(t)) window.__sawWorks=true; },50); switchModeTab('wheelchair'); routeTo(47.4706,-0.559,'Mairie'); });
  await p.waitForFunction(()=>/Vérifié/.test((document.getElementById('routeConfBar')||{}).textContent||''),null,{timeout:15000}).catch(()=>{});
  const confTxt=await E(()=>document.getElementById('routeConfBar').textContent); const nums=[...confTxt.matchAll(/(Vérifié|Déduit|Inconnu)\s*(\d+) %/g)].map(m=>+m[2]); const conf=nums.length===3?{verified:nums[0],inferred:nums[1],unknown:nums[2]}:null; console.log('confiance',JSON.stringify(conf));
  ok(conf&&conf.verified>0&&conf.inferred>0&&conf.verified+conf.inferred+conf.unknown>=97,'confiance : vérifié / déduit / inconnu calculés',conf);
  ok(await E(()=>/Vérifié/.test(document.getElementById('routeConfBar').textContent)&&!!map.getLayer('route-confidence-layer')),'confiance affichée + tronçons colorés sur la carte');
  await p.waitForFunction(()=>window.__sawWorks===true,null,{timeout:30000}).catch(()=>{});
  const pre=await E(()=>document.getElementById('preCheckBar').textContent); console.log(pre.slice(0,200));
  ok(await E(()=>window.__sawWorks===true),'avant départ : travaux détectés → « risque de ne pas passer »',pre);
  ovWorks=false; await E(()=>{ communityObstacles.push({id:'o1',lat:47.47033,lon:-0.5595,description:'Camion garé',category:'Véhicule',expires:Date.now()+1e6}); routeTo(47.4706,-0.559,'Mairie'); });
  await p.waitForFunction(()=>/Camion garé/.test((document.getElementById('preCheckBar')||{}).textContent||''),null,{timeout:30000}).catch(()=>{});
  ok(/Camion garé/.test(await E(()=>document.getElementById('preCheckBar').textContent)),'avant départ : obstacle signalé par un usager listé');
  await E(()=>{ communityObstacles.length=0; });
  // 5. détour
  vcalls.length=0;
  await E(()=>{ routeTo(47.4706,-0.559,'Mairie'); }); await p.waitForFunction(()=>!!currentRoute,null,{timeout:10000}); await W(800);
  await E(()=>startGuidance(false)); await W(500);
  await E(()=>{ currentRoute.alerts=[{id:'steps1',kind:'steps',severity:3,short:'🪜 Escalier sur le tracé',voice:'Attention, escalier devant vous.',along:nav.geo.total*0.8,lat:47.4704,lon:-0.5598}]; nav.progress=nav.geo.total*0.8-100; detourWatch(); });
  await p.waitForFunction(()=>!document.getElementById('detourBar').hidden,null,{timeout:8000}).catch(()=>{});
  ok(await E(()=>!document.getElementById('detourBar').hidden&&/Détour possible/.test(document.getElementById('detourTxt').textContent)),'détour proposé avant l\'escalier',await E(()=>document.getElementById('detourTxt').textContent));
  ok(await E(()=>{ const s=nav.detour&&nav.detour.alert; return !!s; }),'détour mémorisé');
  vcalls.length=0; await E(()=>runVoiceCommand('détour')); await p.waitForFunction(()=>document.getElementById('detourBar').hidden&&avoidSession.length===1,null,{timeout:12000}).catch(()=>{}); await W(300);
  ok(vcalls.some(v=>v.c==='pedestrian'&&v.t==='wheelchair')&&await E(()=>document.getElementById('detourBar').hidden&&avoidSession.length===1),'détour pris : recalcul fauteuil + point évité mémorisé',{vc:vcalls.map(v=>v.c+'/'+v.t),st:await E(()=>({hid:document.getElementById('detourBar').hidden,av:avoidSession.length}))});
  // pas de détour quand l'obstacle est sur la seule voie
  await E(()=>{ nav.detourSeen=new Set(); const mid=pointAtDistance(nav.geo,nav.geo.total*0.5); currentRoute.alerts=[{id:'steps2',kind:'steps',severity:3,short:'🪜 Escalier',voice:'Attention.',along:nav.geo.total*0.5,lat:mid.lat,lon:mid.lon}]; nav.progress=nav.geo.total*0.5-100; });
  await E(()=>detourWatch()); await p.waitForFunction(()=>/aucun détour/.test(document.getElementById('navToast').textContent),null,{timeout:12000}).catch(()=>{});
  ok(await E(()=>document.getElementById('detourBar').hidden&&/aucun détour/.test(document.getElementById('navToast').textContent)),'sans alternative : « aucun détour trouvé »');
  await E(()=>stopGuidance());
  // 6. fiche lieu + « Cet accès est faux »
  const pl={id:'pl1',name:'Café Test',lat:47.4706,lon:-0.5590,cat:'restaurant',access:'limited',accessLabel:'Accès partiel',address:'1 rue X',features:['🚻 WC PMR'],al:{door:70,flat:true,wc:true},isAcceslibre:true};
  await E(pl=>{ allPlaces.push(pl); openPlacePopup(pl); },pl); await W(400);
  const sheet=await E(()=>(document.querySelector('.maplibregl-popup')||{}).textContent||'');
  ok(/Entrée de plain-pied/.test(sheet)&&/70 cm/.test(sheet)&&/Toilettes PMR/.test(sheet)&&/Ascenseur/.test(sheet)&&/Non renseigné/.test(sheet),'fiche accessibilité : plain-pied, porte, WC PMR, ascenseur',sheet.slice(0,300));
  ok(/trop étroit/.test(sheet),'porte de 70 cm signalée trop étroite pour un fauteuil de 70 cm');
  await E(()=>document.querySelector('.fix-btn').click()); await W(300);
  ok(await E(()=>document.getElementById('fixDlg').open),'« Cet accès est faux » ouvre le formulaire');
  await E(()=>{ document.querySelector('#fixDlg input[name=fix]').checked=true; document.getElementById('fixSev').value='no'; document.getElementById('fixOk').click(); }); await W(500);
  ok(await E(()=>{ const c=JSON.parse(localStorage.getItem('gps_pmr_corrections_v1')||'{}'); const k=Object.keys(c)[0]; return k&&c[k].items.length===1&&c[k].sev==='no'; }),'correction enregistrée');
  ok(await E(()=>allPlaces.find(x=>x.id==='pl1').access==='no'),'note d\'accessibilité des usagers mise à jour (signalement)');
  // 7. sécurité : alerte rapide, blocage, partage
  await E(()=>{ window.__hrefs=[]; const o=HTMLAnchorElement.prototype.click; HTMLAnchorElement.prototype.click=function(){ window.__hrefs.push(this.href); }; safety.cPhone='0612345678'; safety.cName='Marie'; });
  await E(()=>quickAlert('battery')); const h1=await E(()=>window.__hrefs.slice(-1)[0]||'');
  ok(/^sms:/.test(h1)&&/0612345678/.test(h1)&&/batterie/i.test(decodeURIComponent(h1)),'alerte « panne de batterie » : SMS prêt vers le proche',h1.slice(0,80));
  await E(()=>quickAlert('stuck')); ok(/bloqu/i.test(decodeURIComponent(await E(()=>window.__hrefs.slice(-1)[0]))),'alerte « bloqué »');
  ok(await E(()=>!!document.querySelector('#sosDlg button[onclick*=battery]')),'boutons rapides dans le SOS');
  await E(()=>{ switchModeTab('wheelchair'); routeTo(47.4706,-0.559,'Mairie'); }); await p.waitForFunction(()=>!!currentRoute,null,{timeout:10000}); await W(800);
  await E(()=>startGuidance(false)); await W(400);
  await E(()=>stuckCheck(true)); ok(await E(()=>!document.getElementById('stuckBar').hidden),'arrêt prolongé : proposition d\'alerte');
  await E(()=>stuckDismiss()); ok(await E(()=>document.getElementById('stuckBar').hidden),'« Tout va bien » masque la proposition');
  await E(()=>stopGuidance());
  await E(()=>{ window.__shared=null; navigator.share=async d=>{ window.__shared=d; }; });
  await E(()=>quickShare()); ok(await E(()=>/Mairie/.test((window.__shared||{}).text||'')),'partage en un geste (message avec destination)',await E(()=>window.__shared));
  // 8. hors ligne : bouton de téléchargement
  await E(()=>{ window.__pk=0; window.packDownload=()=>{ window.__pk++; }; }); await E(()=>comfortDownloadCity()); ok(await E(()=>window.__pk===1),'« Télécharger ma ville » lance le pack hors ligne');
  // 9. voix : phrase de l'alerte avec distance
  const spoke=await E(()=>{ const out=[]; const o=window.speakFR; return typeof announceAlerts; }); 
  ok(errs.length===0,'aucune erreur JS',errs);
  await b.close(); process.exit(fails?1:0);
})();
