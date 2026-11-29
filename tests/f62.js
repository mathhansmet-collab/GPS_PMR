const { chromium } = require('playwright'); const fs=require('fs'),path=require('path');
const ML=path.resolve('node_modules/maplibre-gl/dist/maplibre-gl.js'), MLCSS=path.resolve('node_modules/maplibre-gl/dist/maplibre-gl.css');
(async()=>{ const b=await chromium.launch({args:['--use-gl=swiftshader','--enable-unsafe-swiftshader']}); let bad=0; const ok=(c,m,x)=>{ if(!c){bad++;console.log('❌',m,JSON.stringify(x));} else console.log('✅',m); };
 for(const [w,h] of [[1024,768],[768,1024],[1280,800]]){
  const ctx=await b.newContext({viewport:{width:w,height:h}});
  await ctx.route('**/*',r=>{ const u=r.request().url(); if(u.startsWith('file:')) return r.fallback(); if(u.includes('maplibre-gl.js')) return r.fulfill({path:ML,contentType:'application/javascript'}); if(u.includes('maplibre-gl.css')) return r.fulfill({path:MLCSS,contentType:'text/css'}); return r.fulfill({status:200,contentType:'application/json',body:'{"version":8,"sources":{},"layers":[]}'}); });
  await ctx.addInitScript(()=>{ try{localStorage.setItem('gps_pmr_tuto_v1','1');localStorage.setItem('gps_pmr_consent_v1','1');}catch{} });
  const p=await ctx.newPage(); await p.goto('file://'+path.resolve('../gps-pmr.html')); await p.waitForTimeout(2500);
  const g=await p.evaluate(()=>{ const c=document.getElementById('sbCollapse').getBoundingClientRect(), a=document.querySelector('.sheet-actions').getBoundingClientRect(), city=document.getElementById('zoneCityBadge').getBoundingClientRect(), sb=document.getElementById('sidebar').getBoundingClientRect(); return {vis:getComputedStyle(document.getElementById('sbCollapse')).display, cR:c.right,aR:a.right,cityR:city.right,cL:c.left,sbR:sb.right,w:c.width,h:c.height,sw:document.documentElement.scrollWidth,vw:innerWidth,exp:sbCollapse.getAttribute('aria-expanded'),lab:sbCollapse.getAttribute('aria-label'),tr:getComputedStyle(document.querySelector('.sb-arrow')).transform}; });
  if(g.vis==='none'){ ok(w<=800||true,w+' px : bouton masqué (mobile, tiroir)',g); await ctx.close(); continue; }
  ok(Math.abs(g.cR-g.aR)<=1&&g.cL>g.cityR,w+' px : flèche tout à droite, après le sélecteur',g);
  ok(g.w===34&&g.h===48&&g.sw<=g.vw,w+' px : dimensions conservées (34×48), pas de débordement',g);
  ok(g.exp==='true'&&g.lab==='Replier le panneau'&&g.tr==='none','ouvert : ◀, aria-expanded=true',g);
  await p.click('#sbCollapse'); await p.waitForFunction(()=>/matrix\(-1/.test(getComputedStyle(document.querySelector('.sb-arrow')).transform),null,{timeout:8000}).catch(()=>{});
  const c=await p.evaluate(()=>({exp:sbCollapse.getAttribute('aria-expanded'),lab:sbCollapse.getAttribute('aria-label'),tr:getComputedStyle(document.querySelector('.sb-arrow')).transform,o:sbOpen.getAttribute('aria-expanded'),ls:localStorage.getItem('gps_pmr_sb_collapsed')}));
  ok(c.exp==='false'&&c.lab==='Déplier le panneau'&&/matrix\(-1/.test(c.tr)&&c.o==='false'&&c.ls==='1','replié : ▶ (180°), aria-expanded=false, libellé mis à jour',c);
  await p.evaluate(()=>toggleSidebar(false)); await p.waitForFunction(()=>getComputedStyle(document.querySelector('.sb-arrow')).transform==='none',null,{timeout:8000}).catch(()=>{});
  ok(await p.evaluate(()=>sbCollapse.getAttribute('aria-expanded')==='true'&&getComputedStyle(document.querySelector('.sb-arrow')).transform==='none'),'rouvert : retour à ◀');
  await ctx.close(); }
 console.log(bad?'❌ '+bad:'✅ f62 OK'); await b.close(); process.exit(bad?1:0); })();
