const { chromium } = require('playwright');
const VW=+process.argv[2]||420, VH=+process.argv[3]||860, TAG=process.argv[4]||'m';
const fs = require('fs');
const path = require('path');
const HTML = path.resolve('../gps-pmr.v34b.bak');
const ML = path.resolve('node_modules/maplibre-gl/dist/maplibre-gl.js');
const MLCSS = path.resolve('node_modules/maplibre-gl/dist/maplibre-gl.css');

function encode(n){ n = n<0 ? ~(n<<1) : (n<<1); let s=''; while(n>=0x20){ s+=String.fromCharCode((0x20|(n&0x1f))+63); n>>=5;} return s+String.fromCharCode(n+63); }
function polyline6(pts){ let la=0,lo=0,s=''; for(const [lon,lat] of pts){ const a=Math.round(lat*1e6), b=Math.round(lon*1e6); s+=encode(a-la)+encode(b-lo); la=a; lo=b;} return s; }

const lat0=47.4784, lon0=-0.5632, k=111320, cl=Math.cos(lat0*Math.PI/180);
const P=(e,n)=>[lon0+e/(k*cl), lat0+n/k];
const route=[]; for(let e=0;e<=300;e+=10) route.push(P(e,0)); for(let n=10;n<=250;n+=10) route.push(P(300,n));

(async()=>{
  const browser = await chromium.launch({ args:['--use-gl=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist'] });
  const ctx = await browser.newContext({ geolocation:{latitude:lat0,longitude:lon0}, permissions:['geolocation'], viewport:{width:VW,height:VH}, deviceScaleFactor:1 });
  const page = await ctx.newPage();
  const errors=[]; page.on('pageerror', e=>errors.push('PAGEERROR '+e.message)); page.on('console', m=>{ if(m.type()==='error') errors.push('CONSOLE '+m.text().slice(0,300)+' @'+(m.location().url||'').slice(-60)); });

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

  await page.addInitScript(()=>{ if (window.__PRIV) { Storage.prototype.setItem=function(){throw new DOMException('Quota','QuotaExceededError');}; }
    window.__spoken=[];
    const synth={ speak:u=>window.__spoken.push(u.text), cancel(){}, getVoices:()=>[], onvoiceschanged:null };
    Object.defineProperty(window,'speechSynthesis',{value:synth,configurable:true});
    window.SpeechSynthesisUtterance=function(t){this.text=t;};
  });


  const out={};
  const mode=process.argv[5]||'stress';
  if(mode==='priv'){ await page.addInitScript(()=>{ window.__PRIV=1; }); }
  await page.goto('file://'+HTML);
  await page.waitForTimeout(3000);
  if(mode==='priv'){
    await page.evaluate(()=>routeTo(47.4806,-0.5600,'Destination test'));
    await page.waitForTimeout(2500);
    out.priv=await page.evaluate(()=>({route:!!currentRoute, status:document.getElementById('statusBox').textContent}));
  } else {
    out.stress=await page.evaluate(async()=>{
      const cats=['restaurant','bar','pharmacy','medical','market','admin','venue','toilet'];
      const extra=[]; for(let i=0;i<1500;i++) extra.push({id:'x'+i,cat:cats[i%8],name:'Lieu '+i,address:'rue '+i,lat:47.4784+(Math.random()-.5)*.05,lon:-0.5632+(Math.random()-.5)*.08,dist:i,access:['yes','limited','no','unknown'][i%4],accessLabel:'Accessible',details:'',features:[],_search:'lieu '+i});
      allPlaces.push(...extra);
      const t0=performance.now();
      for(let i=0;i<20;i++) renderMapSourcesAndLayers();
      await new Promise(r=>setTimeout(r,200));
      const t1=performance.now();
      switchTab('directory'); renderDirectory(); const t2=performance.now();
      document.getElementById('dirSearch').value='lieu 12'; renderDirectory(); const t3=performance.now();
      switchTab('map');
      // 300 mises à jour GPS en simulation + mesure des images
      startGuidance(true);
      let frames=0, worst=0, last=performance.now(); const t4=performance.now();
      await new Promise(res=>{ const f=n=>{ frames++; worst=Math.max(worst,n-last); last=n; if(n-t4<4000) requestAnimationFrame(f); else res(); }; requestAnimationFrame(f); });
      stopGuidance();
      return {coalesced20calls_ms:Math.round(t1-t0), dir_ms:Math.round(t2-t1), dirSearch_ms:Math.round(t3-t2), fps_nav:Math.round(frames/4), worstFrame_ms:Math.round(worst), jsHeapMB:performance.memory?Math.round(performance.memory.usedJSHeapSize/1e6):null};
    });
  }
  console.log(JSON.stringify(out));
  console.log('ERRORS',errors);
  await browser.close();
})();
