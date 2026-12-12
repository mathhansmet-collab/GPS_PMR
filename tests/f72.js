// Barre à 3 boutons + panneau « Options d'affichage » (PC et mobile)
const { chromium } = require('playwright'); const http=require('http'), fs=require('fs'), path=require('path');
const S=path.resolve('..'), ROOT='/tmp/deploy72', PORT=8797, SHOT=process.env.SHOT==='1';
fs.rmSync(ROOT,{recursive:true,force:true}); fs.mkdirSync(ROOT+'/icons',{recursive:true});
fs.copyFileSync(S+'/gps-pmr.html',ROOT+'/index.html'); fs.copyFileSync(S+'/pwa/sw.js',ROOT+'/sw.js'); fs.copyFileSync(S+'/pwa/manifest.json',ROOT+'/manifest.json');
for(const f of fs.readdirSync(S)) if(/\.js$/.test(f)&&!/^(sw)\.js$/.test(f)) fs.copyFileSync(S+'/'+f,ROOT+'/'+f);
fs.cpSync(S+'/vendor',ROOT+'/vendor',{recursive:true}); for(const f of fs.readdirSync(S+'/icons')) fs.copyFileSync(S+'/icons/'+f,ROOT+'/icons/'+f);
const T={'.html':'text/html','.js':'text/javascript','.json':'application/json','.png':'image/png','.css':'text/css'};
const srv=http.createServer((q,r)=>{ const u=decodeURIComponent(q.url.split('?')[0]); const f=path.join(ROOT,u==='/'?'index.html':u); if(!fs.existsSync(f)||fs.statSync(f).isDirectory()){r.writeHead(404);return r.end();} r.writeHead(200,{'content-type':T[path.extname(f)]||'text/plain'}); fs.createReadStream(f).pipe(r); }).listen(PORT);
let fails=0; const ok=(c,m,x)=>{ if(!c){fails++;console.log('❌',m,x===undefined?'':JSON.stringify(x));} else console.log('✅',m); };
(async()=>{
  const b=await chromium.launch({args:['--use-gl=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist']});
  const MODE=process.env.AUDIT==='1';
  for(const theme of ['day','night']) for(const [label,vp,mob] of [['PC',{width:1280,height:800},false],['mobile',{width:390,height:844},true]]){
    const ctx=await b.newContext({viewport:vp,hasTouch:mob,isMobile:mob,serviceWorkers:'block'});
    await ctx.addInitScript(t=>{ try{ localStorage.setItem('gps_pmr_theme',t); }catch{} },theme);
    await ctx.route('**/*',async r=>{ const u=r.request().url(); if(u.startsWith('http://localhost:'+PORT)) return r.fallback(); return r.fulfill({status:200,contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:'{"version":8,"sources":{},"layers":[{"id":"bg","type":"background","paint":{"background-color":"#e8edf0"}}],"elements":[],"results":[],"features":[]}'}); });
    const p=await ctx.newPage(); const errs=[]; p.on('pageerror',e=>errs.push(e.message));
    await p.goto('http://localhost:'+PORT+'/'); await p.waitForFunction(()=>window.map&&map.getStyle(),null,{timeout:20000}); await p.waitForTimeout(1500);
    await p.addScriptTag({path:require.resolve('axe-core/axe.min.js')});
    const isDark=await p.evaluate(()=>document.body.classList.contains('dark'));
    ok(isDark===(theme==='night'),`[${theme}/${label}] thème appliqué`);
    const audit=async(name,sel)=>{ const v=await p.evaluate(async sel=>{ const r=await axe.run(sel||document,{runOnly:['color-contrast-enhanced']}); return r.violations.flatMap(v=>v.nodes.map(n=>{ const d=n.any[0]&&n.any[0].data||{}; return (n.target.join(' ')).slice(0,70)+' | '+(d.contrastRatio||'?')+' (min '+(d.expectedContrastRatio||'7:1')+') fg '+d.fgColor+' bg '+d.bgColor; })); },sel); if(MODE&&v.length) console.log('  '+theme+'/'+label+' '+name+' : '+v.length+'\n    '+[...new Set(v)].slice(0,40).join('\n    ')); ok(v.length===0,`[${theme}/${label}] AAA 7:1 — ${name}`,v.length?v.slice(0,6):''); };
    await p.evaluate(()=>{ document.getElementById('legend').classList.remove('collapsed'); });
    if(theme==='night'&&!mob){ await p.evaluate(()=>toggleEcoGlass()); await p.waitForTimeout(500); const e=await p.evaluate(()=>{ const c=getComputedStyle(document.querySelector('.sidebar')); return {bf:c.backdropFilter||c.webkitBackdropFilter,ps:document.body.classList.contains('power-save'),img:c.backgroundImage.slice(0,20)}; }); ok(e.ps&&e.bf==='none'&&/gradient/.test(e.img),'[night] économie d\'énergie : OLED opaque, aucun flou',e); await p.evaluate(()=>toggleEcoGlass()); await p.waitForTimeout(400); }
    const lg=await p.evaluate(()=>{ const L=document.getElementById('legend'); const rings=[...L.querySelectorAll('.ring')].map(r=>[r.textContent.trim(),getComputedStyle(r).borderTopColor]); return {rings,sec:[...L.querySelectorAll('.leg-sec')].map(x=>x.textContent),dots:L.querySelectorAll('.dot').length,vis:L.getBoundingClientRect().height>0}; });
    ok(lg.rings.length===4&&lg.rings.map(r=>r[0]).join('')==='✓!✕?'&&lg.rings[0][1]==='rgb(16, 185, 129)'&&lg.rings[1][1]==='rgb(245, 158, 11)'&&lg.rings[2][1]==='rgb(239, 68, 68)','['+theme+'/'+label+'] légende : anneaux ✓ ! ✕ ? aux 3 couleurs de statut',lg.rings);
    ok(lg.dots===14&&lg.sec.length===2,'['+theme+'/'+label+'] légende : 14 types + 2 sections',lg);
    await p.evaluate(()=>{ document.getElementById('legend').classList.add('collapsed'); });
    ok(await p.evaluate(()=>[...document.querySelectorAll('#legend .leg-sec,#legend .ring')].every(e=>e.getBoundingClientRect().height===0)),'['+theme+'/'+label+'] légende repliée : sections masquées');
    await p.evaluate(()=>{ document.getElementById('legend').classList.remove('collapsed'); });
    if(theme==='night'&&!mob){ const sb=await p.evaluate(()=>{ const c=getComputedStyle(document.querySelector('.sidebar')); return {bg:c.backgroundColor,bf:c.backdropFilter||c.webkitBackdropFilter,bd:c.borderTopColor,tx:getComputedStyle(document.body).getPropertyValue('--text').trim(),sub:getComputedStyle(document.body).getPropertyValue('--sub').trim()}; }); console.log('  sidebar night',JSON.stringify(sb)); ok(/rgba\(15, 23, 42, 0\.86\)/.test(sb.bg)&&/blur\(16px\)/.test(sb.bf)&&/rgba\(255, 255, 255, 0\.14\)/.test(sb.bd),'[night] panneau : verre rgba(15,23,42,.86) + bordure rgba(255,255,255,.14)',sb); ok(sb.tx==='#f8fafc'&&sb.sub==='#cbd5e1','[night] jetons texte #f8fafc / #cbd5e1'); }
    if(process.env.SHOT==='1'&&label==='PC'){ await p.evaluate(()=>{ document.getElementById('pmrProfileAcc').open=false; }); await p.screenshot({path:'/tmp/f72_'+theme+'.png'}); }
    await audit('écran principal');
    await p.click('#settingsBtn'); await p.waitForTimeout(300); await audit('panneau Options','#tbMenu'); await p.click('#settingsBtn'); await p.waitForTimeout(200);
    await p.evaluate(()=>{ const a=document.getElementById('pmrProfileAcc'); a.open=true; }); await p.waitForTimeout(200); await audit('accordéon profil PMR','#pmrProfileAcc');
    await p.evaluate(()=>{ document.getElementById('legend').classList.remove('collapsed'); }); await p.waitForTimeout(200); await audit('légende','#legend');
    await p.evaluate(()=>{ const t=[...document.querySelectorAll('[role=tab],.tab-btn,.tabs button')].find(x=>/Mon Espace/.test(x.textContent)); if(t) t.click(); }); await p.waitForTimeout(400); await audit('onglet Pratiques PMR');
    await ctx.close();
  }
  await b.close(); srv.close(); console.log(fails?('ÉCHECS: '+fails):'f72 OK'); process.exit(fails?1:0);
})();
