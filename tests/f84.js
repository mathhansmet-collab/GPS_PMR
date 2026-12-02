// Lien de configuration #cfg= : confirmation obligatoire, seulement *.supabase.co
const { chromium } = require('playwright'); const http=require('http'), fs=require('fs'), path=require('path');
const S=path.resolve('..'), ROOT='/tmp/deploy84', PORT=8834;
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
  const enc=o=>Buffer.from(JSON.stringify(o)).toString('base64url');
  const good={u:'https://abcdefghij.supabase.co',k:'sb_publishable_'+'x'.repeat(30)};
  async function open(cfg,answer){ let msg=null; p.removeAllListeners('dialog'); p.on('dialog',d=>{ msg=d.message(); answer?d.accept():d.dismiss(); });
    await p.goto('about:blank'); await p.goto('http://localhost:'+PORT+'/#cfg='+cfg); await p.waitForFunction(()=>window.map&&map.getStyle(),null,{timeout:20000}); await p.waitForTimeout(2600);
    return { msg, url:await p.evaluate(()=>localStorage.getItem('sb_url')), key:await p.evaluate(()=>localStorage.getItem('sb_key')), hash:await p.evaluate(()=>location.hash) }; }
  let r=await open(enc(good),false);
  ok(r.msg&&/abcdefghij\.supabase\.co/.test(r.msg)&&/visibles de tous/.test(r.msg),'confirmation affichée avec le serveur et la mise en garde',r.msg);
  ok(r.url===null&&r.key===null,'refus : rien enregistré');
  ok(r.hash==='','le lien est retiré de la barre d\'adresse');
  r=await open(enc(good),true);
  ok(r.url===good.u&&r.key===good.k,'accepté : URL et clé enregistrées');
  await p.evaluate(()=>{ localStorage.clear(); });
  r=await open(enc({u:'https://evil.example.com',k:good.k}),true);
  ok(r.msg===null&&r.url===null,'serveur hors supabase.co : ignoré sans même demander',r);
  r=await open(enc({u:'http://abcdefghij.supabase.co',k:good.k}),true);
  ok(r.msg===null&&r.url===null,'http non sécurisé : ignoré');
  r=await open('%%%pas-du-base64',true);
  ok(r.msg===null&&r.url===null,'lien illisible : ignoré');
  r=await open(enc({u:good.u,k:'court'}),true);
  ok(r.msg===null&&r.url===null,'clé trop courte : ignorée');
  ok(errs.length===0,'aucune erreur de page',errs);
  await b.close(); srv.close(); console.log(fails?fails+' échec(s)':'OK'); process.exit(fails?1:0);
})();
