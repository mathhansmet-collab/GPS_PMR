const { chromium } = require('playwright'); const path=require('path');
(async()=>{ const b=await chromium.launch(); const p=await b.newPage({viewport:{width:420,height:860}});
 await p.route('**/*',r=>{const u=r.request().url(); if(u.startsWith('file://')) return r.continue(); return r.abort();});
 await p.goto('file://'+path.resolve('../gps-pmr.html')); await p.waitForTimeout(1500);
 console.log(await p.evaluate(()=>document.body.innerText.slice(0,120).replace(/\n/g,' | ')));
 await b.close();})();
