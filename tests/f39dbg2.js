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
  const browser=await chromium.launch({executablePath:'/opt/pw-browsers/chromium-1243/real/chrome-linux64/chrome',args:['--headless=new','--use-gl=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist']});
  const ctx=await browser.newContext({geolocation:{latitude:lat0,longitude:lon0},permissions:['geolocation','notifications'],viewport:{width:390,height:844},isMobile:true,hasTouch:true,serviceWorkers:'allow'});
  await ctx.grantPermissions(['geolocation','notifications'],{origin:'http://localhost:8766'}); await ctx.addInitScript(recInit);
  await ctx.route(/maplibre-gl\.(js|css)/,r=>r.fulfill({path:r.request().url().includes('.css')?MLCSS:ML,contentType:r.request().url().includes('.css')?'text/css':'application/javascript'}));
  const p=await ctx.newPage(); p.on('pageerror',e=>console.log('PAGEERROR',e.message,(e.stack||'').split('\n').slice(0,4).join(' | '))); p.on('console',m=>{if(/watch|notif/i.test(m.text()))console.log('C',m.text())});
  await mock(p,[]); await p.route(/localhost:8766/,r=>r.continue());
  await p.goto('http://localhost:'+PORT+'/index.html'); await p.waitForTimeout(3500); await p.reload(); await p.waitForTimeout(3000);
  console.log(JSON.stringify(await p.evaluate(async()=>({perm:Notification.permission,sw:!!(await navigator.serviceWorker.getRegistration()),ios:isIOSDevice(),sa:isStandaloneApp(),ua:navigator.userAgent.slice(0,60)}))));
  console.log(JSON.stringify(await p.evaluate(async()=>{ const r=await toggleWatchAlerts(); return {r,on:watchAlerts.on,perm:Notification.permission,st:document.getElementById('statusBox').textContent}; })));
  console.log(JSON.stringify(await p.evaluate(async()=>{ const ok=await sendWatchGuidanceNotification('t','b','gps-pmr-step',{force:true}); const r=await navigator.serviceWorker.ready; return {ok,n:(await r.getNotifications()).length}; })));
  await browser.close(); srv.close();
})();
