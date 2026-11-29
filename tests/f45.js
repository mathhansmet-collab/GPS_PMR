const { chromium } = require('playwright'); const http=require('http'), fs=require('fs'), path=require('path');
const ROOT='/tmp/deploy45', PORT=8771, SHOT=process.env.SHOT==='1';
const ML=path.resolve('node_modules/maplibre-gl/dist/maplibre-gl.js'), MLCSS=path.resolve('node_modules/maplibre-gl/dist/maplibre-gl.css'), THREEJS='/tmp/three149/package/build/three.min.js';
fs.rmSync(ROOT,{recursive:true,force:true}); fs.mkdirSync(ROOT+'/icons',{recursive:true});
const S=path.resolve('..');
fs.copyFileSync(S+'/gps-pmr.html',ROOT+'/index.html'); fs.copyFileSync(S+'/pwa/sw.js',ROOT+'/sw.js'); fs.copyFileSync(S+'/pwa/manifest.json',ROOT+'/manifest.json');
for(const f of fs.readdirSync(S+'/icons')) fs.copyFileSync(S+'/icons/'+f,ROOT+'/icons/'+f);
const srv=http.createServer((q,r)=>{ const u=decodeURIComponent(q.url.split('?')[0]); const f=path.join(ROOT,u==='/'?'index.html':u); if(!fs.existsSync(f)||fs.statSync(f).isDirectory()){r.writeHead(404);return r.end();} r.writeHead(200,{'content-type':{'.html':'text/html','.js':'text/javascript','.json':'application/json','.png':'image/png'}[path.extname(f)]||'text/plain'}); fs.createReadStream(f).pipe(r); }).listen(PORT);
function enc(pts){ const e=n=>{ n=n<0?~(n<<1):(n<<1); let s=''; while(n>=0x20){ s+=String.fromCharCode((0x20|(n&0x1f))+63); n>>=5; } return s+String.fromCharCode(n+63); }; let la=0,lo=0,o=''; for(const [x,y] of pts){ const a=Math.round(y*1e6),b=Math.round(x*1e6); o+=e(a-la)+e(b-lo); la=a;lo=b; } return o; }
const window__SHAPE=enc([[-0.56,47.47],[-0.5595,47.4703],[-0.559,47.4706]]);
let fails=0; const ok=(c,m,x)=>{ if(!c){fails++;console.log('❌',m,x===undefined?'':JSON.stringify(x));} else console.log('✅',m); };
let threeFail=false, threeHits=[];
async function mockCtx(ctx){ await ctx.route('**/*',async r=>{ const u=r.request().url(); if(u.startsWith('http://localhost:'+PORT)) return r.fallback(); const H={'access-control-allow-origin':'*'};
  if(u.includes('maplibre-gl.js')) return r.fulfill({path:ML,contentType:'application/javascript'}); if(u.includes('maplibre-gl.css')) return r.fulfill({path:MLCSS,contentType:'text/css'});
  if(/three@0\.149\.0\/build\/three\.min\.js/.test(u)){ threeHits.push(u); if(threeFail&&u.includes('unpkg')) return r.abort(); if(threeFail==='all') return r.abort(); return r.fulfill({path:THREEJS,contentType:'application/javascript',headers:H}); }
  if(/valhalla/.test(u)) return r.fulfill({status:200,headers:H,contentType:'application/json',body:JSON.stringify({trip:{summary:{time:300,length:0.4},legs:[{shape:window__SHAPE,maneuvers:[{instruction:'Tout droit',length:0.4,type:1,begin_shape_index:0,end_shape_index:2,street_names:['Rue A']},{instruction:'Arrivé',length:0,type:4,begin_shape_index:2,end_shape_index:2}]}]}})});
  if(/overpass|kumi|coffee/.test(u)) return r.fulfill({status:200,headers:H,contentType:'application/json',body:'{"elements":[]}'});
  return r.fulfill({status:200,contentType:'application/json',headers:H,body:'{"version":8,"sources":{},"layers":[{"id":"bg","type":"background","paint":{"background-color":"#cfd8dc"}}],"elements":[],"results":[],"features":[],"resources":[]}'}); }); }
const open=async(ctx)=>{ const p=await ctx.newPage(); p.errs=[]; p.on('pageerror',e=>p.errs.push(e.message)); await p.goto('http://localhost:'+PORT+'/'); await p.waitForFunction(()=>window.map&&map.getStyle()&&window.Navigation3DAvatar,null,{timeout:20000}); await p.waitForTimeout(1200); return p; };
(async()=>{
  const b=await chromium.launch({args:['--use-gl=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist']});
  const ctx=await b.newContext({viewport:{width:900,height:700},geolocation:{latitude:47.47,longitude:-0.56},permissions:['geolocation']}); await mockCtx(ctx);
  const p=await open(ctx);
  const D=()=>p.evaluate(()=>Navigation3DAvatar.debug());
  ok(!(await D()).layerOn,'avant le guidage : aucun avatar 3D');
  await p.evaluate(()=>{ switchModeTab('wheelchair'); routeTo(47.4706,-0.559,'Test'); }); await p.waitForFunction(()=>!!currentRoute,null,{timeout:10000});
  await p.evaluate(()=>startGuidance(true)); await p.waitForFunction(()=>!!window.THREE,null,{timeout:10000}); await p.waitForTimeout(2200);
  let d=await D(); ok(d.layerOn&&d.mode==='wheelchair'&&d.hasModel,'« Y aller » → avatar 3D fauteuil actif',d);
  ok(await p.evaluate(()=>document.body.classList.contains('av3d-on')),'flèche 2D masquée');
  await p.waitForTimeout(1200);
  const cam=await p.evaluate(()=>({pitch:map.getPitch(),zoom:map.getZoom(),top:map.getPadding().top,h:innerHeight}));
  ok(Math.abs(cam.pitch-52)<2&&Math.abs(cam.zoom-17.5)<0.3&&cam.top>cam.h*0.25,'caméra inclinée 52°, zoom 17,5, centre décalé (padding)',cam);
  const moved=await p.evaluate(()=>Navigation3DAvatar.debug().cur); ok(moved.init&&Math.abs(moved.lat-47.47)<0.01,'l\'avatar suit la position (simulation → onPositionUpdate)',moved);
  for(const m of ['car','bus','tram','wheelchair']){ await p.evaluate(m=>switchModeTab(m),m); await p.waitForTimeout(250); d=await D(); ok(d.mode===m&&d.hasModel&&d.layerOn,'changement de mode en cours de trajet → '+m,d); }
  await p.evaluate(()=>stopGuidance()); await p.waitForTimeout(1200);
  d=await D(); const cam2=await p.evaluate(()=>({pitch:map.getPitch(),top:map.getPadding().top}));
  ok(!d.layerOn&&!d.renderer&&!d.hasModel&&cam2.pitch<1&&cam2.top===0,'arrêt → avatar libéré, caméra à plat',[d,cam2]);
  await p.evaluate(()=>{ EcoGlass.state.manual=true; }); await p.evaluate(()=>{ switchModeTab('car'); routeTo(47.4706,-0.559,'Test'); }); await p.waitForTimeout(800); await p.evaluate(()=>startGuidance(true)); await p.waitForTimeout(1200);
  d=await D(); const cam3=await p.evaluate(()=>({pitch:map.getPitch(),top:map.getPadding().top}));
  ok(!d.layerOn&&d.eco&&await p.evaluate(()=>!!document.querySelector('.nav-arrow-wrap .nav-arrow-mode')&&document.querySelector('.nav-arrow-mode').textContent==='🚗'),'mode Éco pendant le guidage → marqueur 2.5D avec badge du mode',d);
  ok(cam3.pitch>50&&cam3.top===0,'caméra 2.5D conservée (ancien comportement)',cam3);
  await p.evaluate(()=>stopGuidance());
  ok(!p.errs.length,'aucune erreur JS',p.errs);
  await b.close(); srv.close(); console.log(fails?('ÉCHECS: '+fails):'f45 OK'); process.exit(fails?1:0);
})();
