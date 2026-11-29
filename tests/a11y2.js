// Barre à 3 boutons + panneau « Options d'affichage » (PC et mobile)
const { chromium } = require('playwright'); const http=require('http'), fs=require('fs'), path=require('path');
const S=path.resolve('..'), ROOT='/tmp/deploy79', PORT=8826, SHOT=process.env.SHOT==='1';
fs.rmSync(ROOT,{recursive:true,force:true}); fs.mkdirSync(ROOT+'/icons',{recursive:true});
fs.copyFileSync(S+'/gps-pmr.html',ROOT+'/index.html'); fs.copyFileSync(S+'/pwa/sw.js',ROOT+'/sw.js'); fs.copyFileSync(S+'/pwa/manifest.json',ROOT+'/manifest.json');
for(const f of fs.readdirSync(S)) if(/\.js$/.test(f)&&!/^(sw)\.js$/.test(f)) fs.copyFileSync(S+'/'+f,ROOT+'/'+f);
fs.cpSync(S+'/vendor',ROOT+'/vendor',{recursive:true}); for(const f of fs.readdirSync(S+'/icons')) fs.copyFileSync(S+'/icons/'+f,ROOT+'/icons/'+f);
const T={'.html':'text/html','.js':'text/javascript','.json':'application/json','.png':'image/png','.css':'text/css'};
const srv=http.createServer((q,r)=>{ const u=decodeURIComponent(q.url.split('?')[0]); const f=path.join(ROOT,u==='/'?'index.html':u); if(!fs.existsSync(f)||fs.statSync(f).isDirectory()){r.writeHead(404);return r.end();} r.writeHead(200,{'content-type':T[path.extname(f)]||'text/plain'}); fs.createReadStream(f).pipe(r); }).listen(PORT);
let fails=0; const ok=(c,m,x)=>{ if(!c){fails++;console.log('❌',m,x===undefined?'':JSON.stringify(x));} else console.log('✅',m); };
(async()=>{
  const b=await chromium.launch({args:['--use-gl=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist']});
  const seen={};
  for(const [label,vp,mob] of [['PC',{width:1280,height:800},false],['mobile',{width:390,height:844},true]]) for(const theme of ['day','night']){
    const ctx=await b.newContext({viewport:vp,hasTouch:mob,isMobile:mob,serviceWorkers:'block'});
    await ctx.addInitScript(t=>{ try{localStorage.setItem('gps_pmr_theme',t);}catch{} },theme);
    await ctx.route('**/*',async r=>{ const u=r.request().url(); if(u.startsWith('http://localhost:'+PORT)) return r.fallback(); return r.fulfill({status:200,contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:'{"version":8,"sources":{},"layers":[{"id":"bg","type":"background","paint":{"background-color":"#e8edf0"}}],"elements":[],"results":[],"features":[]}'}); });
    const p=await ctx.newPage(); await p.goto('http://localhost:'+PORT+'/'); await p.waitForFunction(()=>window.map&&map.getStyle(),null,{timeout:20000}); await p.waitForTimeout(1500);
    await p.addScriptTag({path:require.resolve('axe-core/axe.min.js')});
    const run=async(name,ctxSel)=>{ const r=await p.evaluate(async sel=>{ const res=await axe.run(sel?document.querySelector(sel)||document:document,{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa','best-practice']},rules:{'color-contrast':{enabled:false}}}); return res.violations.map(v=>({id:v.id,impact:v.impact,n:v.nodes.length,ex:v.nodes.slice(0,2).map(n=>n.target.join(' ')+' :: '+n.html.slice(0,110))})); },ctxSel);
      for(const v of r){ const k=v.id; (seen[k]=seen[k]||{impact:v.impact,where:new Set(),ex:v.ex}).where.add(label+'/'+theme+'/'+name); } };
    await run('principal');
    await p.click('#settingsBtn').catch(()=>{}); await p.waitForTimeout(300); await run('options'); await p.click('#settingsBtn').catch(()=>{});
    for(const d of ['helpDlg','sosDlg','actDlg','entDlg']){ const ok=await p.evaluate(id=>{ const e=document.getElementById(id); if(!e||!e.showModal) return false; e.showModal(); return true; },d); if(ok){ await p.waitForTimeout(250); await run('dlg:'+d); await p.evaluate(id=>document.getElementById(id).close(),d); } }
    if(label==='PC'&&theme==='day'){ await p.click('#settingsBtn'); await p.waitForTimeout(300); console.log(JSON.stringify(await p.evaluate(async()=>{ const r=await axe.run(document,{runOnly:['label-content-name-mismatch']}); return r.violations.flatMap(v=>v.nodes.map(n=>n.target.join(' ')+' | '+(n.html.match(/aria-label="([^"]*)"/)||[])[1]+' | '+n.html.replace(/<[^>]+>/g,'').slice(0,0))); }),null,1)); }
    await ctx.close();
  }
  for(const [k,v] of Object.entries(seen)) console.log(v.impact,k,[...v.where].length+' contextes',JSON.stringify(v.ex).slice(0,420));
   await b.close(); srv.close();
})();
