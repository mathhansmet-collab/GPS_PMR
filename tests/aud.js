// Barre à 3 boutons + panneau « Options d'affichage » (PC et mobile)
const { chromium } = require('playwright'); const http=require('http'), fs=require('fs'), path=require('path');
const S=path.resolve('..'), ROOT='/tmp/deploy_aud', PORT=8811, SHOT=process.env.SHOT==='1';
fs.rmSync(ROOT,{recursive:true,force:true}); fs.mkdirSync(ROOT+'/icons',{recursive:true});
fs.copyFileSync(S+'/gps-pmr.html',ROOT+'/index.html'); fs.copyFileSync(S+'/pwa/sw.js',ROOT+'/sw.js'); fs.copyFileSync(S+'/pwa/manifest.json',ROOT+'/manifest.json');
for(const f of fs.readdirSync(S)) if(/\.js$/.test(f)&&!/^(sw)\.js$/.test(f)) fs.copyFileSync(S+'/'+f,ROOT+'/'+f);
fs.cpSync(S+'/vendor',ROOT+'/vendor',{recursive:true}); for(const f of fs.readdirSync(S+'/icons')) fs.copyFileSync(S+'/icons/'+f,ROOT+'/icons/'+f);
const T={'.html':'text/html','.js':'text/javascript','.json':'application/json','.png':'image/png','.css':'text/css'};
const srv=http.createServer((q,r)=>{ const u=decodeURIComponent(q.url.split('?')[0]); const f=path.join(ROOT,u==='/'?'index.html':u); if(!fs.existsSync(f)||fs.statSync(f).isDirectory()){r.writeHead(404);return r.end();} r.writeHead(200,{'content-type':T[path.extname(f)]||'text/plain'}); fs.createReadStream(f).pipe(r); }).listen(PORT);
(async()=>{
  const b=await chromium.launch({args:['--use-gl=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist']});
  for(const [label,vp,mob] of [['PC',{width:1280,height:800},false],['mobile',{width:390,height:844},true]]) for(const theme of ['day','night']){
    const ctx=await b.newContext({viewport:vp,hasTouch:mob,isMobile:mob,serviceWorkers:'block'});
    await ctx.addInitScript(t=>{ try{localStorage.setItem('gps_pmr_theme',t);}catch{}; window.__lt=[]; try{ new PerformanceObserver(l=>l.getEntries().forEach(e=>window.__lt.push([Math.round(e.startTime),Math.round(e.duration)]))).observe({type:'longtask',buffered:true}); }catch{} },theme);
    await ctx.route('**/*',async r=>{ const u=r.request().url(); if(u.startsWith('http://localhost:'+PORT)) return r.fallback(); return r.fulfill({status:200,contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:'{"version":8,"sources":{},"layers":[{"id":"bg","type":"background","paint":{"background-color":"#e8edf0"}}],"elements":[],"results":[],"features":[]}'}); });
    const p=await ctx.newPage(); const errs=[],warns=[];
    p.on('pageerror',e=>errs.push('PAGEERR '+e.message)); p.on('console',m=>{ if(m.type()==='error') errs.push('CONSOLE '+m.text().slice(0,200)); if(m.type()==='warning') warns.push(m.text().slice(0,160)); });
    const t0=Date.now(); await p.goto('http://localhost:'+PORT+'/'); await p.waitForFunction(()=>window.map&&map.getStyle(),null,{timeout:20000}); const tReady=Date.now()-t0; await p.waitForTimeout(2500);
    const m=await p.evaluate(()=>{ const n=performance.getEntriesByType('navigation')[0]; return {dcl:Math.round(n.domContentLoadedEventEnd),load:Math.round(n.loadEventEnd),lt:window.__lt,heapMB:performance.memory?Math.round(performance.memory.usedJSHeapSize/1e6):null,dom:document.getElementsByTagName('*').length}; });
    // actions
    for(const f of ['toggleEcoGlass()','refreshTheme&&refreshTheme()']) { try{ await p.evaluate(f);}catch(e){ errs.push('ACT '+f+' '+e.message);} }
    await p.waitForTimeout(500);
    const h0=await p.evaluate(()=>performance.memory?performance.memory.usedJSHeapSize:0);
    for(let i=0;i<10;i++){ await p.evaluate(()=>{ try{document.getElementById('settingsBtn').click();}catch{} }); await p.waitForTimeout(60); }
    const h1=await p.evaluate(()=>performance.memory?performance.memory.usedJSHeapSize:0);
    console.log(label,theme,'ready',tReady,JSON.stringify(m),'heapΔ',Math.round((h1-h0)/1e3)+'KB','errs',errs.length,'warns',warns.length);
    errs.slice(0,8).forEach(e=>console.log('   ',e)); [...new Set(warns)].slice(0,5).forEach(w=>console.log('   W',w));
    await ctx.close();
  }
  await b.close(); srv.close();
})();
