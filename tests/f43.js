const { chromium } = require('playwright'); const http=require('http'), fs=require('fs'), path=require('path'), cp=require('child_process');
const ROOT='/tmp/deploy43', PORT=8769;
const ML=path.resolve('node_modules/maplibre-gl/dist/maplibre-gl.js'), MLCSS=path.resolve('node_modules/maplibre-gl/dist/maplibre-gl.css');
fs.rmSync(ROOT,{recursive:true,force:true}); fs.mkdirSync(ROOT+'/icons',{recursive:true});
const S=path.resolve('..');
fs.copyFileSync(S+'/gps-pmr.html',ROOT+'/index.html'); fs.copyFileSync(S+'/pwa/sw.js',ROOT+'/sw.js'); fs.copyFileSync(S+'/pwa/manifest.json',ROOT+'/manifest.json');
for(const f of fs.readdirSync(S+'/icons')) fs.copyFileSync(S+'/icons/'+f,ROOT+'/icons/'+f);
const srv=http.createServer((q,r)=>{ const u=decodeURIComponent(q.url.split('?')[0]); const f=path.join(ROOT,u==='/'?'index.html':u); if(!fs.existsSync(f)||fs.statSync(f).isDirectory()){r.writeHead(404);return r.end();} r.writeHead(200,{'content-type':{'.html':'text/html','.js':'text/javascript','.json':'application/json','.png':'image/png'}[path.extname(f)]||'text/plain'}); fs.createReadStream(f).pipe(r); }).listen(PORT);
let fails=0; const ok=(c,m,x)=>{ if(!c){fails++;console.log('❌',m,x===undefined?'':JSON.stringify(x));} else console.log('✅',m); };
async function mockCtx(ctx){ await ctx.route('**/*',async r=>{ const u=r.request().url(); if(u.startsWith('http://localhost:'+PORT)) return r.fallback(); const H={'access-control-allow-origin':'*'};
  if(u.includes('maplibre-gl.js')) return r.fulfill({path:ML,contentType:'application/javascript'}); if(u.includes('maplibre-gl.css')) return r.fulfill({path:MLCSS,contentType:'text/css'}); if(/three\.min\.js/.test(u)) return r.fulfill({status:200,contentType:'application/javascript',body:'/* three (mock) */'});
  if(/overpass|kumi|coffee/.test(u)) return r.fulfill({status:200,headers:H,contentType:'application/json',body:'{"elements":[]}'});
  return r.fulfill({status:200,contentType:'application/json',headers:H,body:'{"version":8,"sources":{},"layers":[],"elements":[],"results":[],"features":[],"resources":[]}'}); }); }
(async()=>{
  const b=await chromium.launch({args:['--use-gl=swiftshader','--enable-unsafe-swiftshader']});
  const ctx=await b.newContext({viewport:{width:1000,height:800},geolocation:{latitude:47.47,longitude:-0.56},permissions:['geolocation']}); await mockCtx(ctx);
  const p=await ctx.newPage(); const errs=[]; p.on('pageerror',e=>errs.push(e.message));
  await p.goto('http://localhost:'+PORT+'/'); await p.waitForFunction(()=>typeof PmrOffline!=='undefined'&&window.map&&map.getStyle(),null,{timeout:20000}); await p.waitForTimeout(1500);
  // QR : plusieurs longueurs (versions différentes) décodées avec OpenCV
  const texts=['https://example.org/GPS_PMR/?i=47.47000,-0.56000&n=Gare%20d%27Angers','https://example.org/?i=1,2&n='+'é'.repeat(60),'x'.repeat(300)];
  for(let k=0;k<texts.length;k++){
    const info=await p.evaluate(t=>{ const c=document.createElement('canvas'); const q=QR.draw(c,t,300); return {v:q.ver,url:c.toDataURL('image/png')}; },texts[k]);
    fs.writeFileSync('/tmp/qr'+k+'.png',Buffer.from(info.url.split(',')[1],'base64'));
    const out=cp.spawnSync('python3',['-c',`import cv2,sys;i=cv2.imread('/tmp/qr${k}.png');d=cv2.QRCodeDetector();v,_,_=d.detectAndDecode(i);sys.stdout.buffer.write(v.encode())`]).stdout.toString();
    ok(out===texts[k],'QR '+k+' (v'+info.v+') décodé = texte d\'origine',out.slice(0,60));
  }
  // partage : lien + dialogue
  await p.evaluate(()=>{ currentRoute={geojson:null,coords:[[-0.56,47.47],[-0.55,47.48]],steps:[],destLat:47.4784,destLon:-0.5632,destName:"Gare d'Angers & Cie",options:{},timeSec:900,alerts:[]}; openShare(); });
  const url=await p.inputValue('#shareUrl'); const u=new URL(url);
  ok(u.searchParams.get('i')==='47.47840,-0.56320'&&u.searchParams.get('n')==="Gare d'Angers & Cie",'lien de partage : destination seule',url);
  ok(!/lat|pos|profil|width/i.test(u.search.replace(/^.*n=/,'')) ,'aucun réglage dans le lien');
  ok(await p.evaluate(()=>gid('shareDlg').open),'dialogue de partage ouvert');
  await p.evaluate(()=>gid('shareDlg').close());
  // ouverture d'un lien partagé
  const p2=await ctx.newPage(); await p2.addInitScript(()=>{ window.__calls=[]; }); 
  await p2.goto('http://localhost:'+PORT+'/?i=47.4784,-0.5632&n=Gare%20test'); 
  await p2.waitForFunction(()=>typeof routeTo==='function'&&map.getStyle(),null,{timeout:20000});
  await p2.evaluate(()=>{ window.__rt=null; const o=routeTo; window.routeTo=function(){ window.__rt=[...arguments]; return Promise.resolve(); }; });
  await p2.waitForFunction(()=>window.__rt,null,{timeout:8000}).catch(()=>{});
  const rt=await p2.evaluate(()=>window.__rt); const loc=await p2.evaluate(()=>location.search);
  ok(rt&&rt[0]===47.4784&&rt[1]===-0.5632&&rt[2]==='Gare test','lien reçu → routeTo(destination) lancé',rt);
  ok(loc==='','paramètres retirés de l\'URL après lecture',loc);
  const bad=await p.evaluate(()=>{ history.replaceState(null,'','/?i=javascript:1&n=x'); return 0; });
  await p2.close();
  // météo
  const fc=await p.evaluate(()=>{ const now=Date.UTC(2026,10,27,8,0); const H=[...Array(48)].map((_,i)=>now+i*3600e3);
    const mk=(pp,pr,t,w)=>({times:H,pp:H.map((_,i)=>pp(i)),pr:H.map((_,i)=>pr(i)),t:H.map(()=>t),w:H.map(()=>w)});
    const rainThenDry=mk(i=>i<2?90:5,i=>i<2?2:0,8,10), ice=mk(i=>60,i=>0.5,0,10), dry=mk(i=>0,i=>0,12,10), wind=mk(i=>0,i=>0,12,70);
    const v1=PMR_FC.verdict(rainThenDry,null,now,1800e3), v2=PMR_FC.verdict(ice,null,now,1800e3), v3=PMR_FC.verdict(dry,null,now,1800e3), v4=PMR_FC.verdict(wind,null,now,1800e3);
    return {v1:v1.map(x=>x.level),best:PMR_FC.best(v1).off,v2:v2[0],v3:v3.map(x=>x.level),v4:v4[0].level}; });
  ok(fc.v1[0]==='bad'&&fc.v1[3]==='ok'&&fc.best>=2,'météo : pluie puis sec → meilleur créneau décalé',fc);
  ok(fc.v2.level==='bad'&&fc.v2.reasons.some(r=>/verglas/.test(r)),'météo : gel + précipitations → verglas',fc.v2);
  ok(fc.v3.every(l=>l==='ok'),'météo : temps sec → ok');
  ok(fc.v4==='bad','météo : vent violent');
  // météo : rendu via Open-Meteo moqué
  await ctx.route('**/api.open-meteo.com/**',r=>{ const now=Date.now(); const t=[...Array(48)].map((_,i)=>new Date(Math.floor(now/3600e3)*3600e3+i*3600e3).toISOString().slice(0,16));
    r.fulfill({status:200,contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:JSON.stringify({utc_offset_seconds:0,hourly:{time:t,temperature_2m:t.map(()=>9),precipitation_probability:t.map((_,i)=>i<2?95:0),precipitation:t.map((_,i)=>i<2?2:0),wind_speed_10m:t.map(()=>8)}})}); });
  await p.evaluate(()=>pmrRouteForecast([[-0.56,47.47],[-0.55,47.48]],1800));
  await p.waitForFunction(()=>gid('routeForecast').style.display==='block',null,{timeout:8000}).catch(()=>{});
  const fb=await p.evaluate(()=>gid('routeForecast').innerText);
  ok(/pluie/i.test(fb)&&/Meilleur créneau/.test(fb),'bandeau météo avant départ affiché',fb.slice(0,200));
  // signalement : dialogue + expiration
  await p.evaluate(()=>localStorage.setItem('sb_url','http://local'));
  const pr=p.evaluate(()=>askObstacleDetails());
  await p.waitForSelector('#reportDlg[open]'); await p.check('#reportCats input[value="2"]'); await p.fill('#reportDesc','Ascenseur HS'); await p.selectOption('#reportDays','3'); await p.click('#reportOk');
  const det=await pr; ok(det&&det.category==='Ascenseur en panne'&&det.desc==='Ascenseur HS'&&det.days===3,'dialogue de signalement',det);
  const pr2=p.evaluate(()=>askObstacleDetails()); await p.waitForSelector('#reportDlg[open]'); await p.click('#reportCancel'); ok((await pr2)===null,'signalement annulé → null');
  await p.evaluate(()=>{ localStorage.removeItem('angers_local_obstacles_v1'); });
  await p.evaluate(()=>{ currentRoute=null; window.__d=null; window.__rp=reportObstacleAtCenter(); }); await p.waitForSelector('#reportDlg[open]'); await p.click('#reportOk'); await p.evaluate(()=>window.__rp.catch(e=>{window.__err=String(e);}));
  const ls=await p.evaluate(()=>JSON.parse(localStorage.getItem('angers_local_obstacles_v1')||'[]'));
  ok(ls.length===1&&ls[0].expires>Date.now()+13*864e5,'signalement local avec date d\'expiration (14 j)',ls.map(o=>o.expires));
  const pg=await p.evaluate(()=>pmrPurgeLocalObstacles([{expires:Date.now()-1},{expires:Date.now()+1e6},{}]).length);
  ok(pg===2,'purge des signalements expirés',pg);
  // détails des variantes
  const ex=await p.evaluate(()=>altExtra({key:'x',alerts:[{kind:'slope',grade:4,peak:7.4},{kind:'curb'},{kind:'curb'}]}));
  ok(/Pente 7 %/.test(ex)&&/2 bordures/.test(ex),'variantes : pente + bordures (format court)',ex);
  // mentions légales + consentement
  await p.evaluate(()=>openAbout()); ok(await p.evaluate(()=>gid('aboutDlg').open&&/ODbL/.test(gid('aboutDlg').innerText)),'mentions légales (ODbL) affichées'); await p.evaluate(()=>gid('aboutDlg').close());
  const p3=await ctx.newPage(); await p3.addInitScript(()=>{ try{localStorage.setItem('gps_pmr_force_consent','1');}catch{} });
  await p3.goto('http://localhost:'+PORT+'/'); await p3.waitForFunction(()=>window.map&&map.getStyle(),null,{timeout:20000}); await p3.waitForTimeout(2500);
  ok(await p3.evaluate(()=>gid('consentBar').style.display==='block'),'bandeau d\'information vie privée affiché au 1er lancement');
  await p3.click('#consentOk'); ok(await p3.evaluate(()=>gid('consentBar').style.display==='none'&&!!localStorage.getItem('gps_pmr_consent_v1')),'consentement mémorisé');
  // routage hors ligne
  const off=await p.evaluate(async()=>{
    const cell=(i,j)=>{ const g=0.03; return {i,j}; };
    // grille : rue droite O→E avec une rue bloquée (escalier) et un détour praticable
    const lat0=47.4700, lon0=-0.5600;
    const W=[ {h:'footway',c:[lat0,lon0, lat0,lon0+0.002]}, {h:'footway',c:[lat0,lon0+0.002, lat0,lon0+0.004]},
              {h:'steps',c:[lat0,lon0+0.004, lat0,lon0+0.006],step_count:'12'},
              {h:'footway',c:[lat0,lon0+0.004, lat0+0.001,lon0+0.004, lat0+0.001,lon0+0.006, lat0,lon0+0.006],name:'Rue du Détour'} ];
    const c=await caches.open(PMR_CFG.packCacheName), g=PmrOffline.G;
    const keys=new Set(); for(const w of W) for(let k=0;k<w.c.length;k+=2) keys.add(Math.floor(w.c[k+1]/g)+'_'+Math.floor(w.c[k]/g));
    for(const k of keys){ const [i,j]=k.split('_').map(Number); const ways=W.filter(w=>{ for(let q=0;q<w.c.length;q+=2) if(Math.floor(w.c[q+1]/g)===i&&Math.floor(w.c[q]/g)===j) return true; return false; });
      await c.put(PmrOffline.req(PmrOffline.key(i,j)),new Response(JSON.stringify({ts:Date.now(),ways}))); }
    const t=await PmrOffline.route([lon0,lat0],lat0,lon0+0.006);
    const geo=decodePolyline6(t.trip.legs[0].shape); const viaDetour=geo.some(p=>Math.abs(p[1]-(lat0+0.001))<1e-5);
    const none=await PmrOffline.route([lon0+1,lat0],lat0,lon0+1.004);
    return {n:geo.length,len:t.trip.summary.length,time:t.trip.summary.time,viaDetour,man:t.trip.legs[0].maneuvers.length,last:t.trip.legs[0].maneuvers.slice(-1)[0].instruction,none}; });
  ok(off.viaDetour&&off.len>0.3&&off.man>=2&&/arrivé/.test(off.last),'routage hors ligne : évite l\'escalier, passe par le détour',off);
  ok(off.none===null,'hors zone téléchargée → pas d\'itinéraire inventé');
  // callValhalla hors ligne → repli
  const cv=await p.evaluate(async()=>{ const lat0=47.4700, lon0=-0.5600; const f=window.fetch; window.fetch=()=>Promise.reject(new TypeError('offline')); try{ const d=await callValhalla([lon0,lat0],lat0,lon0+0.006,8); return {fb:!!d.offlineFallback}; }catch(e){ return {err:String(e)}; } finally{ window.fetch=f; } });
  ok(cv.fb,'callValhalla hors ligne → itinéraire de secours',cv);
  ok(!errs.length,'aucune erreur JS',errs);
  await b.close(); srv.close(); console.log(fails?('ÉCHECS: '+fails):'f43 OK'); process.exit(fails?1:0);
})();
