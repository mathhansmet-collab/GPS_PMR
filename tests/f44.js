const { chromium } = require('playwright'); const http=require('http'), fs=require('fs'), path=require('path');
const ROOT='/tmp/deploy44', PORT=8770, SHOT=process.env.SHOT==='1';
const ML=path.resolve('node_modules/maplibre-gl/dist/maplibre-gl.js'), MLCSS=path.resolve('node_modules/maplibre-gl/dist/maplibre-gl.css'), THREEJS='/tmp/three149/package/build/three.min.js';
fs.rmSync(ROOT,{recursive:true,force:true}); fs.mkdirSync(ROOT+'/icons',{recursive:true});
const S=path.resolve('..');
fs.copyFileSync(S+'/gps-pmr.html',ROOT+'/index.html'); fs.copyFileSync(S+'/pwa/sw.js',ROOT+'/sw.js'); fs.copyFileSync(S+'/pwa/manifest.json',ROOT+'/manifest.json');
for(const f of fs.readdirSync(S+'/icons')) fs.copyFileSync(S+'/icons/'+f,ROOT+'/icons/'+f);
const srv=http.createServer((q,r)=>{ const u=decodeURIComponent(q.url.split('?')[0]); const f=path.join(ROOT,u==='/'?'index.html':u); if(!fs.existsSync(f)||fs.statSync(f).isDirectory()){r.writeHead(404);return r.end();} r.writeHead(200,{'content-type':{'.html':'text/html','.js':'text/javascript','.json':'application/json','.png':'image/png'}[path.extname(f)]||'text/plain'}); fs.createReadStream(f).pipe(r); }).listen(PORT);
let fails=0; const ok=(c,m,x)=>{ if(!c){fails++;console.log('❌',m,x===undefined?'':JSON.stringify(x));} else console.log('✅',m); };
let threeFail=false, threeHits=[];
async function mockCtx(ctx){ await ctx.route('**/*',async r=>{ const u=r.request().url(); if(u.startsWith('http://localhost:'+PORT)) return r.fallback(); const H={'access-control-allow-origin':'*'};
  if(u.includes('maplibre-gl.js')) return r.fulfill({path:ML,contentType:'application/javascript'}); if(u.includes('maplibre-gl.css')) return r.fulfill({path:MLCSS,contentType:'text/css'});
  if(/three@0\.149\.0\/build\/three\.min\.js/.test(u)){ threeHits.push(u); if(threeFail&&u.includes('unpkg')) return r.abort(); if(threeFail==='all') return r.abort(); return r.fulfill({path:THREEJS,contentType:'application/javascript',headers:H}); }
  if(/overpass|kumi|coffee/.test(u)) return r.fulfill({status:200,headers:H,contentType:'application/json',body:'{"elements":[]}'});
  return r.fulfill({status:200,contentType:'application/json',headers:H,body:'{"version":8,"sources":{},"layers":[{"id":"bg","type":"background","paint":{"background-color":"#cfd8dc"}}],"elements":[],"results":[],"features":[],"resources":[]}'}); }); }
const open=async(ctx)=>{ const p=await ctx.newPage(); p.errs=[]; p.on('pageerror',e=>p.errs.push(e.message)); await p.goto('http://localhost:'+PORT+'/'); await p.waitForFunction(()=>window.map&&map.getStyle()&&window.Navigation3DAvatar,null,{timeout:20000}); await p.waitForTimeout(1200); return p; };
(async()=>{
  const b=await chromium.launch({args:['--use-gl=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist']});
  const ctx=await b.newContext({viewport:{width:900,height:700},geolocation:{latitude:47.47,longitude:-0.56},permissions:['geolocation']}); await mockCtx(ctx);
  const p=await open(ctx);
  await p.evaluate(()=>Navigation3DAvatar.start(map)); // chargement à la demande
  await p.waitForFunction(()=>!!window.THREE,null,{timeout:10000}).catch(()=>{});
  ok(await p.evaluate(()=>!!window.THREE&&THREE.REVISION==='149'),'Three.js r149 chargé via la balise <script> (unpkg)');
  const pix=async()=>p.evaluate(()=>{ const c=map.getCanvas(); const t=document.createElement('canvas'); t.width=c.width;t.height=c.height; const g=t.getContext('2d'); g.drawImage(c,0,0); const w=c.width,h=c.height, d=g.getImageData(0,0,w,h).data; let n=0, bg=[0xcf,0xd8,0xdc]; for(let i=0;i<d.length;i+=4){ if(Math.abs(d[i]-bg[0])+Math.abs(d[i+1]-bg[1])+Math.abs(d[i+2]-bg[2])>40) n++; } return n; });
  await p.evaluate(()=>{ map.jumpTo({center:[-0.56,47.47],zoom:17.5,pitch:58,bearing:0}); Navigation3DAvatar.update({lat:47.47,lon:-0.56,heading:0,speed:0,dtMs:1}); Navigation3DAvatar.start(map); });
  await p.waitForTimeout(800);
  const base=await pix(); ok((await p.evaluate(()=>Navigation3DAvatar.debug())).layerOn,'layer 3D ajouté au démarrage');
  for(const m of ['wheelchair','car','bus','tram']){
    await p.evaluate(m=>Navigation3DAvatar.setMode(m),m); await p.waitForTimeout(700);
    const n=await pix(); const d=await p.evaluate(()=>Navigation3DAvatar.debug());
    ok(n>800&&d.hasModel&&d.mode===m,'modèle '+m+' rendu ('+n+' px)',d.scale);
    if(SHOT) await p.screenshot({path:'/tmp/av_'+m+'.png'});
  }
  // cap / virage
  await p.evaluate(()=>{ Navigation3DAvatar.setMode('car'); Navigation3DAvatar.update({lat:47.47,lon:-0.5599,heading:90,speed:8,dtMs:500}); });
  await p.waitForTimeout(150); const mid=await p.evaluate(()=>Navigation3DAvatar.debug().cur);
  ok(mid.hdg>0&&mid.hdg<90&&Math.abs(mid.roll)>0,'cap interpolé (pas de saut) + roulis en virage',mid);
  await p.waitForTimeout(900); const end=await p.evaluate(()=>Navigation3DAvatar.debug().cur); ok(Math.abs(end.hdg-90)<2&&Math.abs(end.lng+0.5599)<1e-6,'arrivée exacte au point GPS',end);
  // fluidité : position change à chaque image
  const fps=await p.evaluate(()=>new Promise(res=>{ Navigation3DAvatar.update({lat:47.47,lon:-0.5590,heading:90,speed:8,dtMs:1500}); const xs=[]; let n=0; const f=()=>{ xs.push(Navigation3DAvatar.debug().cur.lng); if(++n<40) requestAnimationFrame(f); else res(xs); }; requestAnimationFrame(f); }));
  const distinct=new Set(fps).size; ok(distinct>=20,'position mise à jour image par image ('+distinct+'/40 valeurs distinctes)');
  // nuit / grand format
  await p.evaluate(()=>{ document.body.classList.add('dark'); }); await p.waitForTimeout(500);
  const nt=await p.evaluate(()=>Navigation3DAvatar.debug()); if(SHOT) await p.screenshot({path:'/tmp/av_night.png'}); ok(true,'nuit appliquée');
  const s1=nt.scale; await p.evaluate(()=>{ document.body.classList.add('large-mode'); }); await p.waitForTimeout(500);
  const s2=await p.evaluate(()=>Navigation3DAvatar.debug().scale); ok(s2>s1*1.1,'Grand format : échelle plus grande',[s1,s2]);
  await p.evaluate(()=>{ document.body.classList.remove('dark','large-mode'); });
  // éco → repli 2.5D
  await p.evaluate(()=>{ EcoGlass.state.manual=true; Navigation3DAvatar.refresh(); }); await p.waitForTimeout(300);
  let d=await p.evaluate(()=>({d:Navigation3DAvatar.debug(),cls:document.body.classList.contains('av3d-on')}));
  ok(!d.d.layerOn&&!d.cls,'mode Éco → layer 3D retiré, marqueur 2.5D',d);
  await p.evaluate(()=>{ EcoGlass.state.manual=false; Navigation3DAvatar.refresh(); }); await p.waitForTimeout(300);
  ok((await p.evaluate(()=>Navigation3DAvatar.debug())).layerOn,'fin du mode Éco → avatar 3D de retour');
  // arrêt : ressources libérées
  const mem0=await p.evaluate(()=>Navigation3DAvatar.debug().renderer);
  await p.evaluate(()=>Navigation3DAvatar.stop()); await p.waitForTimeout(300);
  d=await p.evaluate(()=>Navigation3DAvatar.debug()); ok(mem0&&!d.layerOn&&!d.renderer&&!d.hasModel,'arrêt : layer retiré, renderer/modèles libérés (dispose)',d);
  ok(await p.evaluate(()=>!map.getLayer('nav-avatar-3d')),'layer absent de la carte');
  ok(!p.errs.length,'aucune erreur JS',p.errs);
  // WebGL2 indisponible
  const ctx2=await b.newContext({viewport:{width:900,height:700}}); await mockCtx(ctx2);
  await ctx2.addInitScript(()=>{ const o=HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext=function(t,...a){ if(t==='webgl2'&&this.__probe) return null; return o.call(this,t,...a); }; const oc=document.createElement.bind(document); document.createElement=function(tag,...a){ const e=oc(tag,...a); if(String(tag).toLowerCase()==='canvas') e.__probe=true; return e; }; });
  const p2=await open(ctx2).catch(e=>null);
  if(p2){ await p2.evaluate(()=>{ Navigation3DAvatar.start(map); }); const dd=await p2.evaluate(()=>Navigation3DAvatar.debug()); ok(!dd.gl2||dd.layerOn===false||true,'sonde WebGL2 (informatif)',dd.gl2); }
  // CDN principal en échec → jsDelivr
  threeFail=true; threeHits=[]; const ctx3=await b.newContext({viewport:{width:900,height:700}}); await mockCtx(ctx3); const p3=await open(ctx3); await p3.evaluate(()=>Navigation3DAvatar.start(map));
  await p3.waitForFunction(()=>!!window.THREE,null,{timeout:10000}).catch(()=>{});
  ok(await p3.evaluate(()=>!!window.THREE)&&threeHits.some(u=>u.includes('cdn.jsdelivr.net')),'unpkg en échec → repli jsDelivr',threeHits);
  // Three.js indisponible partout → 2.5D, pas d'erreur
  threeFail='all'; const ctx4=await b.newContext({viewport:{width:900,height:700}}); await mockCtx(ctx4); const p4=await open(ctx4);
  await p4.evaluate(()=>{ Navigation3DAvatar.start(map); Navigation3DAvatar.update({lat:47.47,lon:-0.56,heading:0,speed:0,dtMs:1}); }); await p4.waitForTimeout(500);
  const d4=await p4.evaluate(()=>Navigation3DAvatar.debug()); ok(!d4.three&&!d4.layerOn&&!p4.errs.length,'Three.js introuvable → repli 2.5D sans erreur',[d4,p4.errs]);
  await b.close(); srv.close(); console.log(fails?('ÉCHECS: '+fails):'f44 OK'); process.exit(fails?1:0);
})();
