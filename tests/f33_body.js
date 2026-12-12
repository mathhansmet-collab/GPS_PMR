(async()=>{
  const browser=await chromium.launch({args:['--use-gl=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist']});
  const errs=[];
  async function run(label,vp,mobile,scheme){
    const ctx=await browser.newContext({geolocation:{latitude:lat0,longitude:lon0},permissions:['geolocation'],viewport:vp,isMobile:mobile,hasTouch:mobile,colorScheme:scheme||'light'});
    await ctx.addInitScript(initScript);
    const p=await ctx.newPage(); p.on('pageerror',e=>errs.push(e.message)); await mock(p,[]);
    await p.goto('file://'+HTML); await p.waitForTimeout(2200);
    await p.evaluate(()=>{ const t=[...document.querySelectorAll('.tabs button')].find(b=>/Mon Espace/.test(b.textContent)); t&&t.click(); }); await p.waitForTimeout(600);
    const r=await p.evaluate(()=>{ const R=e=>e.getBoundingClientRect(); const b=document.getElementById('dirBuildingsCard'),a=document.getElementById('dirAccessCard'),d=[...document.querySelectorAll('#tabDirectory > details')][0];
      const cs=getComputedStyle(b); const rows=[document.getElementById('dirAccessChips'),...document.querySelectorAll('#dirFineChips .fine-row')].map(R);
      const t1=getComputedStyle(document.getElementById('dirBuildingsTitle')),t2=getComputedStyle(document.getElementById('dirAccessTitle'));
      const chips=[...document.querySelectorAll('#dirBuildingsCard .chip,#dirAccessCard .chip')].filter(c=>c.offsetParent).map(c=>Math.round(R(c).height));
      return {rad:cs.borderTopLeftRadius,pad:cs.paddingTop+'/'+cs.paddingLeft,bt:cs.borderTopColor,gapAB:R(a).top-R(b).bottom,gapAD:R(d).top-R(a).bottom,
        titleFirst:R(document.getElementById('dirBuildingsTitle')).top-R(b).top, titleGap:R(document.getElementById('dirCatChips')).top-R(document.getElementById('dirBuildingsTitle')).bottom,
        sameTitle:t1.fontSize===t2.fontSize&&t1.color===t2.color&&t1.fontWeight===t2.fontWeight,
        rowGaps:[rows[1].top-rows[0].bottom,rows[2].top-rows[1].bottom], minChip:Math.min(...chips), nB:b.querySelectorAll('.chip').length, nA:a.querySelectorAll('.chip[data-f],#dirAccessChips .chip').length,
        titleInside:b.contains(document.getElementById('dirBuildingsTitle'))&&a.contains(document.getElementById('dirAccessTitle')), ow:document.documentElement.scrollWidth<=innerWidth+1}; });
    console.log(label,JSON.stringify(r));
    ok(r.rad==='24px'&&r.pad==='16px/16px','['+label+'] carte Liquid Glass : arrondi + padding 16',[r.rad,r.pad]);
    ok(r.titleInside&&r.sameTitle,'['+label+'] titres dans les cartes, même typographie');
    ok(r.titleGap>=11.5&&r.titleGap<=13,'['+label+'] 12 px entre titre et pilules',r.titleGap);
    ok(r.gapAB>=20&&r.gapAB<=24&&r.gapAD>=20&&r.gapAD<=24,'['+label+'] 20–24 px entre Bâtiments / Accessibilité / Supabase',[r.gapAB,r.gapAD]);
    ok(r.rowGaps.every(g=>g>=10&&g<=13),'['+label+'] sous-lignes séparées de 10–12 px',r.rowGaps);
    ok(r.minChip>=44,'['+label+'] pastilles ≥ 44 px',r.minChip);
    ok(r.nB===12,'12 filtres Bâtiments');
    ok(r.ow,'['+label+'] pas de débordement horizontal');
    await p.screenshot({path:'shot_dir_'+label+'.png'});
    // filtres fonctionnent
    await p.evaluate(()=>document.querySelector('#dirFineChips [data-f="door80"]').click()); await p.waitForTimeout(300);
    ok(await p.evaluate(()=>document.querySelector('#dirFineChips [data-f="door80"]').classList.contains('active')&&getComputedStyle(document.getElementById('fineReset')).display!=='none'),'['+label+'] filtre porte ≥ 80 actif + réinitialiser visible');
    await p.evaluate(()=>document.getElementById('fineReset').click()); await p.waitForTimeout(200);
    ok(await p.evaluate(()=>!document.querySelector('#dirFineChips [data-f="door80"]').classList.contains('active')),'['+label+'] réinitialiser OK');
    // batterie
    await p.evaluate(()=>{ const t=[...document.querySelectorAll('.tabs button')].find(b=>/Naviguer/.test(b.textContent)); t&&t.click(); const d=document.getElementById('battCard'); d.open=true; }); await p.waitForTimeout(400);
    const bt=await p.evaluate(()=>{ const ins=['battPct','battRange','battReserve'].map(i=>document.getElementById(i)); const rr=ins.map(i=>i.getBoundingClientRect()); const ls=ins.map(i=>i.parentElement.firstChild.textContent.trim()); const lh=ins.map(i=>{const l=i.parentElement; const c=document.createRange(); c.selectNodeContents(l.firstChild); return Math.round(c.getBoundingClientRect().height);});
      return {tops:rr.map(r=>Math.round(r.top)),h:rr.map(r=>Math.round(r.height)),ls,lh,grid:getComputedStyle(document.querySelector('.batt-fields')).gridTemplateColumns.split(' ').length,gap:getComputedStyle(document.querySelector('.batt-fields')).columnGap}; });
    console.log(label,JSON.stringify(bt));
    ok(bt.grid===3&&bt.gap==='12px','['+label+'] grille 3 colonnes, gap 12',bt);
    ok(bt.tops[0]===bt.tops[1]&&bt.tops[1]===bt.tops[2],'['+label+'] 3 champs sur la même ligne',bt.tops);
    ok(bt.h.every(h=>h===44),'['+label+'] hauteur 44 px',bt.h);
    ok(bt.ls[1]==='Autonomie max (km)'&&bt.lh.every(h=>h<=bt.lh[0]+1),'['+label+'] libellé court, 1 ligne chacun',[bt.ls,bt.lh]);
    await p.screenshot({path:'shot_batt_'+label+'.png'});
    await ctx.close();
  }
  await run('iphone',{width:390,height:844},true);
  await run('small',{width:360,height:740},true);
  await run('pc',{width:1280,height:800},false);
  await run('iphone_dark',{width:390,height:844},true,'dark');
  ok(errs.length===0,'aucune erreur JS',errs);
  console.log(fails?'ÉCHEC':'TOUT OK'); await browser.close(); process.exit(fails?1:0);
})();
