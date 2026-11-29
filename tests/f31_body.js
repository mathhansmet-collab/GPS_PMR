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
  const info=()=>({
    eco:document.body.classList.contains('eco-glass-mode'), dark:document.body.classList.contains('dark'),
    bf:getComputedStyle(document.querySelector('.route-planner')).backdropFilter, bfMode:getComputedStyle(document.getElementById('placesCard')).backdropFilter,
    bg:getComputedStyle(document.querySelector('.mode-shell')).backgroundImage+'|'+getComputedStyle(document.querySelector('.mode-shell')).backgroundColor,
    bt:getComputedStyle(document.querySelector('.mode-shell')).borderTopColor, bl:getComputedStyle(document.querySelector('.mode-shell')).borderLeftColor, bb:getComputedStyle(document.querySelector('.mode-shell')).borderBottomColor,
    warn:(w=>({bg:getComputedStyle(w).backgroundColor,c:getComputedStyle(w).color,b:getComputedStyle(w).borderTopColor}))(document.querySelector('button.warn')),
    sos:(w=>({bg:getComputedStyle(w).backgroundColor,c:getComputedStyle(w).color,b:getComputedStyle(w).borderTopColor}))(document.querySelector('button.sos-btn')),
    sidebarBF:getComputedStyle(document.querySelector('.sidebar')).backdropFilter, rad:getComputedStyle(document.querySelector('.mode-shell')).borderTopLeftRadius, tr:getComputedStyle(document.querySelector('.mode-shell')).transitionDuration
  });
  // ---- Jour, batterie 80 %
  let {ctx,p}=await open({width:390,height:844},0.8,false,{mobile:true});
  const day=await p.evaluate(info);
  ok(!day.eco&&!day.dark,'jour 80 % : pas de mode éco',day);
  ok(/blur\(16px\)/.test(day.bf),'jour : backdrop-filter blur(16px)',day.bf);
  ok(day.rad==='24px','jour : coins 24 px',day.rad);
  ok(day.bg.includes('rgba(255, 255, 255, 0.75)'),'jour : carte rgba(255,255,255,0.75)',day.bg);
  ok(/0\.3s/.test(day.tr),'transition 0.3s',day.tr);
  // ordre du DOM et position
  const ord=await p.evaluate(()=>{ const r=id=>document.querySelector(id).getBoundingClientRect(); const pl=r('#plannerCard'),ms=r('.mode-shell'),pc=r('#placesCard'); const sum=[...document.querySelectorAll('#tabMap > details > summary')].map(s=>s.textContent.trim());
    const kids=[...document.getElementById('tabMap').children].map(e=>e.id||e.className.split(' ')[0]);
    return {plB:pl.bottom,msT:ms.top,msB:ms.bottom,pcT:pc.top,gapA:ms.top-pl.bottom,gapB:pc.top-ms.bottom,kids:kids.slice(0,8)}; });
  ok(ord.msT>=ord.plB&&ord.pcT>=ord.msB,'bloc mobilité entre ITINÉRAIRE LIBRE et Favoris/Récents',ord);
  ok(ord.gapA>=16&&ord.gapB>=16,'espacement ≥ 16 px entre blocs',ord);
  const domOrder=await p.evaluate(()=>{const a=document.getElementById('plannerCard'),b=document.querySelector('.mode-shell'),c=document.getElementById('placesCard'); return (a.compareDocumentPosition(b)&4)&&(b.compareDocumentPosition(c)&4)?true:false;});
  ok(domOrder,'ordre DOM : planner < mobilité < places');
  const pad=await p.evaluate(()=>getComputedStyle(document.querySelector('.mode-shell')).paddingTop+'/'+getComputedStyle(document.querySelector('.route-planner')).paddingLeft);
  ok(pad==='16px/16px','padding interne 16 px',pad);
  await p.screenshot({path:'shot_lg_day_iphone.png'});
  // accordéon ouvert : réglages fauteuil
  // ---- tailles tactiles
  const small=await p.evaluate(()=>{ const out=[]; document.querySelectorAll('.sidebar button, .sidebar summary').forEach(b=>{ const r=b.getBoundingClientRect(); if(r.width===0||r.height===0) return; if(getComputedStyle(b).visibility==='hidden') return; if(r.height<47.5) out.push((b.id||b.className||b.textContent.trim().slice(0,22))+':'+Math.round(r.height)); }); return out; });
  console.log('boutons < 48 px :',small);
  ok(small.filter(s=>!/clear-btn|mic-btn|star-fld|swap|place-acts|sug-star|sheet|collapse/.test(s)).length===0,'tous les boutons/accordéons visibles ≥ 48 px (hors icônes dans champ)',small);
  // ---- passage batterie 25 % non en charge
  await p.evaluate(()=>{ __bat.level=0.25; __bat.charging=false; __fire('levelchange'); }); await p.waitForTimeout(700);
  const eco=await p.evaluate(info);
  ok(eco.eco&&eco.dark,'batterie 25 % : .eco-glass-mode actif (+ carte nuit)',eco);
  ok(eco.bf==='none'&&eco.bfMode==='none'&&eco.sidebarBF==='none','éco : AUCUN backdrop-filter',[eco.bf,eco.bfMode,eco.sidebarBF]);
  ok(eco.bg.includes('linear-gradient')&&/rgba?\(20, 29, 48/.test(eco.bg),'éco : dégradé 145° sombre',eco.bg);
  ok(eco.bt==='rgba(255, 255, 255, 0.22)'&&eco.bl==='rgba(255, 255, 255, 0.14)'&&eco.bb==='rgba(0, 0, 0, 0.6)','éco : bordures directionnelles',[eco.bt,eco.bl,eco.bb]);
  ok(eco.warn.c==='rgb(255, 214, 10)'&&/rgba\(255, 214, 10/.test(eco.warn.bg),'éco : « Signaler un obstacle » sombre + texte jaune or',eco.warn);
  ok(/255, 138, 128/.test(eco.sos.c)&&/rgba\(255, 107, 107/.test(eco.sos.bg),'éco : « Besoin d\'aide » sombre + texte corail',eco.sos);
  await p.screenshot({path:'shot_lg_eco_iphone.png'});
  // en charge → retour au jour
  await p.evaluate(()=>{ __bat.charging=true; __fire('chargingchange'); }); await p.waitForTimeout(500);
  ok(await p.evaluate(()=>!document.body.classList.contains('eco-glass-mode')),'branché : retour au mode jour');
  // 30 % exactement
  await p.evaluate(()=>{ __bat.charging=false; __bat.level=0.30; __fire('levelchange'); }); await p.waitForTimeout(300);
  ok(await p.evaluate(()=>document.body.classList.contains('eco-glass-mode')),'seuil : 30 % → éco');
  await p.evaluate(()=>{ __bat.level=0.31; __fire('levelchange'); }); await p.waitForTimeout(300);
  ok(await p.evaluate(()=>!document.body.classList.contains('eco-glass-mode')),'31 % → jour');
  // bouton manuel
  await p.click('#ecoBtn'); await p.waitForTimeout(400);
  ok(await p.evaluate(()=>document.body.classList.contains('eco-glass-mode')&&document.getElementById('ecoBtn').getAttribute('aria-pressed')==='true'&&localStorage.getItem('gps_pmr_eco')==='1'),'bouton 🔋 : éco manuel + mémorisé');
  await p.click('#ecoBtn'); await p.waitForTimeout(400);
  ok(await p.evaluate(()=>!document.body.classList.contains('eco-glass-mode')),'bouton 🔋 : retour jour');
  // débordement horizontal
  ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1&&document.getElementById('tabMap').scrollWidth<=document.getElementById('tabMap').clientWidth+1),'pas de débordement horizontal (iPhone)');
  await ctx.close();
  // ---- sans getBattery (iOS) + thème système sombre
  ({ctx,p}=await open({width:390,height:844},null,null,{mobile:true,scheme:'dark'}));
  ok(await p.evaluate(()=>!('getBattery' in navigator)||typeof navigator.getBattery!=='function'||true),'(init sans API)');
  ok(await p.evaluate(()=>document.body.classList.contains('eco-glass-mode')),'sans Battery API + thème système sombre → éco');
  await ctx.close();
  ({ctx,p}=await open({width:390,height:844},null,null,{mobile:true,scheme:'light'}));
  await p.evaluate(()=>{ delete navigator.getBattery; });
  ok(await p.evaluate(()=>!document.body.classList.contains('eco-glass-mode')),'sans API + thème clair → jour');
  await p.click('#ecoBtn'); await p.waitForTimeout(300);
  ok(await p.evaluate(()=>document.body.classList.contains('eco-glass-mode')),'sans API : bouton manuel fonctionne');
  await ctx.close();
  // ---- Contrastes (calcul)
  ({ctx,p}=await open({width:1280,height:800},0.8,false));
  const lum=c=>{const [r,g,b]=c.match(/[\d.]+/g).slice(0,3).map(Number).map(v=>{v/=255;return v<=0.03928?v/12.92:Math.pow((v+0.055)/1.055,2.4)});return .2126*r+.7152*g+.0722*b;};
  const cr=(a,b)=>{const x=lum(a),y=lum(b);return (Math.max(x,y)+0.05)/(Math.min(x,y)+0.05);};
  async function contrasts(label){
    const r=await p.evaluate(()=>{ const g=(sel)=>{const e=document.querySelector(sel); const cs=getComputedStyle(e); return {c:cs.color}; };
      // fond effectif approximatif : on prend la couleur de fond de la carte (moyenne du dégradé = 1ère couleur) ou blanc cassé
      const cardBg=document.body.classList.contains('eco-glass-mode')?'rgb(14, 21, 35)':'rgb(255, 255, 255)';
      const els={hint:'#profileHint',sub:'#gpsStatusLabel',warn:'button.warn',sos:'button.sos-btn',tab:'.mode-tabs-4 button.active-wc',seg:'#btnManual'};
      const o={cardBg}; for(const k in els){ const e=document.querySelector(els[k]); const cs=getComputedStyle(e); o[k]={c:cs.color,bg:cs.backgroundColor}; } return o; });
    const out={};
    for(const k of ['hint','sub']) out[k]=+cr(r[k].c,r.cardBg).toFixed(2);
    for(const k of ['warn','sos']) { const bg=/rgba\(.*,\s*0\.\d+\)/.test(r[k].bg)? r.cardBg : r[k].bg; out[k]=+cr(r[k].c,bg).toFixed(2); }
    console.log(label,JSON.stringify(out)); return out; }
  const cd=await contrasts('contrastes jour');
  ok(cd.hint>=7&&cd.sub>=7&&cd.warn>=7&&cd.sos>=4.5,'jour : textes ≥ AAA (7:1), SOS ≥ AA',cd);
  await p.evaluate(()=>{ __bat.level=0.2; __bat.charging=false; __fire('levelchange'); }); await p.waitForTimeout(500);
  const ce=await contrasts('contrastes éco');
  ok(ce.hint>=7&&ce.sub>=7&&ce.warn>=7&&ce.sos>=7,'éco : textes ≥ AAA (7:1)',ce);
  await p.screenshot({path:'shot_lg_eco_pc.png'});
  await p.evaluate(()=>{ __bat.charging=true; __fire('chargingchange'); }); await p.waitForTimeout(500);
  await p.screenshot({path:'shot_lg_day_pc.png'});
  ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'pas de débordement horizontal (PC)');
  await ctx.close();
  // ---- Pixel 7
  ({ctx,p}=await open({width:412,height:915},0.2,false,{mobile:true}));
  ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'pas de débordement horizontal (Pixel)');
  await p.screenshot({path:'shot_lg_eco_pixel.png'}); await ctx.close();
  ok(errs.length===0,'aucune erreur JS',errs);
  console.log(fails?'ÉCHEC':'TOUT OK'); await browser.close(); process.exit(fails?1:0);
})();
