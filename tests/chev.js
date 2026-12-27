const { chromium, devices } = require('playwright');
const path=require('path'); const HTML=path.resolve('../gps-pmr.html');
const ML=path.resolve('node_modules/maplibre-gl/dist/maplibre-gl.js'), MLCSS=path.resolve('node_modules/maplibre-gl/dist/maplibre-gl.css');
(async()=>{
  const b=await chromium.launch({args:['--use-gl=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist']}); let fails=0;
  for(const [name,opts] of [['pc',{viewport:{width:1366,height:768}}],['iphone',{...devices['iPhone 13']}]]){
    const ctx=await b.newContext(opts); const p=await ctx.newPage();
    await p.route('**/*',r=>{const u=r.request().url(); if(u.startsWith('file://'))return r.continue(); if(u.includes('maplibre-gl.js'))return r.fulfill({path:ML,contentType:'application/javascript'}); if(u.includes('maplibre-gl.css'))return r.fulfill({path:MLCSS,contentType:'text/css'}); r.abort();});
    await p.goto('file://'+HTML); await p.waitForTimeout(2500);
    const q=await p.evaluate(()=>[...document.querySelectorAll('details:not(.maplibregl-ctrl-attrib)')].map((d,id)=>{const s=d.querySelector(':scope > summary'); const a=getComputedStyle(s,'::after'); const r=s.getBoundingClientRect(); return {id,open:d.open,w:a.width,bg:a.backgroundImage.slice(0,12),tr:a.transform,disp:getComputedStyle(s).display,sw:r.width,ov:document.documentElement.scrollWidth>innerWidth};}));
    console.log(name,JSON.stringify(q));
    console.log('nb details',q.length); const at=await p.evaluate(()=>{const s=document.querySelector('.maplibregl-ctrl-attrib > summary'); if(!s) return {none:true}; const a=getComputedStyle(s,'::after'); return {disp:getComputedStyle(s).display,after:a.content}; }); const oka=at.none||(at.disp!=='flex'&&(at.after==='none'||at.after==='normal')); console.log(oka?'✅':'❌',name,'attribution MapLibre inchangée',JSON.stringify(at)); if(!oka)fails++; const okc=q.length===9&&q.every(x=>x.w!=='auto'&&parseFloat(x.w)>=24&&x.bg.startsWith('url')&&!x.ov); console.log(okc?'✅':'❌',name,'flèches présentes, pas de débordement'); if(!okc)fails++;
    // plier / déplier
    const tr0=await p.evaluate(()=>getComputedStyle(document.querySelector('#pmrDataCard > summary'),'::after').transform);
    await p.evaluate(()=>{ switchTab('directory'); document.getElementById('pmrDataCard').scrollIntoView({block:'center'}); });
    await p.click('#pmrDataCard > summary'); await p.waitForTimeout(400);
    const st=await p.evaluate(()=>({open:document.getElementById('pmrDataCard').open,tr:getComputedStyle(document.querySelector('#pmrDataCard > summary'),'::after').transform}));
    const okt=st.open&&st.tr!==tr0; console.log(okt?'✅':'❌',name,'clic : déplié + flèche retournée',tr0,st.tr); if(!okt)fails++;
    await p.screenshot({path:'shot_chev_'+name+'_open.png'});
    await p.click('#pmrDataCard > summary'); await p.waitForTimeout(400);
    const cl=await p.evaluate(()=>!document.getElementById('pmrDataCard').open); console.log(cl?'✅':'❌',name,'re-clic : replié'); if(!cl)fails++;
    await p.evaluate(()=>{ switchTab('map'); document.getElementById('pmrDataCard').scrollIntoView({block:'start'});}); await p.waitForTimeout(200);
    await p.screenshot({path:'shot_chev_'+name+'.png'});
    await ctx.close();
  }
  await b.close(); console.log(fails?'ÉCHEC':'TOUT OK'); process.exit(fails?1:0);
})();
