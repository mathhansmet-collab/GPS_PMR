// Parité visuelle : page source (CSS/JS en ligne) vs version construite (styles.css + app.js externes) — styles calculés identiques
const { chromium } = require('playwright'); const http=require('http'), fs=require('fs'), path=require('path');
const SRC=process.env.SRC||'/tmp/deploy_src', WWW=process.env.WWW||'/tmp/bt/www';
const S=path.resolve('..'); fs.rmSync(SRC,{recursive:true,force:true}); fs.mkdirSync(SRC+'/icons',{recursive:true});
fs.copyFileSync(S+'/gps-pmr.html',SRC+'/index.html'); fs.copyFileSync(S+'/pwa/sw.js',SRC+'/sw.js'); fs.copyFileSync(S+'/pwa/manifest.json',SRC+'/manifest.json');
for(const f of fs.readdirSync(S)) if(/\.js$/.test(f)&&!/^(sw)\.js$/.test(f)) fs.copyFileSync(S+'/'+f,SRC+'/'+f);
fs.cpSync(S+'/vendor',SRC+'/vendor',{recursive:true}); for(const f of fs.readdirSync(S+'/icons')) fs.copyFileSync(S+'/icons/'+f,SRC+'/icons/'+f);
const T={'.html':'text/html','.js':'text/javascript','.json':'application/json','.png':'image/png','.css':'text/css'};
const mk=(root,port)=>http.createServer((q,r)=>{ const u=decodeURIComponent(q.url.split('?')[0]); const f=path.join(root,u==='/'?'index.html':u); if(!fs.existsSync(f)||fs.statSync(f).isDirectory()){r.statusCode=404;return r.end();} r.setHeader('content-type',T[path.extname(f)]||'application/octet-stream'); r.end(fs.readFileSync(f)); }).listen(port);
const s1=mk(SRC,8821), s2=mk(WWW,8822);
let fails=0; const ok=(c,m,x)=>{ if(!c){fails++;console.log('❌',m,x===undefined?'':JSON.stringify(x).slice(0,600));} else console.log('✅',m); };
const PROPS=['display','position','width','height','margin','padding','color','backgroundColor','backgroundImage','fontSize','fontWeight','fontFamily','border','borderRadius','boxShadow','opacity','transform','zIndex','overflow','flexDirection','gap','filter','backdropFilter','visibility'];
(async()=>{
  const b=await chromium.launch({args:['--use-gl=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist']});
  for(const theme of ['day','night']) for(const [label,vp,mob] of [['PC',{width:1280,height:800},false],['mobile',{width:390,height:844},true]]){
    const sig=[];
    for(const port of [8821,8822]){
      const ctx=await b.newContext({viewport:vp,hasTouch:mob,isMobile:mob,serviceWorkers:'block'});
      await ctx.addInitScript(t=>{ try{localStorage.setItem('gps_pmr_theme',t);}catch{} },theme);
      await ctx.route('**/*',async r=>{ const u=r.request().url(); if(u.startsWith('http://localhost:')) return r.fallback(); return r.fulfill({status:200,contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:'{"version":8,"sources":{},"layers":[{"id":"bg","type":"background","paint":{"background-color":"#e8edf0"}}],"elements":[],"results":[],"features":[]}'}); });
      const p=await ctx.newPage(); const errs=[]; p.on('pageerror',e=>errs.push(e.message));
      await p.goto('http://localhost:'+port+'/'); await p.waitForFunction(()=>window.map&&map.getStyle(),null,{timeout:20000}); await p.waitForTimeout(1500);
      await p.click('#settingsBtn').catch(()=>{}); await p.waitForTimeout(400);
      const v=await p.evaluate(props=>{ const out=[]; for(const e of document.querySelectorAll('body *')){ if(e.closest('.maplibregl-map')||e.tagName==='SCRIPT'||e.id==='loadPill'||e.id==='diagBox') continue; const c=getComputedStyle(e); out.push((e.id||e.className&&String(e.className).slice(0,30)||e.tagName)+'|'+props.map(k=>c[k]).join('~')); } return out; },PROPS);
      sig.push({v,errs,css:await p.evaluate(()=>document.styleSheets.length)}); await ctx.close();
    }
    const [a,c]=sig; let diff=0, first=null; for(let i=0;i<Math.max(a.v.length,c.v.length);i++) if(a.v[i]!==c.v[i]){ diff++; if(!first) first=[a.v[i],c.v[i]]; }
    ok(a.v.length>300&&diff===0,`[${theme}/${label}] styles calculés identiques (${a.v.length} éléments)`,{diff,first});
    ok(a.errs.length===0&&c.errs.length===0,`[${theme}/${label}] aucune erreur de page`,[a.errs,c.errs]);
  }
  await b.close(); s1.close(); s2.close(); console.log(fails?fails+' échec(s)':'OK'); process.exit(fails?1:0);
})();
