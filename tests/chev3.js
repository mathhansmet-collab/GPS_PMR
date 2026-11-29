const { chromium, devices } = require('playwright'); const path=require('path');
const ML=path.resolve('node_modules/maplibre-gl/dist/maplibre-gl.js'), MLCSS=path.resolve('node_modules/maplibre-gl/dist/maplibre-gl.css');
(async()=>{ const b=await chromium.launch({args:['--use-gl=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist']});
 const ctx=await b.newContext({viewport:{width:430,height:900},deviceScaleFactor:2}); const p=await ctx.newPage();
 await p.route('**/*',r=>{const u=r.request().url(); if(u.startsWith('file://'))return r.continue(); if(u.includes('maplibre-gl.js'))return r.fulfill({path:ML,contentType:'application/javascript'}); if(u.includes('maplibre-gl.css'))return r.fulfill({path:MLCSS,contentType:'text/css'}); r.abort();});
 await p.goto('file://'+path.resolve('../gps-pmr.html')); await p.waitForTimeout(2000);
 const info=await p.evaluate(()=>[...document.querySelectorAll('details')].map(d=>({t:d.querySelector('summary').textContent.trim().slice(0,30),vis:d.getBoundingClientRect().height>0,h:Math.round(d.getBoundingClientRect().height)})));
 console.log(JSON.stringify(info));
 // ouvrir les détails visibles et capturer
 await p.evaluate(()=>{ const ds=[...document.querySelectorAll('details')].filter(d=>d.getBoundingClientRect().height>0); ds.forEach(d=>d.scrollIntoView({block:'center'})); });
 for(const [i,d] of (await p.$$('details')).entries()){ if(await d.evaluate(e=>e.getBoundingClientRect().height>0)){ await d.scrollIntoViewIfNeeded(); await d.screenshot({path:`shot_det_${i}.png`}); } }
 await b.close(); })();
