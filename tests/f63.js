const { chromium } = require('playwright'); const path=require('path');
const ML=path.resolve('node_modules/maplibre-gl/dist/maplibre-gl.js'), MLCSS=path.resolve('node_modules/maplibre-gl/dist/maplibre-gl.css');
(async()=>{ const b=await chromium.launch({args:['--use-gl=swiftshader','--enable-unsafe-swiftshader']}); let bad=0; const ok=(c,m,x)=>{ if(!c){bad++;console.log('❌',m,JSON.stringify(x));} else console.log('✅',m); };
 for(const [w,h,dark] of [[360,780,false],[1024,768,true]]){
  const ctx=await b.newContext({viewport:{width:w,height:h},colorScheme:dark?'dark':'light'});
  await ctx.route('**/*',r=>{ const u=r.request().url(); if(u.startsWith('file:')) return r.fallback(); if(u.includes('maplibre-gl.js')) return r.fulfill({path:ML,contentType:'application/javascript'}); if(u.includes('maplibre-gl.css')) return r.fulfill({path:MLCSS,contentType:'text/css'}); return r.fulfill({status:200,contentType:'application/json',body:'{"version":8,"sources":{},"layers":[]}'}); });
  await ctx.addInitScript(()=>{ try{localStorage.setItem('gps_pmr_tuto_v1','1');localStorage.setItem('gps_pmr_consent_v1','1'); if(!localStorage.getItem('seeded')){ localStorage.setItem('gps_pmr_cities_v1',JSON.stringify([{name:'Brest',sub:'29',lat:48.39,lon:-4.48},{name:'Lyon',sub:'69',lat:45.76,lon:4.83},{name:'Nantes',sub:'44',lat:47.21,lon:-1.55}])); localStorage.setItem('seeded','1'); } }catch{} });
  const p=await ctx.newPage(); await p.addInitScript(()=>{}); await p.goto('file://'+path.resolve('../gps-pmr.html')); await p.waitForTimeout(2200);
  await p.addScriptTag({path:require.resolve('axe-core/axe.min.js')});
  await p.click('#zoneCityBadge'); await p.waitForTimeout(300);
  const g=await p.evaluate(()=>{ const bt=document.getElementById('cityRecentClear'), r=bt.getBoundingClientRect(), row=document.querySelector('.city-statusrow').getBoundingClientRect(), xs=[...document.querySelectorAll('#cityList .city-x')].map(x=>{const q=x.getBoundingClientRect(); return [q.width,q.height,x.getAttribute('aria-label')]}); return {hid:bt.hidden,h:r.height,right:r.right,rowR:row.right,st:document.getElementById('cityStatus').textContent,xs,sw:document.documentElement.scrollWidth,vw:innerWidth,bg:getComputedStyle(bt).backgroundColor}; });
  ok(!g.hid&&g.h>=40&&Math.abs(g.right-g.rowR)<=1&&/Villes récentes/.test(g.st),w+' px : bouton « Effacer » à droite de « Villes récentes. » (≥40 px)',g);
  ok(g.xs.length===3&&g.xs.every(x=>x[0]>=40&&x[1]>=40&&/Retirer .* des villes récentes/.test(x[2]))&&g.sw<=g.vw,'3 boutons ✕ ≥40 px avec aria-label, pas de débordement',g);
  const ax=await p.evaluate(async()=>{ const r=await axe.run('#cityPop',{runOnly:['wcag2a','wcag2aa']}); return r.violations.map(v=>v.id+':'+JSON.stringify(v.nodes.map(n=>[n.html.slice(0,90),n.any.map(a=>a.message)]))); }); ok(ax.length===0,'axe : sans violation',ax);
  await p.click('#cityList li:nth-child(2) .city-x'); await p.waitForTimeout(150);
  let s=await p.evaluate(()=>({open:!document.getElementById('cityPop').hidden,names:[...document.querySelectorAll('#cityList li b')].map(x=>x.textContent),ls:JSON.parse(localStorage.getItem('gps_pmr_cities_v1')).map(c=>c.name),badge:document.querySelector('#zoneCityBadge .city-lbl').textContent}));
  ok(s.open&&s.names.join()==='Brest,Nantes'&&s.ls.join()==='Brest,Nantes'&&!/Lyon/.test(s.badge),'✕ retire uniquement Lyon, menu reste ouvert, ville non sélectionnée',s);
  await p.focus('#citySearch'); await p.keyboard.press('ArrowDown'); await p.keyboard.press('Delete');
  s=await p.evaluate(()=>JSON.parse(localStorage.getItem('gps_pmr_cities_v1')).map(c=>c.name)); ok(s.join()==='Nantes','touche Suppr retire la ville active',s);
  await p.click('#cityRecentClear'); await p.waitForTimeout(150);
  s=await p.evaluate(()=>({open:!document.getElementById('cityPop').hidden,ls:localStorage.getItem('gps_pmr_cities_v1'),btn:document.getElementById('cityRecentClear').hidden,xs:document.querySelectorAll('#cityList .city-x').length,st:document.getElementById('cityStatus').textContent,dlg:!!document.querySelector('dialog[open]')}));
  ok(s.open&&s.ls===null&&s.btn&&s.xs===0&&/Grandes villes|effacées/.test(s.st)&&!s.dlg,'« Effacer » : liste vidée immédiatement, sans confirmation, bouton masqué',s);
  await ctx.close(); }
 console.log(bad?'❌ '+bad:'✅ f63 OK'); await b.close(); process.exit(bad?1:0); })();
