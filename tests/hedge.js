const { chromium } = require('playwright'); const path=require('path');
const HTML=path.resolve('../gps-pmr.html'), ML=path.resolve('node_modules/maplibre-gl/dist/maplibre-gl.js'), MLCSS=path.resolve('node_modules/maplibre-gl/dist/maplibre-gl.css');
let fails=0; const ok=(c,m,x)=>{ if(!c){fails++;console.log('❌',m,x===undefined?'':JSON.stringify(x));} else console.log('✅',m); };
(async()=>{const b=await chromium.launch({args:['--use-gl=swiftshader','--enable-unsafe-swiftshader']});
 for (const mode of ['fast','slow1','fail1','failAll']) {
  const ctx=await b.newContext({viewport:{width:900,height:600}}); // pas de géoloc → position mémorisée
  await ctx.addInitScript(()=>{ localStorage.setItem('gps_pmr_live_layer','0'); localStorage.setItem('gps_pmr_lastpos',JSON.stringify({lat:47.55,lon:-0.50,ts:Date.now()})); });
  const p=await ctx.newPage(); const errs=[]; p.on('pageerror',e=>errs.push(e.message)); const hits=[];
  await p.route('**/*',async r=>{const u=r.request().url(); const H={'access-control-allow-origin':'*'};
   if(u.startsWith('file://'))return r.continue();
   if(u.includes('maplibre-gl.js'))return r.fulfill({path:ML,contentType:'application/javascript'});
   if(u.includes('maplibre-gl.css'))return r.fulfill({path:MLCSS,contentType:'text/css'});
   if(/openfreemap|cartocdn\.com\/gl\//.test(u))return r.fulfill({contentType:'application/json',headers:H,body:JSON.stringify({version:8,sources:{},layers:[{id:'bg',type:'background',paint:{'background-color':'#eee'}}]})});
   if(u.includes('overpass')||u.includes('kumi')||u.includes('coffee')||u.includes('dresel')||u.includes('mail.ru')){
     const host=u.includes('overpass-api')?'A':u.includes('coffee')?'B':'C'; hits.push(host+':'+Date.now());
     const ans=()=>r.fulfill({contentType:'application/json',headers:H,body:JSON.stringify({elements:[{type:'node',id:5,lat:47.55,lon:-0.5,tags:{amenity:'pharmacy',name:'Pharma '+host}}]})});
     if(mode==='fail1'&&host==='A') return r.fulfill({status:500,headers:H,body:'x'});
     if(mode==='failAll') return r.fulfill({status:500,headers:H,body:'x'});
     if(mode==='slow1'&&host==='A'){ await new Promise(s=>setTimeout(s,4000)); return ans().catch(()=>{}); }
     return ans();}
   if(u.includes('geocodage/reverse'))return r.fulfill({contentType:'application/json',headers:H,body:JSON.stringify({features:[{properties:{city:'Dirinon'}}]})});
   return r.fulfill({status:404,body:'',headers:H});});
  const t0=Date.now(); await p.goto('file://'+HTML);
  await p.waitForFunction(()=>typeof allPlaces!=='undefined'&&allPlaces.length>0,null,{timeout:9000}).catch(()=>{});
  const dt=Date.now()-t0; const names=await p.evaluate(()=>allPlaces.map(x=>x.name));
  const hostsHit=[...new Set(hits.map(h=>h[0]))].join('');
  console.log(mode,'→',dt,'ms places',JSON.stringify(names),'hosts',hostsHit);
  if(mode==='fast') ok(names.length>0&&!hostsHit.includes('B'),'miroir 2 non sollicité si le 1er répond vite',hostsHit);
  if(mode==='slow1') ok(names.some(n=>n==='Pharma B')&&dt<4000,'miroir 2 lancé après 1,2 s si le 1er traîne',[dt,names]);
  if(mode==='fail1') ok(names.some(n=>n==='Pharma B'),'1er miroir en erreur → 2e immédiat',names);
  if(mode==='failAll') ok(names.length===0&&errs.length===0,'tous en échec → pas de plantage',errs);
  await ctx.close();
 }
 console.log(fails?'FAILS '+fails:'✅ HEDGE OK'); await b.close(); process.exit(fails?1:0);})();
