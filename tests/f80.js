// Barre à 3 boutons + panneau « Options d'affichage » (PC et mobile)
const { chromium } = require('playwright'); const http=require('http'), fs=require('fs'), path=require('path');
const S=path.resolve('..'), ROOT='/tmp/deploy80', PORT=8827, SHOT=process.env.SHOT==='1';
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
    await ctx.route('**/*',async r=>{ const u=r.request().url(); if(u.startsWith('http://localhost:'+PORT)) return r.fallback(); return r.fulfill({status:200,contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:'{"version":8,"sources":{},"layers":[{"id":"bg","type":"background","paint":{"background-color":"#e8edf0"}}],"elements":[],"results":[],"features":[]}'}); });
  const p=await ctx.newPage(); const errs=[]; p.on('pageerror',e=>errs.push(e.message));
  await p.goto('http://localhost:'+PORT+'/'); await p.waitForFunction(()=>window.map&&map.getStyle(),null,{timeout:20000}); await p.waitForTimeout(800);
  const f=await p.evaluate(()=>{ const y=new Date().getFullYear(); return { none:placeFreshHTML({}), old:placeFreshHTML({chk:'2019-05-12'}), ok:placeFreshHTML({chk:(y)+'-01-15'}), month:placeFreshHTML({chk:'2024-03'}), bad:placeFreshHTML({chk:'abc'}) }; });
  ok(/data-fresh="unknown"/.test(f.none)&&/data-fresh="unknown"/.test(f.bad),'fiche : date inconnue signalée',f);
  ok(/data-fresh="old"/.test(f.old)&&/mai 2019/.test(f.old)&&/à vérifier sur place/.test(f.old),'fiche : information ancienne (> 2 ans) → à vérifier sur place',f.old);
  ok(/data-fresh="ok"/.test(f.ok)&&/janvier/.test(f.ok),'fiche : information récente → date affichée',f.ok);
  ok(/data-fresh/.test(await p.evaluate(()=>placeSheetHTML({name:'T',cat:'restaurant',lat:47,lon:-0.5,id:'x',al:{},features:[],chk:'2020-01-01'}))),'placeSheetHTML intègre la fraîcheur');
  // coupure réseau sans pack : conseil affiché une seule fois
  await p.evaluate(()=>{ window.__t=[]; const o=navToast; window.navToast=function(m){ window.__t.push(m); }; });
  await ctx.setOffline(true); await p.waitForTimeout(800);
  const t=await p.evaluate(()=>window.__t.slice()); ok(t.length===1&&/pack ville/.test(t[0]),'hors ligne sans pack : conseil « pack ville » (1 fois)',t);
  await ctx.setOffline(false); await p.waitForTimeout(300); await ctx.setOffline(true); await p.waitForTimeout(500);
  ok((await p.evaluate(()=>window.__t.length))===1,'pas de répétition à la coupure suivante');
  ok(errs.length===0,'aucune erreur de page',errs);
  await b.close(); srv.close(); console.log(fails?fails+' échec(s)':'OK'); process.exit(fails?1:0);
})();
