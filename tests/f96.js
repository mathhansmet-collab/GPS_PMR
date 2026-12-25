// Vue « trajet seul » : trajet entier, places PMR + toilettes PMR du trajet, drapeau d'arrivée, menus sans pharmacies/médecins
const { chromium } = require('playwright'); const http=require('http'), fs=require('fs'), path=require('path');
const S=path.resolve('..'), ROOT='/tmp/deploy96', PORT=8896;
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
  const p=await ctx.newPage(); const errs=[]; p.on('console',m=>{ if(/error/i.test(m.type())) console.log('CE',m.text().slice(0,200)); }); p.on('pageerror',e=>errs.push(e.message));

  await p.addInitScript(()=>{ try{localStorage.setItem('sb_off','1'); localStorage.setItem('gps_pmr_onb_v1','1');}catch{} });
  await p.goto('http://localhost:'+PORT+'/'); await p.waitForFunction(()=>window.map&&map.getStyle(),null,{timeout:20000}); await p.waitForTimeout(2500);
  await p.evaluate(()=>closeTuto&&closeTuto());
  const co=[[-0.5600,47.4700],[-0.5580,47.4702],[-0.5560,47.4704],[-0.5540,47.4706],[-0.5520,47.4708]];
  const R=await p.evaluate(co=>{
    const mk=(id,cat,lat,lon)=>({id,cat,name:id,lat,lon,access:'yes',address:'',details:'',features:[]});
    allPlaces=[mk('pk_on','parking',47.4703,-0.5570),mk('pk_off','parking',47.4800,-0.5570),mk('t_on','toilet',47.4707,-0.5530),mk('t_off','toilet',47.4600,-0.5530),mk('r_on','restaurant',47.4703,-0.5570),mk('ph','pharmacy',47.4703,-0.5560)];
    visibleLayers.restaurant=true;
    const src=(map.getSource('parkings'));
    renderMapSourcesAndLayersNow();
    return {before:{pk:map.getSource('parkings')._data?1:0}};
  },co);
  await p.waitForTimeout(800);
  const ids=async()=>{ await p.evaluate(()=>map.jumpTo({center:[-0.556,47.472],zoom:15.5})); await p.waitForTimeout(1500); return p.evaluate(()=>({pk:[...new Set(map.querySourceFeatures('parkings').map(f=>f.properties.id))].sort(),po:[...new Set(map.querySourceFeatures('pois').map(f=>f.properties.id))].sort()})); };
  let A=await ids(); ok(A.pk.length===2&&A.po.includes('r_on'),'avant trajet : tout est affiché',A);
  await p.evaluate(co=>{ currentRoute={coords:co,destLat:47.4708,destLon:-0.5520,destName:'Gare'}; findToiletsAlongRoute(co); placePin('dest',47.4708,-0.5520,'Gare'); },co); await p.waitForTimeout(1200);
  A=await ids();
  ok(A.pk.join()==='pk_on'&&A.po.join()==='t_on','trajet : seules la place PMR et les toilettes PMR du tracé restent',A);
  const V=await p.evaluate(()=>({rf:document.body.classList.contains('rf-on'),btn:!document.getElementById('rfBtn').hidden,txt:document.getElementById('rfBtn').textContent}));
  ok(V.rf&&V.btn,'bouton « Autres lieux » visible',V);
  await p.evaluate(()=>{ map.addSource&&0; });
  const F=await p.evaluate(()=>{ const f=document.querySelector('.dest-flag'); return f?{aria:f.getAttribute('aria-label'),svg:!!f.querySelector('svg'),w:f.getBoundingClientRect().width}:null; });
  ok(F&&/Gare/.test(F.aria)&&F.svg&&F.w>=40,'drapeau d\'arrivée affiché',F);
  ok(!(await p.evaluate(()=>!!document.querySelector('.route-pin[style*="255, 59, 48"]'))),'ancienne épingle « B » remplacée');
  // bascule
  await p.evaluate(()=>rfToggle()); await p.waitForTimeout(800); A=await ids();
  ok(A.pk.length===2&&A.po.includes('r_on')&&!A.po.includes('ph'),'« Autres lieux : affichés » rétablit les lieux (sans pharmacie)',A);
  await p.evaluate(()=>rfToggle());
  // couches transport masquées pendant la vue
  const L=await p.evaluate(()=>{ const o={}; for(const id of ['bus-lines-layer','tram-lines','works-layer']){ if(map.getLayer(id)) o[id]=map.getLayoutProperty(id,'visibility'); } return o; });
  ok(Object.values(L).every(v=>v==='none'),'transports et chantiers masqués pendant la vue trajet',L);
  // menus
  const M=await p.evaluate(()=>({txt:document.body.innerText,chips:[...document.querySelectorAll('[data-layer]')].map(b=>b.dataset.layer),dir:[...document.querySelectorAll('#dirCatChips .chip')].map(b=>b.textContent.trim()),slots:SLOT_DEFS.map(d=>d.id)}));
  ok(!M.chips.includes('pharmacy')&&!M.chips.includes('medical'),'couches : plus de pharmacies ni médecins',M.chips);
  ok(!M.dir.some(t=>/Pharmac|Médecin/.test(t)),'annuaire : plus de catégories pharmacies/médecins',M.dir);
  ok(M.slots.join()==='home,work','favoris : Maison et Travail seulement',M.slots);
  ok(!(await p.evaluate(()=>[...document.querySelectorAll('button')].some(b=>/Pharmacie|Médecin/.test(b.textContent)))),'aucun bouton Pharmacie / Médecin dans les menus');
  ok(errs.length===0,'aucune erreur de page',errs);
  await b.close(); srv.close(); console.log(fails?fails+' échec(s)':'OK'); process.exit(fails?1:0);
})();
