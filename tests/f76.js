// Barre à 3 boutons + panneau « Options d'affichage » (PC et mobile)
const { chromium } = require('playwright'); const http=require('http'), fs=require('fs'), path=require('path');
const S=path.resolve('..'), ROOT='/tmp/deploy76', PORT=8823, SHOT=process.env.SHOT==='1';
fs.rmSync(ROOT,{recursive:true,force:true}); fs.mkdirSync(ROOT+'/icons',{recursive:true});
fs.copyFileSync(S+'/gps-pmr.html',ROOT+'/index.html'); fs.copyFileSync(S+'/pwa/sw.js',ROOT+'/sw.js'); fs.copyFileSync(S+'/pwa/manifest.json',ROOT+'/manifest.json');
for(const f of fs.readdirSync(S)) if(/\.js$/.test(f)&&!/^(sw)\.js$/.test(f)) fs.copyFileSync(S+'/'+f,ROOT+'/'+f);
fs.cpSync(S+'/vendor',ROOT+'/vendor',{recursive:true}); for(const f of fs.readdirSync(S+'/icons')) fs.copyFileSync(S+'/icons/'+f,ROOT+'/icons/'+f);
const T={'.html':'text/html','.js':'text/javascript','.json':'application/json','.png':'image/png','.css':'text/css'};
const srv=http.createServer((q,r)=>{ const u=decodeURIComponent(q.url.split('?')[0]); const f=path.join(ROOT,u==='/'?'index.html':u); if(!fs.existsSync(f)||fs.statSync(f).isDirectory()){r.writeHead(404);return r.end();} r.writeHead(200,{'content-type':T[path.extname(f)]||'text/plain'}); fs.createReadStream(f).pipe(r); }).listen(PORT);
let fails=0; const ok=(c,m,x)=>{ if(!c){fails++;console.log('❌',m,x===undefined?'':JSON.stringify(x));} else console.log('✅',m); };
const STYLE='{"version":8,"sources":{},"layers":[{"id":"bg","type":"background","paint":{"background-color":"#3a7bd5"}}],"elements":[],"results":[],"features":[]}';
(async()=>{
  const b=await chromium.launch({args:['--use-gl=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist']});
  const ctx=await b.newContext({viewport:{width:1280,height:800},serviceWorkers:'block'});
  await ctx.route('**/*',async r=>{ const u=r.request().url(); if(u.startsWith('http://localhost:'+PORT)) return r.fallback(); return r.fulfill({status:200,contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:STYLE}); });
  const p=await ctx.newPage(); const errs=[]; p.on('pageerror',e=>errs.push(e.message));
  await p.goto('http://localhost:'+PORT+'/'); await p.waitForFunction(()=>window.map&&map.getStyle(),null,{timeout:20000});
  ok(await p.evaluate(()=>!document.getElementById('mapSnap')||!window.__snap),'1er lancement : pas de placeholder');
  await p.evaluate(()=>map.jumpTo({center:[2.3522,48.8566],zoom:13.5})); await p.waitForTimeout(5500);
  const st=await p.evaluate(()=>({cam:JSON.parse(localStorage.getItem('gps_pmr_cam_v1')),snap:(JSON.parse(localStorage.getItem('gps_pmr_snap_v2'))||{}).i?.length}));
  ok(st.cam&&Math.abs(st.cam.c[0]-2.3522)<1e-3&&st.snap>500,'vue et instantané mémorisés',st);
  const dim=await p.evaluate(()=>new Promise(res=>{ const s=JSON.parse(localStorage.getItem('gps_pmr_snap_v2')); const im=new Image(); im.onload=()=>res({w:im.naturalWidth,h:im.naturalHeight,cw:map.getCanvas().width,kb:Math.round(s.i.length/1024)}); im.src=s.i; }));
  ok(dim.w>=Math.min(2200,dim.cw)*0.98,'image mémorisée en pleine définition ('+dim.w+'×'+dim.h+' px pour un canevas de '+dim.cw+', '+dim.kb+' Ko)',dim);
  // rechargement : le placeholder doit être visible dès DOMContentLoaded, la carte naît au bon endroit
  const seen=[]; await p.addInitScript(()=>{ document.addEventListener('DOMContentLoaded',()=>{ const d=document.getElementById('mapSnap'); window.__dcl=d?{cls:d.className,bg:getComputedStyle(d).backgroundImage.slice(0,22),disp:getComputedStyle(d).display}:null; }); });
  await p.reload(); await p.waitForFunction(()=>window.map&&map.getStyle(),null,{timeout:20000});
  const r=await p.evaluate(()=>({dcl:window.__dcl,c:map.getCenter(),z:map.getZoom()}));
  ok(r.dcl&&r.dcl.cls==='on'&&r.dcl.disp==='block'&&/^url\("data:image\/jpeg/.test(r.dcl.bg),'rechargement : image de la carte affichée dès le premier rendu',r.dcl);
  ok(Math.abs(r.c.lng-2.3522)<1e-3&&Math.abs(r.c.lat-48.8566)<1e-3&&Math.abs(r.z-13.5)<0.01,'la carte naît à sa dernière vue (pas à Angers, pas de saut)',r);
  const t0=Date.now(); await p.waitForFunction(()=>!document.getElementById('mapSnap'),null,{timeout:9000}).catch(()=>{}); const gone=Date.now()-t0;
  ok(gone<1500,'image temporaire retirée dès que la vraie carte est dessinée ('+gone+' ms après la carte prête)',gone);
  ok(await p.evaluate(()=>!document.getElementById('mapSnap')),'placeholder retiré quand la vraie carte est prête');
  // anciennes images floues (v1) ou trop petites : jamais affichées, et v1 supprimée
  await p.evaluate(()=>{ const s=JSON.parse(localStorage.getItem('gps_pmr_snap_v2')); localStorage.setItem('gps_pmr_snap_v1',JSON.stringify(s)); s.pw=300; localStorage.setItem('gps_pmr_snap_v2',JSON.stringify(s)); });
  await p.reload(); await p.waitForFunction(()=>window.map&&map.getStyle(),null,{timeout:20000});
  ok(await p.evaluate(()=>!window.__snap),'image trop petite (floue) : jamais affichée');
  await p.waitForTimeout(500); ok(await p.evaluate(()=>localStorage.getItem('gps_pmr_snap_v1')===null),'ancienne clé v1 supprimée');
  // fenêtre de taille différente : pas de placeholder (image décalée)
  await p.setViewportSize({width:1000,height:700}); await p.reload(); await p.waitForFunction(()=>window.map&&map.getStyle());
  ok(await p.evaluate(()=>!window.__snap),'taille de fenêtre différente : pas de placeholder');
  ok(errs.length===0,'aucune erreur de page',errs);
  // lien de suivi : jamais de placeholder ni de vue mémorisée
  await p.setViewportSize({width:1280,height:800}); await p.goto('http://localhost:'+PORT+'/?suivi=abc123'); await p.waitForFunction(()=>window.map&&map.getStyle());
  ok(await p.evaluate(()=>!window.__snap&&Math.abs(map.getCenter().lng-2.3522)>0.5),'lien de suivi : ignore la vue mémorisée');
  await b.close(); srv.close(); console.log(fails?fails+' échec(s)':'OK'); process.exit(fails?1:0);
})();
