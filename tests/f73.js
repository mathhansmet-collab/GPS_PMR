// Barre à 3 boutons + panneau « Options d'affichage » (PC et mobile)
const { chromium } = require('playwright'); const http=require('http'), fs=require('fs'), path=require('path');
const S=path.resolve('..'), ROOT='/tmp/deploy73', PORT=8813, SHOT=process.env.SHOT==='1';
fs.rmSync(ROOT,{recursive:true,force:true}); fs.mkdirSync(ROOT+'/icons',{recursive:true});
fs.copyFileSync(S+'/gps-pmr.html',ROOT+'/index.html'); fs.copyFileSync(S+'/pwa/sw.js',ROOT+'/sw.js'); fs.copyFileSync(S+'/pwa/manifest.json',ROOT+'/manifest.json');
for(const f of fs.readdirSync(S)) if(/\.js$/.test(f)&&!/^(sw)\.js$/.test(f)) fs.copyFileSync(S+'/'+f,ROOT+'/'+f);
fs.cpSync(S+'/vendor',ROOT+'/vendor',{recursive:true}); for(const f of fs.readdirSync(S+'/icons')) fs.copyFileSync(S+'/icons/'+f,ROOT+'/icons/'+f);
const T={'.html':'text/html','.js':'text/javascript','.json':'application/json','.png':'image/png','.css':'text/css'};
const srv=http.createServer((q,r)=>{ const u=decodeURIComponent(q.url.split('?')[0]); const f=path.join(ROOT,u==='/'?'index.html':u); if(!fs.existsSync(f)||fs.statSync(f).isDirectory()){r.writeHead(404);return r.end();} r.writeHead(200,{'content-type':T[path.extname(f)]||'text/plain'}); fs.createReadStream(f).pipe(r); }).listen(PORT);
let fails=0; const ok=(c,m,x)=>{ if(!c){fails++;console.log('❌',m,x===undefined?'':JSON.stringify(x));} else console.log('✅',m); };
(async()=>{
  const b=await chromium.launch({args:['--use-gl=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist']});
  for(const [label,vp,mob] of [['PC',{width:1280,height:800},false],['mobile',{width:390,height:844},true]]){
    const ctx=await b.newContext({viewport:vp,hasTouch:mob,isMobile:mob,serviceWorkers:'block'});
    await ctx.route('**/*',async r=>{ const u=r.request().url(); if(u.startsWith('http://localhost:'+PORT)) return r.fallback(); return r.fulfill({status:200,contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:'{"version":8,"sources":{},"layers":[{"id":"bg","type":"background","paint":{"background-color":"#e8edf0"}}],"elements":[],"results":[],"features":[]}'}); });
    const p=await ctx.newPage(); const errs=[]; p.on('pageerror',e=>errs.push(e.message));
    await p.goto('http://localhost:'+PORT+'/'); await p.waitForFunction(()=>window.map&&map.getStyle(),null,{timeout:20000}); await p.waitForTimeout(800);
    ok(await p.evaluate(()=>!document.getElementById('diagBox')),`[${label}] diagnostic fermé par défaut`);
    await p.click('#settingsBtn'); await p.waitForTimeout(250);
    ok(await p.evaluate(()=>{ const d=document.getElementById('advSettings'); return d&&!d.open&&d.querySelector('#diagBtn')&&d.closest('#tbMenu'); }),`[${label}] section Avancé repliée dans le panneau`);
    await p.evaluate(()=>{ document.getElementById('advSettings').open=true; }); await p.click('#diagBtn'); await p.waitForFunction(()=>!!document.getElementById('diagBox'),null,{timeout:8000}); await p.waitForTimeout(1600);
    const t=await p.evaluate(()=>{ const b=document.getElementById('diagBox'); return b?b.firstChild.textContent:null; });
    ok(t&&/images\/s: \d+/.test(t)&&/build /.test(t)&&/erreurs \(0\)/.test(t),`[${label}] diagnostic affiché (fps, build, 0 erreur)`,t);
    ok(await p.evaluate(()=>{ const r=document.getElementById('diagBox').getBoundingClientRect(); return r.right<=innerWidth&&r.bottom<=innerHeight&&r.width>100; }),`[${label}] diagnostic dans l'écran`);
    await p.evaluate(()=>setTimeout(()=>{ throw new Error('boum-test'); },0)); await p.waitForTimeout(1300);
    ok(await p.evaluate(()=>document.getElementById('diagBox').firstChild.textContent.includes('boum-test')),`[${label}] erreur journalisée`);
    await p.evaluate(()=>DiagPanel.toggle()); ok(await p.evaluate(()=>!document.getElementById('diagBox')),`[${label}] fermeture`);
    ok(errs.filter(e=>!/boum-test/.test(e)).length===0,`[${label}] aucune erreur de page`,errs);
    await ctx.close();
  }
  { const ctx=await b.newContext({viewport:{width:1280,height:800},serviceWorkers:'block'});
    await ctx.route('**/*',async r=>{ const u=r.request().url(); if(u.startsWith('http://localhost:'+PORT)) return r.fallback(); return r.fulfill({status:200,contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:'{"version":8,"sources":{},"layers":[{"id":"bg","type":"background","paint":{"background-color":"#e8edf0"}}],"elements":[],"results":[],"features":[]}'}); });
    const p=await ctx.newPage(); await p.goto('http://localhost:'+PORT+'/?diag=1'); await p.waitForTimeout(2500);
    ok(await p.evaluate(()=>!!document.getElementById('diagBox')),'?diag=1 ouvre le diagnostic'); await ctx.close(); }
  await b.close(); srv.close(); console.log(fails?`${fails} échec(s)`:'OK'); process.exit(fails?1:0);
})();
