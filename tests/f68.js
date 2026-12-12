// Barre à 3 boutons + panneau « Options d'affichage » (PC et mobile)
const { chromium } = require('playwright'); const http=require('http'), fs=require('fs'), path=require('path');
const S=path.resolve('..'), ROOT='/tmp/deploy68', PORT=8793, SHOT=process.env.SHOT==='1';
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
    const vis=s=>p.evaluate(s=>{const e=document.querySelector(s); if(!e) return false; const r=e.getBoundingClientRect(); return r.width>0&&r.height>0&&(e.checkVisibility?e.checkVisibility({checkVisibilityCSS:true,contentVisibilityAuto:true}):true);},s);
    await p.evaluate(()=>switchTab('directory')); await p.waitForTimeout(300);
    const acc=await p.evaluate(()=>{const a=document.getElementById('pmrProfileAcc'); return {open:a.open, sumH:document.getElementById('pmrAccSummary').getBoundingClientRect().height, title:document.querySelector('#pmrAccSummary b').textContent, exp:document.getElementById('expertAcc').open}});
    ok(acc.open===true&&acc.exp===false&&acc.title.includes('Mon profil PMR'),'['+label+'] « Mon Espace » : profil ouvert, réglages experts repliés par défaut',acc);
    ok(acc.sumH>=56,'['+label+'] en-tête ≥ 56 px',acc.sumH);
    ok(!(await vis('#wcWidth'))&&!(await vis('#wcSlope'))&&!(await vis('#wcCurb'))&&(await vis('#btnElectric'))&&(await vis('#energyRow'))&&(await vis('#watchAlertBtn')),'['+label+'] largeur, pente, bordure masquées ; type, fatigue, montre visibles',acc);
    await p.evaluate(()=>switchTab('map')); await p.waitForTimeout(200);
    ok(await vis('#originInput')&&await vis('#destInput')&&await vis('#modeTabWheelchair')&&await vis('#modeTabBus'),'['+label+'] « Naviguer » : départ, destination et modes visibles');
    await p.evaluate(()=>switchTab('directory')); await p.waitForTimeout(200);
    await p.click('#expertAcc > summary'); await p.waitForTimeout(300);
    ok(await vis('#wcWidth')&&await vis('#btnElectric')&&await vis('#energyRow')&&await vis('#watchAlertBtn')&&await vis('#wcSlope')&&await vis('#wcCurb')&&await vis('#pmrVoiceBtn'),'['+label+'] réglages experts ouverts : largeur, pente, bordure');
    await p.click('#btnElectric'); await p.click('[data-e=tired]'); await p.fill('#wcWidth','75'); await p.waitForTimeout(400);
    const sum=await p.textContent('#pmrAccSum'); ok(/Électrique/.test(sum)&&/Fatigué/.test(sum)&&/75 cm/.test(sum),'['+label+'] résumé en direct',sum);
    ok(await p.evaluate(()=>typeof saveWheelchairSettings==='function'&&typeof resetWheelchairSettings==='function'&&typeof setProfile==='function'&&typeof energySet==='function'&&typeof toggleWatchAlerts==='function'),'['+label+'] fonctions publiques conservées');
    await p.click('#pmrAccSummary'); await p.waitForTimeout(200);
    ok(!(await vis('#btnElectric')),'['+label+'] re-clic : profil replié');
    await p.reload(); await p.waitForFunction(()=>window.map&&map.getStyle(),null,{timeout:20000}); await p.waitForTimeout(800);
    ok(await p.evaluate(()=>document.getElementById('pmrProfileAcc').open===false),'['+label+'] choix « replié » mémorisé après rechargement');
    await p.evaluate(()=>switchTab('directory')); await p.focus('#pmrAccSummary'); await p.keyboard.press('Enter'); await p.waitForTimeout(200);
    ok(await p.evaluate(()=>document.getElementById('pmrProfileAcc').open),'['+label+'] ouverture au clavier (Entrée)');
    await p.evaluate(()=>switchTab('map'));
    const go=await p.evaluate(()=>{const rb=document.getElementById('routeBox'); rb.style.display='block'; const g=rb.querySelector('.go'); const r=g.getBoundingClientRect(); return {h:r.height,w:r.width,fs:parseFloat(getComputedStyle(g).fontSize)};});
    ok(go.h>=56&&go.fs>=18,'['+label+'] « Y aller » large et lisible',go);
    await p.focus('#pmrAccSummary'); await p.keyboard.press('Enter'); await p.waitForTimeout(200);
    ok(await p.evaluate(()=>document.getElementById('pmrProfileAcc').open),'['+label+'] ouverture au clavier (Entrée)');
    if(SHOT){ await p.evaluate(()=>{document.getElementById('panelWheelchair').scrollIntoView({block:'center'});}); await p.waitForTimeout(300); await p.screenshot({path:'/tmp/f68_'+label+'.png'}); }
    ok(!errs.length,`[${label}] aucune erreur JS`,errs);
    await ctx.close();
  }
  await b.close(); srv.close(); console.log(fails?('ÉCHECS: '+fails):'f68 OK'); process.exit(fails?1:0);
})();

