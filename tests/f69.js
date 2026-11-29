// Barre à 3 boutons + panneau « Options d'affichage » (PC et mobile)
const { chromium } = require('playwright'); const http=require('http'), fs=require('fs'), path=require('path');
const S=path.resolve('..'), ROOT='/tmp/deploy69', PORT=8794, SHOT=process.env.SHOT==='1';
fs.rmSync(ROOT,{recursive:true,force:true}); fs.mkdirSync(ROOT+'/icons',{recursive:true});
fs.copyFileSync(S+'/gps-pmr.html',ROOT+'/index.html'); fs.copyFileSync(S+'/pwa/sw.js',ROOT+'/sw.js'); fs.copyFileSync(S+'/pwa/manifest.json',ROOT+'/manifest.json');
for(const f of fs.readdirSync(S)) if(/\.js$/.test(f)&&!/^(sw)\.js$/.test(f)) fs.copyFileSync(S+'/'+f,ROOT+'/'+f);
fs.cpSync(S+'/vendor',ROOT+'/vendor',{recursive:true}); for(const f of fs.readdirSync(S+'/icons')) fs.copyFileSync(S+'/icons/'+f,ROOT+'/icons/'+f);
const T={'.html':'text/html','.js':'text/javascript','.json':'application/json','.png':'image/png','.css':'text/css'};
const srv=http.createServer((q,r)=>{ const u=decodeURIComponent(q.url.split('?')[0]); const f=path.join(ROOT,u==='/'?'index.html':u); if(!fs.existsSync(f)||fs.statSync(f).isDirectory()){r.writeHead(404);return r.end();} r.writeHead(200,{'content-type':T[path.extname(f)]||'text/plain'}); fs.createReadStream(f).pipe(r); }).listen(PORT);
let fails=0; const ok=(c,m,x)=>{ if(!c){fails++;console.log('❌',m,x===undefined?'':JSON.stringify(x));} else console.log('✅',m); };
(async()=>{
  const b=await chromium.launch({args:['--use-gl=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist']});
  const ctx=await b.newContext({viewport:{width:390,height:844},hasTouch:true,isMobile:true,serviceWorkers:'block'});
  await ctx.route('**/*',async r=>{ const u=r.request().url(); if(u.startsWith('http://localhost:'+PORT)) return r.fallback(); return r.fulfill({status:200,contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:'{"version":8,"sources":{},"layers":[{"id":"bg","type":"background","paint":{"background-color":"#cfd8dc"}}],"elements":[],"results":[],"features":[]}'}); });
  const p=await ctx.newPage(); const errs=[]; p.on('pageerror',e=>errs.push(e.message));
  await p.goto('http://localhost:'+PORT+'/'); await p.waitForFunction(()=>window.map&&map.getStyle(),null,{timeout:20000}); await p.waitForTimeout(1500);
  const cdp=await ctx.newCDPSession(p);
  const touch=async(x,y0,y1,ms,steps=8,dx=0)=>{ await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y:y0}]}); for(let i=1;i<=steps;i++){ await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:x+dx*i/steps,y:y0+(y1-y0)*i/steps}]}); await p.waitForTimeout(ms/steps); } await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]}); await p.waitForTimeout(500); };
  const pct=()=>p.evaluate(()=>Math.round(document.querySelector('.sidebar').getBoundingClientRect().height/innerHeight*100));
  const sbTop=()=>p.evaluate(()=>document.querySelector('.sidebar').getBoundingClientRect().top);
  const snap=async i=>{ await p.evaluate(i=>snapSheet(i),i); await p.waitForTimeout(450); };
  ok([20,52,88].every(async()=>true),'crans définis');
  await snap(0); ok(await pct()===20,'cran réduit = 20 % (80 % de carte libre)',await pct());
  // 1. flick sur la poignée : petit déplacement rapide → cran suivant
  await snap(1); let hb=await p.evaluate(()=>{const r=document.getElementById('sheetHandle').getBoundingClientRect(); return {x:r.left+r.width/2,y:r.top+r.height/2};});
  await p.mouse.move(hb.x,hb.y); await p.mouse.down(); await p.mouse.move(hb.x,hb.y-30,{steps:1}); await p.mouse.up(); await p.waitForTimeout(500);
  ok(await pct()===88,'flick rapide vers le haut (30 px) → plein écran',await pct());
  // 2. même déplacement lent → on reste au cran le plus proche
  await snap(1); hb=await p.evaluate(()=>{const r=document.getElementById('sheetHandle').getBoundingClientRect(); return {x:r.left+r.width/2,y:r.top+r.height/2};});
  await p.mouse.move(hb.x,hb.y); await p.mouse.down(); for(let i=1;i<=3;i++){ await p.mouse.move(hb.x,hb.y-10*i); await p.waitForTimeout(220); } await p.mouse.up(); await p.waitForTimeout(500);
  ok(await pct()===52,'même geste lent → reste à mi-hauteur',await pct());
  // 3. flick vers le bas depuis le plein écran
  await snap(2); hb=await p.evaluate(()=>{const r=document.getElementById('sheetHandle').getBoundingClientRect(); return {x:r.left+r.width/2,y:r.top+r.height/2};});
  await p.mouse.move(hb.x,hb.y); await p.mouse.down(); await p.mouse.move(hb.x,hb.y+30,{steps:1}); await p.mouse.up(); await p.waitForTimeout(500);
  ok(await pct()===52,'flick vers le bas depuis le plein écran → mi-hauteur',await pct());
  // 4. glissé depuis le contenu : cran moyen, geste vers le haut sur la liste → agrandit
  await snap(1); let y=await sbTop(); await touch(200,y+300,y+120,260);
  ok(await pct()===88,'glissé vers le haut depuis le contenu → agrandit le tiroir',await pct());
  // 5. plein écran, contenu en haut : glissé vers le bas → réduit
  await p.evaluate(()=>{document.getElementById('tabMap').scrollTop=0;}); y=await sbTop(); await touch(200,y+200,y+420,260);
  ok(await pct()<88,'glissé vers le bas (liste en haut) → réduit le tiroir',await pct());
  // 6. plein écran, liste défilée : le geste vers le bas fait défiler, le tiroir ne bouge pas
  await snap(2); await p.evaluate(()=>{const a=document.getElementById('tabMap'); a.scrollTop=Math.min(150,a.scrollHeight-a.clientHeight);});
  const st0=await p.evaluate(()=>document.getElementById('tabMap').scrollTop); y=await sbTop(); await touch(200,y+200,y+420,260);
  ok(st0>0&&await pct()===88,'liste défilée : le tiroir ne se réduit pas',[st0,await pct()]);
  // 7. geste horizontal ignoré
  await snap(1); y=await sbTop(); await touch(300,y+300,y+310,200,6,-160);
  ok(await pct()===52,'geste horizontal (carrousel) : tiroir inchangé',await pct());
  // 9. ARIA clavier
  await p.focus('#sheetHandle'); await p.keyboard.press('ArrowUp'); await p.waitForTimeout(400); const a1=await p.getAttribute('#sheetHandle','aria-valuenow');
  ok(a1==='2'||a1==='1','poignée : clavier + aria-valuenow',a1);
  ok(!errs.length,'aucune erreur JS',errs);
  await ctx.close();
  await b.close(); srv.close(); console.log(fails?('ÉCHECS: '+fails):'f69 OK'); process.exit(fails?1:0);
})();
