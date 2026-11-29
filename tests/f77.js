// Rechargement instantané (version construite + service worker) : page servie depuis le cache même si le réseau est très lent
const { chromium } = require('playwright'); const http=require('http'), fs=require('fs'), path=require('path');
const ROOT=process.env.WWW||'/tmp/bt/www', PORT=8824; let DELAY=0, EXTRA='';
const T={'.html':'text/html','.js':'text/javascript','.json':'application/json','.png':'image/png','.css':'text/css'};
const srv=http.createServer((q,r)=>{ const u=decodeURIComponent(q.url.split('?')[0]); const f=path.join(ROOT,u==='/'?'index.html':u); if(!fs.existsSync(f)||fs.statSync(f).isDirectory()){r.statusCode=404;return r.end();} r.setHeader('content-type',T[path.extname(f)]||'application/octet-stream'); const body=fs.readFileSync(f); const go=()=>{ if(path.basename(f)==='index.html'&&EXTRA){ r.setHeader('etag','"x'+EXTRA.length+'"'); return r.end(body.toString()+EXTRA); } r.end(body); }; if(DELAY&&/\.(html|js|css)$/.test(f)&&!/sw\.js$/.test(f)) setTimeout(go,DELAY); else go(); }).listen(PORT);
let fails=0; const ok=(c,m,x)=>{ if(!c){fails++;console.log('❌',m,x===undefined?'':JSON.stringify(x));} else console.log('✅',m); };
(async()=>{
  const b=await chromium.launch({args:['--use-gl=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist']});
  const ctx=await b.newContext({viewport:{width:1280,height:800}});
  await ctx.route('**/*',async r=>{ const u=r.request().url(); if(u.startsWith('http://localhost:'+PORT)) return r.fallback(); return r.fulfill({status:200,contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:'{"version":8,"sources":{},"layers":[{"id":"bg","type":"background","paint":{"background-color":"#e8edf0"}}],"elements":[],"results":[],"features":[]}'}); });
  const p=await ctx.newPage(); const errs=[]; p.on('pageerror',e=>errs.push(e.message));
  await p.goto('http://localhost:'+PORT+'/'); await p.waitForFunction(()=>window.map&&map.getStyle(),null,{timeout:20000});
  await p.evaluate(()=>navigator.serviceWorker.ready); await p.waitForTimeout(2500);
  await p.reload(); await p.waitForFunction(()=>navigator.serviceWorker.controller,null,{timeout:10000}); await p.waitForFunction(()=>window.map&&map.getStyle());
  DELAY=4000;                                                   // réseau très lent
  const t0=Date.now(); await p.reload({waitUntil:'domcontentloaded'}); const dcl=Date.now()-t0;
  ok(dcl<2000,`réseau à 4 s : page affichée depuis le cache en ${dcl} ms`,dcl);
  await p.waitForFunction(()=>window.map&&map.getStyle(),null,{timeout:20000}); const tm=Date.now()-t0;
  ok(tm<3500,`carte prête en ${tm} ms malgré le réseau lent`,tm);
  // nouvelle version publiée : prévenue par un message, activée au rechargement suivant
  EXTRA='\n<!-- v2 -->'; DELAY=0; await p.addInitScript(()=>{ window.__upd=false; try{ navigator.serviceWorker.addEventListener('message',e=>{ if(e.data&&e.data.type==='APP_UPDATE_READY') window.__upd=true; }); }catch{} });
  await p.reload(); await p.waitForFunction(()=>window.__upd===true,null,{timeout:9000}).catch(()=>{}); ok(await p.evaluate(()=>window.__upd),'nouvelle version détectée en arrière-plan (message APP_UPDATE_READY)');
  await p.waitForTimeout(500);
  const html=await p.evaluate(async()=>{ const r=await fetch('/'); return (await r.text()).includes('<!-- v2 -->'); }); ok(html,'copie en cache mise à jour pour le prochain lancement');
  ok(errs.length===0,'aucune erreur de page',errs); await b.close(); srv.close(); console.log(fails?fails+' échec(s)':'OK'); process.exit(fails?1:0);
})();
