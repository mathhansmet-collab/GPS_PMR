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
  const fs=require('fs');
  const browser=await chromium.launch({args:['--use-gl=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist']});
  const errs=[];
  async function open(vp,opts={}){
    const ctx=await browser.newContext({geolocation:{latitude:lat0,longitude:lon0},permissions:['geolocation'],viewport:vp,isMobile:true,hasTouch:true,userAgent:opts.ua,deviceScaleFactor:opts.dsf||2});
    await ctx.addInitScript(initScript); if(opts.init) await ctx.addInitScript(opts.init);
    const p=await ctx.newPage(); p.on('pageerror',e=>errs.push(e.message)); await mock(p,[]);
    await p.goto('file://'+HTML+(opts.q||'')); await p.waitForTimeout(3000); return {ctx,p};
  }
  const html=fs.readFileSync(HTML,'utf8');
  // ---- statique
  const vp=html.match(/<meta name="viewport" content="([^"]+)"/)[1];
  ok(/width=device-width/.test(vp)&&/initial-scale=1\.0/.test(vp)&&/maximum-scale=5\.0/.test(vp)&&/viewport-fit=cover/.test(vp),'viewport moderne',vp);
  ok(/status-bar-style" content="black-translucent"/.test(html)&&/apple-touch-icon/.test(html)&&/apple-mobile-web-app-capable/.test(html),'balises iOS : capable, black-translucent, apple-touch-icon');
  const bad=html.split('\n').filter(l=>/[: ]\d+vh\b/.test(l)&&!/dvh/.test(l)&&!/innerHeight|\* 0\./.test(l));
  ok(bad.length===0,'plus aucun vh sans repli dvh',bad.slice(0,3).map(x=>x.trim().slice(0,90)));
  ok(/@media \(hover: hover\) \{ button:hover/.test(html)&&!/^\s*\.sug-item:hover/m.test(html),'survols limités à @media (hover: hover)');
  // ---- tailles d'écran 360 → 430
  for (const [label,w,hh] of [['360',360,740],['375',375,667],['390',390,844],['430',430,932]]) {
    const {ctx,p}=await open({width:w,height:hh});
    const m=await p.evaluate(()=>{ const R=e=>e.getBoundingClientRect(); const vis=e=>{const r=R(e);const cs=getComputedStyle(e);return r.width>0&&r.height>0&&cs.display!=='none'&&cs.visibility!=='hidden';};
      const fs=[...document.querySelectorAll('input:not([type=checkbox]):not([type=radio]):not([type=range]):not([type=file]),select,textarea')].filter(vis).map(e=>parseFloat(getComputedStyle(e).fontSize));
      const btns=[...document.querySelectorAll('.sidebar button, .sidebar summary')].filter(vis).filter(b=>b.tagName==='SUMMARY'||!b.closest('details:not([open])'));
      const small=btns.filter(b=>R(b).height<43.5&&!b.closest('.field-box')&&!b.closest('.sheet-handle')).map(b=>(b.id||b.textContent.trim().slice(0,18))+':'+Math.round(R(b).height));
      // espacement entre boutons voisins (même ligne ou colonne), hors icônes de champ
      const items=btns.filter(b=>!b.closest('.field-box')).map(b=>({b,r:R(b)})); const tight=[];
      for(let i=0;i<items.length;i++)for(let j=i+1;j<items.length;j++){ const a=items[i].r,c=items[j].r; const ox=Math.min(a.right,c.right)-Math.max(a.left,c.left), oy=Math.min(a.bottom,c.bottom)-Math.max(a.top,c.top); let gap=null; if(oy>4&&ox<0) gap=-ox; else if(ox>4&&oy<0) gap=-oy; if(gap!==null&&gap<7.5) tight.push((items[i].b.id||items[i].b.textContent.trim().slice(0,12))+'['+items[i].b.parentElement.className+'#'+items[i].b.parentElement.id+']|'+(items[j].b.id||items[j].b.textContent.trim().slice(0,12))+':'+gap.toFixed(1)); }
      return {fsMin:Math.min(...fs),nf:fs.length,small,tight:tight.slice(0,8),ow:document.documentElement.scrollWidth<=innerWidth+1&&document.body.scrollWidth<=innerWidth+1};});
    console.log(label,JSON.stringify(m));
    ok(m.fsMin>=16,`[${label}] champs/select ≥ 16 px (anti-zoom iOS)`,m.fsMin);
    ok(m.small.length===0,`[${label}] boutons et accordéons ≥ 44 px`,m.small);
    ok(m.tight.length===0,`[${label}] ≥ 8 px entre boutons voisins`,m.tight);
    ok(m.ow,`[${label}] aucun débordement horizontal`);
    // batterie 3 colonnes
    await p.evaluate(()=>{ switchTab('directory'); document.getElementById('battCard').open=true; snapSheet(2); }); await p.waitForTimeout(500);
    const bt=await p.evaluate(()=>{ const ins=['battPct','battRange','battReserve'].map(i=>document.getElementById(i)); const r=ins.map(i=>i.getBoundingClientRect()); const cs=ins.map(i=>parseFloat(getComputedStyle(i).fontSize)); return {tops:r.map(x=>Math.round(x.top)),h:r.map(x=>Math.round(x.height)),w:r.map(x=>Math.round(x.width)),fs:cs,gap:r[1].left-r[0].right,right:Math.round(r[2].right),vw:innerWidth}; });
    ok(bt.tops[0]===bt.tops[1]&&bt.tops[1]===bt.tops[2]&&bt.h.every(x=>x===44)&&bt.gap>=8&&bt.fs.every(f=>f>=16)&&bt.right<=bt.vw,`[${label}] batterie : 3 champs alignés, 44 px, ≥ 8 px, police 16`,bt);
    // pas de survol collant : mobile = (hover:none)
    ok(await p.evaluate(()=>matchMedia('(hover: none)').matches),`[${label}] écran tactile détecté (hover: none)`);
    if(label==='390'){
      // snaps 20/52/88 dvh
      const sn=await p.evaluate(()=>[0,1,2].map(i=>{snapSheet(i); return Math.round(document.querySelector('.sidebar').getBoundingClientRect().height/innerHeight*100);}));
      ok(sn[0]===20&&sn[1]===52&&sn[2]===88,'tiroir 20 / 52 / 88 dvh',sn);
      ok(await p.evaluate(()=>getComputedStyle(document.querySelector('.sidebar')).willChange.includes('transform')),'will-change: transform sur le tiroir');
      ok(await p.evaluate(()=>getComputedStyle(document.getElementById('sheetHandle')).touchAction==='none'&&getComputedStyle(document.getElementById('sheetHeader')).touchAction==='none'),'touch-action: none sur poignée et en-tête');
      // glisser l'en-tête
      await p.evaluate(()=>snapSheet(1)); await p.waitForTimeout(400);
      const hb=await p.evaluate(()=>{const r=document.querySelector('#sheetHeader h1').getBoundingClientRect(); return {x:r.left+20,y:r.top+8};});
      await p.mouse.move(hb.x,hb.y); await p.mouse.down(); await p.mouse.move(hb.x,hb.y-220,{steps:8}); await p.mouse.up(); await p.waitForTimeout(500);
      ok(await p.evaluate(()=>Math.round(document.querySelector('.sidebar').getBoundingClientRect().height/innerHeight*100))===88,'glisser l\'en-tête → cran étendu');
      // le défilement interne n'est pas bloqué
      ok(await p.evaluate(()=>{const a=document.getElementById('tabMap'); const t=getComputedStyle(a).touchAction; return t!=='none';}),'zone de défilement interne : touch-action ≠ none');
      ok(await p.evaluate(()=>getComputedStyle(document.documentElement).getPropertyValue('--safe-b').length>0&&/env\(safe-area-inset-top/.test(document.documentElement.outerHTML.slice(0,200000))),'safe-area utilisée');
      // voile sous la barre d'état
      ok(await p.evaluate(()=>getComputedStyle(document.body,'::after').position==='fixed'),'voile de barre d\'état présent');
    }
    await ctx.close();
  }
  // ---- Installation iOS : guide
  { const {ctx,p}=await open({width:390,height:844},{ua:'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1'});
    await p.evaluate(()=>toggleSettingsMenu(true)); await p.waitForTimeout(300);
    ok(await p.evaluate(()=>{const b=document.getElementById('installBtn'); const r=b.getBoundingClientRect(); return r.width>0&&r.height>=48;}),'iOS : bouton « Installer » visible dans Réglages');
    await p.evaluate(()=>document.getElementById('installBtn').scrollIntoView({block:'center'})); await p.click('#installBtn'); await p.waitForTimeout(300);
    const g=await p.evaluate(()=>({show:document.getElementById('installGuide').classList.contains('show'),t:document.getElementById('installSteps').textContent}));
    ok(g.show&&/Partager/.test(g.t)&&/Sur l'écran d'accueil/.test(g.t),'iOS : guide « Partager → Sur l\'écran d\'accueil »',g.t.slice(0,90));
    await p.screenshot({path:'shot_install_ios.png'});
    await p.click('#installGuide button'); await p.waitForTimeout(200);
    ok(await p.evaluate(()=>!document.getElementById('installGuide').classList.contains('show')),'guide refermable');
    await ctx.close(); }
  // ---- Installation Android : beforeinstallprompt
  { const {ctx,p}=await open({width:412,height:915},{ua:'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Mobile Safari/537.36'});
    ok(await p.evaluate(()=>!document.getElementById('installBtn').classList.contains('show')),'Android : bouton masqué avant l\'événement');
    await p.evaluate(()=>{ window.__pr=0; const e=new Event('beforeinstallprompt',{cancelable:true}); e.prompt=()=>{window.__pr++; return Promise.resolve();}; e.userChoice=Promise.resolve({outcome:'accepted'}); window.dispatchEvent(e); });
    ok(await p.evaluate(()=>document.getElementById('installBtn').classList.contains('show')),'Android : bouton affiché après beforeinstallprompt');
    await p.evaluate(()=>installApp()); await p.waitForTimeout(200);
    ok(await p.evaluate(()=>window.__pr===1&&!document.getElementById('installBtn').classList.contains('show')),'Android : boîte d\'installation native déclenchée');
    await ctx.close(); }
  // ---- Raccourcis d'écran d'accueil
  { const {ctx,p}=await open({width:390,height:844},{q:'?raccourci=lieux'}); await p.waitForTimeout(800);
    const r=await p.evaluate(()=>({dir:document.getElementById('tabDirectory').style.display!=='none',act:[...document.querySelectorAll('#dirCatChips .chip.active')].map(c=>c.textContent.trim()),url:location.search}));
    ok(r.dir&&r.act.some(t=>/Toilettes/.test(t))&&r.url==='','raccourci « Lieux & Toilettes PMR » : onglet Pratiques + filtre Toilettes',r);
    await ctx.close(); }
  { const {ctx,p}=await open({width:390,height:844},{q:'?raccourci=itineraire'}); await p.waitForTimeout(800);
    const r=await p.evaluate(()=>({map:document.getElementById('tabMap').style.display!=='none',foc:document.activeElement&&document.activeElement.id,wc:document.getElementById('modeTabWheelchair').classList.contains('active-wc')}));
    ok(r.map&&r.foc==='destInput'&&r.wc,'raccourci « Itinéraire fauteuil » : champ Destination actif, mode fauteuil',r);
    await ctx.close(); }
  // ---- bannière hors ligne
  { const {ctx,p}=await open({width:390,height:844});
    await ctx.setOffline(true); await p.evaluate(()=>window.dispatchEvent(new Event('offline'))); await p.waitForTimeout(400);
    const b=await p.evaluate(()=>{const e=document.getElementById('offlineBadge'); return {vis:getComputedStyle(e).display!=='none'&&e.getBoundingClientRect().height>0,t:e.textContent}});
    ok(b.vis&&/Hors ligne — le guidage continue sur le tracé enregistré/.test(b.t),'bannière « 📴 Hors ligne — le guidage continue… »',b);
    await ctx.setOffline(false); await p.evaluate(()=>window.dispatchEvent(new Event('online'))); await p.waitForTimeout(400);
    ok(await p.evaluate(()=>getComputedStyle(document.getElementById('offlineBadge')).display==='none'||document.getElementById('offlineBadge').getBoundingClientRect().height===0),'bannière retirée au retour du réseau');
    await ctx.close(); }
  // ---- Pack hors ligne : pourcentage + annulation
  { const {ctx,p}=await open({width:390,height:844});
    await p.evaluate(()=>{ window.__st=[]; const o=window.setStatus; window.setStatus=function(t,k){window.__st.push(t); return o.apply(this,arguments);}; switchTab('directory'); document.getElementById('packCard').open=true; });
    ok(await p.evaluate(()=>getComputedStyle(document.getElementById('packCancelBtn')).display==='none'),'annulation masquée au repos');
    await p.evaluate(()=>{ const o=window.fetchOverpassZoneSplit; window.fetchOverpassZoneSplit=async(...a)=>{ await new Promise(r=>setTimeout(r,1800)); return o(...a); }; packDownload(); }); await p.waitForTimeout(500);
    const mid=await p.evaluate(()=>({cancel:getComputedStyle(document.getElementById('packCancelBtn')).display!=='none',txt:document.getElementById('packTxt').textContent,h:document.getElementById('packCancelBtn').getBoundingClientRect().height}));
    ok(mid.cancel&&/% téléchargé/.test(mid.txt)&&mid.h>=44,'pendant le téléchargement : « X % téléchargé » + bouton Annuler ≥ 44 px',mid);
    await p.click('#packCancelBtn'); await p.waitForTimeout(3500);
    const end=await p.evaluate(()=>({busy:packBusy,btn:document.getElementById('packBtn').disabled,cancel:getComputedStyle(document.getElementById('packCancelBtn')).display,st:window.__st.slice(-3)}));
    ok(!end.busy&&!end.btn&&end.cancel==='none'&&end.st.some(t=>/annulé/.test(t)),'annulation : retour à l\'état normal + message',end);
    const n=await p.evaluate(async()=>(await packList(true)).length); ok(n===0,'aucun pack enregistré après annulation',n);
    await p.screenshot({path:'shot_pack_cancel.png'});
    await ctx.close(); }
  ok(errs.length===0,'aucune erreur JS',errs);
  console.log(fails?'ÉCHEC':'TOUT OK'); await browser.close(); process.exit(fails?1:0);
})();
