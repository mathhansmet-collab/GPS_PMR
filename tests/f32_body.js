(async()=>{
  const browser=await chromium.launch({args:['--use-gl=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist']});
  const errs=[];
  const batInit=(lvl,chg)=>`(()=>{ const l={}; const bat={level:${lvl},charging:${chg},addEventListener(t,f){(l[t]=l[t]||[]).push(f);}}; window.__bat=bat; window.__fire=(t)=>(l[t]||[]).forEach(f=>f()); navigator.getBattery=()=>Promise.resolve(bat); })()`;
  async function open(vp,lvl,chg,opts={}){
    const ctx=await browser.newContext({geolocation:{latitude:lat0,longitude:lon0},permissions:['geolocation'],viewport:vp,isMobile:!!opts.mobile,hasTouch:!!opts.mobile,colorScheme:opts.scheme||'light'});
    await ctx.addInitScript(initScript);
    if(lvl!==null) await ctx.addInitScript(batInit(lvl,chg));
    const p=await ctx.newPage(); p.on('pageerror',e=>errs.push('PAGEERROR '+e.message)); await mock(p,[]);
    await p.goto('file://'+HTML); await p.waitForTimeout(2500); return {ctx,p};
  }

  const st=()=>({dark:document.body.classList.contains('dark'),eco:document.body.classList.contains('eco-glass-mode'),pr:document.getElementById('darkModeBtn').getAttribute('aria-pressed'),ico:document.querySelector('#darkModeBtn .ico').textContent,
    filt:getComputedStyle(document.querySelector('.maplibregl-canvas')).filter,nm:document.body.classList.contains('night-map')});
  const ctx=await browser.newContext({geolocation:{latitude:lat0,longitude:lon0},permissions:['geolocation'],viewport:{width:1280,height:800},colorScheme:'dark'});
  await ctx.addInitScript(initScript); await ctx.addInitScript(batInit(0.2,false));
  const p=await ctx.newPage(); p.on('pageerror',e=>errs.push(e.message)); await mock(p,[]);
  await p.goto('file://'+HTML); await p.waitForTimeout(2500);
  let s=await p.evaluate(st);
  ok(s.dark&&s.eco,'départ : batterie 20 % + thème système sombre → panneaux sombres',s);
  ok(s.filt==='none'&&!s.nm,'carte : aucun filtre d\'inversion en mode sombre',s);
  await p.click('#darkModeBtn'); await p.waitForTimeout(500);
  s=await p.evaluate(st); ok(!s.dark&&!s.eco&&s.pr==='false'&&s.ico==='☀️','clic Jour/Nuit : passe en jour malgré batterie faible + thème sombre',s);
  await p.evaluate(()=>{__bat.level=0.1;__fire('levelchange');}); await p.waitForTimeout(400);
  s=await p.evaluate(st); ok(!s.dark,'événement batterie n\'écrase pas le choix manuel',s);
  await p.reload(); await p.waitForTimeout(2500);
  s=await p.evaluate(st); ok(!s.dark,'choix manuel « jour » conservé après rechargement',s);
  await p.click('#darkModeBtn'); await p.waitForTimeout(500);
  s=await p.evaluate(st); ok(s.dark&&s.eco&&s.pr==='true'&&s.ico==='🌙','clic : passe en nuit (verre sombre éco)',s);
  ok(s.filt==='none','carte toujours claire (aucun filtre) en nuit',s);
  const bg=await p.evaluate(()=>getComputedStyle(document.getElementById('map')).backgroundColor+'|'+getComputedStyle(document.body).backgroundColor); console.log('fond',bg);
  await p.screenshot({path:'shot_lg_night_lightmap.png'});
  await p.click('#darkModeBtn'); await p.waitForTimeout(400);
  s=await p.evaluate(st); ok(!s.dark,'re-clic : retour jour',s);
  await p.click('#ecoBtn'); await p.waitForTimeout(400);
  s=await p.evaluate(st); ok(s.dark&&s.eco,'bouton 🔋 reprend la main (éco forcé)',s);
  await p.keyboard.press('n'); await p.waitForTimeout(400);
  s=await p.evaluate(st); ok(!s.dark,'raccourci N : même bascule',s);
  ok(errs.length===0,'aucune erreur JS',errs);
  console.log(fails?'ÉCHEC':'TOUT OK'); await browser.close(); process.exit(fails?1:0);
})();
