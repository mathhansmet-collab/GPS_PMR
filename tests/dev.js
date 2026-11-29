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
 const {devices}=require('playwright');
 for (const dev of ['iPhone 13','Pixel 7']) { const mode='ok';
  const ctx=await b.newContext({...devices[dev],geolocation:{latitude:LAT,longitude:LON},permissions:['geolocation']});
  const p=await ctx.newPage(); const errs=[]; p.on('pageerror',e=>errs.push(e.message)); const vhits=[];
  await p.route('**/*',async r=>{const u=r.request().url(); const H={'access-control-allow-origin':'*'};
   if(u.startsWith('file://'))return r.continue();
   if(u.includes('maplibre-gl.js'))return r.fulfill({path:ML,contentType:'application/javascript'});
   if(u.includes('maplibre-gl.css'))return r.fulfill({path:MLCSS,contentType:'text/css'});
   if(/openfreemap|cartocdn\.com\/gl\//.test(u))return r.fulfill({contentType:'application/json',headers:H,body:JSON.stringify({version:8,sources:{},layers:[{id:'bg',type:'background',paint:{'background-color':'#eee'}}]})});
   if(u.includes('transport.data.gouv.fr/api/datasets')){ if(mode==='nocatalog') return r.fulfill({status:500,headers:H,body:''}); return r.fulfill({contentType:'application/json',headers:H,body:JSON.stringify(catalog)});}
   if(u.includes('proxy.transport.data.gouv.fr/resource/bibus-brest-gtfs-rt-vehicle-position')){vhits.push(1); if(mode==='nofeed') return r.fulfill({status:403,headers:H,body:''}); return r.fulfill({status:200,contentType:'application/x-protobuf',headers:H,body:feed()});}
   if(u.includes('overpass')||u.includes('kumi')||u.includes('coffee')||u.includes('dresel')||u.includes('mail.ru')){const body=decodeURIComponent((r.request().postData()||'').replace(/^data=/,''));
     const rel=(id,ref)=>({type:'relation',id,tags:{route:'bus',ref},members:[{type:'way',geometry:Array.from({length:30},(_,i)=>({lat:LAT+i*0.0003,lon:LON+i*0.0003}))}]});
     return r.fulfill({contentType:'application/json',headers:H,body:JSON.stringify({elements:body.includes('"route"="bus"')?[rel(1,'12')]:[]})});}
   if(u.includes('geocodage/reverse'))return r.fulfill({contentType:'application/json',headers:H,body:JSON.stringify({features:[{properties:{city:'Brest'}}]})});
   return r.fulfill({status:404,body:'',headers:H});});
  await p.goto('file://'+HTML); await p.waitForTimeout(mode==='nofeed'?3500:5500);
  await p.evaluate(()=>switchModeTab('bus')).catch(()=>{});
  await p.waitForTimeout(1500);
  await p.waitForFunction(()=>map.getSource('rt-vehicles')&&map.getSource('rt-vehicles').serialize().data.features.length>0,null,{timeout:12000}).catch(()=>{});
  const s=await p.evaluate(()=>({net:RT.net&&RT.net.t,n:map.getSource('rt-vehicles')?map.getSource('rt-vehicles').serialize().data.features.length:null,chips:[...document.querySelectorAll('#busLineFilters .line-filter-btn')].map(x=>x.textContent),title:document.getElementById('selectedBusLineTitle').textContent,w:innerWidth,overflowX:document.documentElement.scrollWidth>innerWidth+1}));
  console.log(dev,JSON.stringify(s));
  ok(s.n===2,dev+' : véhicules temps réel',s.n);
  ok(s.chips.includes('12'),dev+' : puce de la ligne 12 (Brest)',s.chips);
  ok(/ligne.* de bus/.test(s.title),dev+' : titre du panneau',s.title);
  ok(!s.overflowX,dev+' : pas de défilement horizontal parasite');
  await p.screenshot({path:'shot_dev_'+dev.replace(' ','')+'.png'});
  ok(errs.length===0,mode+' : aucune erreur JS',errs);
  await ctx.close();
 }
 console.log(fails?'FAILS '+fails:'✅ RT OK'); await b.close(); process.exit(fails?1:0);})();
