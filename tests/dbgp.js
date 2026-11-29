const { chromium } = require('playwright'); const path=require('path');
(async()=>{ const b=await chromium.launch({args:['--use-gl=swiftshader','--enable-unsafe-swiftshader']}); const p=await b.newPage();
p.on('pageerror',e=>console.log('PAGEERROR',e.message,(e.stack||'').split('\n').slice(0,3).join('|')));
await p.route('**/*',r=>{const u=r.request().url(); if(u.startsWith('file://')) return r.continue(); if(u.includes('maplibre-gl.js')) return r.fulfill({path:path.resolve('node_modules/maplibre-gl/dist/maplibre-gl.js'),contentType:'application/javascript'}); if(u.includes('maplibre-gl.css')) return r.fulfill({path:path.resolve('node_modules/maplibre-gl/dist/maplibre-gl.css'),contentType:'text/css'}); return r.fulfill({status:200,contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:'{"version":8,"sources":{},"layers":[],"elements":[]}'});});
await p.goto('file://'+path.resolve('../gps-pmr.html')); await p.waitForTimeout(3000); await b.close(); })();
