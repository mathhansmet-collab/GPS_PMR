const { chromium } = require('playwright'); const http=require('http'), fs=require('fs'), path=require('path');
const ROOT='/tmp/deploy46', PORT=8772, SHOT=process.env.SHOT==='1';
const ML=path.resolve('node_modules/maplibre-gl/dist/maplibre-gl.js'), MLCSS=path.resolve('node_modules/maplibre-gl/dist/maplibre-gl.css'), THREEJS='/tmp/three149/package/build/three.min.js';
fs.rmSync(ROOT,{recursive:true,force:true}); fs.mkdirSync(ROOT+'/icons',{recursive:true});
const S=path.resolve('..');
fs.copyFileSync(S+'/gps-pmr.html',ROOT+'/index.html'); fs.copyFileSync(S+'/pwa/sw.js',ROOT+'/sw.js'); fs.copyFileSync(S+'/pwa/manifest.json',ROOT+'/manifest.json');
for(const f of fs.readdirSync(S+'/icons')) fs.copyFileSync(S+'/icons/'+f,ROOT+'/icons/'+f);
const srv=http.createServer((q,r)=>{ const u=decodeURIComponent(q.url.split('?')[0]); const f=path.join(ROOT,u==='/'?'index.html':u); if(!fs.existsSync(f)||fs.statSync(f).isDirectory()){r.writeHead(404);return r.end();} r.writeHead(200,{'content-type':{'.html':'text/html','.js':'text/javascript','.json':'application/json','.png':'image/png'}[path.extname(f)]||'text/plain'}); fs.createReadStream(f).pipe(r); }).listen(PORT);
function enc(pts){ const e=n=>{ n=n<0?~(n<<1):(n<<1); let s=''; while(n>=0x20){ s+=String.fromCharCode((0x20|(n&0x1f))+63); n>>=5; } return s+String.fromCharCode(n+63); }; let la=0,lo=0,o=''; for(const [x,y] of pts){ const a=Math.round(y*1e6),b=Math.round(x*1e6); o+=e(a-la)+e(b-lo); la=a;lo=b; } return o; }
const window__SHAPE=enc([[-0.56,47.47],[-0.5595,47.4703],[-0.559,47.4706]]);
let irigoHits=[], irigoMode='ok'; let fails=0; const ok=(c,m,x)=>{ if(!c){fails++;console.log('❌',m,x===undefined?'':JSON.stringify(x));} else console.log('✅',m); };
let threeFail=false, threeHits=[];
async function mockCtx(ctx){ await ctx.route('**/*',async r=>{ const u=r.request().url(); if(u.startsWith('http://localhost:'+PORT)) return r.fallback(); const H={'access-control-allow-origin':'*'};
  if(u.includes('maplibre-gl.js')) return r.fulfill({path:ML,contentType:'application/javascript'}); if(u.includes('maplibre-gl.css')) return r.fulfill({path:MLCSS,contentType:'text/css'});
  if(/three@0\.149\.0\/build\/three\.min\.js/.test(u)){ threeHits.push(u); if(threeFail&&u.includes('unpkg')) return r.abort(); if(threeFail==='all') return r.abort(); return r.fulfill({path:THREEJS,contentType:'application/javascript',headers:H}); }
  if(/bus-tram-position-tr/.test(u)){ irigoHits.push(u); if(irigoMode==='fail') return r.fulfill({status:500,headers:H,body:'x'}); const off=+(new URL(u).searchParams.get('offset')||0); return r.fulfill({status:200,headers:H,contentType:'application/json',body:JSON.stringify({total_count:2,results: off? [] : [{coordonnees:{lon:-0.5563,lat:47.4738},mnemoligne:'A',nomligne:'Ligne A',dest:'Roseraie <b>x</b>',cap:90,idvehicule:'T12'},{coordonnees:{lon:-0.55,lat:47.47},mnemoligne:'6',dest:'Gare',cap:10},{coordonnees:null,mnemoligne:'9'}]})}); }
  if(/valhalla/.test(u)) return r.fulfill({status:200,headers:H,contentType:'application/json',body:JSON.stringify({trip:{summary:{time:300,length:0.4},legs:[{shape:window__SHAPE,maneuvers:[{instruction:'Tout droit',length:0.4,type:1,begin_shape_index:0,end_shape_index:2,street_names:['Rue A']},{instruction:'Arrivé',length:0,type:4,begin_shape_index:2,end_shape_index:2}]}]}})});
  if(/overpass|kumi|coffee/.test(u)) return r.fulfill({status:200,headers:H,contentType:'application/json',body:'{"elements":[]}'});
  return r.fulfill({status:200,contentType:'application/json',headers:H,body:'{"version":8,"sources":{},"layers":[{"id":"bg","type":"background","paint":{"background-color":"#cfd8dc"}}],"elements":[],"results":[],"features":[],"resources":[]}'}); }); }
const open=async(ctx)=>{ const p=await ctx.newPage(); p.errs=[]; p.on('pageerror',e=>p.errs.push(e.message)); await p.goto('http://localhost:'+PORT+'/'); await p.waitForFunction(()=>window.map&&map.getStyle()&&window.Navigation3DAvatar,null,{timeout:20000}); await p.waitForTimeout(1200); return p; };
(async()=>{
  const b=await chromium.launch({args:['--use-gl=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist']});
  const ctx=await b.newContext({viewport:{width:900,height:700},geolocation:{latitude:47.4738,longitude:-0.5563},permissions:['geolocation']}); await mockCtx(ctx);
  let p=await open(ctx);
  await p.evaluate(()=>{ map.jumpTo({center:[-0.5563,47.4738],zoom:14}); if(!visibleLayers.rt) toggleMapLayer('rt',document.querySelector('[data-layer=rt]')); rtSetCity('Angers'); });
  await p.waitForFunction(()=>map.getSource('rt-vehicles')&&map.getSource('rt-vehicles').serialize().data&&map.getSource('rt-vehicles').serialize().data.features&&map.getSource('rt-vehicles').serialize().data.features.length>0,null,{timeout:15000}).catch(()=>{});
  const f=await p.evaluate(()=>map.getSource('rt-vehicles').serialize().data.features.map(x=>x.properties));
  ok(irigoHits.length>=1&&/data\.angers\.fr/.test(irigoHits[0]),'Angers : flux JSON data.angers.fr interrogé (aucun GTFS-RT, aucun relais)',irigoHits[0]);
  ok(f.length===2,'2 véhicules valides (enregistrement sans coordonnées ignoré)',f.length);
  ok(f[0].route==='A'&&f[0].dest.includes('Roseraie')&&f[0].bearing===90&&f[0].wc==='yes'&&f[0].inf===1,'ligne, destination, cap, accessibilité déduite',f[0]);
  const info=await p.evaluate(()=>gid('rtInfo').textContent); ok(/Irigo/.test(info)&&/2 véhicules/.test(info),'bandeau : réseau Irigo, 2 véhicules',info);
  ok(await p.evaluate(()=>irigoVehicles([{coordonnees:{lat:'x',lon:1}},{coordonnees:[47.1,-0.5]}]).length===1),'valeurs invalides rejetées, tableau [lat,lon] accepté');
  ok(!p.errs.length,'aucune erreur JS',p.errs);
  // panne du flux → badge statique, plus de message d'erreur bloquant
  irigoMode='fail'; const ctx2=await b.newContext({viewport:{width:900,height:700},geolocation:{latitude:47.4738,longitude:-0.5563},permissions:['geolocation']}); await mockCtx(ctx2);
  p=await open(ctx2);
  await p.evaluate(()=>{ CONFIG.rtPollMs=50; map.jumpTo({center:[-0.5563,47.4738],zoom:14}); if(!visibleLayers.rt) toggleMapLayer('rt',document.querySelector('[data-layer=rt]')); rtSetCity('Angers'); RT.fails=2; });
  await p.waitForFunction(()=>/Horaires théoriques/.test(gid('rtInfo').textContent),null,{timeout:20000}).catch(()=>{});
  const t=await p.evaluate(()=>({i:gid('rtInfo').textContent,tram:visibleLayers.tram,bus:visibleLayers.bus}));
  ok(/Horaires théoriques • Arrêts PMR affichés/.test(t.i)&&!/indisponible/.test(t.i)&&t.tram&&t.bus,'flux en panne → badge « Horaires théoriques » + lignes/arrêts affichés',t);
  // Service Worker : temps réel en réseau seul
  const sw=fs.readFileSync(S+'/pwa/sw.js','utf8'); const m=/const isRealtime = u =>([\s\S]*?);\nconst/.exec(sw); const isRt=eval('(u =>'+m[1]+')');
  const U=x=>new URL(x);
  ok(isRt(U('https://data.angers.fr/api/explore/v2.1/catalog/datasets/bus-tram-position-tr/records?limit=100')),'SW : positions Irigo = Network-Only');
  ok(isRt(U('https://valhalla1.openstreetmap.de/route?json=1'))&&isRt(U('https://api.open-meteo.com/v1/forecast'))&&isRt(U('https://abc.supabase.co/rest/v1/x'))&&isRt(U('https://x.org/gtfs-rt/vehicle-positions.pb')),'SW : Valhalla, météo, Supabase, GTFS-RT = Network-Only');
  ok(!isRt(U('https://tabular-api.data.gouv.fr/api/resources/x'))&&!isRt(U('https://transport.data.gouv.fr/api/datasets'))&&!isRt(U('https://data.angers.fr/api/explore/v2.1/catalog/datasets/arrets/records')),'SW : données PMR statiques restent en réseau d\'abord');
  ok(!p.errs.length,'aucune erreur JS',p.errs);
  await b.close(); srv.close(); console.log(fails?('ÉCHECS: '+fails):'f46 OK'); process.exit(fails?1:0);
})();
