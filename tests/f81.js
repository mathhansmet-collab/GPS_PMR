// Barre à 3 boutons + panneau « Options d'affichage » (PC et mobile)
const { chromium } = require('playwright'); const http=require('http'), fs=require('fs'), path=require('path');
const S=path.resolve('..'), ROOT='/tmp/deploy81', PORT=8831, SHOT=process.env.SHOT==='1';
fs.rmSync(ROOT,{recursive:true,force:true}); fs.mkdirSync(ROOT+'/icons',{recursive:true});
fs.copyFileSync(S+'/gps-pmr.html',ROOT+'/index.html'); fs.copyFileSync(S+'/pwa/sw.js',ROOT+'/sw.js'); fs.copyFileSync(S+'/pwa/manifest.json',ROOT+'/manifest.json');
for(const f of fs.readdirSync(S)) if(/\.js$/.test(f)&&!/^(sw)\.js$/.test(f)) fs.copyFileSync(S+'/'+f,ROOT+'/'+f);
fs.cpSync(S+'/vendor',ROOT+'/vendor',{recursive:true}); for(const f of fs.readdirSync(S+'/icons')) fs.copyFileSync(S+'/icons/'+f,ROOT+'/icons/'+f);
const T={'.html':'text/html','.js':'text/javascript','.json':'application/json','.png':'image/png','.css':'text/css'};
const srv=http.createServer((q,r)=>{ const u=decodeURIComponent(q.url.split('?')[0]); const f=path.join(ROOT,u==='/'?'index.html':u); if(!fs.existsSync(f)||fs.statSync(f).isDirectory()){r.writeHead(404);return r.end();} r.writeHead(200,{'content-type':T[path.extname(f)]||'text/plain'}); fs.createReadStream(f).pipe(r); }).listen(PORT);
let fails=0; const ok=(c,m,x)=>{ if(!c){fails++;console.log('❌',m,x===undefined?'':JSON.stringify(x));} else console.log('✅',m); };
(async()=>{
  const b=await chromium.launch({args:['--use-gl=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist']});
  const ctx=await b.newContext({viewport:{width:1280,height:800},serviceWorkers:'block'});
  let ovCalls=0;
  await ctx.route('**/*',async r=>{ const u=r.request().url(); if(u.startsWith('http://localhost:'+PORT)) return r.fallback();
    if(/overpass|ovp\.dresel|maps\.mail\.ru/.test(u)){ ovCalls++; await new Promise(x=>setTimeout(x,8000)); return r.fulfill({status:200,contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:'{"elements":[]}'}); }
    return r.fulfill({status:200,contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:'{"version":8,"sources":{},"layers":[{"id":"bg","type":"background","paint":{"background-color":"#e8edf0"}}],"elements":[],"results":[],"features":[]}'}); });
  const p=await ctx.newPage(); const errs=[]; p.on('pageerror',e=>errs.push(e.message));
  await p.goto('http://localhost:'+PORT+'/'); await p.waitForFunction(()=>window.map&&map.getStyle(),null,{timeout:20000}); await p.waitForTimeout(800);
  // Copie périmée (48 h) en cache : doit être fusionnée tout de suite, sans attendre un Overpass qui met 8 s
  const r=await p.evaluate(async()=>{
    const g=PMR_CFG.cell, i=Math.floor(-0.5632/g), j=Math.floor(47.4784/g);
    const feat={type:'Feature',geometry:{type:'Point',coordinates:[-0.5632,47.4784]},properties:{id:'osm:node/999001',kind:'ramp',src:'osm',name:'rampe test'}};
    const c=await caches.open(PMR_CFG.cacheName); await c.put(new Request('https://gps-pmr.local/pmr/'+encodeURIComponent('osm/'+i+'_'+j)),new Response(JSON.stringify({ts:Date.now()-48*3600e3,feats:[feat]})));
    const t=performance.now(); const out=await Promise.race([PmrDataUpdater.loadCells([[i,j]],{}).then(()=>'done'),new Promise(r=>setTimeout(()=>r('timeout'),3000))]);
    return {ms:Math.round(performance.now()-t),out,has:PmrDataUpdater.store.has('osm:node/999001')};
  });
  ok(r.has&&r.ms<2500,'données périmées : affichées en '+r.ms+' ms sans attendre Overpass (8 s)',r);
  ok(ovCalls>=1,'rafraîchissement lancé en arrière-plan ('+ovCalls+' requête(s))');
  // IndexedDB préchargé : zone de la dernière vue lue au démarrage
  const k=await p.evaluate(()=>typeof ZoneIDB.preload==='function'); ok(k,'ZoneIDB.preload disponible');
  ok(errs.length===0,'aucune erreur de page',errs);
  await b.close(); srv.close(); console.log(fails?fails+' échec(s)':'OK'); process.exit(fails?1:0);
})();
