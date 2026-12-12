// Signalement d'obstacle + photo locale + dossier exportable ; verdict « zéro obstacle »
const { chromium } = require('playwright'); const http=require('http'), fs=require('fs'), path=require('path');
const S=path.resolve('..'), ROOT='/tmp/deploy82', PORT=8832;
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
  await ctx.addInitScript(()=>{ try{localStorage.setItem('sb_off','1');}catch{} window.__csp=[]; document.addEventListener('securitypolicyviolation',e=>window.__csp.push(e.violatedDirective+' '+e.blockedURI)); });
  await ctx.route('**/*',async r=>{ const u=r.request().url(); if(u.startsWith('http://localhost:'+PORT)) return r.fallback(); return r.fulfill({status:200,contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:'{"version":8,"sources":{},"layers":[{"id":"bg","type":"background","paint":{"background-color":"#e8edf0"}}],"elements":[],"results":[],"features":[]}'}); });
  const p=await ctx.newPage(); const errs=[]; p.on('pageerror',e=>errs.push(e.message)); p.on('console',m=>{ if(/Content Security Policy|Refused to/i.test(m.text())) errs.push(m.text().slice(0,200)); });
  await p.addInitScript(()=>{});
  await p.goto('http://localhost:'+PORT+'/'); await p.waitForFunction(()=>window.map&&map.getStyle(),null,{timeout:20000}); await p.waitForTimeout(1200);
  // 1) verdict « zéro obstacle » : 3 cas
  const V=await p.evaluate(()=>{ const t=r=>{ const d=document.createElement('div'); d.innerHTML=zeroObstacleVerdict(r); return d.textContent.trim(); };
    return { ok:t({alerts:[],analysis:{slopes:'ok',hazards:'ok',unknownKerbs:0}}), unk:t({alerts:[],analysis:{slopes:'unavailable',hazards:'ok',unknownKerbs:2}}), bad:t({alerts:[{severity:3}],analysis:{slopes:'ok',hazards:'ok',unknownKerbs:0}}), pend:t({alerts:[],analysis:{slopes:'pending',hazards:'ok'}}) }; });
  ok(/vérifié/.test(V.ok),'verdict vert quand tout est vérifié',V.ok);
  ok(/non garanti/.test(V.unk)&&/pentes non analysées/.test(V.unk)&&/2 bordures/.test(V.unk),'verdict « non garanti » avec la raison',V.unk);
  ok(/Pas « zéro obstacle »/.test(V.bad)&&/1 point/.test(V.bad),'verdict rouge si un point dépasse les limites',V.bad);
  ok(V.pend==='','pas de verdict pendant l\'analyse',V.pend);
  // 2) signalement avec photo
  const png=await p.evaluate(()=>{ const c=document.createElement('canvas'); c.width=1600; c.height=1200; const x=c.getContext('2d'); x.fillStyle='#e33'; x.fillRect(0,0,1600,1200); return c.toDataURL('image/png').split(',')[1]; });
  const pr=p.evaluate(()=>reportObstacleAtCenter());
  await p.waitForFunction(()=>document.getElementById('reportDlg').open,null,{timeout:15000});
  await p.setInputFiles('#reportPhoto',{name:'obstacle.png',mimeType:'image/png',buffer:Buffer.from(png,'base64')});
  await p.fill('#reportDesc','Camion garé sur le trottoir'); await p.click('#reportOk'); await pr;
  const id=await p.evaluate(()=>{ const a=JSON.parse(localStorage.getItem('angers_local_obstacles_v1')||'[]'); return a[0]&&a[0].hasPhoto&&a[0].created?a[0].id:null; });
  ok(!!id,'signalement local avec drapeau photo + date de création');
  await p.waitForFunction(async i=>{ try{ return !!(window.PmrTools&&PmrTools.obs&&await PmrTools.obs.getPhoto(i)); }catch{return false;} },id,{timeout:20000});
  const info=await p.evaluate(async i=>{ const d=await PmrTools.obs.getPhoto(i); return { jpeg:/^data:image\/jpeg/.test(d), kb:Math.round(d.length/1024) }; },id);
  ok(info.jpeg&&info.kb<400,'photo réduite en JPEG et stockée localement',info);
  ok(await p.evaluate(()=>!/photo/i.test(localStorage.getItem('angers_local_obstacles_v1').replace(/hasPhoto/g,''))&&localStorage.getItem('angers_local_obstacles_v1').length<2000),'localStorage ne contient pas l\'image');
  // 3) dossier exportable
  await p.click('#settingsBtn'); await p.evaluate(()=>{ document.getElementById('advSettings').open=true; }); await p.click('#dataBtn'); await p.waitForFunction(()=>document.getElementById('dataObsReport'),null,{timeout:20000});
  const [dl]=await Promise.all([p.waitForEvent('download'),p.click('#dataObsReport')]); const html=fs.readFileSync(await dl.path(),'utf8');
  ok(/Véhicule sur trottoir/.test(html)&&/Camion garé/.test(html),'dossier : catégorie et précision',html.slice(0,200));
  ok(/<img[^>]+src="data:image\/jpeg/.test(html)&&/openstreetmap\.org\/\?mlat=/.test(html),'dossier : photo intégrée et lien carte');
  ok(!/sb_key|SECRET/.test(html),'dossier : aucune clé');
  // 4) tout effacer supprime aussi les photos
  p.once('dialog',d=>d.accept()); await p.click('#dataEraseAll'); await p.waitForTimeout(1800); await p.waitForFunction(()=>window.map&&map.getStyle(),null,{timeout:15000});
  const dbs=await p.evaluate(async()=>indexedDB.databases?(await indexedDB.databases()).map(d=>d.name):[]);
  ok(!dbs.includes('gpspmr_obsphotos'),'tout effacer : base de photos supprimée',dbs);
  ok(errs.length===0,'aucune erreur de page',errs);
  await b.close(); srv.close(); console.log(fails?fails+' échec(s)':'OK'); process.exit(fails?1:0);
})();
