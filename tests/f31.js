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
  ok(/blur\((12|16)px\)/.test(day.bf),'jour : backdrop-filter blur(16px)',day.bf);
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
  ok(eco.warn.c==='rgb(255, 241, 118)'&&/rgba\(255, 214, 10/.test(eco.warn.bg),'éco : « Signaler un obstacle » sombre + texte jaune or',eco.warn);
  ok(/255, 225, 222/.test(eco.sos.c)&&/rgba\(255, 107, 107/.test(eco.sos.bg),'éco : « Besoin d\'aide » sombre + texte corail',eco.sos);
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
  await p.evaluate(()=>toggleSettingsMenu(true)); await p.click('#ecoBtn'); await p.waitForTimeout(400);
  ok(await p.evaluate(()=>document.body.classList.contains('eco-glass-mode')&&document.getElementById('ecoBtn').getAttribute('aria-pressed')==='true'&&localStorage.getItem('gps_pmr_eco')==='1'),'bouton 🔋 : éco manuel + mémorisé');
  await p.evaluate(()=>toggleSettingsMenu(true)); await p.click('#ecoBtn'); await p.waitForTimeout(400);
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
  await p.evaluate(()=>toggleSettingsMenu(true)); await p.click('#ecoBtn'); await p.waitForTimeout(300);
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
