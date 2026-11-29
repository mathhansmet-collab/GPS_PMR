const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const HTML = path.resolve('../gps-pmr.html');
const ML = path.resolve('node_modules/maplibre-gl/dist/maplibre-gl.js');
const MLCSS = path.resolve('node_modules/maplibre-gl/dist/maplibre-gl.css');
function encode(n){ n = n<0 ? ~(n<<1) : (n<<1); let s=''; while(n>=0x20){ s+=String.fromCharCode((0x20|(n&0x1f))+63); n>>=5;} return s+String.fromCharCode(n+63); }
function polyline6(pts){ let la=0,lo=0,s=''; for(const [lon,lat] of pts){ const a=Math.round(lat*1e6), b=Math.round(lon*1e6); s+=encode(a-la)+encode(b-lo); la=a; lo=b;} return s; }
// ---- protobuf GTFS-RT minimal encoder
const vi=n=>{const o=[];while(n>127){o.push((n%128)|128);n=Math.floor(n/128);}o.push(n);return Buffer.from(o);};
const fld=(f,w,payload)=>Buffer.concat([vi(f*8+w),w===2?Buffer.concat([vi(payload.length),payload]):payload]);
const str=(f,s)=>fld(f,2,Buffer.from(s,'utf8'));
const tr=(text,lang)=>fld(1,2,Buffer.concat([str(1,text),str(2,lang)]));
const alertMsg=({route,header,desc,url,start,end})=>Buffer.concat([
  start||end?fld(1,2,Buffer.concat([start?fld(1,0,vi(start)):Buffer.alloc(0),end?fld(2,0,vi(end)):Buffer.alloc(0)])):Buffer.alloc(0),
  route?fld(5,2,str(2,route)):Buffer.alloc(0),
  url?fld(8,2,tr(url,'fr')):Buffer.alloc(0),
  fld(10,2,Buffer.concat([tr('(en) '+header,'en'),tr(header,'fr')])), desc?fld(11,2,tr(desc,'fr')):Buffer.alloc(0)]);
const feed=alerts=>Buffer.concat([fld(1,2,str(1,'2.0')), ...alerts.map((a,i)=>fld(2,2,Buffer.concat([str(1,'e'+i),fld(5,2,alertMsg(a))])))]);
const nowS=Math.floor(Date.now()/1000);

const lat0=47.4784, lon0=-0.5632, k=111320, cl=Math.cos(lat0*Math.PI/180);
const dLon=m=>m/(k*cl);
const DEST=[lat0, lon0+dLon(1600)];
const line=(a,b,n=20,bulge=0)=>Array.from({length:n+1},(_,i)=>{const t=i/n;return [a[0]+(b[0]-a[0])*t, a[1]+(b[1]-a[1])*t + bulge*Math.sin(Math.PI*t)/k];});
const CFG={rain:false, alerts:'elev', pharmacyHours:'Mo-Su 00:00-24:00', sncf:'ok', offline:false};
const STOPS=[
 {name:'Station Alpha',lat:lat0,lon:lon0+dLon(150),lines:['A'],accessible:true,dist:0},
 {name:'Station Beta',lat:lat0,lon:lon0+dLon(330),lines:['A'],accessible:true,dist:0},
 {name:'Station Omega',lat:lat0,lon:lon0+dLon(1450),lines:['A'],accessible:true,dist:0}];
const TRAMLINE={type:'Feature',properties:{color:'#e2001a',shortName:'A'},geometry:{type:'LineString',coordinates:line([lon0+dLon(100),lat0],[lon0+dLon(1500),lat0],40)}};
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function mock(page,log){
  await page.route('**/*', async route_ => {
    const req=route_.request(), url=req.url();
    const H={'access-control-allow-origin':'*','access-control-allow-headers':'*'};
    const json=(o,status=200)=>route_.fulfill({status,contentType:'application/json',headers:H,body:JSON.stringify(o)});
    if (url.startsWith('file://')) return route_.continue();
    if (CFG.offline) return route_.abort('internetdisconnected');
    if (url.includes('maplibre-gl.js')) return route_.fulfill({path:ML,contentType:'application/javascript'});
    if (url.includes('maplibre-gl.css')) return route_.fulfill({path:MLCSS,contentType:'text/css'});
    if (/openfreemap|cartocdn\.com\/gl\//.test(url)) return json({version:8,glyphs:'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',sources:{},layers:[{id:'bg',type:'background',paint:{'background-color':'#e8e8e8'}}]});
    if (url.includes('notify.ratpdev.com')) {
      log.push('alerts');
      if (CFG.alerts==='fail') return route_.fulfill({status:503,headers:H,body:''});
      const A=[{route:'A',header:'Ascenseur hors service à la station Station Alpha',desc:'Quai direction Nord',start:nowS-3600,end:nowS+3600},
        {route:'A',header:'Travaux : tram A ralenti',url:'https://www.irigo.fr/deviation/x.pdf',start:nowS-100,end:nowS+9999},
        {route:'B',header:'Ascenseur hors service à la station Station Omega',start:nowS-86400*3,end:nowS-86400}];   // expirée
      if (CFG.alerts==='none') A.length=0;
      return route_.fulfill({status:200,contentType:'application/x-protobuf',headers:H,body:feed(A)});
    }
    if (url.includes('open-meteo.com')) {
      const base=Math.floor(Date.now()/900000)*900;
      const times=Array.from({length:12},(_,i)=>base+(i+1)*900), ht=Array.from({length:4},(_,i)=>Math.floor(Date.now()/3600000)*3600+i*3600);
      return json({current:{temperature_2m:11,precipitation:CFG.rain?0.4:0,rain:CFG.rain?0.4:0,weather_code:CFG.rain?61:1,wind_speed_10m:10},
        minutely_15:{time:times,precipitation:times.map(()=>CFG.rain?0.6:0)}, hourly:{time:ht,precipitation_probability:ht.map(()=>CFG.rain?85:0)}});
    }
    if (url.includes('overpass') || url.includes('kumi') || url.includes('coffee') || url.includes('dresel') || url.includes('mail.ru')) {
      const body=decodeURIComponent((req.postData()||'').replace(/^data=/,''));
      if (body.includes('"covered"')) {
        log.push('shelter');
        // abri présent seulement si la requête longe le détour « safe » (lat décalée au nord)
        const lats=[...body.matchAll(/(\d+\.\d{5}),(-?\d+\.\d{5})/g)].map(m=>+m[1]);
        const detour=Math.max(...lats)>lat0+0.0006;
        if(!detour) return json({elements:[]});
        const g=line([lon0,lat0],[DEST[1],lat0],40,160).filter((_,i)=>i>=8&&i<=34).map(c=>({lat:c[1],lon:c[0]}));
        return json({elements:[{type:'way',id:7,tags:{covered:'yes'},geometry:g}]});
      }
      if (body.includes('socket:schuko')) { log.push('charge'); return json({elements:[{type:'node',id:501,lat:lat0+0.002,lon:lon0+0.001,tags:{'socket:schuko':'2',name:'Prise Médiathèque'}}]}); }
      if (body.includes('tram_stop') && !body.includes('rel[')) return json({elements:[
        {type:'node',id:90,lat:lat0+0.003,lon:lon0+0.002,tags:{railway:'station',name:'Gare Test SNCF',wheelchair:'yes'}},
        {type:'node',id:91,lat:lat0+0.004,lon:lon0+0.002,tags:{railway:'station',station:'light_rail',name:'Station Légère'}}]});
      if (body.includes('pharmacy')||body.includes('"restaurant"')) {
        const first=body.includes('pharmacy');
        const els=[
          {type:'node',id:15,lat:lat0+0.0003,lon:lon0+0.0003,tags:{amenity:'pharmacy',name:'Pharmacie Fermée',opening_hours:'Mo-Su 03:00-03:01',wheelchair:'yes'}},
          {type:'node',id:16,lat:lat0+0.0012,lon:lon0+0.0018,tags:{shop:'supermarket',name:'Super Test',opening_hours:'Mo-Su 00:00-24:00',wheelchair:'yes'}},
          {type:'node',id:11,lat:lat0+0.0008,lon:lon0+0.001,tags:{amenity:'pharmacy',name:'Pharmacie Test',opening_hours:CFG.pharmacyHours,wheelchair:'yes','door:width':'0.95'}},
          {type:'node',id:12,lat:lat0+0.0009,lon:lon0+0.0012,tags:{amenity:'restaurant',name:'Resto Rampe',opening_hours:'Mo-Su 00:00-00:01',wheelchair:'limited','ramp:wheelchair':'yes'}},
          {type:'node',id:13,lat:lat0+0.001,lon:lon0+0.0014,tags:{amenity:'restaurant',name:'Resto Sans Horaires',wheelchair:'yes','toilets:wheelchair':'yes'}},
          {type:'node',id:14,lat:lat0+0.0011,lon:lon0+0.0016,tags:{amenity:'restaurant',name:'Resto 24h',opening_hours:'24/7','door:width':'70 cm',wheelchair:'yes'}}];
        return json({elements:first?els.slice(0,3):els.slice(3)});
      }
      if (body.includes('"highway"="steps"')) return json({elements:[]});
      return json({elements:[]});
    }
    if (url.includes('geocodage/reverse')) return json({features:[{properties:{label:'12 Rue du Test 49100 Angers',city:'Angers'}}]});
    if (url.includes('altimetrie')) { const n=(new URL(url).searchParams.get('lon')||'').split('|').length; return json({elevations:Array.from({length:n},()=>50)}); }
    if (url.includes('valhalla') && url.includes('/height')) return json({height:[]});
    if (url.includes('valhalla')) {
      let pl={}; try{pl=JSON.parse(new URL(url).searchParams.get('json'));}catch{}
      const [A,B]=pl.locations; const o=(pl.costing_options&&pl.costing_options.pedestrian)||{};
      const bulge=o.use_lit?160:0;
      const pts=line([A.lon,A.lat],[B.lon,B.lat],40,bulge);
      let len=0; for(let i=1;i<pts.length;i++){len+=Math.hypot((pts[i][0]-pts[i-1][0])*k*cl,(pts[i][1]-pts[i-1][1])*k);}
      const m=Math.floor(pts.length/2);
      const mans=[{instruction:'Dirigez-vous vers l\'est.',length:len/2000,type:1,begin_shape_index:0,end_shape_index:m,verbal_post_transition_instruction:'Continuez.'},{instruction:'Vous êtes arrivé.',length:len/2000,type:4,begin_shape_index:m,end_shape_index:pts.length-1}];
      return json({trip:{summary:{time:Math.round(len/1.4),length:len/1000},legs:[{shape:polyline6(pts),maneuvers:mans}]}});
    }
    if (url.includes('data.angers.fr')) return json(url.includes('/records')?{results:[]}:[]);
    if (url.includes('/api/1/datasets/equipements-delevatique')) return CFG.sncf==='fail'?route_.fulfill({status:503,headers:H,body:''}):json({resources:[{format:'csv',url:'https://static.data.gouv.fr/lifts.csv',last_modified:'2026-11-26T08:00:00'}]});
    if (url.includes('static.data.gouv.fr/lifts.csv')) return route_.fulfill({status:200,contentType:'text/csv',headers:H,body:'Nom de la gare;Équipement;État;Localisation\nGare Test SNCF;Ascenseur quai 1;Hors service;Quai 1\nGare Test SNCF;Ascenseur hall;En service;Hall\nAutre Gare;Ascenseur;En service;x\n'});
    if (url.includes('data.gouv.fr')) return json({resources:[]});
    return route_.fulfill({status:404,body:'',headers:H});
  });
}
const initScript=()=>{
  const synth={speak(){},cancel(){},getVoices:()=>[],onvoiceschanged:null};
  Object.defineProperty(window,'speechSynthesis',{value:synth,configurable:true}); window.SpeechSynthesisUtterance=function(t){this.text=t;};
};
let fails=0; const ok=(c,m,extra)=>{ if(!c){fails++;console.log('❌',m,extra===undefined?'':JSON.stringify(extra));} else console.log('✅',m); };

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
