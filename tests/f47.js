const { chromium } = require('playwright'); const http=require('http'), fs=require('fs'), path=require('path');
const ROOT='/tmp/deploy47', PORT=8773, SHOT=process.env.SHOT==='1';
const ML=path.resolve('node_modules/maplibre-gl/dist/maplibre-gl.js'), MLCSS=path.resolve('node_modules/maplibre-gl/dist/maplibre-gl.css'), THREEJS='/tmp/three149/package/build/three.min.js';
fs.rmSync(ROOT,{recursive:true,force:true}); fs.mkdirSync(ROOT+'/icons',{recursive:true});
const S=path.resolve('..');
fs.copyFileSync(S+'/gps-pmr.html',ROOT+'/index.html'); fs.copyFileSync(S+'/pwa/sw.js',ROOT+'/sw.js'); fs.copyFileSync(S+'/pwa/manifest.json',ROOT+'/manifest.json');
for(const f of fs.readdirSync(S+'/icons')) fs.copyFileSync(S+'/icons/'+f,ROOT+'/icons/'+f);
const srv=http.createServer((q,r)=>{ const u=decodeURIComponent(q.url.split('?')[0]); const f=path.join(ROOT,u==='/'?'index.html':u); if(!fs.existsSync(f)||fs.statSync(f).isDirectory()){r.writeHead(404);return r.end();} r.writeHead(200,{'content-type':{'.html':'text/html','.js':'text/javascript','.json':'application/json','.png':'image/png'}[path.extname(f)]||'text/plain'}); fs.createReadStream(f).pipe(r); }).listen(PORT);
function enc(pts){ const e=n=>{ n=n<0?~(n<<1):(n<<1); let s=''; while(n>=0x20){ s+=String.fromCharCode((0x20|(n&0x1f))+63); n>>=5; } return s+String.fromCharCode(n+63); }; let la=0,lo=0,o=''; for(const [x,y] of pts){ const a=Math.round(y*1e6),b=Math.round(x*1e6); o+=e(a-la)+e(b-lo); la=a;lo=b; } return o; }
const window__SHAPE=enc([[-0.56,47.47],[-0.5595,47.4703],[-0.559,47.4706]]);
let costings=[]; let fails=0; const ok=(c,m,x)=>{ if(!c){fails++;console.log('❌',m,x===undefined?'':JSON.stringify(x));} else console.log('✅',m); };
let threeFail=false, threeHits=[];
async function mockCtx(ctx){ await ctx.route('**/*',async r=>{ const u=r.request().url(); if(u.startsWith('http://localhost:'+PORT)) return r.fallback(); const H={'access-control-allow-origin':'*'};
  if(u.includes('maplibre-gl.js')) return r.fulfill({path:ML,contentType:'application/javascript'}); if(u.includes('maplibre-gl.css')) return r.fulfill({path:MLCSS,contentType:'text/css'});
  if(/three@0\.149\.0\/build\/three\.min\.js/.test(u)){ threeHits.push(u); if(threeFail&&u.includes('unpkg')) return r.abort(); if(threeFail==='all') return r.abort(); return r.fulfill({path:THREEJS,contentType:'application/javascript',headers:H}); }
  if(/valhalla/.test(u)){ try{ const j=JSON.parse(new URL(u).searchParams.get('json')); costings.push({c:j.costing,t:j.costing_options&&j.costing_options.pedestrian&&j.costing_options.pedestrian.type}); }catch{} } if(/valhalla/.test(u)) return r.fulfill({status:200,headers:H,contentType:'application/json',body:JSON.stringify({trip:{summary:{time:300,length:0.4},legs:[{shape:window__SHAPE,maneuvers:[{instruction:'Tout droit',length:0.4,type:1,begin_shape_index:0,end_shape_index:2,street_names:['Rue A']},{instruction:'Arrivé',length:0,type:4,begin_shape_index:2,end_shape_index:2}]}]}})});
  if(/overpass|kumi|coffee/.test(u)) return r.fulfill({status:200,headers:H,contentType:'application/json',body:'{"elements":[]}'});
  return r.fulfill({status:200,contentType:'application/json',headers:H,body:'{"version":8,"sources":{},"layers":[{"id":"bg","type":"background","paint":{"background-color":"#cfd8dc"}}],"elements":[],"results":[],"features":[],"resources":[]}'}); }); }
const open=async(ctx)=>{ const p=await ctx.newPage(); p.errs=[]; p.on('pageerror',e=>p.errs.push(e.message)); await p.goto('http://localhost:'+PORT+'/'); await p.waitForFunction(()=>window.map&&map.getStyle()&&window.Navigation3DAvatar,null,{timeout:20000}); await p.waitForTimeout(1200); return p; };
(async()=>{
  const b=await chromium.launch({args:['--use-gl=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist']});
  const ctx=await b.newContext({viewport:{width:900,height:700},geolocation:{latitude:47.47,longitude:-0.56},permissions:['geolocation']}); await mockCtx(ctx);
  const p=await open(ctx);
  const D=()=>p.evaluate(()=>Navigation3DAvatar.debug());
  await p.evaluate(()=>{ map.jumpTo({center:[-0.56,47.47],zoom:17.5,pitch:58}); Navigation3DAvatar.update({lat:47.47,lon:-0.56,heading:0,speed:0,dtMs:1}); Navigation3DAvatar.start(map); });
  // A. fuites : 3 tours complets de modèles, la mémoire GPU doit rester stable
  const seq=['wheelchair','car','bus','tram'], mems=[];
  for(let r=0;r<4;r++){ for(const m of seq){ await p.evaluate(m=>Navigation3DAvatar.setMode(m),m); await p.evaluate(()=>{ Navigation3DAvatar.update({lat:47.47,lon:-0.5599+Math.random()*1e-5,heading:5,speed:3,dtMs:300}); }); await p.waitForTimeout(250); } mems.push((await D()).mem); }
  const last=mems[mems.length-1]||{}, first=mems[1]||{};
  ok(last.geometries===first.geometries&&last.textures===first.textures,'4 tours de modèles : géométries/textures GPU stables (aucune fuite)',mems);
  ok(last.textures<=3,'textures partagées (ombre, halo, faisceau) : '+last.textures+' en mémoire');
  // B. repos : plus aucun rendu quand l'avatar ne bouge pas
  await p.waitForTimeout(1500);
  const renders=await p.evaluate(()=>new Promise(res=>{ let n=0; const f=()=>n++; map.on('render',f); setTimeout(()=>{ map.off('render',f); res(n); },1000); }));
  ok(renders<=2,'avatar immobile : aucune boucle de rendu ('+renders+' images/s)');
  const mov=await p.evaluate(()=>new Promise(res=>{ let n=0; const f=()=>n++; map.on('render',f); Navigation3DAvatar.update({lat:47.47,lon:-0.5590,heading:60,speed:8,dtMs:1000}); setTimeout(()=>{ map.off('render',f); res(n); },900); }));
  ok(mov>=10,'avatar en mouvement : rendu continu ('+mov+' images/0,9 s)');
  // C. perte de contexte WebGL
  const errs0=p.errs.length;
  await p.evaluate(()=>{ window.__ext=map.painter.context.gl.getExtension('WEBGL_lose_context'); window.__ext.loseContext(); }); await p.waitForTimeout(500);
  let d=await D(); ok((d.lost||!d.renderer)&&await p.evaluate(()=>!document.body.classList.contains('av3d-on')),'webglcontextlost → bascule 2.5D immédiate',d.lost);
  await p.evaluate(()=>window.__ext.restoreContext()); await p.waitForTimeout(2500);
  d=await D(); ok(!d.lost&&p.errs.length===errs0,'contexte restauré, aucune erreur JS',[d.lost,d.layerOn,p.errs.slice(errs0)]);
  // D. arrêt : tout libéré
  await p.evaluate(()=>Navigation3DAvatar.stop()); await p.waitForTimeout(300); d=await D();
  ok(!d.renderer&&!d.shared&&!d.hasModel&&!d.layerOn,'arrêt : renderer, matériaux et textures partagés libérés',d);
  // E. 4 modes : profil Valhalla / avatar / batterie
  const rows=[];
  for(const m of ['wheelchair','car','bus','tram']){
    costings.length=0;
    await p.evaluate(m=>{ switchModeTab(m); routeTo(47.4706,-0.559,'Test'); },m); await p.waitForFunction(()=>!!currentRoute,null,{timeout:10000}); await p.waitForTimeout(900);
    await p.evaluate(()=>startGuidance(true)); await p.waitForTimeout(600);
    const info=await p.evaluate(()=>({av:Navigation3DAvatar.debug().mode,tab:activeTransportTab,batt:(document.querySelector('.batt-slot[data-scope=route]')||{}).innerText||'',alerts:currentRoute?currentRoute.alerts.length:-1,an:currentRoute&&currentRoute.analysis?1:0}));
    await p.evaluate(()=>stopGuidance()); await p.waitForTimeout(300);
    rows.push({m,costing:costings[0]||null,...info,batt:info.batt.slice(0,40)});
  }
  console.log(JSON.stringify(rows));
  ok(rows.every(r=>r.av===r.m&&r.tab===r.m),'avatar = onglet pour les 4 modes');
  ok(rows[1].costing&&rows[1].costing.c==='auto'&&rows.filter(r=>r.m!=='car').every(r=>r.costing&&r.costing.c==='pedestrian'&&r.costing.t==='wheelchair'),'profil Valhalla : voiture=auto, autres=pedestrian/wheelchair',rows.map(r=>r.costing));
  ok(!/portée|autonomie|batter/i.test(rows[1].batt),'voiture : pas de calcul de batterie fauteuil',rows[1].batt);
  await b.close(); srv.close(); console.log(fails?('ÉCHECS: '+fails):'f47 OK'); process.exit(fails?1:0);
})();
