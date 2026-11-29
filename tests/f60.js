const { chromium } = require('playwright'); const http=require('http'), fs=require('fs'), path=require('path');
const ROOT='/tmp/deploy60', PORT=8796;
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

const T0=Date.now()+25*60e3;   // départ du tram dans 25 min
const iso=ms=>new Date(ms).toISOString();
const L=(a,b)=>({points:enc([a,b]),precision:6,length:2});
let planUrls=[], planMode='ok', liftDown=false;
const OV={elements:[
 {type:'node',id:1,lat:47.4705,lon:-0.5600,tags:{name:'Gare Test',wheelchair:'yes',kerb:'raised',speech_output:'yes'}},
 {type:'node',id:2,lat:47.4750,lon:-0.5600,tags:{name:'Milieu Test',wheelchair:'yes'}},
 {type:'node',id:3,lat:47.4800,lon:-0.5600,tags:{name:'Hôpital Test',wheelchair:'yes'}},
 {type:'relation',id:100,tags:{route:'tram',ref:'A',colour:'#e11d48',from:'Gare Test',to:'Hôpital Test',network:'Irigo'},members:[{type:'node',ref:1,role:'platform'},{type:'node',ref:2,role:'platform'},{type:'node',ref:3,role:'platform'},{type:'way',ref:9,role:'',geometry:[{lat:47.4705,lon:-0.56},{lat:47.4750,lon:-0.56},{lat:47.4800,lon:-0.56}]}]}]};
function motis(){ return {itineraries:[{duration:1500,startTime:iso(T0-300e3),endTime:iso(T0+900e3),transfers:0,legs:[
  {mode:'WALK',from:{name:'START',lat:47.47,lon:-0.56},to:{name:'Gare Test',lat:47.4705,lon:-0.56},startTime:iso(T0-300e3),endTime:iso(T0-200e3),duration:100,distance:60,legGeometry:L([-0.56,47.47],[-0.56,47.4705])},
  {mode:'TRAM',routeShortName:'A',routeColor:'E11D48',routeTextColor:'FFFFFF',headsign:'Hôpital Test',agencyName:'Irigo',wheelchairAccessible:'ACCESSIBLE',realTime:true,startTime:iso(T0),endTime:iso(T0+400e3),duration:400,
   from:{name:'Gare Test',lat:47.4705,lon:-0.56,departure:iso(T0)},to:{name:'Hôpital Test',lat:47.48,lon:-0.56,arrival:iso(T0+400e3)},intermediateStops:[{name:'Milieu Test',lat:47.475,lon:-0.56,arrival:iso(T0+200e3)}],
   legGeometry:{points:enc([[-0.56,47.4705],[-0.56,47.475],[-0.56,47.48]]),precision:6,length:3}},
  {mode:'WALK',from:{name:'Hôpital Test',lat:47.48,lon:-0.56},to:{name:'END',lat:47.4806,lon:-0.56},startTime:iso(T0+400e3),endTime:iso(T0+520e3),duration:120,distance:70,legGeometry:L([-0.56,47.48],[-0.56,47.4806])}]}]}; }

const LONG='Établissement-Départemental-d-Hébergement-pour-Personnes-Âgées-Dépendantes-Résidence-Les-Hortensias';
const FIX=`<div class="dir-item" id="fx1"><div class="row between"><div class="dir-title">🍽️ ${LONG}</div><span class="sub">1 234 m</span></div>
<div class="row" style="flex-wrap:wrap;gap:5px;"><span class="badge b-yes">♿ Entièrement accessible</span><span class="badge b-gov">🇫🇷 Accèslibre</span><span class="badge b-gov">👥 Vérifié usagers</span></div>
<div class="sub">12 rue de l'Hôtel-de-Ville-Saint-Barthélemy-d'Anjou 49000 Angers • details</div>
<div class="vote-bar"><button class="vote-btn v-yes">🟢 Accessible</button><button class="vote-btn v-lim">🟠 Partiel</button><button class="vote-btn v-no">🔴 Non</button></div>
<div class="row" style="margin-top:2px;"><button style="flex:1;padding:6px;" class="see-btn">📍 Voir</button><button style="flex:1;padding:6px;" class="primary go-btn">♿ Y aller</button><button style="flex:0 0 auto;padding:6px 10px;" class="trip-btn">➕ Étape</button></div>
<div style="border-top:1px solid var(--border);padding-top:6px;"><div class="sub" style="font-weight:700;">📝 VÉRIFIER / NOTER CE LIEU :</div><div class="vote-bar"><button class="vote-btn v-yes">🟢 Accessible</button><button class="vote-btn v-lim">🟠 Partiel</button><button class="vote-btn v-no">🔴 Non</button></div></div>
<button class="primary go-route-btn" style="margin-top:4px;width:100%;">♿ Calculer l'itinéraire</button></div>`;
const MODES={normal:[],large:['large-mode'],glove:['glove-mode'],hc:['hc'],all:['large-mode','glove-mode','hc','txt-xl','big-btn']};
(async()=>{
  const b=await chromium.launch({args:['--use-gl=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist']});
  const ctx=await b.newContext({viewport:{width:360,height:780},deviceScaleFactor:1,isMobile:true,hasTouch:true,geolocation:{latitude:47.47,longitude:-0.56},permissions:['geolocation']}); await mockCtx(ctx);
  await ctx.addInitScript(()=>{ try{ localStorage.setItem('gps_pmr_tuto_v1','1'); }catch{} });
  await ctx.route(/valhalla/,async r=>{ const H={'access-control-allow-origin':'*'}; let j; try{ j=JSON.parse(new URL(r.request().url()).searchParams.get('json')); }catch{ return r.fallback(); } const L=j.locations; if(!L||!L[1]) return r.fallback(); const f=L[0],q=L[1],km=1.2; const shape=enc([[f.lon,f.lat],[q.lon,q.lat]]);
    return r.fulfill({status:200,headers:H,contentType:'application/json',body:JSON.stringify({trip:{summary:{time:900,length:km},legs:[{shape,maneuvers:[{instruction:'Roulez',length:km,type:1,begin_shape_index:0,end_shape_index:1},{instruction:'Vous êtes arrivé',length:0,type:4,begin_shape_index:1,end_shape_index:1}]}]}})}); });
  await ctx.route('**/geo.api.gouv.fr/**',r=>r.fulfill({status:200,contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:'[]'}));
  const p=await ctx.newPage(); await p.goto('http://localhost:'+PORT+'/'); await p.waitForFunction(()=>window.map&&map.getStyle(),null,{timeout:20000}); await p.waitForTimeout(2000);
  await p.evaluate(()=>routeTo(47.4806,-0.56,'Destination')); await p.waitForTimeout(2500);
  await p.evaluate((fx)=>{ const sa=document.querySelector('.scroll-area'); const d=document.createElement('div'); d.id='fxwrap'; d.innerHTML=fx; sa.prepend(d.firstElementChild); },FIX);
  const MEASURE=()=>{ const sb=document.querySelector('.sidebar'); const R=sb.getBoundingClientRect(); const bad=[]; const inScroller=e=>{ for(let a=e.parentElement;a&&a!==sb;a=a.parentElement){ const cs=getComputedStyle(a); if((cs.overflowX==='auto'||cs.overflowX==='scroll')&&a.scrollWidth>a.clientWidth+1&&!a.classList.contains('scroll-area')) return true; } return false; };
    sb.querySelectorAll('*').forEach(e=>{ if(e.closest('[hidden]')||e.closest('.maplibregl-ctrl')) return; const cs=getComputedStyle(e); if(cs.display==='none'||cs.position==='fixed') return; const r=e.getBoundingClientRect(); if(!r.width||!r.height) return; if(inScroller(e)) return; if(r.right>R.right-1+0.5||r.left<R.left-0.5) bad.push((e.id?'#'+e.id:'')+(e.className&&typeof e.className==='string'?'.'+e.className.trim().split(/\s+/)[0]:e.tagName)+' '+Math.round(r.left)+'→'+Math.round(r.right)+' / '+Math.round(R.left)+'→'+Math.round(R.right)); });
    const hs=[...document.querySelectorAll('.sidebar, .scroll-area, .dir-item, .route-planner, #routeBox')].filter(e=>e.scrollWidth>e.clientWidth+1).map(e=>(e.id||e.className.split(' ')[0])+' sw'+e.scrollWidth+'>cw'+e.clientWidth);
    const why=[]; document.querySelectorAll('#tabMap,#routeBox').forEach(c=>{ if(c.scrollWidth<=c.clientWidth+1) return; const cr=c.getBoundingClientRect(); c.querySelectorAll('*').forEach(e=>{ const r=e.getBoundingClientRect(); if(e.scrollWidth>e.clientWidth+1&&e.clientWidth>0&&!['SVG','svg'].includes(e.tagName)&&getComputedStyle(e).overflowX==='visible') why.push(c.id+' > '+e.tagName+'#'+e.id+'.'+(typeof e.className==='string'?e.className.split(' ')[0]:'')+' sw'+e.scrollWidth+'>cw'+e.clientWidth+' '+getComputedStyle(e).whiteSpace); }); });
    return {why:why.slice(0,6),bad:[...new Set(bad)].slice(0,12),hs:[...new Set(hs)],doc:document.documentElement.scrollWidth>innerWidth+1}; };
  let total=0; const report={};
  for(const w of [320,360,375,390]) for(const [mn,cls] of Object.entries(MODES)){
    await p.setViewportSize({width:w,height:780}); await p.evaluate(c=>{ document.body.classList.remove('large-mode','glove-mode','hc','txt-xl','big-btn'); c.forEach(x=>document.body.classList.add(x)); },cls); await p.waitForTimeout(250);
    const m=await p.evaluate(MEASURE); const n=m.bad.length+m.hs.length+(m.doc?1:0); total+=n; if(n) report[w+'/'+mn]=m;
  }
  // popup lieu (MapLibre) + ville
  for(const w of [320,375]){ await p.setViewportSize({width:w,height:780}); await p.evaluate(()=>{ document.body.classList.remove('large-mode','glove-mode','hc'); document.body.classList.add('large-mode','glove-mode'); }); await p.waitForTimeout(200);
    const pop=await p.evaluate((fx)=>{ const el=document.createElement('div'); el.innerHTML=fx; const c=el.firstElementChild; c.style.maxWidth='none'; new maplibregl.Popup({closeOnClick:false}).setLngLat([-0.56,47.47]).setDOMContent(c).addTo(map); const pc=document.querySelector('.maplibregl-popup-content'); const R=pc.getBoundingClientRect(); const badL=[...pc.querySelectorAll('*')].filter(e=>{const r=e.getBoundingClientRect();return r.width&&(r.right>R.right+1.5||r.left<R.left-1.5);}); const bad=badL.length; window.__pb=badL.map(e=>e.className+' '+Math.round(e.getBoundingClientRect().right)+'>'+Math.round(R.right)); document.querySelectorAll('.maplibregl-popup').forEach(e=>e.remove()); return {bad,pb:window.__pb,pw:Math.round(R.width),vw:innerWidth,pOver:R.right>innerWidth||R.left<0}; },FIX); if(pop.bad||pop.pOver){ total+=1; report['popup'+w]=pop; } }
  console.log(JSON.stringify(report,null,1)); console.log('TOTAL',total); await b.close(); process.exit(total?1:0);
})();
