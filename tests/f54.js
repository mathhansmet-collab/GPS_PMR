const { chromium } = require('playwright'); const http=require('http'), fs=require('fs'), path=require('path');
const ROOT='/tmp/deploy54', PORT=8780;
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
  await E(()=>{ switchModeTab('wheelchair'); allPlaces.push({id:'t1',cat:'toilet',name:'Toilettes : Cimetière de l\'Est',lat:47.47015,lon:-0.5598,access:'yes',accessLabel:'Accessible',address:'',details:'',features:[]}); routeTo(47.4706,-0.559,'Mairie'); });
  await p.waitForFunction(()=>!!currentRoute,null,{timeout:10000}); await p.waitForTimeout(2500);
  const r=await E(()=>{ const b=document.querySelector('#routeToiletsBar button'); if(!b) return null; const cs=getComputedStyle(b); const rr=b.getBoundingClientRect(), par=b.parentElement.getBoundingClientRect(); return {txt:b.textContent, fits:b.scrollWidth<=b.clientWidth+1&&rr.right<=par.right+1, ws:cs.whiteSpace, lines:Math.round((rr.height-18)/parseFloat(cs.lineHeight)), order:[...document.getElementById('routeBox').children].map(c=>c.id).filter(Boolean)}; });
  ok(r&&/^🚻 1 toilette PMR · Cimetière de l'Est \(\d+ m\)$/.test(r.txt),'texte court sans « Toilettes : » répété',r&&r.txt);
  ok(r&&r.fits&&r.ws==='normal'&&r.lines<=2,'bulle : texte entièrement dans le cadre, retour à la ligne, ≤ 2 lignes',r);
  const o=r&&r.order, ia=o&&o.indexOf('routeAlts'), it=o&&o.indexOf('routeToiletsBar'), ie=o&&o.indexOf('routeElevationBar');
  ok(ia>=0&&it===ia+2&&o[ia+1]==='altCompare'&&it<ie,'bloc toilettes juste sous les cartes d\'itinéraire, avant dénivelé / batterie / météo',o);
  // texte long : pas de débordement
  await E(()=>{ document.querySelector('#routeToiletsBar button').innerHTML='🚻 <b>12 toilettes PMR</b> · la plus proche : Aire de service très longue Boulevard du Maréchal de Lattre de Tassigny (118 m)'; });
  ok(await E(()=>{ const b=document.querySelector('#routeToiletsBar button'); return b.scrollWidth<=b.clientWidth+1&&b.getBoundingClientRect().right<=window.innerWidth; }),'texte très long : reste dans le cadre');
  await E(()=>{ const bal={key:'balanced',label:'Équilibré',ico:'⚖️',lengthM:0,timeSec:60,alerts:[],score:100}; variants.list=[bal,{key:'safe',label:'Plus sûr',ico:'🛡️',lengthM:5,timeSec:90,alerts:[],score:90}]; variants.sel='balanced'; _renderAltsNow(); });
  const alt=await E(()=>[...document.querySelectorAll('#routeAlts .alt-row small')].map(x=>x.textContent));
  console.log('ALTS',JSON.stringify(alt));
  ok(alt.length>0&&alt.every(t=>!/•|selon votre profil|à franchir/.test(t)),'cartes : format court avec « · », sans « selon votre profil » ni « à franchir »',alt);
  ok(alt.some(t=>/^\d+ min · [\d,. ]+ ?(m|km) · Pente (faible|\d+ %)( · \d+ alertes?)?( · \d+ bordures?)?$/.test(t)),'carte Équilibré : « N min · X m · Pente … · N bordure »',alt);
  const tram=await E(()=>{ const v={key:'tram',lengthM:2000,walkM:1200,timeSec:1680,alerts:[{kind:'slope',peak:6},{kind:'x'}]}; const bal={key:'balanced',label:'Équilibré',ico:'⚖️',lengthM:0,timeSec:60,alerts:[],coords:[[0,0],[0,0]],steps:[],score:100}; v.label='Tram + marche'; v.ico='🚊'; v.coords=[[0,0],[0,0]]; v.steps=[]; variants.list=[bal,v]; variants.sel=variants.list[0].key; _renderAltsNow(); return document.querySelector('#routeAlts .alt-row[data-k=tram] .alt-main small').textContent; });
  ok(tram==='28 min · 2,0 km (dont 1,2 km marche) · Pente 6 % · 2 alertes','carte Tram + marche : « 28 min · 2,0 km (dont 1,2 km marche) · Pente 6 % · N alerte »',tram);
  await E(()=>{ batt.pct=null; battLast={km:2,ascentM:0,tour:false,label:'x'}; battRender(); });
  ok(await E(()=>document.body.textContent.includes('Renseignez votre batterie pour vérifier l\'aller-retour.')&&!document.body.textContent.includes('Indiquez votre niveau')),'message batterie raccourci');
  await p.screenshot({path:'/tmp/f54.png'});
  ok(errs.length===0,'aucune erreur JS',errs);
  await b.close(); console.log(fails?('ÉCHECS: '+fails):'TOUT OK'); process.exit(fails?1:0);
})();
