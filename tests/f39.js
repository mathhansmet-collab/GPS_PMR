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

const http=require('http'), PORT=8766;
const srv=http.createServer((q,r)=>{ const u=decodeURIComponent(q.url.split('?')[0]); const f=path.join(path.resolve('..'),u==='/'?'index.html':u);
  if(!f.startsWith(path.resolve('..'))||!fs.existsSync(f)||fs.statSync(f).isDirectory()){r.writeHead(404);return r.end();}
  const ext=path.extname(f); r.writeHead(200,{'content-type':{'.html':'text/html','.js':'text/javascript','.json':'application/manifest+json','.png':'image/png'}[ext]||'text/plain'}); fs.createReadStream(f).pipe(r); }).listen(PORT);
fs.copyFileSync(HTML,path.resolve('../index.html'));
const recInit=()=>{
  window.__vib=[]; window.__spk=[];
  Object.defineProperty(navigator,'vibrate',{value:(p)=>{window.__vib.push(p);return true;},configurable:true});
  const synth={speaking:false,paused:false,getVoices:()=>[],onvoiceschanged:null,addEventListener(){},speak(u){window.__spk.push(u.text); setTimeout(()=>u.onend&&u.onend(),50);},cancel(){},resume(){}};
  Object.defineProperty(window,'speechSynthesis',{value:synth,configurable:true}); window.SpeechSynthesisUtterance=function(t){this.text=t;};
};
(async()=>{
  const browser=await chromium.launch({args:['--use-gl=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist']});
  const errs=[];
  async function open(vp,url,extra){
    const ctx=await browser.newContext(Object.assign({geolocation:{latitude:lat0,longitude:lon0},permissions:['geolocation'],viewport:vp,deviceScaleFactor:1,serviceWorkers:'block'},extra||{}));
    await ctx.addInitScript(recInit);
    const p=await ctx.newPage(); p.on('pageerror',e=>errs.push('PAGEERROR '+e.message+' @ '+(e.stack||'').split('\n').slice(1,4).join(' | '))); p.on('console',m=>{ if(m.type()==='error'&&!/Failed to load resource|glyph|pbf|Unimplemented|^Error$/.test(m.text())) errs.push('CONSOLE '+m.text()); }); await mock(p,[]);
    await p.goto(url||('file://'+HTML)); await p.waitForFunction(()=>typeof allPlaces!=='undefined'&&allPlaces.length>0,null,{timeout:15000}).catch(()=>{}); await p.waitForTimeout(1800);
    await p.evaluate(([la,lo])=>{ allPlaces.push({id:'t_wc',cat:'toilet',name:'WC PMR Test',lat:la+0.0012,lon:lo+0.0009,access:'yes',accessLabel:'Accessible',address:'',details:'',features:[]},{id:'t_pk',cat:'parking',name:'Place PMR Test',lat:la+0.0006,lon:lo-0.0008,access:'yes',accessLabel:'Stationnement PMR',address:'',details:'',features:[]}); },[lat0,lon0]);
    return {ctx,p};
  }
  // ================= A. MODE MONTRE (250 px, pas de ?mode) =================
  { const {ctx,p}=await open({width:250,height:250});
    const st=await p.evaluate(()=>{ const cs=(e,pr)=>getComputedStyle(e)[pr]; const cards=[...document.querySelectorAll('.w-card')];
      const vis=e=>{const r=e.getBoundingClientRect();return r.width>0&&r.height>0&&getComputedStyle(e).display!=='none';};
      const btns=[...document.querySelectorAll('.w-btn')].filter(vis);
      const texts=[...document.querySelectorAll('#watchUI *')].filter(e=>vis(e)&&e.childNodes.length&&[...e.childNodes].some(n=>n.nodeType===3&&n.textContent.trim())).map(e=>[e.className||e.tagName,parseFloat(cs(e,'fontSize'))]);
      return { cls:document.body.className, mapDisp:cs(document.getElementById('map'),'display'), sbDisp:cs(document.querySelector('.sidebar'),'display'), tbDisp:cs(document.querySelector('.toolbar'),'display'),
        bg:cs(document.body,'backgroundColor'), uiBg:cs(document.getElementById('watchUI'),'backgroundColor'), n:cards.length, h:cards.map(c=>Math.round(c.getBoundingClientRect().height)), vh:innerHeight,
        snap:cs(document.getElementById('wScroll'),'scrollSnapType'), pad:cs(cards[0],'padding'), padPx:[cs(cards[0],'paddingTop'),cs(cards[0],'paddingLeft')], 
        btn:btns.map(b=>({h:Math.round(b.getBoundingClientRect().height),r:cs(b,'borderRadius'),f:parseFloat(cs(b,'fontSize'))})), smallText:texts.filter(t=>t[1]<18),
        bf:[...document.querySelectorAll('*')].filter(e=>{const c=getComputedStyle(e);return (c.backdropFilter&&c.backdropFilter!=='none')||(c.webkitBackdropFilter&&c.webkitBackdropFilter!=='none');}).map(e=>e.className||e.tagName).slice(0,5) }; });
    console.log('WATCH',JSON.stringify(st));
    ok(/watch-mode/.test(st.cls),'A: mode montre actif à 250 px');
    ok(st.mapDisp==='none'&&st.sbDisp==='none'&&st.tbDisp==='none','A: carte, panneau et barre masqués');
    ok(st.bg==='rgb(0, 0, 0)'&&st.uiBg==='rgb(0, 0, 0)','A: fond noir pur #000');
    ok(st.n===4&&st.h.every(h=>Math.abs(h-st.vh)<=1),'A: 4 cartes plein écran (100dvh)',[st.n,st.h,st.vh]);
    ok(/y/.test(st.snap)&&/mandatory/.test(st.snap),'A: scroll snap vertical obligatoire',st.snap);
    ok(Math.abs(parseFloat(st.padPx[0])-0.14*250)<2&&Math.abs(parseFloat(st.padPx[1])-0.12*250)<2,'A: marges 14 % / 12 % (écran rond)',st.padPx);
    ok(st.btn.length>=5&&st.btn.every(b=>b.h>=52&&b.f>=18&&/^(999px|\d{4,}px)/.test(b.r)),'A: boutons pilules ≥ 52 px, police ≥ 18 px',st.btn);
    ok(st.smallText.length===0,'A: aucun texte < 18 px',st.smallText);
    ok(st.bf.length===0,'A: aucun flou (backdrop-filter)',st.bf);
    ok(await p.evaluate(()=>document.getElementById('wSos').getAttribute('href')==='tel:112'&&/SOS/.test(document.getElementById('wSos').textContent)),'A: bouton SOS / 112 (tel:112)');
    // Carte 2 : toilettes PMR en 1 tap -> itinéraire + guidage
    await p.evaluate(()=>{ window.__vib.length=0; });
    await p.click('#wCard2 .w-btn:nth-of-type(1)',{force:true}).catch(async()=>{ await p.evaluate(()=>document.querySelector('#wCard2 .w-btn').click()); });
    await p.waitForFunction(()=>currentRoute&&isNavigating,null,{timeout:15000}).catch(()=>{}); await p.waitForTimeout(800);
    const g=await p.evaluate(()=>({nav:isNavigating,dest:currentRoute&&currentRoute.destName,msg:document.getElementById('wNearMsg').textContent,cat:allPlaces.find(x=>x.name===(currentRoute&&currentRoute.destName))?.cat}));
    ok(g.nav&&g.cat==='toilet'&&/🚻/.test(g.msg),'A: « Toilettes PMR » calcule l\'itinéraire et lance le guidage',g);
    // Carte 1 pendant le guidage
    await p.waitForTimeout(1800);
    const c1=await p.evaluate(()=>({arrow:getComputedStyle(document.getElementById('wArrow')).display,flag:!document.getElementById('wFlag').hidden,dist:document.getElementById('wDist').textContent,street:document.getElementById('wStreet').textContent,rot:document.getElementById('wArrowG').getAttribute('transform'),stop:!document.getElementById('wStop').hidden,y:document.getElementById('wScroll').scrollTop}));
    console.log('CARD1',JSON.stringify(c1));
    ok((c1.arrow!=='none'||c1.flag)&&/\d+ ?(m|km)|Prêt|Arrivé|—/.test(c1.dist)&&c1.street.length>0&&c1.stop,'A: carte 1 : flèche, distance et rue pendant le guidage',c1);
    await p.evaluate(()=>stopGuidance());
    // Retour haptique + voix : changement d'étape (positions injectées le long du tracé)
    await p.evaluate(()=>{ routeTo(47.4806,-0.5600,'Destination test'); }); await p.waitForFunction(()=>currentRoute&&currentRoute.destName==='Destination test',null,{timeout:12000}).catch(()=>{});
    await p.evaluate(()=>{ startGuidance(false); window.__vib.length=0; window.__spk.length=0; }); await p.waitForTimeout(1500);
    await p.evaluate(()=>{ const c=currentRoute.coords,g=nav.geo; const tgt=nav.stepStarts[1]+8; let i=0; while(i<c.length-1&&g.cum[i]<tgt) i++; nav.progress=Math.max(0,tgt-20); processGuidance(c[i][1],c[i][0],5); }); await p.waitForTimeout(800);
    const hv=await p.evaluate(()=>({idx:nav&&nav.stepIdx,pat:window.__vib.some(v=>Array.isArray(v)&&v.join()==='200,100,200'),spk:window.__spk.length,dist:document.getElementById('wDist').textContent}));
    console.log('HAPTIC',JSON.stringify(hv));
    ok(hv.idx>=1&&hv.pat&&hv.spk>=1,'A: changement de direction : vibration [200,100,200] + voix',hv);
    await p.evaluate(()=>stopGuidance());
    // Carte 3 : batterie + obstacle
    await p.evaluate(()=>{ document.getElementById('battPct').value='62'; document.getElementById('battRange').value='30'; document.getElementById('battReserve').value='15'; battChanged(); }); await p.waitForTimeout(1700);
    const bt=await p.evaluate(()=>({big:document.getElementById('wBatt').textContent,km:document.getElementById('wBattKm').textContent,fs:parseFloat(getComputedStyle(document.getElementById('wBatt')).fontSize)}));
    ok(/62 ?%/.test(bt.big)&&/19 km/.test(bt.km)&&bt.fs>=40,'A: carte 3 : autonomie en gros chiffres',bt);
    const n0=await p.evaluate(()=>communityObstacles.length);
    await p.evaluate(()=>document.querySelector('#wCard3 .w-btn').click()); await p.waitForTimeout(1500);
    const ob=await p.evaluate(()=>({n:communityObstacles.length,last:communityObstacles[0],msg:document.getElementById('wObsMsg').textContent,pos:userPos}));
    ok(ob.n===n0+1&&Math.abs(ob.last.lat-ob.pos.lat)<1e-6&&/enregistré/.test(ob.msg),'A: « Obstacle ici » enregistre la position GPS sans clavier',{n0,n:ob.n,msg:ob.msg});
    await p.screenshot({path:'shot_watch_card3.png'});
    await p.evaluate(()=>document.getElementById('wScroll').scrollTo({top:document.getElementById('wCard4').offsetTop}));
    await p.waitForTimeout(500); await p.screenshot({path:'shot_watch_card4.png'});
    await p.evaluate(()=>document.getElementById('wScroll').scrollTo({top:0})); await p.waitForTimeout(300); await p.screenshot({path:'shot_watch_card1.png'});
    await ctx.close(); }
  // ================= B. Aperçu ?mode=watch sur grand écran + retour =================
  { const {ctx,p}=await open({width:1000,height:700},'file://'+HTML+'?mode=watch');
    ok(await p.evaluate(()=>document.body.classList.contains('watch-mode')&&document.body.classList.contains('watch-forced')&&getComputedStyle(document.getElementById('map')).display==='none'),'B: ?mode=watch force le mode montre');
    ok(await p.evaluate(()=>!document.getElementById('wQuit').hidden),'B: bouton « Quitter l\'aperçu » présent');
    await p.evaluate(()=>previewWatchMode(false)); await p.waitForTimeout(500);
    ok(await p.evaluate(()=>!document.body.classList.contains('watch-mode')&&getComputedStyle(document.getElementById('map')).display!=='none'&&getComputedStyle(document.querySelector('.sidebar')).display!=='none'),'B: retour à l\'affichage PC normal');
    await p.evaluate(()=>openHelp()); 
    ok(await p.evaluate(()=>/Aperçu Mode Montre/.test(document.getElementById('helpDlg').textContent)&&/Tester alerte montre/.test(document.getElementById('helpDlg').textContent)),'B: menu Aide : Aperçu Mode Montre + Tester alerte montre');
    await p.evaluate(()=>document.getElementById('helpDlg').close());
    ok(await p.evaluate(()=>!!document.getElementById('watchAlertBtn')&&!!document.getElementById('watchAlertBtn2')),'B: toggle « Alertes Montre » dans GPS & Trajets et dans Réglages');
    // PC : pas de perturbation (la pilule mobile-only reste masquée)
    ok(await p.evaluate(()=>getComputedStyle(document.getElementById('watchAlertBtn2')).display==='none'),'B: PC : pilule Réglages masquée (barre inchangée)');
    await ctx.close(); }
  // ================= C. iPhone non installé : bulle d'aide =================
  { const {ctx,p}=await open({width:390,height:844},null,{userAgent:'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1',isMobile:true,hasTouch:true});
    await p.evaluate(()=>toggleWatchAlerts()); await p.waitForTimeout(400);
    const b=await p.evaluate(()=>({hid:document.getElementById('watchBubble').hidden,t:document.getElementById('watchBubble').textContent,on:watchAlerts.on,perm:Notification.permission}));
    ok(!b.hid&&/Partager/.test(b.t)&&/Sur l.écran d.accueil/.test(b.t)&&/Apple Watch/.test(b.t)&&!b.on,'C: iPhone hors écran d\'accueil : bulle explicative, aucune demande de permission',b);
    await ctx.close(); }
  // ================= D. Notifications via Service Worker =================
  { const fullPath=require('fs').existsSync('/opt/pw-browsers/chromium-1243/chrome-linux64/chrome')?'/opt/pw-browsers/chromium-1243/chrome-linux64/chrome':null;
    const b2=fullPath?await chromium.launch({executablePath:fullPath,args:['--headless=new','--use-gl=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist']}):browser;
    const ctx=await b2.newContext({geolocation:{latitude:lat0,longitude:lon0},viewport:{width:390,height:844},isMobile:true,hasTouch:true,serviceWorkers:'allow'});
    await ctx.grantPermissions(['geolocation','notifications'],{origin:'http://localhost:'+PORT});
    await ctx.addInitScript(recInit);
    await ctx.route(/maplibre-gl\.(js|css)/,r=>r.fulfill({path:r.request().url().includes('.css')?MLCSS:ML,contentType:r.request().url().includes('.css')?'text/css':'application/javascript'}));
    const p=await ctx.newPage(); p.on('pageerror',e=>errs.push('PAGEERROR '+e.message+' @ '+(e.stack||'').split('\n').slice(1,4).join(' | '))); await mock(p,[]); await p.route(/localhost:8766/,r=>r.continue());
    await p.goto('http://localhost:'+PORT+'/index.html'); await p.waitForTimeout(3500); await p.reload(); await p.waitForTimeout(3000);
    ok(await p.evaluate(async()=>{const r=await navigator.serviceWorker.getRegistration(); return !!(r&&r.active&&navigator.serviceWorker.controller);}),'D: Service Worker actif');
    const swSrc=fs.readFileSync(path.resolve('../sw.js'),'utf8'); ok(/notificationclick/.test(swSrc)&&/next-step/.test(swSrc)&&/stop-gps/.test(swSrc),'D: sw.js gère notificationclick (next-step / stop-gps)');
    ok(await p.evaluate(()=>!watchAlerts.on),'D: alertes désactivées par défaut');
    await p.evaluate(()=>{ const sent=[]; }); 
    await p.evaluate(()=>toggleWatchAlerts()); await p.waitForTimeout(1200);
    ok(await p.evaluate(()=>watchAlerts.on&&document.getElementById('watchAlertBtn').getAttribute('aria-checked')==='true'&&Notification.permission==='granted'),'D: toggle : permission demandée sur action, alertes actives');
    const n1=await p.evaluate(async()=>{ const r=await navigator.serviceWorker.ready; return (await r.getNotifications()).map(n=>({tag:n.tag,title:n.title,body:n.body})); });
    ok(n1.some(n=>n.tag==='gps-pmr-info'),'D: notification de confirmation affichée',n1);
    await p.evaluate(()=>testWatchAlert()); await p.waitForTimeout(1200);
    const n2=await p.evaluate(async()=>{ const r=await navigator.serviceWorker.ready; return (await r.getNotifications({tag:'gps-pmr-step'})).map(n=>({tag:n.tag,body:n.body,renotify:n.renotify,vib:n.vibrate,actions:(n.actions||[]).map(a=>a.action+':'+a.title),icon:n.icon,badge:n.badge,lang:n.lang})); });
    console.log('NOTIF',JSON.stringify(n2));
    ok(n2.length===1&&n2[0].body==='Dans 30 m : Bateau de trottoir à droite','D: test : « Dans 30 m : Bateau de trottoir à droite »',n2);
    ok(n2[0]&&n2[0].renotify===true&&n2[0].vib&&n2[0].vib.length>0,'D: tag gps-pmr-step + renotify + vibration (motif selon le type)',n2[0]);
    ok(n2[0]&&n2[0].actions.join('|')==='next-step:Étape suivante|stop-gps:Arrêter','D: actions Étape suivante / Arrêter',n2[0]&&n2[0].actions);
    ok(n2[0]&&/\/icons\/icon-192\.png$/.test(n2[0].icon)&&/\/icons\/icon-192\.png$/.test(n2[0].badge),'D: icon et badge = icons/icon-192.png',n2[0]);
    await p.evaluate(()=>sendWatchGuidanceNotification('Étape 2','Tournez à gauche','gps-pmr-step')); await p.waitForTimeout(800);
    ok(await p.evaluate(async()=>{ const r=await navigator.serviceWorker.ready; return (await r.getNotifications({tag:'gps-pmr-step'})).length===1; }),'D: la notification suivante remplace la précédente (pas d\'empilement)');
    // déclencheurs automatiques
    await p.evaluate(()=>routeTo(47.4806,-0.5600,'Destination test')); await p.waitForFunction(()=>currentRoute&&currentRoute.destName==='Destination test',null,{timeout:12000}).catch(()=>{});
    await p.evaluate(async()=>{ const r=await navigator.serviceWorker.ready; for(const n of await r.getNotifications()) n.close(); });
    await p.evaluate(()=>startGuidance(false)); await p.waitForTimeout(1500);
    const n3=await p.evaluate(async()=>{ const r=await navigator.serviceWorker.ready; return (await r.getNotifications()).map(n=>n.tag+'|'+n.title); });
    ok(n3.some(x=>/gps-pmr-step\|🧭 Guidage démarré/.test(x)),'D: notification au démarrage du guidage',n3);
    await p.evaluate(()=>{ const r=currentRoute, n=r.coords.length, last=r.steps[r.steps.length-1]; r.steps=[r.steps[0],{...r.steps[0],instruction:'Tournez à droite sur la rue Test',type:10,street:'Rue Test',beginIdx:Math.floor(n*0.55)},last]; nav=buildNavState(r); });
    const feed=(off)=>p.evaluate((off)=>{ const c=currentRoute.coords,g=nav.geo; const tgt=nav.stepStarts[1]-off; let i=0; while(i<c.length-2&&g.cum[i+1]<tgt) i++; const f=(tgt-g.cum[i])/Math.max(1e-9,(g.cum[i+1]-g.cum[i])); const lon=c[i][0]+(c[i+1][0]-c[i][0])*f, lat=c[i][1]+(c[i+1][1]-c[i][1])*f; nav.progress=Math.max(0,tgt-20); processGuidance(lat,lon,5); },off);
    const titles=()=>p.evaluate(async()=>{ const r=await navigator.serviceWorker.ready; return (await r.getNotifications({tag:'gps-pmr-step'})).map(n=>n.title+'|'+n.body); });
    await feed(115); await p.waitForTimeout(900); const t1=await titles(); console.log('TIER',JSON.stringify(t1));
    ok(t1.length===1&&/Dans \d+ m/.test(t1[0]),'D: nouvelle étape : « Dans X m » envoyé (tier 120 m)',t1);
    await feed(6); await p.waitForTimeout(2000); const t2=await titles(); console.log('NOW',JSON.stringify(t2));
    ok(t2.length===1&&/Maintenant/.test(t2[0]),'D: « Maintenant » remplace la précédente (pas d\'empilement)',t2);
    // alerte de pente / bateau de trottoir
    const al=await p.evaluate(()=>{ if(!(currentRoute.alerts&&currentRoute.alerts.length)) currentRoute.alerts=[{along:Math.max(40,nav.progress+60),short:'Bordure de 12 cm',voice:'Attention, bordure de douze centimètres.',severity:3}]; const a=currentRoute.alerts[0]; if(!a) return null; const c=currentRoute.coords,g=nav.geo; const tgt=Math.max(0,a.along-30); let i=0; while(i<c.length-1&&g.cum[i]<tgt) i++; nav.progress=Math.max(0,tgt-5); processGuidance(c[i][1],c[i][0],5); return {short:a.short}; });
    await p.waitForTimeout(900);
    const n5=await p.evaluate(async()=>{ const r=await navigator.serviceWorker.ready; return (await r.getNotifications({tag:'gps-pmr-alert'})).map(n=>n.title+'|'+n.body); });
    console.log('ALERT',JSON.stringify(al),JSON.stringify(n5));
    ok(al&&n5.length===1&&/⚠️/.test(n5[0]),'D: alerte (pente / bordure) envoyée sur son propre canal',n5);
    // batterie sous la réserve
    await p.evaluate(()=>{ watchBattWarned=false; document.getElementById('battPct').value='10'; document.getElementById('battReserve').value='15'; battChanged(); }); await p.waitForTimeout(1200);
    ok(await p.evaluate(async()=>{ const r=await navigator.serviceWorker.ready; return (await r.getNotifications({tag:'gps-pmr-batt'})).length===1; }),'D: alerte batterie sous la réserve');
    // action « Arrêter » reçue depuis le Service Worker
    ok(await p.evaluate(()=>isNavigating),'D: guidage en cours avant l\'action');
    const sw=ctx.serviceWorkers()[0];
    if (sw) await sw.evaluate(async()=>{ const l=await self.clients.matchAll({type:'window',includeUncontrolled:true}); l.forEach(c=>c.postMessage({type:'watch-action',action:'stop-gps'})); });
    await p.waitForTimeout(800);
    ok(!(await p.evaluate(()=>isNavigating)),'D: action « Arrêter » de la notification arrête le guidage');
    await p.evaluate(()=>toggleWatchAlerts()); await p.waitForTimeout(500);
    ok(await p.evaluate(()=>!watchAlerts.on),'D: toggle OFF');
    await ctx.close(); if(b2!==browser) await b2.close(); }
  ok(errs.length===0,'aucune erreur JS',errs);
  srv.close(); console.log(fails?'ÉCHEC':'TOUT OK'); await browser.close(); process.exit(fails?1:0);
})();
