// Assistant de profil en 3 étapes ; profil mémorisé ; expires_at envoyé à Supabase
const { chromium } = require('playwright'); const http=require('http'), fs=require('fs'), path=require('path');
const S=path.resolve('..'), ROOT='/tmp/deploy83', PORT=8833;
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
  await ctx.route('**/*',async r=>{ const u=r.request().url(); if(u.startsWith('http://localhost:'+PORT)) return r.fallback(); return r.fulfill({status:200,contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:'{"version":8,"sources":{},"layers":[{"id":"bg","type":"background","paint":{"background-color":"#e8edf0"}}],"elements":[],"results":[],"features":[]}'}); });
  const p=await ctx.newPage(); const errs=[]; p.on('pageerror',e=>errs.push(e.message)); p.on('console',m=>{ if(/Content Security Policy|Refused to/i.test(m.text())) errs.push(m.text().slice(0,200)); });
  await p.goto('http://localhost:'+PORT+'/'); await p.waitForFunction(()=>window.map&&map.getStyle(),null,{timeout:20000}); await p.waitForTimeout(1200);
  ok(await p.evaluate(()=>profNeeded()),'premier lancement : assistant nécessaire');
  await p.evaluate(()=>openProfWizard()); await p.waitForFunction(()=>document.getElementById('profDlg').open);
  ok(/Étape 1 sur 3/.test(await p.textContent('#profStep')),'étape 1/3');
  await p.click('.prof-opt[data-t="electric"]'); await p.click('#profNext');
  ok(/Étape 2 sur 3/.test(await p.textContent('#profStep')),'étape 2/3 (largeur)');
  await p.fill('#profWidth','62'); await p.click('#profNext');
  ok(/Étape 3 sur 3/.test(await p.textContent('#profStep')),'étape 3/3 (pente)');
  await p.fill('#profSlope','7'); await p.click('#profNext'); await p.waitForTimeout(600);
  const st=await p.evaluate(()=>({ wc:JSON.parse(localStorage.getItem('gps_pmr_wc_settings_v1')), prof:localStorage.getItem('gps_pmr_profile_v1'), onb:localStorage.getItem('gps_pmr_onb_v1'), open:document.getElementById('profDlg').open, w:document.getElementById('wcWidth').value, s:document.getElementById('wcSlope').value, g:getWc() }));
  ok(st.wc.width===62&&st.wc.slope===7&&st.prof==='electric'&&st.onb==='1'&&!st.open,'profil enregistré (largeur 62, pente 7, électrique)',st);
  ok(st.w==='62'&&st.s==='7'&&st.g.maxSlope>0,'champs « Mon fauteuil » synchronisés',st);
  ok(!await p.evaluate(()=>profNeeded()),'assistant non reproposé');
  await p.reload(); await p.waitForFunction(()=>window.map&&map.getStyle(),null,{timeout:20000}); await p.waitForTimeout(800);
  ok(await p.evaluate(()=>profile==='electric'&&document.getElementById('btnElectric').classList.contains('active')),'type de fauteuil conservé après rechargement');
  // « Plus tard » : ne redemande pas, ne change rien
  await p.evaluate(()=>{ localStorage.clear(); }); await p.reload(); await p.waitForFunction(()=>window.map&&map.getStyle(),null,{timeout:20000});
  await p.evaluate(()=>openProfWizard()); await p.click('#profSkip'); await p.waitForTimeout(300);
  ok(await p.evaluate(()=>localStorage.getItem('gps_pmr_wc_settings_v1')===null&&!profNeeded()),'« Plus tard » : rien modifié, plus reproposé');
  // utilisateur déjà configuré : jamais d'assistant
  await p.evaluate(()=>{ localStorage.clear(); localStorage.setItem('gps_pmr_wc_settings_v1','{"width":70,"slope":null,"curb":2}'); });
  ok(!await p.evaluate(()=>profNeeded()),'utilisateur déjà configuré : pas d\'assistant');
  // envoi Supabase : expires_at présent
  let body=null; await ctx.route('https://t.supabase.co/**',async r=>{ const rq=r.request(); if(/reported_obstacles/.test(rq.url())&&rq.method()==='POST') body=rq.postDataJSON(); return r.fulfill({status:201,contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:'[]'}); });
  await p.evaluate(()=>{ localStorage.setItem('sb_url','https://t.supabase.co'); localStorage.setItem('sb_key','x'.repeat(40)); });
  await p.evaluate(()=>reportObstacleAtCenter({desc:'Test',category:'Véhicule sur trottoir'})); await p.waitForTimeout(800);
  ok(body&&/^\d{4}-\d\d-\d\dT/.test(body.expires_at)&&body.description==='Test'&&body.latitude!=null,'obstacle envoyé avec expires_at',body);
  ok(errs.length===0,'aucune erreur de page',errs);
  await b.close(); srv.close(); console.log(fails?fails+' échec(s)':'OK'); process.exit(fails?1:0);
})();
