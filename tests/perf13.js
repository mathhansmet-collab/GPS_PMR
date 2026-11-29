// mesure : 4000 lieux, filtres fins, horaires
const { chromium } = require('playwright'); const path=require('path');
const HTML=path.resolve('../gps-pmr.html'), ML=path.resolve('node_modules/maplibre-gl/dist/maplibre-gl.js'), MLCSS=path.resolve('node_modules/maplibre-gl/dist/maplibre-gl.css');
(async()=>{
  const b=await chromium.launch({args:['--use-gl=swiftshader','--enable-unsafe-swiftshader']});
  const ctx=await b.newContext({viewport:{width:420,height:860},geolocation:{latitude:47.4784,longitude:-0.5632},permissions:['geolocation']});
  const p=await ctx.newPage(); const errs=[]; p.on('pageerror',e=>errs.push(e.message));
  await p.route('**/*',r=>{const u=r.request().url(); if(u.startsWith('file://'))return r.continue();
    if(u.includes('maplibre-gl.js'))return r.fulfill({path:ML,contentType:'application/javascript'});
    if(u.includes('maplibre-gl.css'))return r.fulfill({path:MLCSS,contentType:'text/css'});
    if(u.includes('openfreemap'))return r.fulfill({contentType:'application/json',body:JSON.stringify({version:8,sources:{},layers:[{id:'bg',type:'background',paint:{'background-color':'#eee'}}]})});
    return r.fulfill({status:404,body:'',headers:{'access-control-allow-origin':'*'}});});
  await p.goto('file://'+HTML); await p.waitForTimeout(3000);
  const res=await p.evaluate(async()=>{
    const hours=['Mo-Fr 08:00-12:00,14:00-19:00; Sa 09:00-12:00; Su off','Mo-Su 07:00-22:00','24/7','Mo-Sa 10:00-02:00','sunrise-sunset'];
    allPlaces=Array.from({length:4000},(_,i)=>({id:'p'+i,cat:['restaurant','pharmacy','market','bar'][i%4],name:'Lieu '+i,address:'rue '+i,lat:47.47+Math.random()*0.02,lon:-0.57+Math.random()*0.02,access:['yes','limited','no','unknown'][i%4],accessLabel:'x',details:'',features:[],dist:i,al:{door:i%3?60+(i%50):0,ramp:i%5===0,wc:i%7===0},hours:hours[i%5],toiletsPMR:null,_search:'lieu '+i}));
    const t=(f)=>{const a=performance.now();f();return Math.round((performance.now()-a)*10)/10;};
    const o={};
    o.dirNoFilter=t(()=>renderDirectory());
    o.openFilter_first=t(()=>{fineFilters.open=true;renderDirectory();});
    o.openFilter_again=t(()=>renderDirectory());
    o.allFilters=t(()=>{fineFilters.door=80;fineFilters.wc=true;fineFilters.ramp=true;renderDirectory();});
    o.mapRebuild=t(()=>renderMapSourcesAndLayersNow());
    o.n=document.querySelectorAll('#dirList .dir-item').length;
    o.heapMB=performance.memory?Math.round(performance.memory.usedJSHeapSize/1e6):null;
    return o;});
  console.log(JSON.stringify(res), 'ERR', errs);
  await b.close();
})();
