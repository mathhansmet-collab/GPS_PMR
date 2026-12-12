// Étape 3 : risque de glissade (météo + surface + pente), préréglage Accompagnateur, photo d'entrée compressée
const { chromium } = require('playwright'); const http=require('http'), fs=require('fs'), path=require('path');
const S=path.resolve('..'), ROOT='/tmp/deploy92', PORT=8842;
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
  const seen=[]; let proxyMode='ok';
  await ctx.route('**/*',async r=>{ const rq=r.request(), u=rq.url(); if(u.startsWith('http://localhost:'+PORT)) return r.fallback();
    seen.push({u,h:rq.headers()}); if(/valhalla/.test(u)) return r.fulfill({status:200,contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:JSON.stringify({trip:{legs:[],summary:{length:1,time:60}}})});
    if(/^https:\/\/corsproxy\.io\//.test(u)) return proxyMode==='ok'?r.fulfill({status:200,contentType:'application/octet-stream',headers:{'access-control-allow-origin':'*'},body:'PROXY'}):r.fulfill({status:429,body:'no'});
    if(/feed\.example\.org/.test(u)) return r.abort('failed');
    return r.fulfill({status:200,contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:'{"version":8,"sources":{},"layers":[{"id":"bg","type":"background","paint":{"background-color":"#e8edf0"}}],"elements":[],"results":[],"features":[]}'}); });
  const p=await ctx.newPage(); const errs=[]; p.on('pageerror',e=>errs.push(e.message));
  await p.addInitScript(()=>{ try{localStorage.setItem('sb_off','1'); localStorage.setItem('gps_pmr_onb_v1','1');}catch{} });
  await p.goto('http://localhost:'+PORT+'/'); await p.waitForFunction(()=>window.map&&map.getStyle(),null,{timeout:20000}); await p.waitForTimeout(2500);
  await p.evaluate(()=>{ closeTuto&&closeTuto(); switchTab('directory'); });
  // préréglages
  const P=await p.evaluate(()=>{ const o={}; for(const r of ['manual','companion','electric']){ setRole(r); const w=getWc(); o[r]={sl:w.maxSlope,cu:w.maxCurb,mg:w.widthMargin,role:localStorage.getItem('gps_pmr_role'),act:document.querySelector('#btn'+r[0].toUpperCase()+r.slice(1)).classList.contains('active'),pr:document.querySelector('#btn'+r[0].toUpperCase()+r.slice(1)).getAttribute('aria-pressed')}; } return o; });
  ok(P.manual.sl===4&&P.manual.cu===2&&P.manual.act&&P.manual.pr==='true','manuel seul : 4 % / 2 cm',P.manual);
  ok(P.companion.sl===7&&P.companion.cu===4&&P.companion.act,'manuel + aide : 7 % / 4 cm',P.companion);
  ok(P.electric.sl===9&&P.electric.cu===5&&P.electric.mg===10&&P.electric.act,'électrique : 9 % / 5 cm / marge largeur',P.electric);
  // curseurs
  const S=await p.evaluate(()=>{ setRole('manual'); const r=document.getElementById('wcSlopeR'); r.value='6.5'; r.dispatchEvent(new Event('input')); r.dispatchEvent(new Event('change')); const c=document.getElementById('wcCurbR'); c.value='3'; c.dispatchEvent(new Event('input')); c.dispatchEvent(new Event('change')); const w=document.getElementById('wcWidthR'); w.value='80'; w.dispatchEvent(new Event('input')); w.dispatchEvent(new Event('change'));
    const g=getWc(); return { sl:g.maxSlope, cu:g.maxCurb, wd:g.width, out:document.getElementById('wcSlopeOut').textContent, minH:document.getElementById('wcSlopeR').getBoundingClientRect().height }; });
  ok(S.sl===6.5&&S.cu===3&&S.wd===80&&S.out==='6.5','curseurs pente / bordure / largeur appliqués',S);
  ok(S.minH>=44,'curseur ≥ 44 px de haut',S.minH);
  // exclusion stricte
  const pen=async()=>{ seen.length=0; await p.evaluate(()=>callValhalla([-0.55,47.47],47.48,-0.56,8,null,'wheelchair').catch(()=>null)); await p.waitForTimeout(300); const u=seen.map(x=>x.u).find(x=>/valhalla.*json=/.test(x)); return u?JSON.parse(decodeURIComponent(u.split('json=')[1])).costing_options.pedestrian.step_penalty:null; };
  const pen0=await pen(); await p.evaluate(()=>{ const c=document.getElementById('wcStrict'); c.checked=true; c.dispatchEvent(new Event('change')); }); const pen1=await pen();
  ok(pen0>0&&pen0<100000&&pen1===100000,'exclusion stricte : pénalité d\'escalier maximale',{pen0,pen1});
  const A=await p.evaluate(()=>{ let calls=0; const old=routeTo; window.routeTo=function(){calls++;}; const rt={destLat:47.48,destLon:-0.56,destName:'x',alerts:[{kind:'steps',severity:3,lat:47.471,lon:-0.551},{kind:'curb',severity:2,lat:47.472,lon:-0.552},{kind:'narrow',severity:3,lat:47.473,lon:-0.553}]};
    currentRoute=rt; strictAutoAvoid(rt); strictAutoAvoid(rt); strictAutoAvoid(rt); const o={calls,avoid:strictAvoid.length,left:rt.strictLeft}; window.routeTo=old; return o; });
  ok(A.calls===2&&A.avoid===2&&A.left===2,'recalcul auto limité à 2 tentatives, points évités (escalier + bordure seulement)',A);
  const V=await p.evaluate(()=>zeroObstacleVerdict({analysis:{slopes:'ok',hazards:'ok',unknownKerbs:0},alerts:[{severity:3,kind:'steps'}],strictLeft:1})); ok(/Exclusion stricte/.test(V),'verdict « exclusion stricte » si un obstacle subsiste');
  await p.evaluate(()=>{ const c=document.getElementById('wcStrict'); c.checked=false; c.dispatchEvent(new Event('change')); });
  // classifyOsm : marge électrique + dévers
  const C=await p.evaluate(()=>{ const coords=[[-0.55,47.47],[-0.549,47.471]]; const geo=makeRouteGeo(coords); const el=[{type:'way',center:{lat:47.4705,lon:-0.5495},tags:{highway:'footway',width:'0.75'}},{type:'way',center:{lat:47.4707,lon:-0.5493},tags:{highway:'footway','incline:across':'2.5%'}}];
    setRole('manual'); const m=classifyOsm(el,geo,getWc()).alerts.map(a=>a.kind); setRole('electric'); const e=classifyOsm(el,geo,Object.assign(getWc(),{width:60})).alerts.map(a=>a.kind); const e2=classifyOsm(el,geo,Object.assign(getWc(),{width:60})).alerts; return {m,e}; });
  ok(!C.m.includes('cross')&&C.e.includes('cross'),'dévers 2,5 % : ignoré en manuel, signalé en électrique',C);
  ok(C.e.includes('narrow'),'passage 75 cm / fauteuil 60 cm : signalé en électrique (marge +10 cm)',C);
  // note de test : texte par défaut au premier lancement
  ok(errs.length===0,'aucune erreur de page',errs);
  await b.close(); srv.close(); console.log(fails?fails+' échec(s)':'OK'); process.exit(fails?1:0);
})();
