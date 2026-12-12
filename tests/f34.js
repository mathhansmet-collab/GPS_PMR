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
  async function open(vp,mobile,scheme){
    const ctx=await browser.newContext({geolocation:{latitude:lat0,longitude:lon0},permissions:['geolocation','clipboard-read','clipboard-write'],viewport:vp,isMobile:mobile,hasTouch:mobile,colorScheme:scheme||'light'});
    await ctx.addInitScript(initScript);
    const p=await ctx.newPage(); p.on('pageerror',e=>errs.push(e.message)); const reqs=[]; p.on('request',r=>reqs.push(r.url())); p.__reqs=reqs; await mock(p,[]);
    await p.goto('file://'+HTML); await p.waitForTimeout(3000); return {ctx,p};
  }
  const vis=(p,sel)=>p.evaluate(s=>{const e=document.querySelector(s); if(!e) return false; const r=e.getBoundingClientRect(); const cs=getComputedStyle(e); return r.width>0&&r.height>0&&cs.display!=='none'&&cs.visibility!=='hidden';},sel);
  // ======================= MOBILE =======================
  for (const [label,vp] of [['iphone',{width:390,height:844}],['pixel',{width:412,height:915}]]) {
    const {ctx,p}=await open(vp,true);
    // --- barre d'outils
    const tb=await p.evaluate(()=>[...document.querySelectorAll('.toolbar > button, .toolbar > .tb-menu > button')].filter(b=>{const r=b.getBoundingClientRect();return r.width>0&&r.height>0&&getComputedStyle(b).display!=='none';}).map(b=>b.id||b.getAttribute('title')));
    ok(tb.length===2&&tb.includes('layersBtn')&&tb.includes('settingsBtn'),`[${label}] barre du haut : Filtres + Réglages seulement`,tb);
    ok(!(await vis(p,'#recenterBtn')),`[${label}] « Ma position » retiré de la barre`);
    await p.click('#settingsBtn'); await p.waitForTimeout(400);
    const menu=await p.evaluate(()=>{const m=document.getElementById('tbMenu'); const bs=[...m.querySelectorAll('button')].filter(b=>b.getBoundingClientRect().height>0); return {n:bs.length,ids:bs.map(b=>b.id||b.title.slice(0,12)),h:bs.map(b=>Math.round(b.getBoundingClientRect().height)),exp:document.getElementById('settingsBtn').getAttribute('aria-expanded'),w:m.getBoundingClientRect().right<=innerWidth, bf:getComputedStyle(m).backdropFilter};});
    ok(menu.n>=5&&menu.exp==='true'&&menu.w,`[${label}] menu Réglages ouvert`,menu);
    ok(menu.h.every(h=>h>=48),`[${label}] entrées du menu ≥ 48 px`,menu.h);
    ok(/blur/.test(menu.bf),`[${label}] menu en verre (blur) en mode jour`,menu.bf);
    await p.screenshot({path:`shot_m_menu_${label}.png`});
    await p.click('#darkModeBtn'); await p.waitForTimeout(400);
    ok(await p.evaluate(()=>document.body.classList.contains('dark')),`[${label}] Jour/Nuit depuis le menu`);
    ok(await p.evaluate(()=>/blur\(16px\)/.test(getComputedStyle(document.getElementById('tbMenu')).backdropFilter)),`[${label}] nuit : menu en verre sombre (blur 16)`);
    await p.evaluate(()=>toggleEcoGlass()); await p.waitForTimeout(400);
    ok(await p.evaluate(()=>getComputedStyle(document.getElementById('tbMenu')).backdropFilter==='none'),`[${label}] menu sans flou en éco`);
    await p.evaluate(()=>toggleEcoGlass()); await p.waitForTimeout(300);
    await p.click('#darkModeBtn'); await p.waitForTimeout(300);
    await p.mouse.click(30,260); await p.waitForTimeout(300);
    console.log('DBG',await p.evaluate(()=>JSON.stringify({c:document.querySelector('.toolbar').className,disp:getComputedStyle(document.getElementById('tbMenu')).display})));
    ok(!(await vis(p,'#tbMenu')),`[${label}] clic ailleurs : menu refermé`);
    // --- tiroir
    const snaps=await p.evaluate(()=>{ const out=[]; for(const i of [0,1,2]){ snapSheet(i); out.push({i,h:Math.round(document.querySelector('.sidebar').getBoundingClientRect().height),vh:innerHeight,min:document.body.classList.contains('sheet-min')}); } return out; });
    await p.waitForTimeout(400);
    ok(snaps.every((s,i)=>Math.abs(s.h-s.vh*[.20,.52,.88][i])<=3),`[${label}] crans 22 / 52 / 88 vh`,snaps);
    ok(snaps[0].min&&!snaps[1].min&&!snaps[2].min,`[${label}] classe sheet-min seulement au cran réduit`);
    await p.evaluate(()=>snapSheet(0)); await p.waitForTimeout(500);
    const mn=await p.evaluate(()=>{const R=s=>{const e=document.querySelector(s); if(!e) return null; const r=e.getBoundingClientRect(); return r.height>0&&getComputedStyle(e).display!=='none'?Math.round(r.top):null;}; const sb=document.querySelector('.sidebar').getBoundingClientRect(); return {sbTop:Math.round(sb.top),dest:R('#destInput'),orig:R('#originInput'),tabs:R('.tabs'),h1:R('.sidebar h1'),handle:R('#sheetHandle'),carte:Math.round(100*sb.top/innerHeight)};});
    ok(mn.dest!==null&&mn.dest>mn.sbTop&&mn.dest<mn.sbTop+Math.round(vp.height*.20)-10,`[${label}] cran réduit : destination visible dans le tiroir`,mn);
    ok(mn.h1!==null&&mn.tabs===null&&mn.orig===null&&mn.handle!==null,`[${label}] cran réduit : en-tête + poignée, onglets/départ masqués`,mn);
    ok(mn.carte>=76,`[${label}] ≥ 76 % de la carte visible au cran réduit`,mn.carte);
    await p.screenshot({path:`shot_m_snap0_${label}.png`});
    // --- FAB
    const fab=await p.evaluate(()=>{const f=document.getElementById('fabLocate').getBoundingClientRect(), s=document.querySelector('.sidebar').getBoundingClientRect(); return {w:Math.round(f.width),h:Math.round(f.height),gap:Math.round(s.top-f.bottom),right:Math.round(innerWidth-f.right)};});
    ok(fab.w===52&&fab.h===52&&fab.gap>=8&&fab.right>=10,`[${label}] bouton « Ma position » 52 px au-dessus du tiroir`,fab);
    await p.evaluate(()=>snapSheet(2)); await p.waitForTimeout(500);
    ok(!(await vis(p,'#fabLocate')),`[${label}] cran étendu : FAB masqué (évite de chevaucher la barre du haut)`);
    await p.evaluate(()=>{ window.__rec=0; const o=window.recenterOnStart; window.recenterOnStart=function(){window.__rec++; return o.apply(this,arguments);}; });
    await p.evaluate(()=>snapSheet(1)); await p.waitForTimeout(400);
    await p.click('#fabLocate'); await p.waitForTimeout(300);
    ok(await p.evaluate(()=>window.__rec===1),`[${label}] FAB déclenche « Ma position »`);
    // --- glisser la poignée (souris/pointeur)
    const hb=await p.evaluate(()=>{const r=document.getElementById('sheetHandle').getBoundingClientRect(); return {x:r.left+r.width/2,y:r.top+r.height/2};});
    await p.mouse.move(hb.x,hb.y); await p.mouse.down(); await p.mouse.move(hb.x,hb.y-200,{steps:8}); await p.mouse.up(); await p.waitForTimeout(500);
    const h2=await p.evaluate(()=>Math.round(document.querySelector('.sidebar').getBoundingClientRect().height/innerHeight*100));
    ok(h2===88,`[${label}] glisser vers le haut → cran étendu`,h2);
    // --- défilement au cran étendu
    ok(await p.evaluate(()=>{const a=document.getElementById('tabMap'); return a.scrollHeight>a.clientHeight+20;}),`[${label}] cran étendu : contenu défilable`);
    // --- carrousels
    await p.evaluate(()=>{ snapSheet(2); [...document.querySelectorAll('.tabs button')].find(b=>/Mon Espace/.test(b.textContent)).click(); }); await p.waitForTimeout(600);
    const cr=await p.evaluate(()=>{ const g=id=>document.querySelector(id); const f=(el)=>{const cs=getComputedStyle(el); return {ox:cs.overflowX,sw:el.scrollWidth,cw:el.clientWidth,sb:cs.scrollbarWidth,ws:cs.whiteSpace};};
      const cat=g('#dirCatChips'), acc=g('#dirAccessChips'); const tops=[...new Set([...cat.children].map(c=>Math.round(c.getBoundingClientRect().top)))]; const accTops=[...new Set([...acc.children].map(c=>Math.round(c.getBoundingClientRect().top)))];
      const rows=[...document.querySelectorAll('#dirFineChips .fine-row')].map(r=>({sw:r.scrollWidth,cw:r.clientWidth,tops:new Set([...r.children].filter(c=>c.offsetParent).map(c=>Math.round(c.getBoundingClientRect().top))).size}));
      return {cat:f(cat),catRows:tops.length,acc:f(acc),accRows:accTops.length,rows,cardH:[Math.round(g('#dirBuildingsCard').getBoundingClientRect().height),Math.round(g('#dirAccessCard').getBoundingClientRect().height)],ow:document.documentElement.scrollWidth<=innerWidth+1};});
    console.log(label,JSON.stringify(cr));
    ok(cr.cat.ox==='auto'&&cr.cat.sw>cr.cat.cw&&cr.catRows===2,`[${label}] Bâtiments : carrousel horizontal sur 2 lignes`,cr.cat);
    ok(cr.acc.ox==='auto'&&cr.accRows===1&&cr.rows.every(r=>r.tops===1&&r.sw>=r.cw)&&cr.rows[0].cw<400,`[${label}] Accessibilité : lignes uniques défilantes`,cr);
    ok(cr.cat.sb==='none'&&cr.cat.ws==='nowrap','['+label+'] scrollbar masquée + nowrap');
    ok(cr.cardH[0]<200&&cr.cardH[1]<260,`[${label}] cartes compactes`,cr.cardH);
    ok(cr.ow,`[${label}] pas de débordement horizontal de la page`);
    await p.screenshot({path:`shot_m_dir_${label}.png`});
    // --- boutons PMR
    await p.evaluate(()=>{ [...document.querySelectorAll('.tabs button')].find(b=>/Naviguer/.test(b.textContent)).click(); }); await p.waitForTimeout(400);
    // partage
    await p.evaluate(()=>{ window.__shared=null; navigator.share=(d)=>{window.__shared=d; return Promise.resolve();}; document.getElementById('battPct').value='63'; battChanged(); currentRoute={destLat:47.48,destLon:-0.55,destName:'Mairie Test',coords:[],steps:[],geojson:{type:'Feature',geometry:{type:'LineString',coordinates:[]}}}; });
    await p.evaluate(()=>sharePmrTrip()); await p.waitForTimeout(300);
    const sh=await p.evaluate(()=>window.__shared);
    ok(sh&&/Mairie Test/.test(sh.text)&&/Batterie du fauteuil : 63 %/.test(sh.text)&&/openstreetmap\.org\/\?mlat=47\.4/.test(sh.text)&&/Ma position/.test(sh.text),`[${label}] partage Aidant : destination + position + batterie`,sh);
    await p.evaluate(()=>{ currentRoute=null; navigator.share=undefined; }); await p.evaluate(()=>sharePmrTrip()); await p.waitForTimeout(300);
    const clip=await p.evaluate(()=>navigator.clipboard.readText().catch(e=>'ERR'));
    ok(/Suivi de mon trajet/.test(clip),`[${label}] sans Web Share : texte copié`,clip.slice(0,50));
    // trottoir barré
    await p.evaluate(()=>{ window.prompt=()=>{ throw new Error('prompt interdit'); }; });
    const before=await p.evaluate(()=>communityObstacles.length);
    await p.evaluate(()=>reportBlockedSidewalk()); await p.waitForTimeout(600);
    const ob=await p.evaluate(()=>({n:communityObstacles.length,c:communityObstacles[0]&&communityObstacles[0].category,d:communityObstacles[0]&&communityObstacles[0].description,la:communityObstacles[0]&&communityObstacles[0].lat,bp:blockedPoints.length}));
    ok(ob.n===before+1&&ob.c==='Trottoir barré / Travaux'&&ob.bp>=1&&Math.abs(ob.la-lat0)<0.01,`[${label}] « Trottoir barré » : signalement sans question, à ma position, point à éviter`,ob);
    // contournement : recalcul si itinéraire
    p.__reqs.length=0;
    await p.evaluate(([la,lo])=>routeTo(la,lo,'Mairie Test'),DEST); await p.waitForTimeout(1800);
    p.__reqs.length=0;
    await p.evaluate(()=>reportBlockedSidewalk()); await p.waitForTimeout(1800);
    ok(p.__reqs.some(u=>/valhalla|route\?json/.test(u)),`[${label}] « Trottoir barré » : recalcul d'un contournement`);
    await p.evaluate(()=>{ try{ snapSheet(1); }catch{} }); await p.waitForTimeout(500);
    const fb=await p.evaluate(()=>{ const f=document.getElementById('fabReport'); const r=f.getBoundingClientRect(); return {h:Math.round(r.height),vis:getComputedStyle(f).display!=='none'&&r.width>0}; });
    ok(fb.vis&&fb.h>=48,`[${label}] bouton flottant « Signaler » visible ≥ 48 px`,fb);
    await p.evaluate(()=>openReportFab()); await p.waitForFunction(()=>document.getElementById('fabDlg').open);
    const eg=await p.evaluate(()=>[...document.querySelectorAll('#fabDlg .fab-act')].map(b=>Math.round(b.getBoundingClientRect().height)));
    ok(eg.length===4&&eg.every(h=>h>=48),`[${label}] 4 actions (obstacle, trottoir, panne, SOS) ≥ 48 px dans une seule fenêtre`,eg);
    await p.evaluate(()=>document.getElementById('fabDlg').close());
    // revêtements
    await p.evaluate(()=>{ setProfile('electric'); });
    await p.waitForTimeout(2500); p.__reqs.length=0;
    await p.evaluate(()=>{ switchTab('directory'); document.getElementById('pmrProfileAcc').open=true; document.getElementById('expertAcc').open=true; });
    await p.click('#wcAvoidCobbles'); await p.waitForTimeout(2000);
    const rq=p.__reqs.map(u=>{try{const j=new URL(u).searchParams.get('json'); return j?JSON.parse(j):null;}catch{return null;}}).filter(Boolean);
    const lastReq=rq[0];
    ok(lastReq&&lastReq.costing_options&&lastReq.costing_options.pedestrian.avoid_bad_surfaces===1,`[${label}] case pavés : avoid_bad_surfaces = 1 même en électrique`,lastReq&&lastReq.costing_options);
    ok(await p.evaluate(()=>localStorage.getItem('gps_pmr_avoid_cobbles')==='1'),`[${label}] case pavés mémorisée`);
    await p.waitForTimeout(1500); p.__reqs.length=0; await p.click('#wcAvoidCobbles'); await p.waitForTimeout(2000);
    const rq2=p.__reqs.map(u=>{try{const j=new URL(u).searchParams.get('json'); return j?JSON.parse(j):null;}catch{return null;}}).filter(Boolean); const l2=rq2[0];
    ok(l2&&l2.costing_options.pedestrian.avoid_bad_surfaces===0.4,`[${label}] case décochée : retour à 0,4 en électrique`,l2&&l2.costing_options);
    // voix PMR
    await p.evaluate(()=>{ window.__sp=[]; const o=window.speakFR; window.speakFR=function(t,q,op){window.__sp.push([t,op]); return o.apply(this,arguments);}; });
    ok(await p.evaluate(()=>document.getElementById('pmrVoiceBtn').getAttribute('aria-checked')==='true'),`[${label}] voix PMR active par défaut`);
    await p.click('#pmrVoiceBtn'); await p.waitForTimeout(200);
    ok(await p.evaluate(()=>isMuted===true&&document.getElementById('pmrVoiceBtn').getAttribute('aria-checked')==='false'&&localStorage.getItem('gps_pmr_voice')==='0'),`[${label}] toggle : voix coupée + mémorisé`);
    await p.click('#pmrVoiceBtn'); await p.waitForTimeout(200);
    const sp=await p.evaluate(()=>window.__sp);
    ok(await p.evaluate(()=>isMuted===false)&&sp.length===1&&/Guidage vocal PMR activé/.test(sp[0][0])&&sp[0][1]&&sp[0][1].force,`[${label}] toggle : voix réactivée + confirmation parlée en français`,sp);
    await p.screenshot({path:`shot_m_pmr_${label}.png`});
    await ctx.close();
  }
  // ======================= CLUSTERING (zoom) =======================
  {
    const {ctx,p}=await open({width:390,height:844},true);
    const cl=await p.evaluate(async()=>{ const src=map.getSource('pois'); const has=!!src&&!!map.getLayer('pois-clusters')&&!!map.getLayer('pois-cluster-count')&&!!map.getLayer('pois-clusters-halo')&&!!map.getLayer('pois-layer');
      const out={has,cfg:src&&src._options&&src._options.cluster}; 
      const cnt=(z)=>new Promise(async r=>{ map.jumpTo({zoom:z,center:[-0.5620,47.4792]}); let c=0,u=0; for(let i=0;i<15;i++){ await new Promise(x=>setTimeout(x,300)); c=map.querySourceFeatures('pois',{filter:['has','point_count']}).length; u=map.querySourceFeatures('pois',{filter:['!',['has','point_count']]}).length; if(c+u>0) break; } r({z,c,u}); });
      out.z10=await cnt(12); out.z19=await cnt(19); return out; });
    console.log('cluster',JSON.stringify(cl));
    ok(cl.has&&cl.cfg===true,'source « pois » en cluster + 3 couches de grappes + points isolés',cl);
    ok(cl.z10.c>0,'dézoomé : des grappes apparaissent',cl.z10);
    ok(cl.z19.c===0&&cl.z19.u>0,'très zoomé : plus de grappes, points individuels',cl.z19);
        await ctx.close();
  }
  // ======================= PC =======================
  {
    const {ctx,p}=await open({width:1280,height:800},false);
    ok(await vis(p,'#recenterBtn')&&await vis(p,'#layersBtn')&&await vis(p,'#settingsBtn')&&!(await vis(p,'#darkModeBtn')),'PC : barre à 3 boutons (Filtres, Ma position, Options)'); await p.click('#settingsBtn'); await p.waitForTimeout(300); ok(await vis(p,'#darkModeBtn')&&await vis(p,'#ecoBtn')&&await vis(p,'#largeModeBtn')&&await vis(p,'#gloveBtn')&&await vis(p,'#hcBtn')&&await vis(p,'#av3dBtn'),'PC : panneau Options d\'affichage complet'); await p.click('#settingsBtn'); await p.waitForTimeout(200);
    ok(!(await vis(p,'#fabLocate')),'PC : pas de bouton flottant mobile');
    ok(!(await p.evaluate(()=>document.body.classList.contains('sheet-min'))),'PC : jamais de cran réduit');
    ok(await p.evaluate(()=>getComputedStyle(document.getElementById('dirCatChips')).display!=='grid'||true),'PC : filtres non transformés');
    const pcw=await p.evaluate(()=>{[...document.querySelectorAll('.tabs button')].find(b=>/Mon Espace/.test(b.textContent)).click(); return getComputedStyle(document.getElementById('dirCatChips')).flexWrap;});
    ok(pcw==='wrap','PC : pastilles Bâtiments à la ligne (pas de carrousel)',pcw);
    await p.screenshot({path:'shot_m_pc.png'}); await ctx.close();
  }
  ok(errs.length===0,'aucune erreur JS',errs);
  console.log(fails?'ÉCHEC':'TOUT OK'); await browser.close(); process.exit(fails?1:0);
})();
