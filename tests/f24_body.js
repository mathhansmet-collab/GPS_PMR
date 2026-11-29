const ttsInit=()=>{
  const log=[]; window.__tts={log,maxConc:0,conc:0,cancels:0};
  const voices=[{name:'Thomas',lang:'fr-FR',voiceURI:'thomas',localService:true},{name:'Google français',lang:'fr_FR',voiceURI:'gfr',localService:false},{name:'Amélie',lang:'fr-CA',voiceURI:'amelie-ca',localService:true},{name:'Samantha',lang:'en-US',voiceURI:'sam',localService:true},{name:'Amélie (Enhanced)',lang:'fr-FR',voiceURI:'amelie',localService:true}];
  let cur=null;
  const synth={speaking:false,paused:false,getVoices:()=>voices,onvoiceschanged:null,
    speak(u){ const rec={text:u.text,rate:u.rate,voice:u.voice&&u.voice.name,lang:u.lang,t:Date.now()}; log.push(rec);
      __tts.conc++; __tts.maxConc=Math.max(__tts.maxConc,__tts.conc); synth.speaking=true; const me=u;
      cur=setTimeout(()=>{ __tts.conc--; synth.speaking=false; cur=null; me.onend&&me.onend(); },120); },
    cancel(){ if(cur){clearTimeout(cur);cur=null;__tts.conc=Math.max(0,__tts.conc-1);} synth.speaking=false; __tts.cancels++; },
    resume(){} };
  Object.defineProperty(window,'speechSynthesis',{value:synth,configurable:true});
  window.SpeechSynthesisUtterance=function(t){this.text=t;};
};
(async()=>{
  const browser=await chromium.launch({args:['--use-gl=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist']});
  const errs=[];
  const ctx=await browser.newContext({geolocation:{latitude:lat0,longitude:lon0},permissions:['geolocation'],viewport:{width:390,height:844},isMobile:true,hasTouch:true});
  await ctx.addInitScript(initScript); await ctx.addInitScript(ttsInit);
  const a=await ctx.newPage(); a.on('pageerror',e=>errs.push('PAGEERROR '+e.message)); const log=[]; await mock(a,log);
  await a.goto('file://'+HTML); await a.waitForTimeout(2500);
  const T=()=>a.evaluate(()=>window.__tts.log.map(x=>x.text));
  // 1. voix : féminine fr, lang avec « _ » acceptée
  const v=await a.evaluate(()=>frVoice&&frVoice.name);
  ok(v==='Amélie (Enhanced)','voix féminine française « améliorée » choisie (pas Thomas, pas Amélie canadienne)',v);
  // 2. débit
  await a.evaluate(()=>speakFR('Test un'));
  await a.waitForTimeout(300);
  let L=await a.evaluate(()=>window.__tts.log);
  ok(L[0]&&L[0].rate===1.2&&L[0].lang==='fr-FR','débit 1,2 par défaut',L[0]);
  // 3. pas de chevauchement : 2 consignes remplaçantes
  await a.evaluate(()=>{ speakFR('Dans 80 mètres, tournez à gauche'); speakFR('Tournez à gauche maintenant'); });
  await a.waitForTimeout(700);
  let t=await T();
  ok(!t.includes('Dans 80 mètres, tournez à gauche')&&t.includes('Tournez à gauche maintenant'),'consigne périmée abandonnée, la plus récente seule est dite',t);
  ok(await a.evaluate(()=>window.__tts.maxConc)<=1,'jamais deux voix en même temps');
  // 4. file : 4 messages en attente → 2 gardés, dans l'ordre
  await a.evaluate(()=>{ window.__tts.log.length=0; speakFR('A1'); });
  await a.waitForTimeout(110);
  await a.evaluate(()=>{ for(const s of ['B2','C3','D4']) speakFR(s,true); });
  await a.waitForTimeout(900);
  t=await T();
  ok(t.join('|')==='A1|C3|D4','file limitée à 2 en attente, ordre conservé',t);
  // 5. doublon immédiat ignoré, mais « répéter » forcé
  await a.evaluate(()=>{ window.__tts.log.length=0; speakFR('Continuez.'); });
  await a.waitForTimeout(300); await a.evaluate(()=>speakFR('Continuez.')); await a.waitForTimeout(300);
  ok((await T()).length===1,'doublon dans les 6 s ignoré');
  await a.evaluate(()=>speakFR('Continuez.',false,{force:true})); await a.waitForTimeout(300);
  ok((await T()).length===2,'répétition demandée : lue');
  // 6. bouton vitesse / voix
  await a.evaluate(()=>{ document.body.classList.add('nav-mode'); });
  await a.click('#hudRate'); await a.waitForTimeout(200);
  ok(await a.evaluate(()=>ttsRate===1.4&&document.getElementById('hudRate').textContent==='1,4×'),'appui : vitesse rapide 1,4×');
  await a.click('#hudRate'); await a.click('#hudRate');
  ok(await a.evaluate(()=>ttsRate===1.2),'cycle 1,0 → 1,2');
  const before=await a.evaluate(()=>frVoice.name);
  await a.dispatchEvent('#hudRate','pointerdown'); await a.waitForTimeout(800); await a.dispatchEvent('#hudRate','pointerup');
  const after=await a.evaluate(()=>frVoice.name);
  ok(before!==after&&/fr/i.test(await a.evaluate(()=>frVoice.lang)),'appui long : autre voix française',[before,after]);
  await a.evaluate(()=>{ frVoice=null; localStorage.removeItem('gpspmr_tts_voice'); pickFrenchVoice(); });
  // 7. guidage : trajet complet, positions injectées
  await a.evaluate(()=>{ document.body.classList.remove('nav-mode'); window.__tts.log.length=0; window.__tts.maxConc=0; });
  await a.evaluate(([la,lo])=>routeTo(la,lo,'Mairie Test'),DEST); await a.waitForTimeout(1500);
  await a.evaluate(()=>{ isMuted=false; startGuidance(true); stopSimulation(); });
  await a.waitForTimeout(300);
  const total=await a.evaluate(()=>nav.geo.total);
  ok(total>1000,'itinéraire de test prêt',total);
  const feed=(d,acc=8)=>a.evaluate(([d,acc])=>{ const p=pointAtDistance(nav.geo,d); onPositionUpdate(p.lat,p.lon,null,1.3,acc,false); return nav.progress; },[d,acc]);
  await a.evaluate(()=>{ const n=currentRoute.coords.length; currentRoute.steps=[{instruction:"Dirigez-vous vers l'est.",street:'Avenue Pasteur',type:1,beginIdx:0,verbalPost:''},{instruction:'Tournez à gauche sur Rue Larevellière.',street:'Rue Larevellière',type:15,beginIdx:Math.floor(n*0.6),verbalPost:''},{instruction:'Vous êtes arrivé.',type:4,beginIdx:n-1,verbalPost:''}]; nav=buildNavState(currentRoute); window.__tts.log.length=0; nav.startedAt=Date.now()-60000; });
  const gaps=[]; let maxProg=0;
  for(let d=0; d<=total-30; d+=25){ maxProg=await feed(d); await a.evaluate(()=>{ tts.lastAt-=3000; }); await a.waitForTimeout(25); }
  await a.waitForTimeout(400);
  t=await T();
  console.log('annonces:',JSON.stringify(t));
  ok(t.length>=4,'annonces régulières sur le trajet (≥ 4)',t.length);
  ok(t.some(s=>/^Continuez/.test(s)),'rappel « Continuez … » sur long tronçon');
  ok(t.some(s=>/^Dans \d+ mètres, tournez à gauche sur Rue Larevellière/.test(s)),'annonce « Dans X mètres, tournez… » présente');
  ok(t.some(s=>/^Continuez sur Avenue Pasteur\. Dans \d+ mètres, tournez à gauche sur Rue Larevellière/.test(s)),'rappel avec la rue actuelle (Avenue Pasteur) + prochaine rue');
  ok(t.filter(s=>/Larevellière/.test(s)).length>=3,'au moins 3 annonces avant le virage',t.filter(s=>/Larevellière/.test(s)).length);
  ok(await a.evaluate(()=>window.__tts.maxConc)<=1,'trajet complet : aucune superposition de voix');
  // 8. précision : mauvaise mesure ignorée
  await a.evaluate(()=>{ nav.arrived=false; nav.progress=200; nav.lastGoodAt=Date.now(); nav.jump=null; });
  const pr=await a.evaluate(()=>{ const p=pointAtDistance(nav.geo,600); onPositionUpdate(p.lat,p.lon,null,1.3,90,false); return nav.progress; });
  ok(pr===200,'fix imprécis (90 m) ignoré',pr);
  // 9. saut suspect
  const j1=await feed(700), j2=await feed(702);
  ok(j1===200&&j2>=700,'saut de 500 m : refusé 1 fois, accepté si confirmé',[j1,j2]);
  // 10. changement d'itinéraire : voix coupée
  await a.evaluate(()=>{ window.__tts.cancels=0; speakFR('Dans 100 mètres, tournez à droite sur Rue Test.'); });
  await a.waitForTimeout(30);
  await a.evaluate(([la,lo])=>routeTo(la,lo+0.0005,'Autre'),DEST); await a.waitForTimeout(300);
  ok(await a.evaluate(()=>window.__tts.cancels>0&&!speechSynthesis.speaking&&tts.q.length===0),'nouvel itinéraire : ancienne annonce coupée, file vide');
  ok(errs.length===0,'aucune erreur JS',errs);
  console.log(fails?'ÉCHEC':'TOUT OK'); await browser.close(); process.exit(fails?1:0);
})();
