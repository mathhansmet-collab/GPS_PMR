const { chromium, devices } = require('playwright'); const path=require('path');
const ML=path.resolve('node_modules/maplibre-gl/dist/maplibre-gl.js'), MLCSS=path.resolve('node_modules/maplibre-gl/dist/maplibre-gl.css');
(async()=>{ const b=await chromium.launch({args:['--use-gl=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist']});
 for(const f of ['old_before.html','gps-pmr.html']){ for(const [n,o] of [['pc',{viewport:{width:1366,height:768}}],['iphone',{...devices['iPhone 13']}]]){
  const ctx=await b.newContext(o); const p=await ctx.newPage();
  await p.route('**/*',r=>{const u=r.request().url(); if(u.startsWith('file://'))return r.continue(); if(u.includes('maplibre-gl.js'))return r.fulfill({path:ML,contentType:'application/javascript'}); if(u.includes('maplibre-gl.css'))return r.fulfill({path:MLCSS,contentType:'text/css'}); r.abort();});
  await p.goto('file://'+path.resolve('..',f)); await p.waitForTimeout(2000);
  console.log(f,n,JSON.stringify(await p.evaluate(()=>['tripCard','battCard'].map(id=>{const d=document.getElementById(id),s=d.querySelector('summary');return [Math.round(d.getBoundingClientRect().height),Math.round(s.getBoundingClientRect().height),getComputedStyle(d).padding,getComputedStyle(s).margin,getComputedStyle(s).padding]}))));
  await ctx.close(); } }
 await b.close(); })();
