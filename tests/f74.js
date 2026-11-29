// Version construite (www/ avec app.<hash>.js externe) : démarrage, service worker, hors-ligne
const { chromium } = require('playwright'); const http=require('http'), fs=require('fs'), path=require('path');
const ROOT=process.env.WWW||'/tmp/bt/www', PORT=8814;
const T={'.html':'text/html','.js':'text/javascript','.json':'application/json','.png':'image/png','.css':'text/css'};
const srv=http.createServer((q,r)=>{ const u=decodeURIComponent(q.url.split('?')[0]); const f=path.join(ROOT,u==='/'?'index.html':u); if(!fs.existsSync(f)||fs.statSync(f).isDirectory()){r.statusCode=404;return r.end();} r.setHeader('content-type',T[path.extname(f)]||'application/octet-stream'); r.end(fs.readFileSync(f)); }).listen(PORT);
let fails=0; const ok=(c,m,x)=>{ if(!c){fails++;console.log('❌',m,x===undefined?'':JSON.stringify(x));} else console.log('✅',m); };
(async()=>{
  const b=await chromium.launch({args:['--use-gl=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist']});
  const ctx=await b.newContext({viewport:{width:1280,height:800}});
  await ctx.route('**/*',async r=>{ const u=r.request().url(); if(u.startsWith('http://localhost:'+PORT)) return r.fallback(); return r.fulfill({status:200,contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:'{"version":8,"sources":{},"layers":[{"id":"bg","type":"background","paint":{"background-color":"#e8edf0"}}],"elements":[],"results":[],"features":[]}'}); });
  const p=await ctx.newPage(); const errs=[]; p.on('pageerror',e=>errs.push(e.message));
  const appFile=fs.readdirSync(ROOT).find(f=>/^app\.[0-9a-f]{10}\.js$/.test(f));
  ok(!!appFile,'app.<empreinte>.js présent'); ok(Math.max(0,...[...fs.readFileSync(ROOT+'/index.html','utf8').matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m=>m[1].length))<50000,'plus de gros script dans index.html');
  await p.goto('http://localhost:'+PORT+'/'); await p.waitForFunction(()=>window.map&&map.getStyle(),null,{timeout:20000});
  ok(true,'carte prête'); ok(await p.evaluate(()=>typeof toggleEcoGlass==='function'&&typeof DiagPanel==='object'),'globales (onclick) intactes');
  await p.waitForFunction(()=>navigator.serviceWorker.controller||navigator.serviceWorker.ready.then(()=>true),null,{timeout:15000}); await p.waitForTimeout(2500);
  const cached=await p.evaluate(async f=>{ const ks=await caches.keys(); for(const k of ks){ if(await (await caches.open(k)).match(f)) return k; } return null; },appFile);
  ok(!!cached,'app.js mis en cache par le SW',cached);
  const cssFile=fs.readdirSync(ROOT).find(f=>/^styles\.[0-9a-f]{10}\.css$/.test(f)); ok(!!cssFile&&/rel="stylesheet" href="styles\./.test(fs.readFileSync(ROOT+'/index.html','utf8')),'styles.<empreinte>.css présent et référencé');
  ok(!!await p.evaluate(async f=>{ for(const k of await caches.keys()) if(await (await caches.open(k)).match(f)) return k; return null; },cssFile),'styles.css mis en cache par le SW');
  await ctx.setOffline(true); await p.reload(); await p.waitForFunction(()=>window.map&&map.getStyle(),null,{timeout:20000}); ok(true,'rechargement hors-ligne : carte prête');
  ok(errs.length===0,'aucune erreur de page',errs); await b.close(); srv.close(); console.log(fails?fails+' échec(s)':'OK'); process.exit(fails?1:0);
})();
