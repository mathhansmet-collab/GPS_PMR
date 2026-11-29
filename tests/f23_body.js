const PLACES={'gare':[lon0+0.002,lat0+0.001,'Gare d\'Angers Saint-Laud','Angers'],'mairie':[lon0+0.01,lat0+0.002,'Mairie d\'Angers','Place de la Mairie Angers'],'pharmacie':[lon0+0.004,lat0-0.001,'Pharmacie du Centre','Angers']};
const voiceInit=()=>{
  window.__rec=[]; window.__script={text:'',alts:null,err:null,silent:false};
  class SR{constructor(){this.lang='';window.__rec.push(this);}
    start(){ this.started=true; setTimeout(()=>{ this.onaudiostart&&this.onaudiostart(); }, 10); setTimeout(()=>{ const s=window.__script;
        if(s.silent||s.err){ if(s.err&&this.onerror) this.onerror({error:s.err}); this.onend&&this.onend(); return; }
        const mk=(t,fin)=>{const r=[{transcript:t}]; (s.alts||[]).forEach(a=>r.push({transcript:a})); r.isFinal=fin; return r;};
        this.onspeechstart&&this.onspeechstart(); const half=s.text.slice(0,Math.ceil(s.text.length/2));
        this.onresult&&this.onresult({resultIndex:0,results:[mk(half,false)]});
        setTimeout(()=>{ this.onresult&&this.onresult({resultIndex:0,results:[mk(s.text,true)]}); this.onspeechend&&this.onspeechend(); setTimeout(()=>this.onend&&this.onend(),30); },500);
      },450+(window.__script.delay||0)); }
    stop(){ setTimeout(()=>this.onend&&this.onend(),10); } abort(){ this.aborted=true; setTimeout(()=>this.onend&&this.onend(),10); } }
  window.webkitSpeechRecognition=SR; window.SpeechRecognition=SR;
  window.__lvl=0; window.__gum=0; window.__stopped=0;
  Object.defineProperty(navigator,'mediaDevices',{value:{getUserMedia:async()=>{ __gum++; return {getTracks:()=>[{stop(){__stopped++;}}]}; }},configurable:true});
  window.AudioContext=class{ constructor(){this.state='running';} createAnalyser(){ return {fftSize:0,smoothingTimeConstant:0,frequencyBinCount:128,getByteFrequencyData(a){a.fill(Math.round(window.__lvl*255));}}; } createMediaStreamSource(){return{connect(){}};} resume(){return Promise.resolve();} close(){} };
};
(async()=>{
  const browser=await chromium.launch({args:['--use-gl=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist']});
  const errs=[]; let geoCalls=0;
  const mk=async(w,h,opts={},withSR=true)=>{
    const log=[]; const ctx=await browser.newContext({geolocation:{latitude:lat0,longitude:lon0},permissions:['geolocation'],viewport:{width:w,height:h},...opts});
    await ctx.addInitScript(initScript); if(withSR) await ctx.addInitScript(voiceInit); else await ctx.addInitScript(()=>{delete window.SpeechRecognition;delete window.webkitSpeechRecognition;Object.defineProperty(window,'webkitSpeechRecognition',{value:undefined,configurable:true});});
    const p=await ctx.newPage(); p.on('pageerror',e=>errs.push('PAGEERROR '+e.message)); await mock(p,log);
    await p.route(/geocodage\/search|photon\.komoot/,async r=>{
      const u=new URL(r.request().url()); const q=(u.searchParams.get('q')||'').toLowerCase(); if(q==='mairie') geoCalls++;
      const H={'access-control-allow-origin':'*'};
      if(r.request().url().includes('photon')) return r.fulfill({status:200,contentType:'application/json',headers:H,body:JSON.stringify({features:[]})});
      const hit=Object.entries(PLACES).filter(([k])=>q.includes(k));
      r.fulfill({status:200,contentType:'application/json',headers:H,body:JSON.stringify({features:hit.map(([k,v])=>({geometry:{coordinates:[v[0],v[1]]},properties:{name:v[2],label:v[2]+' '+v[3]}}))})});
    });
    await p.goto('file://'+HTML); await p.waitForTimeout(2500);
    return {ctx,p,log};
  };
  const say=async(a,text,alts)=>{ await a.evaluate(([t,al])=>{window.__script={text:t,alts:al,err:null,silent:false};},[text,alts||null]); };
  // ===== PC avec micro (Chrome) =====
  const PCX=await mk(1366,768);
  ok(await PCX.p.evaluate(()=>[...document.querySelectorAll('.mic-btn')].every(b=>b.hidden||getComputedStyle(b).display==='none')),'PC : aucun micro affiché (le clavier suffit)');
  await PCX.p.fill('#destInput','gare'); await PCX.p.waitForTimeout(700);
  ok(await PCX.p.evaluate(()=>document.querySelectorAll('.sug-item').length>0),'PC : saisie clavier OK');
  await PCX.ctx.close();
  const IPH=require('playwright').devices['iPhone 13'];
  const M=await mk(IPH.viewport.width,IPH.viewport.height,{userAgent:IPH.userAgent,deviceScaleFactor:IPH.deviceScaleFactor,isMobile:true,hasTouch:true}); const a=M.p;
  ok(await a.evaluate(()=>[...document.querySelectorAll('.mic-btn')].every(b=>!b.hidden)),'micros visibles quand la dictée est disponible');
  ok(await a.evaluate(()=>getComputedStyle(document.querySelector('#destInput ~ .clear-btn')).display==='none'),'✕ masqué quand le champ est vide');
  // 1. destination seule
  await say(a,'la pharmacie'); await a.evaluate(()=>{window.__script.delay=1500;});
  await a.click('.mic-btn[data-field=dest]'); await a.waitForTimeout(200);
  ok(await a.evaluate(()=>document.querySelector('.mic-btn[data-field=dest]').classList.contains('listening')&&!document.getElementById('voiceOverlay').hidden&&/destination/.test(document.getElementById('voiceTitle').textContent)),'panneau d\'écoute ouvert (« Dites la destination »), micro en rouge');
  await a.evaluate(()=>{ window.__lvl=0; }); await a.waitForTimeout(300);
  const H=async(lvl)=>{ await a.evaluate(l=>{window.__lvl=l;},lvl); await a.waitForTimeout(220); return a.evaluate(()=>[...document.querySelectorAll('#voiceViz i')].map(b=>parseFloat(b.style.height)||0)); };
  const quiet=await H(0), loud=await H(0.8), mid=await H(0.25);
  ok(await a.evaluate(()=>window.__gum)>=1,'micro mesuré sur téléphone (volume réel)');
  ok(Math.max(...quiet)<20&&Math.min(...loud)>45&&Math.max(...mid)>Math.max(...quiet)+8&&Math.max(...mid)<Math.min(...loud),'barres : basses en silence, hautes fort, intermédiaires à volume moyen',{quiet,mid,loud});
  await a.waitForTimeout(3800);
  let st=await a.evaluate(()=>({d:document.getElementById('destInput').value,o:document.getElementById('originInput').value,sel:selectedDest&&selectedDest.name,l:document.querySelector('.mic-btn.listening')}));
  ok(st.sel==='Pharmacie du Centre'&&!st.l,'destination dite → résolue, écoute terminée',st);
  // 2. phrase complète départ + destination
  await say(a,'je veux aller de la gare à la mairie');
  await a.click('.mic-btn[data-field=dest]'); await a.waitForTimeout(2300);
  st=await a.evaluate(()=>({o:selectedOrigin&&selectedOrigin.name,d:selectedDest&&selectedDest.name}));
  ok(/Gare/.test(st.o||'')&&/Mairie/.test(st.d||''),'phrase « de X à Y » → départ ET destination',st);
  // 3. ma position
  await say(a,'depuis ma position à la gare'); await a.click('.mic-btn[data-field=origin]'); await a.waitForTimeout(2300);
  st=await a.evaluate(()=>({g:selectedOrigin&&selectedOrigin.isGPS,d:selectedDest&&selectedDest.name}));
  ok(st.g&&/Gare/.test(st.d||''),'« depuis ma position à la gare »',st);
  // 4. silence
  await a.evaluate(()=>{window.__script={text:'',silent:true};}); await a.evaluate(()=>{document.getElementById('destInput').value='Test';});
  await a.click('.mic-btn[data-field=dest]'); await a.waitForTimeout(900);
  st=await a.evaluate(()=>({v:document.getElementById('destInput').value,m:document.getElementById('voiceText').textContent,b:document.getElementById('voiceDone').textContent,open:!document.getElementById('voiceOverlay').hidden}));
  ok(st.v==='Test'&&/rien entendu/.test(st.m)&&st.b==='Réessayer'&&st.open,'silence : message + bouton Réessayer, texte précédent restauré',st);
  ok(await a.evaluate(()=>+localStorage.getItem('gps_pmr_meter')>0&&/micro ouvert/.test(document.getElementById('voiceHint2').textContent)),'rien capté avec la mesure active : mesure désactivée + diagnostic affiché');
  const gum0=await a.evaluate(()=>window.__gum);
  await a.evaluate(()=>{window.__script={text:'la mairie',silent:false};}); await a.click('#voiceDone'); await a.waitForTimeout(2300);
  ok(await a.evaluate(()=>document.getElementById('voiceOverlay').hidden&&/Mairie/.test(selectedDest?.name||'')),'Réessayer : nouvelle écoute, résultat trouvé, panneau fermé');
  ok(await a.evaluate(()=>window.__gum)===gum0,'mesure désactivée : plus d\'accès micro supplémentaire');
  // annuler
  await a.evaluate(()=>{window.__script={text:'la gare',silent:false};}); await a.click('.mic-btn[data-field=dest]'); await a.waitForTimeout(80); await a.click('#voiceOverlay .voice-actions button:first-child'); await a.waitForTimeout(500);
  ok(await a.evaluate(()=>document.getElementById('voiceOverlay').hidden&&!document.querySelector('.mic-btn.listening')&&/Mairie/.test(selectedDest?.name||'')),'Annuler : panneau fermé, rien modifié');
  // Échap + clic en dehors
  await a.click('.mic-btn[data-field=dest]'); await a.waitForTimeout(80); await a.keyboard.press('Escape'); await a.waitForTimeout(300);
  ok(await a.evaluate(()=>document.getElementById('voiceOverlay').hidden),'Échap ferme le panneau');
  await a.click('.mic-btn[data-field=dest]'); await a.waitForTimeout(80); await a.mouse.click(10,10); await a.waitForTimeout(300);
  ok(await a.evaluate(()=>document.getElementById('voiceOverlay').hidden),'toucher en dehors ferme le panneau');
  await a.evaluate(()=>{window.__script={text:'la mairie',silent:false,alts:null,err:null};});
  // 5. erreurs
  for(const [err,re] of [['not-allowed',/Micro refusé/],['network',/connexion/],['service-not-allowed',/dictée/i]]){
    await a.evaluate(e=>{window.__script={text:'',err:e};},err); await a.click('.mic-btn[data-field=dest]'); await a.waitForTimeout(900);
    ok(await a.evaluate(r=>new RegExp(r).test(document.getElementById('voiceText').textContent),re.source),'erreur '+err+' : message clair dans le panneau');
    await a.evaluate(()=>voiceCancel());
  }
  // 6. introuvable
  await say(a,'zzzxxqq'); await a.click('.mic-btn[data-field=dest]'); await a.waitForTimeout(2300);
  ok(await a.evaluate(()=>document.getElementById('destInput').value==='zzzxxqq'&&/pas trouvé/.test(document.body.innerText)),'lieu inconnu : texte gardé + message');
  // 7. 2e appui = terminer ; cacher l'onglet = abandon
  await say(a,'la mairie'); await a.click('.mic-btn[data-field=dest]'); await a.waitForTimeout(80);
  await a.evaluate(()=>{ Object.defineProperty(document,'hidden',{value:true,configurable:true}); document.dispatchEvent(new Event('visibilitychange')); });
  await a.waitForTimeout(300);
  ok(await a.evaluate(()=>!document.querySelector('.mic-btn.listening')&&window.__rec.at(-1).aborted),'onglet masqué : micro coupé');
  await a.evaluate(()=>{ Object.defineProperty(document,'hidden',{value:false,configurable:true}); document.dispatchEvent(new Event('visibilitychange')); });
  // ===== clavier =====
  await a.fill('#destInput','gare'); await a.waitForTimeout(700);
  ok(await a.evaluate(()=>document.querySelectorAll('.sug-item').length>0),'suggestions affichées en tapant');
  await a.press('#destInput','ArrowDown'); 
  ok(await a.evaluate(()=>!!document.querySelector('.sug-item.kbd')),'flèche bas : sélection clavier');
  await a.press('#destInput','Enter'); await a.waitForTimeout(300);
  ok(await a.evaluate(()=>/Gare/.test(selectedDest?.name||'')),'Entrée : choix de la suggestion',await a.evaluate(()=>selectedDest&&selectedDest.name));
  await a.fill('#destInput','mairie'); await a.waitForTimeout(700); await a.press('#destInput','Escape');
  ok(await a.evaluate(()=>document.getElementById('suggestionsBox').style.display==='none'),'Échap ferme la liste');
  await a.press('#destInput','Enter'); await a.waitForTimeout(800);
  ok(await a.evaluate(()=>/Mairie/.test(selectedDest?.name||'')),'Entrée sans sélection : premier résultat');
  // cache : même requête sans réseau
  const g0=geoCalls; await a.fill('#destInput','mairie'); await a.waitForTimeout(700);
  ok(geoCalls===g0,'même recherche : servie par le cache (0 requête)',[g0,geoCalls]);
  ok(await a.evaluate(()=>{const i=document.getElementById('destInput'); i.value='abc'; i.dispatchEvent(new Event('input')); return getComputedStyle(document.querySelector('#destInput ~ .clear-btn')).display!=='none';}),'✕ visible dès que le champ contient du texte');
  // ===== Mobiles =====
  for(const [name,dev] of [['iPhone13',require('playwright').devices['iPhone 13']],['Pixel7',require('playwright').devices['Pixel 7']]]){
    const X=await mk(dev.viewport.width,dev.viewport.height,{userAgent:dev.userAgent,deviceScaleFactor:dev.deviceScaleFactor,isMobile:true,hasTouch:true}); const p=X.p;
    const g=await p.evaluate(()=>{const r=e=>document.querySelector(e).getBoundingClientRect(); const m=r('.mic-btn[data-field=dest]'),i=r('#destInput'),b=r('.field-box');
      return {mw:m.width,mh:m.height,inb:m.right<=b.right+1&&m.left>=i.left,ov:document.documentElement.scrollWidth>innerWidth};});
    ok(g.mw>=36&&g.mh>=36&&g.inb&&!g.ov,name+' : micro ≥ 36 px, dans le champ, aucun débordement',g);
    await say(p,'de la gare à la mairie'); await p.tap('.mic-btn[data-field=origin]'); await p.waitForTimeout(2300);
    const r=await p.evaluate(()=>({o:selectedOrigin&&selectedOrigin.name,d:selectedDest&&selectedDest.name,ov:document.documentElement.scrollWidth>innerWidth}));
    ok(/Gare/.test(r.o||'')&&/Mairie/.test(r.d||'')&&!r.ov,name+' : dictée complète au toucher',r);
    await p.screenshot({path:'shot_f23_'+name+'.png'});
    await X.ctx.close();
  }
  // ===== Sans reconnaissance vocale (Firefox) =====
  const N=await mk(390,844,{},false);
  ok(await N.p.evaluate(()=>[...document.querySelectorAll('.mic-btn')].every(b=>b.hidden||getComputedStyle(b).display==='none')),'sans API vocale : micros masqués');
  await N.p.fill('#destInput','gare'); await N.p.waitForTimeout(700);
  ok(await N.p.evaluate(()=>document.querySelectorAll('.sug-item').length>0),'saisie clavier toujours fonctionnelle');
  await a.screenshot({path:'shot_f23_pc.png'});
  ok(errs.length===0,'aucune erreur JS',errs);
  console.log(fails?'ÉCHEC':'TOUT OK'); await browser.close(); process.exit(fails?1:0);
})();
