// CSP : aucune violation pendant l'usage courant ; « Mes données » : liste, export sans clés, effacement
const { chromium } = require('playwright'); const http=require('http'), fs=require('fs'), path=require('path');
const S=path.resolve('..'), ROOT='/tmp/deploy78', PORT=8825;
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
  await p.addInitScript(()=>{ try{ if(sessionStorage.__seeded) return; sessionStorage.__seeded='1'; localStorage.setItem('sb_key','SECRET-KEY-XYZ'); localStorage.setItem('gps_pmr_favs_v1','[{"n":"Test"}]'); localStorage.setItem('gps_pmr_hist_v1','[1,2]'); }catch{} });
  await p.goto('http://localhost:'+PORT+'/'); await p.waitForFunction(()=>window.map&&map.getStyle(),null,{timeout:20000}); await p.waitForTimeout(1200);
  ok(await p.evaluate(()=>!!document.querySelector('meta[http-equiv="Content-Security-Policy"]')),'CSP présente');
  // usage courant : panneau, thème, 3D, légende, accordéon, Mes données, diagnostic
  await p.click('#settingsBtn'); await p.waitForTimeout(300); await p.evaluate(()=>{ toggleDarkMode(); toggleEcoGlass(); hcToggle(); mapContrastToggle(); document.getElementById('advSettings').open=true; });
  await p.evaluate(()=>{ try{ Navigation3DAvatar&&Navigation3DAvatar.start&&0; }catch{} });
  await p.click('#diagBtn'); await p.waitForTimeout(800); await p.evaluate(()=>DiagPanel.close());
  await p.click('#dataBtn'); await p.waitForFunction(()=>document.getElementById('dataDlg')&&document.getElementById('dataDlg').open,null,{timeout:8000});
  const lst=await p.evaluate(()=>document.getElementById('dataList').textContent);
  ok(/Favoris/.test(lst)&&/Historique/.test(lst),'« Mes données » liste les catégories',lst);
  const [dl]=await Promise.all([p.waitForEvent('download'),p.click('#dataExport')]); const txt=fs.readFileSync(await dl.path(),'utf8');
  ok(/Test/.test(txt)&&!/SECRET-KEY-XYZ/.test(txt)&&!/sb_key/.test(txt),'export : données présentes, clés d\'accès absentes');
  p.once('dialog',d=>d.accept()); await p.click('#dataErasePos'); await p.waitForTimeout(300);
  ok(await p.evaluate(()=>localStorage.getItem('gps_pmr_hist_v1')===null&&localStorage.getItem('gps_pmr_favs_v1')!==null),'effacer position/historique : favoris conservés');
  p.once('dialog',d=>d.accept()); await p.click('#dataEraseAll'); await p.waitForTimeout(1500); await p.waitForFunction(()=>window.map&&map.getStyle(),null,{timeout:15000});
  ok(await p.evaluate(()=>localStorage.getItem('gps_pmr_favs_v1')===null),'tout effacer : favoris supprimés puis rechargement');
  const v=await p.evaluate(()=>window.__csp); ok(v.length===0,'aucune violation de CSP',v);
  ok(errs.length===0,'aucune erreur de page / CSP',errs);
  await b.close(); srv.close(); console.log(fails?fails+' échec(s)':'OK'); process.exit(fails?1:0);
})();
