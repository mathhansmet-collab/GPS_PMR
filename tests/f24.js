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
  ok(t.some(s=>/^Dans \d+ mètres, tournez à gauche sur la rue Larevellière/.test(s)),'annonce « Dans X mètres, tournez… » présente');
  ok(t.some(s=>/^Continuez sur l'avenue Pasteur\. Dans \d+ mètres, tournez à gauche sur la rue Larevellière/.test(s)),'rappel avec la rue actuelle (Avenue Pasteur) + prochaine rue');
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
