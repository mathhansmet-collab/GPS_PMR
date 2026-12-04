// Audit : validation des envois Supabase (sbClean), délai maximal des requêtes
const { chromium } = require('playwright'); const http=require('http'), fs=require('fs'), path=require('path');
const S=path.resolve('..'), ROOT='/tmp/deployA2', PORT=8842;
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
  const reqs=[]; ctx.on('request',q=>{ const u=q.url(); if(!u.startsWith('http://localhost:'+PORT)) reqs.push(u.replace(/\?.*/,'').slice(0,90)); });
  const p=await ctx.newPage(); const errs=[]; p.on('pageerror',e=>errs.push(e.message)); p.on('console',m=>{ if(/Content Security Policy|Refused to/i.test(m.text())) errs.push(m.text().slice(0,200)); });
  await p.setViewportSize({width:390,height:844}); const c=await ctx.newCDPSession(p); await c.send('Emulation.setCPUThrottlingRate',{rate:4});
  const t0=Date.now(); await p.goto('http://localhost:'+PORT+'/'); await p.waitForFunction(()=>window.map&&map.loaded&&map.getStyle(),null,{timeout:60000}); const tMap=Date.now()-t0; await p.waitForTimeout(6000);
  const m=await p.evaluate(()=>({res:performance.getEntriesByType('resource').map(r=>[r.name.replace(location.origin,''),Math.round(r.duration),r.transferSize]).filter(x=>x[1]>150).slice(0,12), long:performance.getEntriesByType('longtask').map(x=>Math.round(x.duration))}));
  console.log('map prêt (CPU x4):',tMap,'ms'); console.log(JSON.stringify(m)); const cnt={}; reqs.forEach(u=>{ const h=u.split('/')[2]; cnt[h]=(cnt[h]||0)+1; }); console.log('requêtes externes au démarrage:',JSON.stringify(cnt)); console.log(reqs.slice(0,25).join('\n'));
  await b.close(); srv.close(); process.exit(0);
})();
