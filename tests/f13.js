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
const CFG={rain:false, alerts:'elev', pharmacyHours:'Mo-Su 00:00-24:00'};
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
      if (body.includes('pharmacy')||body.includes('"restaurant"')) {
        const first=body.includes('pharmacy');
        const els=[
          {type:'node',id:11,lat:lat0+0.0008,lon:lon0+0.001,tags:{amenity:'pharmacy',name:'Pharmacie Test',opening_hours:CFG.pharmacyHours,wheelchair:'yes','door:width':'0.95'}},
          {type:'node',id:12,lat:lat0+0.0009,lon:lon0+0.0012,tags:{amenity:'restaurant',name:'Resto Rampe',opening_hours:'Mo-Su 00:00-00:01',wheelchair:'limited','ramp:wheelchair':'yes'}},
          {type:'node',id:13,lat:lat0+0.001,lon:lon0+0.0014,tags:{amenity:'restaurant',name:'Resto Sans Horaires',wheelchair:'yes','toilets:wheelchair':'yes'}},
          {type:'node',id:14,lat:lat0+0.0011,lon:lon0+0.0016,tags:{amenity:'restaurant',name:'Resto 24h',opening_hours:'24/7','door:width':'70 cm',wheelchair:'yes'}}];
        return json({elements:first?els.slice(0,1):els.slice(1)});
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
    if (url.includes('data.gouv.fr')) return json({resources:[]});
    return route_.fulfill({status:404,body:'',headers:H});
  });
}
const initScript=()=>{
  const synth={speak(){},cancel(){},getVoices:()=>[],onvoiceschanged:null};
  Object.defineProperty(window,'speechSynthesis',{value:synth,configurable:true}); window.SpeechSynthesisUtterance=function(t){this.text=t;};
};
let fails=0; const ok=(c,m,extra)=>{ if(!c){fails++;console.log('❌',m,extra===undefined?'':JSON.stringify(extra));} else console.log('✅',m); };

(async()=>{
  const browser=await chromium.launch({args:['--use-gl=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist']});
  const errs=[];
  const mk=async(w,h)=>{
    const log=[]; const ctx=await browser.newContext({geolocation:{latitude:lat0,longitude:lon0},permissions:['geolocation'],viewport:{width:w,height:h}});
    await ctx.addInitScript(initScript); await ctx.addInitScript(()=>{ try{localStorage.setItem('gps_pmr_lit_mode','never');}catch{} });
    const p=await ctx.newPage(); p.on('pageerror',e=>errs.push('PAGEERROR '+e.message)); await mock(p,log);
    await p.goto('file://'+HTML); await p.waitForTimeout(3000);
    await p.evaluate(({S,T})=>{ irigoTramStops=S; irigoTramFeatures=[T]; },{S:STOPS,T:TRAMLINE});
    return {ctx,p,log};
  };

  // ===== 1. Accèslibre profil + filtres annuaire =====
  const M=await mk(1366,768); const a=M.p;
  const prof=await a.evaluate(()=>extractAcceslibreProfile({entree_plain_pied:true,entree_largeur_mini:92,entree_marches_rampe:'fixe',sanitaires_adaptes:true}));
  ok(prof.al&&prof.al.door===92&&prof.al.ramp&&prof.al.wc&&prof.al.flat,'extractAcceslibreProfile -> al',prof.al);
  ok(await a.evaluate(()=>parseWidthCm('0.9')===90&&parseWidthCm('85 cm')===85&&parseWidthCm('1,2 m')===120&&parseWidthCm('abc')===null&&parseWidthCm('90')===90),'parseWidthCm');
  // zone refresh -> lieux OSM avec horaires
  await a.evaluate(()=>refreshCurrentZone(true)); await a.waitForTimeout(5000);
  const pl=await a.evaluate(()=>allPlaces.filter(p=>p.id.startsWith('osm_n')).map(p=>({n:p.name,h:p.hours,al:p.al})));
  console.log('OSM places',JSON.stringify(pl));
  ok(pl.some(p=>p.n==='Pharmacie Test'&&p.al.door===95&&p.h==='Mo-Su 00:00-24:00'),'OSM: porte + horaires lus');
  ok(pl.some(p=>p.n==='Resto Rampe'&&p.al.ramp),'OSM: rampe lue');
  // annuaire
  await a.evaluate(()=>switchTab&&switchTab('places')).catch(()=>{});
  const names=async()=>a.evaluate(()=>[...document.querySelectorAll('#dirList .dir-title')].map(x=>x.textContent.replace(/^\S+\s/,'')));
  const all0=await names(); ok(all0.length>=4,'annuaire liste les lieux',all0);
  await a.evaluate(()=>document.querySelector('#dirFineChips [data-f="door90"]').click());
  let n1=await names(); ok(n1.length===1&&n1[0]==='Pharmacie Test','filtre porte ≥ 90 cm',n1);
  await a.evaluate(()=>document.querySelector('#dirFineChips [data-f="door90"]').click());
  await a.evaluate(()=>document.querySelector('#dirFineChips [data-f="doorme"]').click());
  const lbl=await a.evaluate(()=>document.querySelector('#dirFineChips [data-f="doorme"]').textContent);
  n1=await names(); ok(/≥ \d+ cm/.test(lbl)&&n1.includes('Pharmacie Test'),'filtre « mon fauteuil »',[lbl,n1]);
  await a.evaluate(()=>document.querySelector('#dirFineChips [data-f="doorme"]').click());
  await a.evaluate(()=>document.querySelector('#dirFineChips [data-f="ramp"]').click());
  n1=await names(); ok(n1.includes('Resto Rampe')&&!n1.includes('Resto 24h')===false,'filtre rampe / plain-pied',n1);
  await a.evaluate(()=>document.querySelector('#dirFineChips [data-f="ramp"]').click());
  await a.evaluate(()=>document.querySelector('#dirFineChips [data-f="wc"]').click());
  n1=await names(); ok(n1.length===1&&n1[0]==='Resto Sans Horaires','filtre WC adaptés',n1);
  await a.evaluate(()=>document.querySelector('#dirFineChips [data-f="wc"]').click());
  await a.evaluate(()=>document.querySelector('#dirFineChips [data-f="open"]').click());
  n1=await names(); ok(n1.includes('Pharmacie Test')&&n1.includes('Resto 24h')&&!n1.includes('Resto Sans Horaires')&&!n1.includes('Resto Rampe'),'filtre ouvert maintenant',n1);
  const badges=await a.evaluate(()=>document.querySelector('#dirList').textContent.includes('Ouvert'));
  ok(badges,'badge « Ouvert » affiché');
  ok(await a.evaluate(()=>document.getElementById('dirFineNote').style.display==='block'),'note de filtre affichée');
  await a.waitForTimeout(500);
  await a.waitForTimeout(400); const mapCount=await a.evaluate(()=>map.getSource('pois').serialize().data.features.map(f=>f.properties.name));
  ok(mapCount.length===n1.length&&mapCount.includes('Pharmacie Test'),'la carte applique aussi les filtres',mapCount);
  await a.screenshot({path:'shot_f13_dir_pc.png'});
  await a.evaluate(()=>document.querySelector('#dirFineChips [data-f="open"]').click());
  ok((await names()).length===all0.length,'retrait du filtre = liste complète');
  // popup
  await a.evaluate(()=>openPlacePopup(allPlaces.find(p=>p.name==='Pharmacie Test')));
  ok(await a.evaluate(()=>document.querySelector('.maplibregl-popup').innerText.includes('Ouvert')&&document.querySelector('.maplibregl-popup').innerText.includes('Mo-Su 00:00-24:00')),'popup: horaires + ouvert');
  await a.evaluate(()=>document.querySelector('.maplibregl-popup-close-button')&&document.querySelector('.maplibregl-popup-close-button').click());

  // ===== 2. Décodage GTFS-RT =====
  const dec=await a.evaluate(async()=>{ const r=await fetch('https://notify.ratpdev.com/api/networks/RD%20ANGERS/alerts/gtfsrt'); const l=decodeGtfsRtAlerts(new Uint8Array(await r.arrayBuffer())); return l.map(x=>({r:x.routes,h:x.header,u:x.url,s:x.start>0,e:x.end>0})); });
  ok(dec.length===3&&dec[0].h.startsWith('Ascenseur hors service')&&dec[1].u==='https://www.irigo.fr/deviation/x.pdf'&&dec[0].r[0]==='A','décodage protobuf (fr privilégié, url, routes)',dec);
  await M.ctx.close();

  // ===== 3. Pluie + tram + alerte ascenseur (PC) =====
  CFG.rain=true; CFG.alerts='elev';
  const R=await mk(1366,768); const r=R.p;
  await r.evaluate(({d})=>routeTo(d[0],d[1],'Destination test'),{d:DEST});
  await r.waitForTimeout(9000);
  const st=await r.evaluate(()=>({list:variants.list.map(v=>({k:v.key,min:Math.round(v.timeSec/60),len:Math.round(v.lengthM),sh:v.shelter,sc:v.score,board:v.board&&v.board.name,alight:v.alight&&v.alight.name,walk:v.walkM&&Math.round(v.walkM)})),rainy:variants.rainy,rain:variants.rain,advice:document.getElementById('rainAdvice').innerText,tram:document.getElementById('tramInfo').style.display}));
  console.log(JSON.stringify(st,null,1));
  ok(st.rainy===true,'pluie détectée sur la durée du trajet');
  const tv=st.list.find(v=>v.k==='tram'); ok(!!tv,'variante tram + marche proposée');
  ok(tv&&tv.board==='Station Beta','arrêt Alpha (ascenseur en panne) évité -> Beta',tv&&tv.board);
  ok(tv&&tv.alight==='Station Omega','arrêt de descente',tv&&tv.alight);
  ok(tv&&tv.walk<1100*0.7+800,'marche réduite',tv&&tv.walk);
  const safe=st.list.find(v=>v.k==='safe'); ok(!!safe&&safe.sh>0.2,'détour abrité (OSM covered) détecté',safe&&safe.sh);
  ok(/Pluie prévue/.test(st.advice)&&/Choisir/.test(st.advice),'conseil pluie affiché avec bouton',st.advice);
  await r.screenshot({path:'shot_f13_rain_pc.png'});
  await r.evaluate(()=>document.querySelector('[data-rain-pick]').click()); await r.waitForTimeout(2500);
  const sel=await r.evaluate(()=>({k:currentRoute.variantKey,info:document.getElementById('tramInfo').textContent,steps:[...document.querySelectorAll('#routeSteps .step-item')].map(x=>x.textContent),an:currentRoute.analysis&&currentRoute.analysis.slopes}));
  console.log(JSON.stringify(sel,null,1));
  if(sel.k==='tram'){
    ok(/Tram ligne A/.test(sel.info)&&/Montée : Station Beta/.test(sel.info),'fiche tram affichée');
    ok(/Perturbation ligne A/.test(sel.info)&&/Travaux : tram A ralenti/.test(sel.info),'perturbation de ligne affichée');
    ok(!/Station Omega.*expir/.test(sel.info),'alerte expirée ignorée');
    ok(sel.steps.some(s=>/Montez dans le tram A/.test(s)),'étape « Montez dans le tram »');
  } else ok(false,'sélection tram via le conseil pluie',sel.k);
  await r.screenshot({path:'shot_f13_tram_pc.png'});
  // guidage simulé sur variante tram
  await r.evaluate(()=>startGuidance(true)); await r.waitForTimeout(3000);
  ok(await r.evaluate(()=>!!nav&&nav.geo.total>1000),'guidage démarre sur le trajet combiné');
  await r.evaluate(()=>stopGuidance&&stopGuidance());
  await R.ctx.close();

  // ===== 4. Sec + alertes sans panne + mobile =====
  CFG.rain=false; CFG.alerts='none';
  const D=await mk(420,860); const d=D.p;
  await d.evaluate(({dd})=>routeTo(dd[0],dd[1],'Destination test'),{dd:DEST}); await d.waitForTimeout(8000);
  const dry=await d.evaluate(()=>({advice:document.getElementById('rainAdvice').innerText,rainy:variants.rainy,shel:variants.list.map(v=>v.shelter),tram:variants.list.some(v=>v.key==='tram'),board:(variants.list.find(v=>v.key==='tram')||{}).board&&variants.list.find(v=>v.key==='tram').board.name}));
  console.log(JSON.stringify(dry));
  ok(/Pas de pluie/.test(dry.advice)&&!dry.rainy,'temps sec : message sobre');
  ok(dry.shel.every(s=>s===undefined),'temps sec : aucune requête d\'abri inutile');
  ok(dry.tram&&dry.board==='Station Alpha','sans alerte : arrêt le plus proche (Alpha)',dry.board);
  await d.evaluate(()=>selectRouteVariant('tram')); await d.waitForTimeout(1500);
  ok(await d.evaluate(()=>/Aucune panne d'ascenseur/.test(document.getElementById('tramInfo').textContent)),'« aucune panne signalée » affiché');
  await d.screenshot({path:'shot_f13_tram_mobile.png'});
  await D.ctx.close();

  // ===== 5. Flux d'alertes indisponible =====
  CFG.alerts='fail';
  const F=await mk(1366,768); const f=F.p;
  await f.evaluate(({dd})=>routeTo(dd[0],dd[1],'Destination test'),{dd:DEST}); await f.waitForTimeout(8000);
  await f.evaluate(()=>selectRouteVariant('tram')); await f.waitForTimeout(1500);
  const fi=await f.evaluate(()=>document.getElementById('tramInfo').textContent);
  ok(/non consultables/.test(fi)&&!/Aucune panne/.test(fi),'flux indisponible : message honnête, pas de faux « tout va bien »',fi);
  await F.ctx.close();

  console.log('PAGEERRORS',errs);
  console.log(fails?`❌ ${fails} échec(s)`:'✅ TOUT PASSE');
  await browser.close(); process.exit(fails?1:0);
})();
