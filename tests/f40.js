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
const CFG={tab:'ok',m1:'503',nOsm:0,hosts:[],tabCalls:0,rain:false, alerts:'elev', pharmacyHours:'Mo-Su 00:00-24:00', sncf:'ok', offline:false};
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
    if (url.includes('tabular-api.data.gouv.fr')) {
      CFG.tabCalls++;
      const rid=(url.match(/resources\/([0-9a-f-]+)\//)||[])[1]||'';
      const isProfile=url.includes('/profile/');
      if (rid.startsWith('93ae96a7')) {                        // Accèslibre
        if (CFG.tab==='fail') return route_.fulfill({status:404,headers:H,body:'{}'});
        if (isProfile) return json({profile:{header:['name','latitude','longitude','entree_plain_pied','entree_porte_largeur','sanitaires_adapte']}});
        return json({data:[{__id:1,name:'Boulangerie Marche',latitude:lat0+0.0004,longitude:lon0+0.0005,entree_plain_pied:'false',entree_porte_largeur:'',sanitaires_adapte:'false'},
          {__id:2,name:'Mairie Test',latitude:lat0+0.0005,longitude:lon0+0.0007,entree_plain_pied:'true',entree_porte_largeur:'90',sanitaires_adapte:'true'}],meta:{page:1,page_size:50,total:2},links:{next:null}});
      }
      if (rid.startsWith('e32f7675')) {                        // BNLS
        if (isProfile) return json({profile:{header:['id_lieu','nom','Xlong','Ylat','nb_pmr']}});
        return json({data:[{__id:1,nom:'Parking Dedup',Xlong:lon0+0.0010,Ylat:lat0+0.0010,nb_pmr:2},{__id:2,nom:'Parking Sans PMR',Xlong:lon0+0.0012,Ylat:lat0+0.0012,nb_pmr:0}],meta:{total:2},links:{next:null}});
      }
      if (isProfile) return json({profile:{header:['stop_id','stop_name','stop_lat','stop_lon']}});   // PAN : pas de champ accessibilité
      return json({data:[],meta:{total:0}});
    }
    if (url.includes('api.open-meteo.com/v1/elevation')) { const n=(new URL(url).searchParams.get('latitude')||'').split(',').length; return json({elevation:Array.from({length:n},(_,i)=>40+i*0.3)}); }
    if (url.includes('open-meteo.com')) {
      const base=Math.floor(Date.now()/900000)*900;
      const times=Array.from({length:12},(_,i)=>base+(i+1)*900), ht=Array.from({length:4},(_,i)=>Math.floor(Date.now()/3600000)*3600+i*3600);
      return json({current:{temperature_2m:11,precipitation:CFG.rain?0.4:0,rain:CFG.rain?0.4:0,weather_code:CFG.rain?61:1,wind_speed_10m:10},
        minutely_15:{time:times,precipitation:times.map(()=>CFG.rain?0.6:0)}, hourly:{time:ht,precipitation_probability:ht.map(()=>CFG.rain?85:0)}});
    }
    if (url.includes('overpass') || url.includes('kumi') || url.includes('coffee') || url.includes('dresel') || url.includes('mail.ru')) {
      const body=decodeURIComponent((req.postData()||'').replace(/^data=/,''));
      if (body.includes('"highway"="construction"')) {
        const host=new URL(url).hostname; CFG.hosts.push(host); CFG.nOsm++;
        if (host==='overpass.private.coffee' && CFG.m1==='503') return route_.fulfill({status:503,headers:H,body:'busy'});
        const L=(a,b)=>line([lon0+dLon(a),lat0],[lon0+dLon(b),lat0],4).map(c=>({lat:c[1],lon:c[0]}));
        return json({elements:[
          {type:'way',id:101,tags:{highway:'footway',footway:'sidewalk',width:'0.6'},geometry:L(300,340)},
          {type:'way',id:102,tags:{highway:'footway',footway:'sidewalk',width:'1.5',incline:'4%'},geometry:L(500,540)},
          {type:'way',id:103,tags:{highway:'steps',step_count:'6'},geometry:L(700,712)},
          {type:'way',id:104,tags:{highway:'footway',surface:'sett'},geometry:L(900,930)},
          {type:'node',id:201,lat:lat0,lon:lon0+dLon(400),tags:{kerb:'raised','kerb:height':'0.08'}},
          {type:'node',id:202,lat:lat0,lon:lon0+dLon(450),tags:{kerb:'flush'}},
          {type:'node',id:203,lat:lat0+0.0003,lon:lon0+dLon(100),tags:{'toilets:wheelchair':'yes',amenity:'toilets'}},
          {type:'node',id:204,lat:lat0+0.0010,lon:lon0+0.0010,tags:{amenity:'parking',parking_space:'disabled'}},
          {type:'node',id:205,lat:lat0,lon:lon0+dLon(1100),tags:{highway:'elevator'}},
          {type:'node',id:206,lat:lat0+0.0002,lon:lon0+dLon(1200),tags:{highway:'bus_stop',wheelchair:'no'}}]});
      }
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

const http=require('http'), PORT=8767;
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
    await ctx.addInitScript(recInit); await ctx.addInitScript(()=>{ try{localStorage.setItem('gps_pmr_lit_mode','never');}catch{} });
    const p=await ctx.newPage(); p.on('pageerror',e=>errs.push('PAGEERROR '+e.message+' @ '+(e.stack||'').split('\n').slice(1,4).join(' | '))); p.on('console',m=>{ if(m.type()==='error'&&!/Failed to load resource|glyph|pbf|Unimplemented|^Error$/.test(m.text())) errs.push('CONSOLE '+m.text()); }); await mock(p,[]);
    await p.goto(url||('file://'+HTML)); await p.waitForFunction(()=>typeof allPlaces!=='undefined'&&allPlaces.length>0,null,{timeout:15000}).catch(()=>{}); await p.waitForTimeout(1800);
    await p.evaluate(([la,lo])=>{ allPlaces.push({id:'t_wc',cat:'toilet',name:'WC PMR Test',lat:la+0.0012,lon:lo+0.0009,access:'yes',accessLabel:'Accessible',address:'',details:'',features:[]},{id:'t_pk',cat:'parking',name:'Place PMR Test',lat:la+0.0006,lon:lo-0.0008,access:'yes',accessLabel:'Stationnement PMR',address:'',details:'',features:[]}); },[lat0,lon0]);
    return {ctx,p};
  }

  const gotoFar=(p)=>p.evaluate(([la,lo])=>{ map.jumpTo({center:[lo,la],zoom:15}); },[lat0,lon0+0.002]);
  const waitData=(p,n)=>p.waitForFunction((n)=>PmrDataUpdater.store.size>=n,n,{timeout:15000}).catch(()=>{});
  // ================= A. couches + chargement + failover + dédup =================
  { const {ctx,p}=await open({width:1200,height:800});
    ok(await p.evaluate(()=>!!map.getLayer('pmr-ways-layer')&&!!map.getLayer('pmr-points-layer')&&!!map.getSource('pmr-live-data')),'A1 couches pmr-ways-layer / pmr-points-layer / source pmr-live-data');
    CFG.m1='503'; await p.evaluate(()=>PmrDataUpdater.refresh()); await p.waitForTimeout(1500); CFG.hosts.length=0; await p.evaluate(()=>PmrDataUpdater.refresh()); await p.waitForTimeout(1500); await gotoFar(p); await waitData(p,10); await p.waitForTimeout(1500);
    const st=await p.evaluate(()=>{ const f=[...PmrDataUpdater.store.values()].map(x=>x.properties); const by=id=>f.find(x=>x.id===id)||{}; return {n:f.length, w101:by('osm:way/101').status, w102:by('osm:way/102').status, steps:by('osm:way/103').status, cob:by('osm:way/104').status, k201:by('osm:node/201').status, k202:by('osm:node/202').status, tw:by('osm:node/203').status, bus:by('osm:node/206').status, rep:JSON.parse(JSON.stringify(PmrDataUpdater.report)),
      parks:f.filter(x=>x.kind==='parking').map(x=>({id:x.id,src:x.src,sources:x.sources})), erp:f.filter(x=>x.kind==='erp').map(x=>({n:x.name,s:x.status})), fc:map.getSource('pmr-live-data').serialize().data.features.length}; });
    console.log('  store',JSON.stringify({n:st.n,w101:st.w101,w102:st.w102,steps:st.steps,cob:st.cob,k201:st.k201,k202:st.k202,tw:st.tw,bus:st.bus}),JSON.stringify(st.rep));
    ok(st.n>=10,'A2 données chargées',st.n);
    ok(CFG.hosts[0]==='overpass.private.coffee'&&CFG.hosts.includes('overpass-api.de'),'A3 bascule automatique du miroir Overpass',CFG.hosts.slice(0,4));
    ok(st.w101==='blocked','A4 trottoir 60 cm < fauteuil 70 cm → blocked',st.w101);
    ok(st.w102==='warning','A5 pente 4 % (limite 5 %) → warning',st.w102);
    ok(st.steps==='blocked'&&st.k201==='blocked','A6 escalier et bordure 8 cm > 2 cm → blocked',[st.steps,st.k201]);
    ok(st.k202==='ok'&&st.tw==='ok','A7 bordure à niveau et toilettes PMR → ok',[st.k202,st.tw]);
    ok(st.bus==='blocked','A8 arrêt wheelchair=no → blocked',st.bus);
    ok(st.cob==='ok','A9 pavés tolérés par défaut → ok (eviter_paves=false)',st.cob);
    ok(st.parks.length===1&&st.parks[0].src==='osm'&&(st.parks[0].sources||[]).includes('bnls'),'A10 déduplication parking OSM + BNLS (1 seul point, 2 sources)',st.parks);
    ok(st.erp.length===2&&st.erp.find(e=>e.n==='Boulangerie Marche').s==='warning'&&st.erp.find(e=>e.n==='Mairie Test').s==='ok','A11 Accèslibre : marche sans rampe → warning, entrée plain-pied → ok',st.erp);
    ok(st.rep.acceslibre&&st.rep.acceslibre.ok&&st.rep.bnls&&st.rep.bnls.ok&&st.rep.pan&&!st.rep.pan.ok,'A12 sources data.gouv : Accèslibre/BNLS ok, PAN ignoré (pas de champ accessibilité)',st.rep);
    ok(st.fc===st.n,'A13 GeoJSON de la source = store',[st.fc,st.n]);
    // B. recoloration selon les réglages
    await p.evaluate(()=>{ wcSettings={...wcSettings,width:50,curb:10,slope:3}; updateProfileUI(); }); await p.waitForFunction(()=>PmrDataUpdater.store.get('osm:way/102').properties.status==='blocked',null,{timeout:8000}).catch(()=>{}); await p.waitForTimeout(150);
    const b=await p.evaluate(()=>{ const by=id=>PmrDataUpdater.store.get(id).properties.status; return {w101:by('osm:way/101'),w102:by('osm:way/102'),k201:by('osm:node/201'),src:map.getSource('pmr-live-data').serialize().data.features.find(f=>f.properties.id==='osm:way/101').properties.status}; });
    ok(b.w101==='ok'&&b.k201==='warning'&&b.w102==='blocked'&&b.src==='ok','B1 changement de gabarit → reclassification (largeur 50, bordure 10, pente 3)',b);
    await p.evaluate(()=>{ setAvoidCobbles(true,false); }); await p.waitForFunction(()=>PmrDataUpdater.store.get('osm:way/104').properties.status==='warning',null,{timeout:8000}).catch(()=>{});
    ok(await p.evaluate(()=>PmrDataUpdater.store.get('osm:way/104').properties.status)==='warning','B2 « éviter les pavés » → pavés en orange');
    // C. thème : grand format / sombre
    const r0=await p.evaluate(()=>[map.getPaintProperty('pmr-points-layer','circle-radius'),map.getPaintProperty('pmr-points-layer','circle-stroke-color')]);
    await p.evaluate(()=>document.body.classList.add('large-mode','dark')); await p.waitForTimeout(500);
    const r1=await p.evaluate(()=>[map.getPaintProperty('pmr-points-layer','circle-radius'),map.getPaintProperty('pmr-points-layer','circle-stroke-color'),map.getPaintProperty('pmr-ways-layer','line-color')]);
    ok(JSON.stringify(r0[0])!==JSON.stringify(r1[0])&&r1[0][4]>r0[0][4],'C1 large-mode : cercles agrandis',[r0[0][4],r1[0][4]]);
    ok(r0[1]!==r1[1]&&JSON.stringify(r1[2]).includes('#f87171'),'C2 mode sombre : contour et couleurs ajustés',[r0[1],r1[1]]);
    await p.evaluate(()=>document.body.classList.remove('large-mode','dark'));
    // D. actualiser (pas de Service Worker ici : purge directe du cache)
    await p.evaluate(()=>{ wcSettings={}; avoidCobbles=false; });
    const n0=CFG.nOsm; await p.click('summary:has-text("Données d\'accessibilité")').catch(()=>{});
    await p.evaluate(()=>PmrDataUpdater.refresh()); await waitData(p,10); await p.waitForTimeout(800);
    ok(CFG.nOsm>n0,'D1 « Actualiser les données » → nouvelle requête Overpass',[n0,CFG.nOsm]);
    ok((await p.evaluate(()=>document.getElementById('pmrDataStatus').textContent)).includes('OpenStreetMap ✓'),'D2 statut des sources affiché');
    // E. source tabulaire indisponible → dégradation propre
    CFG.tab='fail'; await p.evaluate(()=>PmrDataUpdater.refresh()); await waitData(p,5); await p.waitForTimeout(800);
    const e=await p.evaluate(()=>({al:PmrDataUpdater.report.acceslibre, osm:PmrDataUpdater.report.osm, n:PmrDataUpdater.store.size}));
    ok(e.al&&!e.al.ok&&e.osm.ok&&e.n>=8,'E1 Accèslibre indisponible → les autres sources restent affichées',e);
    CFG.tab='ok';
    // F. itinéraire × obstacles × météo
    CFG.rain=true; await p.evaluate(()=>PmrDataUpdater.refresh()); await waitData(p,10);
    await p.evaluate(([la,lo])=>{ userPos={lat:la,lon:lo}; routeTo(la,lo+0.0149,'Destination test'); },[lat0,lon0]);
    await p.waitForFunction(()=>currentRoute&&currentRoute.alerts&&currentRoute.alerts.some(a=>a.kind==='pmr-live'),null,{timeout:20000}).catch(()=>{});
    const al=await p.evaluate(()=>(currentRoute&&currentRoute.alerts||[]).filter(a=>a.kind==='pmr-live').map(a=>({id:a.id,sev:a.severity,s:a.short,v:a.voice,along:Math.round(a.along)})));
    console.log('  alertes',JSON.stringify(al));
    ok(al.some(a=>a.id==='pmr:osm:way/101'&&a.sev===3),'F1 trottoir étroit croisé par le tracé → alerte rouge',al);
    ok(al.some(a=>a.id==='pmr:osm:node/201'),'F2 bordure haute croisée → alerte',al);
    ok(al.some(a=>a.id==='pmr:osm:way/103'),'F3 escalier croisé → alerte',al);
    ok(al.some(a=>a.id==='pmr:osm:way/102'&&a.sev===3&&/glissant/.test(a.s)),'F4 pente + pluie → sévérité relevée « sol glissant »',al);
    ok(!al.some(a=>/node\/202|node\/203/.test(a.id)),'F5 éléments verts jamais signalés',al);
    ok(al.every((a,i)=>i===0||a.along>=al[i-1].along),'F6 alertes triées le long du tracé');
    ok(await p.evaluate(()=>!!document.getElementById('routeHazardsBar').textContent.match(/trottoir|Largeur|Escalier/i)),'F7 alertes visibles dans le panneau');
    // G. guidage : annonce vocale préventive
    await p.evaluate(()=>{ startGuidance(false); window.__spk.length=0; }); await p.waitForTimeout(1200);
    await p.evaluate(()=>{ const a=currentRoute.alerts.find(x=>x.id==='pmr:osm:way/101'); const c=currentRoute.coords,g=nav.geo; const tgt=Math.max(0,a.along-60); let i=0; while(i<c.length-2&&g.cum[i+1]<tgt) i++; const f=(tgt-g.cum[i])/Math.max(1e-9,(g.cum[i+1]-g.cum[i])); nav.progress=Math.max(0,tgt-10); processGuidance(c[i][1]+(c[i+1][1]-c[i][1])*f,c[i][0]+(c[i+1][0]-c[i][0])*f,5); }); await p.waitForTimeout(900);
    const spk=await p.evaluate(()=>window.__spk.slice());
    ok(spk.some(t=>/étroit|largeur|cm/i.test(t)||/Largeur/i.test(t)),'G1 annonce vocale préventive à 60 m (alerte rouge)',spk);
    // H. calculatePmrRoute autonome + batterie + altimétrie
    const cr=await p.evaluate(async([la,lo])=>{ const r=await calculatePmrRoute([lo,la],{lat:la,lon:lo+0.0149},{largeur_cm:70,pente_max_pct:5,bordure_max_cm:2,eviter_paves:true}); return {d:r.distanceM,up:r.ascentM,dn:r.descentM,src:r.elevationSource,al:r.alerts.length,wx:!!r.weather&&r.weather.wet,batt:!!battLast&&Math.round(battLast.km*10)/10}; },[lat0,lon0]);
    console.log('  calculatePmrRoute',JSON.stringify(cr));
    ok(cr.d>1000&&cr.al>=3,'H1 calculatePmrRoute : itinéraire + alertes',cr);
    ok(cr.src==='IGN'&&cr.up===0,'H2 altimétrie IGN (altitudes constantes → D+ = 0)',cr);
    ok(cr.wx===true,'H3 météo (pluie) prise en compte',cr);
    ok(cr.batt>1,'H4 calculateur d\'autonomie mis à jour avec la distance',cr.batt);
    await ctx.close();
  }
  // ================= I. altimétrie : repli Open-Meteo =================
  { const {ctx,p}=await open({width:1000,height:700});
    const z=await p.evaluate(async([la,lo])=>{ const pts=Array.from({length:30},(_,i)=>[lo+i*0.0003,la]); const o=await PmrElevation.openMeteo(pts); const prof=await PmrElevation.profile(pts); return {n:o.length,up:prof.ascentM,src:prof.source}; },[lat0,lon0]);
    ok(z.n===30&&z.src==='IGN','I1 profil altimétrique (IGN) + Open-Meteo direct',z);
    await p.route('**/altimetrie/**',r=>r.fulfill({status:500,body:'x'}));
    const z2=await p.evaluate(async([la,lo])=>{ const pts=Array.from({length:30},(_,i)=>[lo+i*0.0003,la]); const prof=await PmrElevation.profile(pts); const e=await fetchRouteElevation(pts); return {src:prof.source,up:prof.ascentM,old:e&&e.ascent}; },[lat0,lon0]);
    ok(z2.src==='Open-Meteo'&&z2.up>=0,'I2 IGN en panne → repli Open-Meteo Elevation',z2);
    ok(z2.old!=null,'I3 fetchRouteElevation existant : repli Open-Meteo aussi',z2);
    await ctx.close();
  }
  // ================= J. Service Worker : CLEAR_PMR_DATA_CACHE =================
  { const ctx=await browser.newContext({viewport:{width:900,height:700},geolocation:{latitude:lat0,longitude:lon0},permissions:['geolocation']});
    const pg=await ctx.newPage(); await ctx.route('**/*',async r=>{ const u=r.request().url(); if(u.startsWith('http://localhost:'+PORT)) return r.fallback(); const H={'access-control-allow-origin':'*'}; if(u.includes('maplibre-gl.js')) return r.fulfill({path:ML,contentType:'application/javascript'}); if(u.includes('maplibre-gl.css')) return r.fulfill({path:MLCSS,contentType:'text/css'}); return r.fulfill({status:200,contentType:'application/json',headers:H,body:'{"version":8,"sources":{},"layers":[],"elements":[],"results":[]}'}); });
    await pg.goto('http://localhost:'+PORT+'/index.html'); await pg.waitForFunction(()=>navigator.serviceWorker&&navigator.serviceWorker.controller,null,{timeout:15000}).catch(async()=>{ await pg.reload(); await pg.waitForFunction(()=>!!navigator.serviceWorker.controller,null,{timeout:15000}).catch(()=>{}); });
    const r=await pg.evaluate(async()=>{ const c=await caches.open('gps-pmr-data-v1'); await c.put(new Request('https://gps-pmr.local/pmr/x'),new Response('{}')); const pack=await caches.open('gps-pmr-pmrpack-v1'); await pack.put(new Request('https://gps-pmr.local/pmr/y'),new Response('{}'));
      const ack=new Promise(res=>{ navigator.serviceWorker.addEventListener('message',e=>{ if(e.data&&e.data.type==='PMR_DATA_CACHE_CLEARED') res(e.data); }); setTimeout(()=>res(null),4000); });
      navigator.serviceWorker.controller.postMessage({type:'CLEAR_PMR_DATA_CACHE'}); const a=await ack; return {ack:a, data:!!(await (await caches.open('gps-pmr-data-v1')).match(new Request('https://gps-pmr.local/pmr/x'))), pack:await caches.has('gps-pmr-pmrpack-v1')}; });
    ok(r.ack&&r.ack.ok===true&&r.data===false,'J1 SW : CLEAR_PMR_DATA_CACHE purge gps-pmr-data-v1 et répond',r);
    ok(r.pack===true,'J2 SW : le cache des packs hors ligne est conservé',r);
    await ctx.close();
  }
  ok(!errs.filter(e=>/PAGEERROR/.test(e)).length,'K0 aucune erreur JS de page',errs.filter(e=>/PAGEERROR/.test(e)).slice(0,3));
  await browser.close(); srv.close();
  console.log(fails?('\n'+fails+' ÉCHEC(S)'):'\nTOUT OK'); process.exit(fails?1:0);
})();
