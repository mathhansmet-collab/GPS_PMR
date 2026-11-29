// Barre à 3 boutons + panneau « Options d'affichage » (PC et mobile)
const { chromium } = require('playwright'); const http=require('http'), fs=require('fs'), path=require('path');
const S=path.resolve('..'), ROOT='/tmp/deploy67', PORT=8792, SHOT=process.env.SHOT==='1';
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
    const ctx=await b.newContext({viewport:vp,hasTouch:mob,isMobile:mob,deviceScaleFactor:SHOT?2:1,serviceWorkers:'block'});
    await ctx.route('**/*',async r=>{ const u=r.request().url(); if(u.startsWith('http://localhost:'+PORT)) return r.fallback(); return r.fulfill({status:200,contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:'{"version":8,"sources":{},"layers":[{"id":"bg","type":"background","paint":{"background-color":"#cfd8dc"}}],"elements":[],"results":[],"features":[]}'}); });
    const p=await ctx.newPage(); const errs=[]; p.on('pageerror',e=>errs.push(e.message));
    await p.goto('http://localhost:'+PORT+'/'); await p.waitForFunction(()=>window.map&&map.getStyle(),null,{timeout:20000}); await p.waitForTimeout(1500);
    const vis=s=>p.evaluate(s=>{const e=document.querySelector(s); if(!e) return false; const r=e.getBoundingClientRect(), c=getComputedStyle(e); return r.width>0&&r.height>0&&c.visibility!=='hidden'&&c.display!=='none';},s);
    const tb=await p.evaluate(()=>[...document.querySelectorAll('.toolbar > button')].filter(b=>b.offsetWidth>0).map(b=>b.id));
    ok(label==='PC'?(tb.length===3&&['layersBtn','recenterBtn','settingsBtn'].every(i=>tb.includes(i))):(tb.length===2&&tb.includes('layersBtn')&&tb.includes('settingsBtn')&&await vis('#fabLocate')),`[${label}] barre : 3 boutons visibles (${label==='PC'?'Ma position dans la barre':'Ma position = bouton flottant'})`,tb);
    ok(!(await vis('#tbMenu')),`[${label}] panneau fermé par défaut`);
    await p.click('#settingsBtn'); await p.waitForTimeout(350);
    ok(await vis('#tbMenu')&&(await p.getAttribute('#settingsBtn','aria-expanded'))==='true',`[${label}] clic Options → panneau ouvert`);
    for(const i of ['gloveBtn','largeModeBtn','hcBtn','comfortBtn','av3dBtn','darkModeBtn','ecoBtn','helpBtn']) ok(await vis('#'+i),`[${label}] #${i} dans le panneau`);
    const st=await p.evaluate(()=>{const m=document.getElementById('tbMenu'),c=getComputedStyle(m); const small=[...m.querySelectorAll('button')].filter(b=>b.offsetWidth>0&&(b.offsetHeight<47||b.offsetWidth<47)).map(b=>b.id||b.textContent.trim()); return {bg:c.backgroundColor,bf:c.backdropFilter||c.webkitBackdropFilter,bd:c.borderTopColor,small,r:m.getBoundingClientRect().toJSON(),vw:innerWidth,vh:innerHeight};});
    ok(/rgba\(15, 23, 42, 0\.86\)/.test(st.bg)&&/blur\(16px\)/.test(st.bf),`[${label}] verre sombre rgba(15,23,42,.86) + blur 16`,st);
    ok(st.small.length===0,`[${label}] cibles tactiles ≥ 48 px`,st.small);
    ok(st.r.left>=0&&st.r.right<=st.vw+1&&st.r.bottom<=st.vh+1,`[${label}] panneau dans l'écran`,st.r);
    await p.click('#hcBtn'); await p.waitForTimeout(250);
    ok(await p.evaluate(()=>document.body.classList.contains('hc')&&document.getElementById('hcBtn').getAttribute('aria-pressed')==='true'),`[${label}] Contraste élevé : classe hc + aria-pressed`);
    await p.click('#hcBtn'); await p.waitForTimeout(150);
    await p.click('#gloveBtn'); await p.waitForTimeout(250);
    ok(await p.evaluate(()=>document.body.classList.contains('glove-mode')&&document.getElementById('tbMenu').querySelector('button#hcBtn').getBoundingClientRect().height>=59),`[${label}] Mode gants : boutons du panneau ≥ 60 px`);
    await p.click('#gloveBtn'); await p.waitForTimeout(150);
    await p.click('#av3dBtn'); await p.waitForTimeout(200);
    ok(await p.evaluate(()=>localStorage.getItem('gps_pmr_avatar3d')==='off'&&document.getElementById('av3dBtn').getAttribute('aria-pressed')==='false'),`[${label}] Avatar 3D désactivable`);
    await p.click('#av3dBtn'); await p.waitForTimeout(150);
    await p.focus('#hcBtn'); await p.keyboard.press('Tab');
    console.log(await p.evaluate(()=>{const e=document.activeElement,c=getComputedStyle(e); return e.id+' '+c.outline+' '+e.matches(':focus-visible');})); ok(await p.evaluate(()=>{const e=document.activeElement; return e&&getComputedStyle(e).outlineWidth==='3px';}),`[${label}] :focus-visible marqué (3 px)`);
    if(SHOT) await p.screenshot({path:`/tmp/f67_${label}.png`});
    await p.keyboard.press('Escape'); await p.waitForTimeout(250);
    ok(!(await vis('#tbMenu')),`[${label}] Échap referme le panneau`);
    ok(!errs.length,`[${label}] aucune erreur JS`,errs);
    await ctx.close();
  }
  await b.close(); srv.close(); console.log(fails?('ÉCHECS: '+fails):'f67 OK'); process.exit(fails?1:0);
})();
