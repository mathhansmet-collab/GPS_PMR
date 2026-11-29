const { chromium } = require('playwright'); const http=require('http'), fs=require('fs'), path=require('path');
const ROOT='/tmp/deploy57', PORT=8792;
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
  // ---------- 1. Batterie : écouteurs capteurs / GPS ----------
  const bat=await p.evaluate(async()=>{
    const log=[]; const add=window.addEventListener.bind(window), rem=window.removeEventListener.bind(window);
    window.addEventListener=(t,f,o)=>{ if(/device(motion|orientation)/.test(t)) log.push('+'+t); return add(t,f,o); };
    window.removeEventListener=(t,f,o)=>{ if(/device(motion|orientation)/.test(t)) log.push('-'+t); return rem(t,f,o); };
    const out={};
    // boussole : un seul écouteur
    compassStarted=false; out.dbg=[typeof startCompass, 'ondeviceorientationabsolute' in window]; try{ DeviceOrientationEvent.requestPermission=async()=>'granted'; await startCompass(); }catch(e){ out.err=String(e); } out.compass=log.filter(x=>x[0]=='+').slice();
    stopCompass(); log.length=0;
    // mouvement : attaché seulement en roulant
    bumpOn=true; isNavigating=true; activeTransportTab='wheelchair'; simActive=false;
    lastSpeed=0; bumpGateSync(); out.stopped=bumpAttached;
    lastSpeed=1.2; bumpGateSync(); out.rolling=bumpAttached;
    lastSpeed=0; bumpGateSync(); out.stoppedAgain=bumpAttached;
    lastSpeed=1.2; activeTransportTab='car'; bumpGateSync(); out.car=bumpAttached;
    activeTransportTab='wheelchair'; lastSpeed=1.2; bumpGateSync(); out.again=bumpAttached;
    // fréquence : 10 événements en 20 ms → 1 seul compté
    let n=0; const real=bumpBucket; bumpBucket=null; bumpLastEv=0;
    for(let i=0;i<10;i++) bumpHandle({acceleration:{x:1,y:1,z:1}}); out.bucketN=bumpBucket&&bumpBucket.n;
    bumpDetach(); isNavigating=false; bumpOn=false;
    // GPS puissance
    gpsWatchArgs=gpsWatchArgs||[()=>{},()=>{},{enableHighAccuracy:true}]; const o0=gpsWatchArgs[2].enableHighAccuracy;
    gpsSetPower(false); out.low=gpsWatchArgs[2].enableHighAccuracy; gpsSetPower(true); out.high=gpsWatchArgs[2].enableHighAccuracy;
    return out; });
  ok(bat.compass.length===1,'boussole : un seul écouteur',bat);
  ok(bat.stopped===false&&bat.rolling===true&&bat.stoppedAgain===false,'capteur de mouvement : retiré à l\'arrêt, actif en roulant',bat);
  ok(bat.car===false&&bat.again===true,'capteur de mouvement : retiré en voiture, rétabli en fauteuil',bat);
  ok(bat.bucketN===1,'capteur de mouvement : 10 évts en rafale → 1 échantillon (≤ 20 Hz)',bat.bucketN);
  ok(bat.low===false&&bat.high===true,'GPS : basse consommation hors guidage, haute précision en guidage',bat);
  // ---------- 2. Clavier : indicateur de focus visible ----------
  await p.evaluate(()=>{ switchModeTab('wheelchair'); document.activeElement&&document.activeElement.blur(); window.scrollTo(0,0); });
  const bad=[]; let seen=new Set();
  for(let i=0;i<90;i++){
    await p.keyboard.press('Tab');
    const r=await p.evaluate(()=>{ const e=document.activeElement; if(!e||e===document.body) return null; const cs=getComputedStyle(e), r=e.getBoundingClientRect();
      const vis=r.width>0&&r.height>0&&cs.visibility!=='hidden'; const out=cs.outlineStyle!=='none'&&parseFloat(cs.outlineWidth)>=2&&cs.outlineColor!=='rgba(0, 0, 0, 0)';
      const sh=cs.boxShadow&&cs.boxShadow!=='none'; const brd=false;
      return {id:e.id||e.className||e.tagName, name:(e.getAttribute('aria-label')||e.textContent||'').trim().slice(0,30), vis, ok:out||sh, w:Math.round(r.width), h:Math.round(r.height)}; });
    if(!r) continue; const k=r.id+'|'+r.name; if(seen.has(k)) break; seen.add(k);
    if(r.vis&&!r.ok) bad.push(r);
  }
  console.log('éléments parcourus au clavier :',seen.size);
  ok(bad.length===0,'focus clavier visible sur tous les éléments parcourus',bad.slice(0,8));
  // ---------- 3. Mode gants : cibles tactiles + contraste ----------
  await p.evaluate(()=>{ document.activeElement&&document.activeElement.blur(); if(!document.body.classList.contains('glove-mode')) gloveToggle(); });
  await p.waitForTimeout(500);
  const small=await p.evaluate(()=>{ const out=[]; for(const e of document.querySelectorAll('button,a[href],input:not([type=hidden]),select,[role=tab],[role=button]')){ let r=e.getBoundingClientRect(); const cs=getComputedStyle(e); if((e.type==='checkbox'||e.type==='radio')&&e.closest('label')) r=e.closest('label').getBoundingClientRect(); if(e.tagName==='A'&&(e.closest('.maplibregl-ctrl-attrib')||(e.parentElement&&e.parentElement.textContent.trim().length>e.textContent.trim().length+12))) continue;
      if(r.width===0||r.height===0||cs.visibility==='hidden'||cs.display==='none'||e.closest('[hidden]')) continue; if(r.bottom<0||r.top>innerHeight*3) continue;
      if(Math.min(r.width,r.height)<44) out.push((e.id||e.className||e.tagName)+' '+Math.round(r.width)+'×'+Math.round(r.height)+' '+e.outerHTML.slice(0,90).replace(/\s+/g,' ')); } return out; });
  ok(small.length===0,'mode gants : aucune cible tactile < 44 px',small.slice(0,10));
  const ratio=await p.evaluate(()=>{ const toRGB=c=>{ const m=c.match(/[\d.]+/g).map(Number); return {r:m[0],g:m[1],b:m[2],a:m[3]===undefined?1:m[3]}; };
    const lum=({r,g,b})=>{ const f=v=>{v/=255;return v<=0.03928?v/12.92:Math.pow((v+0.055)/1.055,2.4)}; return 0.2126*f(r)+0.7152*f(g)+0.0722*f(b); };
    const over=(fg,bg)=>({r:fg.r*fg.a+bg.r*(1-fg.a),g:fg.g*fg.a+bg.g*(1-fg.a),b:fg.b*fg.a+bg.b*(1-fg.a),a:1});
    const bgOf=e=>{ let layers=[]; for(let x=e;x;x=x.parentElement){ const c=toRGB(getComputedStyle(x).backgroundColor); if(c.a>0) layers.push(c); if(c.a>=1) break; } let base={r:255,g:255,b:255,a:1}; for(const l of layers.reverse()) base=over(l,base); return base; };
    const res=[]; for(const e of document.querySelectorAll('#gloveCtl button,.hud button,.toolbar button,#modeTabWheelchair,#modeTabCar,#destInput,#routeAlts .alt-main,.pk-actions button')){ const r=e.getBoundingClientRect(); if(!r.width||!r.height) continue; const cs=getComputedStyle(e); const bg=bgOf(e), fg=over(toRGB(cs.color),bg); const L1=lum(fg),L2=lum(bg); const cr=(Math.max(L1,L2)+0.05)/(Math.min(L1,L2)+0.05); const big=parseFloat(cs.fontSize)>=24||(parseFloat(cs.fontSize)>=18.66&&parseInt(cs.fontWeight)>=700);
      if(cr<(big?3:4.5)) res.push((e.id||e.className)+' '+cr.toFixed(2)+':1 '+cs.fontSize); } return res; });
  ok(ratio.length===0,'mode gants : contraste ≥ 4,5:1 (3:1 gros texte) sur les boutons principaux (couleur de fond calculée, verre approximé)',ratio.slice(0,10));
  const inc=await p.evaluate(async()=>{ const r=await axe.run(document,{runOnly:['color-contrast']}); return {viol:r.violations.length, incomplete:r.incomplete.reduce((n,v)=>n+v.nodes.length,0), ex:r.incomplete.flatMap(v=>v.nodes.slice(0,4).map(n=>n.target.join(' ')))}; });
  console.log('axe contraste (mode gants) : violations',inc.viol,'· non déterminés (verre / dégradés)',inc.incomplete, inc.ex.slice(0,4));
  ok(inc.viol===0,'axe : 0 violation de contraste en mode gants',inc);
  ok(errs.length===0,'pas d\'erreur JS',errs.slice(0,3));
  await b.close(); process.exit(fails?1:0);
})();
