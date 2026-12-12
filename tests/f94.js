// Étape 3 : risque de glissade (météo + surface + pente), préréglage Accompagnateur, photo d'entrée compressée
const { chromium } = require('playwright'); const http=require('http'), fs=require('fs'), path=require('path');
const S=path.resolve('..'), ROOT='/tmp/deploy94', PORT=8844;
fs.rmSync(ROOT,{recursive:true,force:true}); fs.mkdirSync(ROOT+'/icons',{recursive:true});
fs.copyFileSync(S+'/gps-pmr.html',ROOT+'/index.html'); fs.copyFileSync(S+'/pwa/sw.js',ROOT+'/sw.js'); fs.copyFileSync(S+'/pwa/manifest.json',ROOT+'/manifest.json');
for(const f of fs.readdirSync(S)) if(/\.js$/.test(f)&&!/^(sw)\.js$/.test(f)) fs.copyFileSync(S+'/'+f,ROOT+'/'+f);
fs.cpSync(S+'/vendor',ROOT+'/vendor',{recursive:true}); for(const f of fs.readdirSync(S+'/icons')) fs.copyFileSync(S+'/icons/'+f,ROOT+'/icons/'+f);
const T={'.html':'text/html','.js':'text/javascript','.json':'application/json','.png':'image/png','.css':'text/css'};
const srv=http.createServer((q,r)=>{ const u=decodeURIComponent(q.url.split('?')[0]); const f=path.join(ROOT,u==='/'?'index.html':u); if(!fs.existsSync(f)||fs.statSync(f).isDirectory()){r.statusCode=404;return r.end();} r.setHeader('content-type',T[path.extname(f)]||'application/octet-stream'); r.end(fs.readFileSync(f)); }).listen(PORT);
let fails=0; const ok=(c,m,x)=>{ if(!c){fails++;console.log('❌',m,x===undefined?'':JSON.stringify(x).slice(0,500));} else console.log('✅',m); };
(async()=>{
  const b=await chromium.launch({args:['--use-gl=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist']});
  const ctx=await b.newContext({viewport:{width:1280,height:800},serviceWorkers:'block',acceptDownloads:true});
  await ctx.addInitScript(()=>{ window.__csp=[]; document.addEventListener('securitypolicyviolation',e=>window.__csp.push(e.violatedDirective+' '+e.blockedURI)); });
  const ovq=[]; const seen=[]; let proxyMode='ok';
  await ctx.route('**/*',async r=>{ const rq=r.request(), u=rq.url(); if(u.startsWith('http://localhost:'+PORT)) return r.fallback();
    seen.push({u,h:rq.headers()}); if(/valhalla/.test(u)) return r.fulfill({status:200,contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:JSON.stringify({trip:{legs:[],summary:{length:1,time:60}}})});
    if(/^https:\/\/corsproxy\.io\//.test(u)) return proxyMode==='ok'?r.fulfill({status:200,contentType:'application/octet-stream',headers:{'access-control-allow-origin':'*'},body:'PROXY'}):r.fulfill({status:429,body:'no'});
    if(/overpass|dresel|vk\.com/.test(u)){ let q=''; try{ q=decodeURIComponent((rq.postData()||'').replace(/^data=/,'')); }catch{} const els=[]; if(/bench/.test(q)) els.push({type:'node',id:1,lat:47.4702,lon:-0.5498,tags:{amenity:'bench'}},{type:'node',id:2,lat:47.4709,lon:-0.5492,tags:{highway:'bus_stop',bench:'yes'}}); if(/shelter/.test(q)) els.push({type:'node',id:3,lat:47.4706,lon:-0.5495,tags:{amenity:'shelter',name:'Abri bus'}}); ovq.push(q); return r.fulfill({status:200,contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:JSON.stringify({elements:els})}); }
    if(/feed\.example\.org/.test(u)) return r.abort('failed');
    return r.fulfill({status:200,contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:'{"version":8,"sources":{},"layers":[{"id":"bg","type":"background","paint":{"background-color":"#e8edf0"}}],"elements":[],"results":[],"features":[]}'}); });
  const p=await ctx.newPage(); const errs=[]; p.on('pageerror',e=>errs.push(e.message));
  await p.addInitScript(()=>{ try{localStorage.setItem('sb_off','1'); localStorage.setItem('gps_pmr_onb_v1','1');}catch{} });
  await p.goto('http://localhost:'+PORT+'/'); await p.waitForFunction(()=>window.map&&map.getStyle(),null,{timeout:20000}); await p.waitForTimeout(2500);
  await p.evaluate(()=>closeTuto&&closeTuto());
  // --- éclairage
  const N=await p.evaluate(()=>({n:isNightNow(new Date(2026,11,12,21,0)),n2:isNightNow(new Date(2026,11,12,6,59)),d:isNightNow(new Date(2026,11,12,12,0)),d2:isNightNow(new Date(2026,11,12,7,0))}));
  ok(N.n&&N.n2&&!N.d&&!N.d2,'nuit = 20 h – 7 h',N);
  const lit=async mode=>{ await p.evaluate(m=>{ localStorage.setItem('gps_pmr_lit_mode',m); },mode); const n=seen.length; await p.evaluate(()=>callValhalla([-0.55,47.47],47.48,-0.56,8,null,'wheelchair').catch(()=>null)); await p.waitForTimeout(300);
    const u=seen.slice(n).map(x=>x.u).find(x=>/valhalla.*json=/.test(x)); return u?JSON.parse(decodeURIComponent(u.split('json=')[1])).costing_options.pedestrian.use_lit:'?'; };
  ok(await lit('always')===1,'« toujours » : use_lit = 1 transmis à Valhalla');
  ok(await lit('never')===undefined,'« jamais » : use_lit absent');
  const L=await p.evaluate(()=>{ localStorage.setItem('gps_pmr_lit_mode','always'); litSync(); return { st:document.getElementById('litState').textContent, sel:document.getElementById('litMode').value, h:document.getElementById('litMode').getBoundingClientRect().height }; });
  ok(L.sel==='always'&&L.st==='oui','sélecteur et état synchronisés',L);
  // --- chips mobilier
  const C=await p.evaluate(()=>{ const b=document.getElementById('chipBench'), s=document.getElementById('chipShelter'); const o={off:[b.getAttribute('aria-pressed'),s.getAttribute('aria-pressed')]}; b.click(); s.click(); o.on=[b.getAttribute('aria-pressed'),s.getAttribute('aria-pressed'),b.classList.contains('active')]; o.ls=localStorage.getItem('gps_pmr_comfort_poi'); return o; });
  ok(C.off.join()==='false,false'&&C.on.join()==='true,true,true'&&/"bench":true/.test(C.ls),'puces Bancs / Abris : aria-pressed et mémorisation',C);
  await p.evaluate(()=>{ map.jumpTo({center:[-0.5495,47.4706],zoom:16.5}); }); await p.waitForTimeout(3500);
  const M=await p.evaluate(()=>({n:COMFORT.feats.size,src:!!map.getSource('comfort-poi'),lay:!!map.getLayer('comfort-poi-layer'),shown:map.querySourceFeatures('comfort-poi').length}));
  ok(M.n===3&&M.src&&M.lay&&M.shown>=3,'bancs et abris chargés et affichés sur la carte',M);
  await p.evaluate(()=>document.getElementById('chipShelter').click()); await p.waitForTimeout(300);
  ok(await p.evaluate(()=>comfortFC().features.length>0&&comfortFC().features.every(f=>f.properties.kind==='bench')),'abris masqués quand la puce est coupée');
  await p.evaluate(()=>document.getElementById('chipShelter').click());
  // --- le long du trajet
  const co=[[-0.55,47.47],[-0.5496,47.4704],[-0.5492,47.4708],[-0.5488,47.4712]];
  const T=await p.evaluate(async c=>{ currentRoute={coords:c,destLat:47.4712,destLon:-0.5488,destName:'x'}; await comfortAlongRoute(c); return document.getElementById('routeComfortBar').textContent; },co);
  ok(/2 bancs/.test(T)&&/1 abri/.test(T)&&/40 m du tracé/.test(T),'résumé le long du trajet',T);
  ok(ovq.some(q=>/around:40/.test(q)&&/amenity"="bench/.test(q)),'requête Overpass ciblée sur le corridor');
  ok(await p.evaluate(()=>document.getElementById('routeComfortBar').getAttribute('role')==='status'),'zone annoncée (role=status)');
  ok(errs.length===0,'aucune erreur de page',errs);
  await b.close(); srv.close(); console.log(fails?fails+' échec(s)':'OK'); process.exit(fails?1:0);
})();
