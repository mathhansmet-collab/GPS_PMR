// Audit : validation des envois Supabase (sbClean), délai maximal des requêtes
const { chromium } = require('playwright'); const http=require('http'), fs=require('fs'), path=require('path');
const S=path.resolve('..'), ROOT='/tmp/deployA1', PORT=8841;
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
  const sizes=[[320,568],[360,640],[390,844],[430,932],[768,1024],[1280,800],[1920,1080]];
  for(const [w,h] of sizes){ await p.setViewportSize({width:w,height:h}); await p.goto('about:blank'); const t0=Date.now(); await p.goto('http://localhost:'+PORT+'/'); await p.waitForFunction(()=>window.map&&map.getStyle(),null,{timeout:30000}); await p.waitForTimeout(2500);
    try{ await p.click('#profSkip',{timeout:1500}); }catch{} try{ await p.click('#tutoSkip',{timeout:800}); }catch{}
    const r=await p.evaluate(()=>{ const o={}; const de=document.documentElement; o.hscroll=de.scrollWidth>innerWidth+1; o.vscroll=de.scrollHeight>innerHeight+1;
      const bad=[]; document.querySelectorAll('body *').forEach(e=>{ const cs=getComputedStyle(e); if(cs.display==='none'||cs.visibility==='hidden')return; const r=e.getBoundingClientRect(); if(r.width===0||r.height===0)return; if(e.closest('.maplibregl-canvas-container,.maplibregl-map>canvas,dialog:not([open]),[hidden]'))return; if((r.right>innerWidth+2||r.left<-2)&&cs.position!=='fixed'&&!e.closest('[style*="overflow"]'))bad.push((e.id||e.className||e.tagName).toString().slice(0,40)+':'+Math.round(r.left)+'-'+Math.round(r.right)); }); o.bad=[...new Set(bad)].slice(0,8);
      const small=[]; document.querySelectorAll('button,a[href],input,select,[role=button]').forEach(e=>{ const r=e.getBoundingClientRect(); const cs=getComputedStyle(e); if(cs.display==='none'||cs.visibility==='hidden'||r.width===0)return; if(e.closest('[hidden],dialog:not([open]),.maplibregl-ctrl-attrib'))return; if(r.width<32||r.height<32)small.push((e.id||e.getAttribute('aria-label')||e.className||e.tagName).toString().slice(0,30)+' '+Math.round(r.width)+'x'+Math.round(r.height)); }); o.small=[...new Set(small)].slice(0,10);
      const nav=performance.getEntriesByType('navigation')[0]; o.dcl=Math.round(nav.domContentLoadedEventEnd); o.long=(performance.getEntriesByType('longtask')||[]).length; o.heap=performance.memory?Math.round(performance.memory.usedJSHeapSize/1e6):null; return o; });
    console.log(w+'x'+h, JSON.stringify(r)); await p.screenshot({path:'/tmp/aud_'+w+'.png'}); }
  console.log('errs',JSON.stringify(errs).slice(0,400));
  await b.close(); srv.close(); process.exit(0);
})();
