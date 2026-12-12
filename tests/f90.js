// Étape 3 : risque de glissade (météo + surface + pente), préréglage Accompagnateur, photo d'entrée compressée
const { chromium } = require('playwright'); const http=require('http'), fs=require('fs'), path=require('path');
const S=path.resolve('..'), ROOT='/tmp/deploy90', PORT=8840;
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
  await p.addInitScript(()=>{ try{localStorage.setItem('sb_off','1'); localStorage.setItem('gps_pmr_consent_v1','1'); localStorage.setItem('gps_pmr_onb_v1','1'); }catch{} });
  await p.goto('http://localhost:'+PORT+'/'); await p.waitForFunction(()=>window.map&&map.getStyle(),null,{timeout:20000}); await p.waitForTimeout(2500);
  // --- Accompagnateur
  const base=await p.evaluate(()=>{ localStorage.setItem('gps_pmr_role','manual'); return getWc().maxCurb; });
  const comp=await p.evaluate(()=>{ localStorage.setItem('gps_pmr_role','companion'); return { c:getWc().maxCurb, on:companionOn() }; });
  ok(comp.on&&comp.c===base+3,'Accompagnateur : tolérance de bordure +3 cm',{base,comp});
  const payload=async role=>{ await p.evaluate(r=>localStorage.setItem('gps_pmr_role',r),role); const n=seen.length;
    await p.evaluate(()=>callValhalla([-0.55,47.47],47.48,-0.56,10,null,'wheelchair').catch(()=>null)); await p.waitForTimeout(300);
    const u=seen.slice(n).map(x=>x.u).find(x=>/valhalla/.test(x)); return u?JSON.parse(decodeURIComponent(u.split('json=')[1])).costing_options.pedestrian:null; };
  const pc=await payload('companion'), pm=await payload('manual');
  ok(pc&&pc.use_hills===0&&pc.max_grade===8,'Accompagnateur : longues pentes pénalisées (use_hills 0, pente max plafonnée)',pc);
  ok(pm&&pm.use_hills>0&&pm.max_grade===10,'hors Accompagnateur : réglage inchangé',pm);
  await p.evaluate(()=>localStorage.setItem('gps_pmr_role','manual'));
  // --- Risque de glissade
  const R=await p.evaluate(()=>{
    const coords=[[-0.55,47.47],[-0.5496,47.4704],[-0.5492,47.4708],[-0.5488,47.4712]];
    const route={coords}; lastSlope={coords,ds:[0,55,110,165],zs:[0,3,6,9]};        // ≈ 7,5 %
    PmrDataUpdater.store.set('t1',{type:'Feature',properties:{id:'t1',kind:'sidewalk',surface:'sett',status:'ok',known:true},geometry:{type:'LineString',coordinates:[[-0.5496,47.4704],[-0.5492,47.4708]]}});
    PmrDataUpdater.store.set('t2',{type:'Feature',properties:{id:'t2',kind:'sidewalk',surface:'asphalt',status:'ok',known:true},geometry:{type:'LineString',coordinates:[[-0.55,47.47],[-0.5496,47.4704]]}});
    const hits=slipSurfaceHits(route);
    const flat=(lastSlope={coords,ds:[0,55,110,165],zs:[0,1,2,3]},slipSurfaceHits(route).length);
    lastSlope={coords,ds:[0,55,110,165],zs:[0,3,6,9]};
    return { n:hits.length, g:hits[0]&&hits[0].grade, label:hits[0]&&hits[0].label, dry:evaluateSlipRisk(false,false,hits), wet:evaluateSlipRisk(true,false,hits), ice:evaluateSlipRisk(false,true,hits), flat,
      wood:(PmrDataUpdater.store.set('t3',{type:'Feature',properties:{id:'t3',kind:'sidewalk',surface:'wood',status:'ok',known:true},geometry:{type:'LineString',coordinates:[[-0.5492,47.4708],[-0.5488,47.4712]]}}), slipSurfaceHits(route).length) }; });
  ok(R.n===1&&R.g>5&&R.label==='des pavés','seul le revêtement glissant sur pente > 5 % est retenu (asphalte ignoré)',R);
  ok(R.dry===null,'sol sec : pas d\'alerte');
  ok(R.wet&&R.wet.level==='warn'&&/Risque de glissade/.test(R.wet.text),'pluie + pavés + pente : « Risque de glissade »',R.wet);
  ok(R.ice&&R.ice.level==='bad','verglas : niveau rouge');
  ok(R.flat===0,'pavés mais pente ≤ 5 % : pas d\'alerte');
  ok(R.wood===2,'bois pris en compte',R.wood);
  // bandeau
  const ban=await p.evaluate(()=>{ currentRoute={coords:lastSlope.coords,destLat:47.4712,destLon:-0.5488,destName:'x'}; lastWeather={t:8,rain:true,snow:false,wind:5,dir:null,ts:Date.now()}; updateSlipBanner(); return document.getElementById('slipBar').textContent; });
  ok(/Risque de glissade/.test(ban),'bandeau affiché',ban);
  // --- compression photo
  const th=await p.evaluate(async()=>{ const c=document.createElement('canvas'); c.width=2400; c.height=1600; const g=c.getContext('2d'); for(let i=0;i<60;i++){ g.fillStyle='hsl('+i*6+',70%,50%)'; g.fillRect(i*40,(i%8)*200,200,200); }
    const blob=await new Promise(r=>c.toBlob(r,'image/png')); const f=new File([blob],'e.png',{type:'image/png'});
    const d=await compressThumb(f,400,0.6); const im=new Image(); await new Promise(r=>{im.onload=r; im.src=d;}); return { w:im.naturalWidth, h:im.naturalHeight, jpeg:/^data:image\/jpeg/.test(d), kb:Math.round(d.length/1024), orig:Math.round(blob.size/1024) }; });
  ok(th.w===400&&th.h===267&&th.jpeg&&th.kb<60&&th.kb<th.orig/5,'photo réduite à 400 px max en JPEG',th);
  // --- entrée avec photo
  const en=await p.evaluate(async()=>{ currentRoute={coords:[[-0.55,47.47],[-0.5488,47.4712]],destLat:47.4712,destLon:-0.5488,destName:'Mairie'}; userPos={lat:47.4711,lon:-0.5489}; entOpen();
    const c=document.createElement('canvas'); c.width=1200; c.height=800; c.getContext('2d').fillRect(0,0,50,50); const blob=await new Promise(r=>c.toBlob(r,'image/png')); const dt=new DataTransfer(); dt.items.add(new File([blob],'a.png',{type:'image/png'}));
    const inp=document.getElementById('entPhoto'); inp.files=dt.files; await entPhotoPick(inp); const shown=!document.getElementById('entPhotoPrev').hidden;
    entSave('map'); const st=JSON.parse(localStorage.getItem('gps_pmr_entrances_v1')||'[]'); return { shown, n:st.length, ph:st[0]&&/^data:image\/jpeg/.test(st[0].photo||''), len:st[0]&&st[0].photo.length }; });
  ok(en.shown&&en.n===1&&en.ph&&en.len<80000,'photo d\'entrée compressée avant stockage local',en);
  const re=await p.evaluate(()=>{ entOpen(); return { prev:!document.getElementById('entPhotoPrev').hidden }; }); ok(re.prev,'photo ré-affichée à la réouverture');
  ok(errs.length===0,'aucune erreur de page',errs);
  await b.close(); srv.close(); console.log(fails?fails+' échec(s)':'OK'); process.exit(fails?1:0);
})();
