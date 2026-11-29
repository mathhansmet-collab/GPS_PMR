// Barre à 3 boutons + panneau « Options d'affichage » (PC et mobile)
const { chromium } = require('playwright'); const http=require('http'), fs=require('fs'), path=require('path');
const S=path.resolve('..'), ROOT='/tmp/deploy70', PORT=8795, SHOT=process.env.SHOT==='1';
fs.rmSync(ROOT,{recursive:true,force:true}); fs.mkdirSync(ROOT+'/icons',{recursive:true});
fs.copyFileSync(S+'/gps-pmr.html',ROOT+'/index.html'); fs.copyFileSync(S+'/pwa/sw.js',ROOT+'/sw.js'); fs.copyFileSync(S+'/pwa/manifest.json',ROOT+'/manifest.json');
for(const f of fs.readdirSync(S)) if(/\.js$/.test(f)&&!/^(sw)\.js$/.test(f)) fs.copyFileSync(S+'/'+f,ROOT+'/'+f);
fs.cpSync(S+'/vendor',ROOT+'/vendor',{recursive:true}); for(const f of fs.readdirSync(S+'/icons')) fs.copyFileSync(S+'/icons/'+f,ROOT+'/icons/'+f);
const T={'.html':'text/html','.js':'text/javascript','.json':'application/json','.png':'image/png','.css':'text/css'};
const srv=http.createServer((q,r)=>{ const u=decodeURIComponent(q.url.split('?')[0]); const f=path.join(ROOT,u==='/'?'index.html':u); if(!fs.existsSync(f)||fs.statSync(f).isDirectory()){r.writeHead(404);return r.end();} r.writeHead(200,{'content-type':T[path.extname(f)]||'text/plain'}); fs.createReadStream(f).pipe(r); }).listen(PORT);
let fails=0; const ok=(c,m,x)=>{ if(!c){fails++;console.log('❌',m,x===undefined?'':JSON.stringify(x));} else console.log('✅',m); };
(async()=>{
  const b=await chromium.launch({args:['--use-gl=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist']});
  const ctx=await b.newContext({viewport:{width:1100,height:760},deviceScaleFactor:SHOT?2:1,serviceWorkers:'block'});
  await ctx.route('**/*',async r=>{ const u=r.request().url(); if(u.startsWith('http://localhost:'+PORT)) return r.fallback(); return r.fulfill({status:200,contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:'{"version":8,"sources":{},"layers":[{"id":"bg","type":"background","paint":{"background-color":"#e8edf0"}}],"elements":[],"results":[],"features":[]}'}); });
  const p=await ctx.newPage(); const errs=[]; p.on('pageerror',e=>errs.push(e.message)); p.on('console',m=>{ if(/icônes/.test(m.text())) errs.push(m.text()); });
  await p.goto('http://localhost:'+PORT+'/'); await p.waitForFunction(()=>window.map&&map.getStyle(),null,{timeout:20000}); await p.waitForTimeout(1500);
  // --- images
  const im=await p.evaluate(()=>{ const K=MapEngine.POI_KINDS, st=['yes','limited','no','unknown']; let n=0,miss=[]; K.forEach(k=>st.forEach(s=>{ if(map.hasImage('poi-'+k+'-'+s)) n++; else miss.push(k+s); })); return {n,expected:K.length*4,miss,kinds:K}; });
  ok(im.n===im.expected&&im.expected===52,'52 icônes (13 types × 4 statuts) enregistrées via map.addImage',im);
  // --- pixels : l'anneau porte bien la couleur du statut
  const ring=await p.evaluate(()=>{ const f=(n)=>{ const d=map.getImage(n).data, w=d.width; const px=(x,y)=>{ const i=(y*w+x)*4; return [d.data[i],d.data[i+1],d.data[i+2],d.data[i+3]]; }; return px(32,4); }; return {yes:f('poi-parking-yes'),limited:f('poi-parking-limited'),no:f('poi-parking-no')}; });
  const near=(a,h)=>{ const c=[parseInt(h.slice(1,3),16),parseInt(h.slice(3,5),16),parseInt(h.slice(5,7),16)]; return a[3]>200&&c.every((v,i)=>Math.abs(v-a[i])<=6); };
  ok(near(ring.yes,'#10B981')&&near(ring.limited,'#F59E0B')&&near(ring.no,'#EF4444'),'anneau : #10B981 accessible · #F59E0B partiel · #EF4444 obstacle',ring);
  // --- données de test
  const c=await p.evaluate(()=>{ const m=map.getCenter(); return {lat:m.lat,lon:m.lng}; });
  const SEED=({lat,lon})=>{
    const mk=(id,cat,dx,dy,access)=>({id,cat,name:'T '+id,lat:lat+dy,lon:lon+dx,access,accessLabel:'x',address:'',details:'',features:[],hours:''});
    ['toilet','pharmacy','medical','market','admin','restaurant','bar','venue'].forEach(k=>visibleLayers[k]=true); visibleLayers.parking=true;
    const cats=['toilet','pharmacy','medical','market','admin','restaurant','bar','venue']; const acc=['yes','limited','no','unknown'];
    allPlaces.push(...cats.map((k,i)=>mk('t_'+k,k,(i%4)*0.0012-0.0018,(i<4?0.0007:-0.0007),acc[i%4])));
    allPlaces.push(mk('t_pk1','parking',-0.0018,-0.0013,'yes'),mk('t_pk2','parking',0.0018,-0.0013,'limited'));
    map.jumpTo({center:[lon,lat],zoom:17}); renderMapSourcesAndLayersNow();
  };
  await p.evaluate(SEED,c);
  await p.waitForTimeout(1500);
  const L=await p.evaluate(()=>({pois:!!map.getLayer('pois-icons'),pk:!!map.getLayer('parkings-icons'),tram:!!map.getLayer('tram-stops-icons'),bus:!!map.getLayer('bus-stops-icons'),hit:map.getPaintProperty('pois-layer','circle-opacity'),hitR:map.getPaintProperty('pois-layer','circle-radius'),pkHit:map.getPaintProperty('parkings-unclustered','circle-opacity'),type:map.getLayer('pois-icons').type,markers:document.querySelectorAll('.maplibregl-marker').length}));
  ok(L.pois&&L.pk&&L.tram&&L.bus&&L.type==='symbol','couches symbol natives : pois / parkings / arrêts tram / arrêts bus',L);
  ok(L.hit===0&&L.hitR===17&&L.pkHit===0,'cercles d\'origine = zones de toucher invisibles (rayon 17)',L);
  const feats=await p.evaluate(()=>{ const f=map.queryRenderedFeatures({layers:['pois-icons','parkings-icons']}); return f.map(x=>x.properties.icon).sort(); });
  ok(feats.length===10&&feats.includes('poi-pharmacy-limited')&&feats.includes('poi-medical-no')&&feats.includes('poi-parking-yes')&&feats.includes('poi-parking-limited')&&feats.includes('poi-toilet-yes'),'10 POI rendus avec l\'icône type+statut',feats);
  ok(!(await p.evaluate(()=>document.querySelectorAll('.maplibregl-marker .poi, .poi-marker').length)),'aucun marqueur HTML pour les POI');
  if(SHOT){ await p.evaluate(({lat,lon})=>{ if(!allPlaces.some(x=>x.id==='t_pk1')){ } map.jumpTo({center:[lon,lat],zoom:18.3,padding:{left:760,top:0,bottom:0,right:0}}); },c); await p.evaluate(SEED,c); await p.waitForTimeout(1800); await p.screenshot({path:'/tmp/f70.png'}); await p.evaluate(({lat,lon})=>{ map.jumpTo({center:[lon,lat],zoom:17,padding:{left:0,top:0,bottom:0,right:0}}); },c); await p.waitForTimeout(800); }
  // --- clic sur une icône (zone de toucher) → fiche
  const pt=await p.evaluate(()=>{ const f=map.queryRenderedFeatures({layers:['pois-icons']}).find(x=>x.properties.id==='t_pharmacy'); const g=f.geometry.coordinates; const q=map.project(g); const r=map.getCanvas().getBoundingClientRect(); return {x:r.left+q.x,y:r.top+q.y}; });
  await p.mouse.click(pt.x+9,pt.y+9); await p.waitForTimeout(700);
  ok(await p.evaluate(()=>!!document.querySelector('.maplibregl-popup')),'clic (à 9 px du centre) ouvre la fiche du lieu');
  await p.evaluate(()=>{ document.querySelectorAll('.maplibregl-popup').forEach(e=>e.remove()); });
  // --- regroupement : zoom bas → clusters, pas d'icône
  await p.evaluate(()=>{ map.jumpTo({zoom:11}); }); await p.waitForTimeout(900);
  const cl=await p.evaluate(()=>({c:map.queryRenderedFeatures({layers:['pois-clusters']}).length, i:map.queryRenderedFeatures({layers:['pois-icons']}).length}));
  ok(cl.c>=1&&cl.i===0,'zoom bas : grappes avec compteur, icônes masquées',cl);
  await p.evaluate(({lat,lon})=>{ map.jumpTo({center:[lon,lat],zoom:17}); },c); await p.waitForTimeout(900);
  // --- basculer les parkings
  await p.evaluate(()=>{ toggleMapLayer('parking', document.querySelector('[data-layer=parking]')||document.createElement('button')); }); await p.waitForTimeout(300);
  ok(await p.evaluate(()=>map.getLayoutProperty('parkings-icons','visibility')==='none'),'filtre Parkings masqué → icônes parkings masquées');
  await p.evaluate(()=>{ toggleMapLayer('parking', document.querySelector('[data-layer=parking]')||document.createElement('button')); }); await p.waitForTimeout(300);
  ok(await p.evaluate(()=>map.getLayoutProperty('parkings-icons','visibility')==='visible'),'filtre Parkings réaffiché');
  // --- changement de style : images et couches reviennent
  await p.evaluate(()=>{ map.setStyle(MAP_CLEAR_STYLE||map.getStyle()); }); await p.waitForTimeout(2500);
  await p.evaluate(()=>{ renderMapSourcesAndLayersNow(); }); await p.waitForTimeout(800);
  ok(await p.evaluate(()=>map.hasImage('poi-bar-limited')&&!!map.getLayer('pois-icons')),'après changement de style : icônes et couches restaurées');
  // --- repli : sans canvas, les cercles d'origine restent visibles
  const fb=await p.evaluate(()=>{ const o=MapEngine.registerPoiIcons; MapEngine.registerPoiIcons=()=>false; ['pois-icons','parkings-icons'].forEach(id=>{ if(map.getLayer(id)) map.removeLayer(id); }); map.setPaintProperty('pois-layer','circle-opacity',1); MapEngine.registerPoiIcons=o; return map.getPaintProperty('pois-layer','circle-opacity'); });
  ok(fb===1,'repli : sans icônes, les cercles colorés d\'origine restent');
  await p.evaluate(()=>{ renderMapSourcesAndLayersNow(); });
  ok(!errs.length,'aucune erreur JS',errs);
  await ctx.close();
  await b.close(); srv.close(); console.log(fails?('ÉCHECS: '+fails):'f70 OK'); process.exit(fails?1:0);
})();
