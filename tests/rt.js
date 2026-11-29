const { chromium } = require('playwright'); const path=require('path');
const HTML=path.resolve('../gps-pmr.html'), ML=path.resolve('node_modules/maplibre-gl/dist/maplibre-gl.js'), MLCSS=path.resolve('node_modules/maplibre-gl/dist/maplibre-gl.css');
const vi=n=>{const o=[];while(n>127){o.push((n%128)|128);n=Math.floor(n/128);}o.push(n);return Buffer.from(o);};
const fld=(f,w,p)=>Buffer.concat([vi(f*8+w),w===2?Buffer.concat([vi(p.length),p]):p]);
const str=(f,s)=>fld(f,2,Buffer.from(s));
const fl=(f,x)=>{const b=Buffer.alloc(4);b.writeFloatLE(x);return fld(f,5,b);};
const veh=(i,lat,lon,route,label,speed)=>fld(2,2,Buffer.concat([str(1,'e'+i),fld(4,2,Buffer.concat([
  fld(1,2,str(5,route)), fld(2,2,Buffer.concat([fl(1,lat),fl(2,lon),fl(3,90),fl(5,speed)])), fld(5,0,vi(Math.floor(Date.now()/1000)-5)), fld(8,2,Buffer.concat([str(1,'v'+i),str(2,label)]))]))]));
const LAT=48.39,LON=-4.486;
const feed=()=>Buffer.concat([fld(1,2,str(1,'2.0')),veh(1,LAT,LON,'12','B101',5),veh(2,LAT+0.003,LON+0.004,'T1','T22',8.3),veh(3,0,0,'x','bad',0)]);
const catalog=[
 {type:'carpooling-areas',title:'Covoiturage',resources:[],covered_area:[{nom:'France'}]},
 {type:'public-transit',title:'Horaires bus et tramways Brest métropole',covered_area:[{type:'aom',nom:'Brest Métropole'}],resources:[{format:'GTFS',title:'GTFS',url:'https://x/gtfs.zip'},{format:'gtfs-rt',title:'Vehicle positions',url:'https://proxy.transport.data.gouv.fr/resource/bibus-brest-gtfs-rt-vehicle-position'},{format:'gtfs-rt',title:'Alerts',url:'https://proxy.transport.data.gouv.fr/resource/bibus-brest-gtfs-rt-alerts'}]},
 {type:'public-transit',title:'Réseau Rennes',covered_area:[{nom:'Rennes Métropole'}],resources:[{format:'gtfs-rt',title:'positions',url:'https://proxy.transport.data.gouv.fr/resource/rennes-vp'}]},
 {type:'public-transit',title:'Autocars Bretagne',covered_area:Array.from({length:30},(_,i)=>({nom:'Ville '+i})).concat([{nom:'Brest'}]),resources:[{format:'gtfs-rt',title:'vehicle',url:'https://proxy.transport.data.gouv.fr/resource/cars'}]}];
let fails=0; const ok=(c,m,x)=>{ if(!c){fails++;console.log('❌',m,x===undefined?'':JSON.stringify(x));} else console.log('✅',m); };
(async()=>{const b=await chromium.launch({args:['--use-gl=swiftshader','--enable-unsafe-swiftshader']});
 for (const mode of ['ok','nocatalog','nofeed']) {
  const ctx=await b.newContext({viewport:{width:1000,height:640},geolocation:{latitude:LAT,longitude:LON},permissions:['geolocation']});
  const p=await ctx.newPage(); const errs=[]; p.on('pageerror',e=>errs.push(e.message)); const vhits=[];
  await p.route('**/*',async r=>{const u=r.request().url(); const H={'access-control-allow-origin':'*'};
   if(u.startsWith('file://'))return r.continue();
   if(u.includes('maplibre-gl.js'))return r.fulfill({path:ML,contentType:'application/javascript'});
   if(u.includes('maplibre-gl.css'))return r.fulfill({path:MLCSS,contentType:'text/css'});
   if(/openfreemap|cartocdn\.com\/gl\//.test(u))return r.fulfill({contentType:'application/json',headers:H,body:JSON.stringify({version:8,sources:{},layers:[{id:'bg',type:'background',paint:{'background-color':'#eee'}}]})});
   if(u.includes('transport.data.gouv.fr/api/datasets')){ if(mode==='nocatalog') return r.fulfill({status:500,headers:H,body:''}); return r.fulfill({contentType:'application/json',headers:H,body:JSON.stringify(catalog)});}
   if(u.includes('proxy.transport.data.gouv.fr/resource/bibus-brest-gtfs-rt-vehicle-position')){vhits.push(1); if(mode==='nofeed') return r.fulfill({status:403,headers:H,body:''}); return r.fulfill({status:200,contentType:'application/x-protobuf',headers:H,body:feed()});}
   if(u.includes('overpass')||u.includes('kumi')||u.includes('mail.ru')){const body=decodeURIComponent((r.request().postData()||'').replace(/^data=/,''));
     const rel=(id,ref)=>({type:'relation',id,tags:{route:'bus',ref},members:[{type:'way',geometry:Array.from({length:30},(_,i)=>({lat:LAT+i*0.0003,lon:LON+i*0.0003}))}]});
     return r.fulfill({contentType:'application/json',headers:H,body:JSON.stringify({elements:body.includes('"route"="bus"')?[rel(1,'12')]:[]})});}
   if(u.includes('geocodage/reverse'))return r.fulfill({contentType:'application/json',headers:H,body:JSON.stringify({features:[{properties:{city:'Brest'}}]})});
   return r.fulfill({status:404,body:'',headers:H});});
  await p.goto('file://'+HTML); await p.waitForTimeout(mode==='nofeed'?3500:5500);
  const s=await p.evaluate(()=>({net:RT.net&&RT.net.t,v:RT.net&&RT.net.v,n:map.getSource('rt-vehicles')?map.getSource('rt-vehicles').serialize().data.features.length:null,info:document.getElementById('rtInfo').textContent,bus:map.getSource('bus-lines')?map.getSource('bus-lines').serialize().data.features.length:null,busVis:visibleLayers.bus,fails:RT.fails}));
  console.log(mode,JSON.stringify(s));
  if(mode==='ok'){
    ok(s.net==='Horaires bus et tramways Brest métropole','réseau de Brest retrouvé dans le catalogue (pas les autocars régionaux)',s.net);
    ok(s.n===2,'2 véhicules valides affichés (position nulle écartée)',s.n);
    ok(/Temps réel/.test(s.info)&&/2 véhicules/.test(s.info),'bandeau temps réel',s.info);
    ok(s.bus===1&&s.busVis,'lignes de bus chargées automatiquement à Brest',s.bus);
    const pt=await p.evaluate(()=>{const f=map.getSource('rt-vehicles').serialize().data.features[0].geometry.coordinates;const q=map.project(f);return [q.x,q.y];});
    await p.mouse.click(pt[0],pt[1]); await p.waitForTimeout(600);
    const pop=await p.evaluate(()=>{const e=document.querySelector('.maplibregl-popup');return e&&e.innerText;});
    ok(pop&&/temps réel/i.test(pop)&&/12/.test(pop),'popup véhicule',pop);
    await p.evaluate(()=>toggleMapLayer('rt',document.querySelector('[data-layer=rt]'))); await p.waitForTimeout(500);
    const h1=vhits.length; await p.waitForTimeout(1500);
    ok(await p.evaluate(()=>map.getLayoutProperty('rt-vehicles-layer','visibility'))==='none'&&vhits.length===h1,'désactivation : couche masquée et plus de requêtes');
  }
  if(mode==='nocatalog') ok(s.net===null&&s.n===null&&errs.length===0,'catalogue injoignable : pas de plantage',errs);
  if(mode==='nofeed'){ ok(s.net&&s.fails>=1,'flux inaccessible : nouvel essai programmé',s); 
    await p.evaluate(()=>{RT.fails=2;}); await p.evaluate(()=>rtPoll()); await p.waitForTimeout(800);
    ok(/Horaires théoriques • Arrêts PMR affichés/.test(await p.evaluate(()=>document.getElementById('rtInfo').textContent)),'3 échecs : badge statique (plus de message d\'erreur bloquant)');}
  ok(errs.length===0,mode+' : aucune erreur JS',errs);
  await ctx.close();
 }
 console.log(fails?'FAILS '+fails:'✅ RT OK'); await b.close(); process.exit(fails?1:0);})();
