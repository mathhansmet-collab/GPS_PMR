const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const HTML = path.resolve('../gps-pmr.html');
const ML = path.resolve('node_modules/maplibre-gl/dist/maplibre-gl.js');
const MLCSS = path.resolve('node_modules/maplibre-gl/dist/maplibre-gl.css');

function encode(n){ n = n<0 ? ~(n<<1) : (n<<1); let s=''; while(n>=0x20){ s+=String.fromCharCode((0x20|(n&0x1f))+63); n>>=5;} return s+String.fromCharCode(n+63); }
function polyline6(pts){ let la=0,lo=0,s=''; for(const [lon,lat] of pts){ const a=Math.round(lat*1e6), b=Math.round(lon*1e6); s+=encode(a-la)+encode(b-lo); la=a; lo=b;} return s; }

const lat0=47.4784, lon0=-0.5632, k=111320, cl=Math.cos(lat0*Math.PI/180);
const P=(e,n)=>[lon0+e/(k*cl), lat0+n/k];
const route=[]; for(let e=0;e<=300;e+=10) route.push(P(e,0)); for(let n=10;n<=250;n+=10) route.push(P(300,n));

(async()=>{
  const browser = await chromium.launch({ args:['--use-gl=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist'] });
  const ctx = await browser.newContext({ geolocation:{latitude:lat0,longitude:lon0}, permissions:['geolocation'], viewport:{width:420,height:860} });
  const page = await ctx.newPage();
  const errors=[]; page.on('pageerror', e=>errors.push('PAGEERROR '+e.message)); page.on('console', m=>{ if(m.type()==='error') errors.push('CONSOLE '+m.text().slice(0,200)); });

  await page.route('**/*', async route_ => {
    const req = route_.request(); const url = req.url();
    const json = (o,status=200)=>route_.fulfill({status, contentType:'application/json', headers:{'access-control-allow-origin':'*'}, body:JSON.stringify(o)});
    if (url.startsWith('file://')) return route_.continue();
    if (url.includes('maplibre-gl.js')) return route_.fulfill({path:ML, contentType:'application/javascript'});
    if (url.includes('maplibre-gl.css')) return route_.fulfill({path:MLCSS, contentType:'text/css'});
    if (/openfreemap|cartocdn\.com\/gl\//.test(url)) return json({version:8,glyphs:'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',sources:{},layers:[{id:'bg',type:'background',paint:{'background-color':'#e8e8e8'}}]});
    if (url.includes('overpass') || url.includes('kumi') || url.includes('mail.ru')) {
      const body = decodeURIComponent((req.postData()||'').replace(/^data=/,''));
      await new Promise(r=>setTimeout(r, url.includes('overpass-api')?300:50));
      if (body.includes('"highway"="steps"')) {
        return json({elements:[
          {type:'way',id:1,center:{lat:lat0+2/k,lon:lon0+120/(k*cl)},tags:{highway:'steps'}},
          {type:'node',id:2,lat:lat0+3/k,lon:lon0+200/(k*cl),tags:{barrier:'kerb',height:'0.12'}}]});
      }
      if (body.includes('toilets|pharmacy')) return json({elements:[
        {type:'node',id:10,lat:lat0+0.002,lon:lon0+0.002,tags:{amenity:'toilets',wheelchair:'yes',name:'WC test'}},
        {type:'node',id:11,lat:lat0+0.003,lon:lon0-0.002,tags:{amenity:'pharmacy',name:'Pharmacie <b>X</b>',wheelchair:'limited'}},
        {type:'way',id:10,center:{lat:lat0-0.002,lon:lon0+0.001},tags:{amenity:'parking',"capacity:disabled":'3',name:'Parking test'}}]});
      if (body.includes('"restaurant"')) return json({elements:[
        {type:'node',id:20,lat:lat0+0.001,lon:lon0-0.001,tags:{amenity:'restaurant',name:'Resto test',wheelchair:'yes'}}]});
      if (body.includes('tram_stop')) return json({elements:[
        {type:'node',id:30,lat:lat0+0.004,lon:lon0,tags:{railway:'tram_stop',name:'Station T',wheelchair:'yes'}},
        {type:'node',id:31,lat:lat0-0.004,lon:lon0,tags:{highway:'bus_stop',name:'Arrêt B'}}]});
      return json({elements:[]});
    }
    if (url.includes('geocodage/reverse')) return json({features:[{properties:{city:'Angers'}}]});
    if (url.includes('altimetrie')) { const n=(new URL(url).searchParams.get('lon')||'').split('|').length; return json({elevations:Array.from({length:n},(_,i)=>50+ (i>n*0.3&&i<n*0.5? (i-n*0.3)*2.2:(i>=n*0.5? n*0.2*2.2:0)))}); }
    if (url.includes('valhalla')) {
      const maneuvers=[{instruction:'Dirigez-vous vers l\'est.',length:0.3,type:1,begin_shape_index:0,end_shape_index:30,verbal_post_transition_instruction:'Continuez sur 300 mètres.'},
        {instruction:'Tournez à gauche.',length:0.25,type:15,begin_shape_index:30,end_shape_index:route.length-1},
        {instruction:'Vous êtes arrivé.',length:0,type:4,begin_shape_index:route.length-1,end_shape_index:route.length-1}];
      return json({trip:{summary:{time:420,length:0.55},legs:[{shape:polyline6(route),maneuvers}]}});
    }
    if (url.includes('data.angers.fr')) return json(url.includes('/records')?{results:[]}:[]);
    if (url.includes('data.gouv.fr')) return json({resources:[]});
    return route_.fulfill({status:404, body:'', headers:{'access-control-allow-origin':'*'}});
  });

  await page.addInitScript(()=>{
    window.__spoken=[];
    const synth={ speak:u=>window.__spoken.push(u.text), cancel(){}, getVoices:()=>[], onvoiceschanged:null };
    Object.defineProperty(window,'speechSynthesis',{value:synth,configurable:true});
    window.SpeechSynthesisUtterance=function(t){this.text=t;};
  });

  await page.goto('file://'+HTML);
  await page.waitForFunction(()=>typeof allPlaces!=='undefined' && allPlaces.length>0, null, {timeout:15000}).catch(()=>{});
  await page.waitForTimeout(1500);
  const places = await page.evaluate(()=>({n:allPlaces.length, cats:[...new Set(allPlaces.map(p=>p.cat))], tram:tramStops.length, bus:busStops.length, status:document.getElementById('statusBox').textContent, ids:allPlaces.map(p=>p.id).slice(0,4), me:!!meMarker}));
  console.log('PLACES', JSON.stringify(places));

  // cache zone enregistré ?
  console.log('ZONE CACHE KEYS', await page.evaluate(()=>Object.keys(localStorage).filter(k=>k.startsWith('gps_pmr_zone'))));

  // Itinéraire
  await page.evaluate(()=>routeTo(47.4806, -0.5600, 'Destination test'));
  await page.waitForFunction(()=>currentRoute && currentRoute.analysis && currentRoute.analysis.slopes!=='pending', null, {timeout:15000}).catch(()=>{});
  const r = await page.evaluate(()=>({ok:!!currentRoute, steps:currentRoute&&currentRoute.steps.length, alerts:currentRoute&&currentRoute.alerts.map(a=>a.short), analysis:currentRoute&&currentRoute.analysis, last:!!localStorage.getItem('pmr_last_route_v1'), hazardsBar:document.getElementById('routeHazardsBar').textContent.slice(0,200)}));
  console.log('ROUTE', JSON.stringify(r));

  // Simulation : guidage
  await page.evaluate(()=>startGuidance(true));
  await page.waitForTimeout(9000);
  const g = await page.evaluate(()=>({navMode:document.body.classList.contains('nav-mode'), progress:nav&&Math.round(nav.progress), step:nav&&nav.stepIdx, spoken:window.__spoken.slice(0,12), hud:document.getElementById('hudDist').textContent+' | '+document.getElementById('hudInstr').textContent+' | '+document.getElementById('hudNext').textContent, eta:document.getElementById('navEta').textContent, night:document.body.classList.contains('dark'), sidebarHidden:getComputedStyle(document.querySelector('.sidebar')).display, bearing:Math.round(map.getBearing()), pitch:Math.round(map.getPitch())}));
  console.log('GUIDANCE', JSON.stringify(g));
  await page.waitForTimeout(1000);
  const g2 = await page.evaluate(()=>({navMode:document.body.classList.contains('nav-mode'), arrived:nav&&nav.arrived, spoken:window.__spoken.slice(-4)}));
  console.log('END', JSON.stringify(g2));
  await page.evaluate(()=>stopGuidance());
  await page.waitForTimeout(600);
  console.log('AFTER STOP', await page.evaluate(()=>({navMode:document.body.classList.contains('nav-mode'), lastBox:'removed'})));

  // GPS réel : déplacement
  await page.evaluate(()=>startGuidance(false));
  const before = await page.evaluate(()=>({lat:meState.lat,lon:meState.lon}));
  for (let i=1;i<=4;i++){ await ctx.setGeolocation({latitude:lat0, longitude:lon0 + (i*15)/(111320*Math.cos(lat0*Math.PI/180))}); await page.waitForTimeout(1300); }
  const after = await page.evaluate(()=>({lat:meState.lat,lon:meState.lon,h:Math.round(meState.heading), prog:nav&&Math.round(nav.progress)}));
  console.log('GPS MOVE', JSON.stringify({before,after}));
  await page.evaluate(()=>stopGuidance());

  // Réglages fauteuil
  await page.evaluate(()=>{document.getElementById('wcSlope').value='8';document.getElementById('wcCurb').value='4';document.getElementById('wcWidth').value='65';saveWheelchairSettings();});
  await page.waitForTimeout(1500);
  console.log('WC', JSON.stringify(await page.evaluate(()=>({wc:getWc(), meta:document.getElementById('routeMeta').textContent, btn:document.getElementById('btnManual').textContent}))));

  // Reprise dernier itinéraire
  await page.reload();
  await page.waitForTimeout(2500);
  console.log('LASTBOX', await page.evaluate(()=>document.getElementById('lastRouteBox')===null));
  await page.evaluate(()=>restoreLastRoute());
  console.log('RESTORED', await page.evaluate(()=>({r:!!currentRoute, steps:currentRoute&&currentRoute.steps.length, title:document.getElementById('routeTitle').textContent})));
  console.log('ERRORS', JSON.stringify(errors,null,1));
  await browser.close();
})().catch(e=>{console.error('FATAL',e);process.exit(1)});
