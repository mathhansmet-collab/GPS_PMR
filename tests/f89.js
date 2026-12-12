// Étape 2 : partage communautaire par défaut (constantes), interrupteur/surcharge, relais CORS en secours
const { chromium } = require('playwright'); const http=require('http'), fs=require('fs'), path=require('path');
const S=path.resolve('..'), ROOT='/tmp/deploy89', PORT=8839;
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
  const seen=[]; let proxyMode='ok';
  await ctx.route('**/*',async r=>{ const rq=r.request(), u=rq.url(); if(u.startsWith('http://localhost:'+PORT)) return r.fallback();
    seen.push({u,h:rq.headers()});
    if(/^https:\/\/corsproxy\.io\//.test(u)) return proxyMode==='ok'?r.fulfill({status:200,contentType:'application/octet-stream',headers:{'access-control-allow-origin':'*'},body:'PROXY'}):r.fulfill({status:429,body:'no'});
    if(/feed\.example\.org/.test(u)) return r.abort('failed');
    return r.fulfill({status:200,contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:'{"version":8,"sources":{},"layers":[{"id":"bg","type":"background","paint":{"background-color":"#e8edf0"}}],"elements":[],"results":[],"features":[]}'}); });
  const p=await ctx.newPage(); const errs=[]; p.on('pageerror',e=>errs.push(e.message));
  await p.goto('http://localhost:'+PORT+'/'); await p.waitForFunction(()=>window.map&&map.getStyle(),null,{timeout:20000}); await p.waitForTimeout(3000);
  const cfg=await p.evaluate(()=>({c:getSupabaseConfig(),u:SUPABASE_URL,k:SUPABASE_ANON_KEY,px:CORS_PROXY_URL,st:document.getElementById('supabaseStatusText').textContent,chk:document.getElementById('sbShareChk').checked}));
  ok(cfg.c.enabled&&cfg.c.url===cfg.u&&/^https:\/\/[a-z0-9]+\.supabase\.co$/.test(cfg.u),'partage actif par défaut avec l\'URL intégrée',cfg.c);
  ok(/^sb_publishable_/.test(cfg.k)&&!/service_role|sb_secret/.test(cfg.k),'seule une clé publique est intégrée');
  ok(cfg.chk&&/actif/.test(cfg.st),'interrupteur coché et statut « actif »',cfg.st);
  ok(seen.some(x=>/\/rest\/v1\/rpc\/nearby_active_obstacles/.test(x.u)&&x.h.apikey===cfg.k),'requête communautaire envoyée au serveur par défaut avec la clé publique');
  ok(await p.evaluate(()=>/\{url\}/.test(CORS_PROXY_URL)),'CORS_PROXY_URL contient {url}');
  // accordéon
  const acc=await p.evaluate(()=>{ const s=document.querySelector('#spaceAdv details summary'); return s&&s.textContent; }); ok(/Configuration avancée \/ Auto-hébergement/.test(acc),'accordéon « Configuration avancée / Auto-hébergement »',acc);
  // désactivation par appareil
  await p.evaluate(()=>{ const c=document.getElementById('sbShareChk'); c.checked=false; c.dispatchEvent(new Event('change')); });
  let off=await p.evaluate(()=>({o:localStorage.getItem('sb_off'),e:getSupabaseConfig().enabled})); ok(off.o==='1'&&off.e===false,'désactivé sur cet appareil',off);
  const n0=seen.length; await p.evaluate(()=>loadCommunityData(47.47,-0.55)); await p.waitForTimeout(500);
  ok(!seen.slice(n0).some(x=>/supabase\.co/.test(x.u)),'aucune requête Supabase une fois désactivé');
  // surcharge puis retour au défaut
  await p.evaluate(()=>{ document.getElementById('sbUrlInput').value='https://abcdefghij.supabase.co'; document.getElementById('sbKeyInput').value='sb_publishable_'+'y'.repeat(30); document.getElementById('sbShareChk').checked=true; saveCommunitySettings(); });
  let ov=await p.evaluate(()=>({u:getSupabaseConfig().url,en:getSupabaseConfig().enabled,off:localStorage.getItem('sb_off')})); ok(ov.u==='https://abcdefghij.supabase.co'&&ov.en&&ov.off===null,'surcharge personnalisée prise en compte',ov);
  await p.evaluate(()=>sbResetDefaults()); await p.waitForTimeout(300);
  let rs=await p.evaluate(()=>({u:getSupabaseConfig().url===SUPABASE_URL,ls:localStorage.getItem('sb_url'),en:getSupabaseConfig().enabled})); ok(rs.u&&rs.ls===null&&rs.en,'rétablir les réglages par défaut',rs);
  await p.evaluate(()=>{ document.getElementById('sbUrlInput').value=SUPABASE_URL; document.getElementById('sbKeyInput').value=SUPABASE_ANON_KEY; saveCommunitySettings(); });
  ok(await p.evaluate(()=>localStorage.getItem('sb_url')===null),'valeurs identiques au défaut : rien de stocké');
  // relais CORS : direct échoue → proxy ; 2e appel < 45 s → pas de nouvel appel relais ; 429 → pause
  const feed='https://feed.example.org/gtfs-rt/vp.pb';
  let r1=await p.evaluate(async u=>{ try{ const r=await rtFetch(u,{},3000); return {ok:r.ok,t:await r.text()}; }catch(e){ return {err:String(e)}; } },feed);
  ok(r1.ok&&r1.t==='PROXY','accès direct refusé → relais par défaut',r1);
  ok(seen.some(x=>x.u.startsWith('https://corsproxy.io/?url=')&&x.u.includes(encodeURIComponent(feed))),'URL du relais correctement formée');
  const np=seen.filter(x=>/corsproxy/.test(x.u)).length;
  let r2=await p.evaluate(async u=>{ try{ await rtFetch(u,{},3000); return 'ok'; }catch(e){ return 'err'; } },feed);
  ok(r2==='err'&&seen.filter(x=>/corsproxy/.test(x.u)).length===np,'limite de débit : pas de 2e appel relais avant 45 s');
  proxyMode='429'; await p.evaluate(()=>{ RT_PROXY.last.clear(); RT_PROXY.pausedUntil=0; });
  let r3=await p.evaluate(async u=>{ try{ await rtFetch(u,{},3000); return 'ok'; }catch(e){ return 'err'; } },feed);
  const paused=await p.evaluate(()=>RT_PROXY.pausedUntil>Date.now()+500000);
  ok(r3==='err'&&paused,'relais en 429 : échec propre + pause 10 min',{r3,paused});
  await p.evaluate(()=>{ localStorage.setItem('gps_pmr_rt_proxy',''); CONFIG.rtRelay=''; });
  ok(errs.length===0,'aucune erreur de page',errs);
  await b.close(); srv.close(); console.log(fails?fails+' échec(s)':'OK'); process.exit(fails?1:0);
})();
