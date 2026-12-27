// Vue « trajet seul » : trajet entier, places PMR + toilettes PMR du trajet, drapeau d'arrivée, menus sans pharmacies/médecins
const { chromium } = require('playwright'); const http=require('http'), fs=require('fs'), path=require('path');
const S=path.resolve('..'), ROOT='/tmp/deploy97', PORT=8897;
fs.rmSync(ROOT,{recursive:true,force:true}); fs.mkdirSync(ROOT+'/icons',{recursive:true});
fs.copyFileSync(S+'/gps-pmr.html',ROOT+'/index.html'); fs.copyFileSync(S+'/pwa/sw.js',ROOT+'/sw.js'); fs.copyFileSync(S+'/pwa/manifest.json',ROOT+'/manifest.json');
for(const f of fs.readdirSync(S)) if(/\.js$/.test(f)&&!/^(sw)\.js$/.test(f)) fs.copyFileSync(S+'/'+f,ROOT+'/'+f);
fs.cpSync(S+'/vendor',ROOT+'/vendor',{recursive:true}); for(const f of fs.readdirSync(S+'/icons')) fs.copyFileSync(S+'/icons/'+f,ROOT+'/icons/'+f);
const T={'.html':'text/html','.js':'text/javascript','.json':'application/json','.png':'image/png','.css':'text/css'};
const srv=http.createServer((q,r)=>{ const u=decodeURIComponent(q.url.split('?')[0]); const f=path.join(ROOT,u==='/'?'index.html':u); if(!fs.existsSync(f)||fs.statSync(f).isDirectory()){r.statusCode=404;return r.end();} r.setHeader('content-type',T[path.extname(f)]||'application/octet-stream'); r.end(fs.readFileSync(f)); }).listen(PORT);
let fails=0; const ok=(c,m,x)=>{ if(!c){fails++;console.log('❌',m,x===undefined?'':JSON.stringify(x).slice(0,500));} else console.log('✅',m); };
(async()=>{
  const b=await chromium.launch({args:['--use-gl=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist']});
  const ctx=await b.newContext({viewport:{width:1280,height:800},serviceWorkers:'block',acceptDownloads:true});
  await ctx.addInitScript(()=>{ window.__csp=[]; document.addEventListener('securitypolicyviolation',e=>window.__csp.push(e.violatedDirective+' '+e.blockedURI)); });
  const ovq=[]; const seen=[]; let proxyMode='ok';
  await ctx.route('**/*',async r=>{ const rq=r.request(), u=rq.url(); if(u.startsWith('http://localhost:'+PORT)) return r.fallback();
    seen.push({u,h:rq.headers()}); if(/valhalla/.test(u)) return r.fulfill({status:200,contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:JSON.stringify({trip:{legs:[],summary:{length:1,time:60}}})});
    if(/^https:\/\/corsproxy\.io\//.test(u)) return proxyMode==='ok'?r.fulfill({status:200,contentType:'application/octet-stream',headers:{'access-control-allow-origin':'*'},body:'PROXY'}):r.fulfill({status:429,body:'no'});
    if(/overpass|dresel|vk\.com/.test(u)){ let q=''; try{ q=decodeURIComponent((rq.postData()||'').replace(/^data=/,'')); }catch{} const els=[]; if(/bench/.test(q)) els.push({type:'node',id:1,lat:47.4702,lon:-0.5498,tags:{amenity:'bench'}},{type:'node',id:2,lat:47.4709,lon:-0.5492,tags:{highway:'bus_stop',bench:'yes'}}); if(/shelter/.test(q)) els.push({type:'node',id:3,lat:47.4706,lon:-0.5495,tags:{amenity:'shelter',name:'Abri bus'}}); ovq.push(q); return r.fulfill({status:200,contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:JSON.stringify({elements:els})}); }
    if(/feed\.example\.org/.test(u)) return r.abort('failed');
    return r.fulfill({status:200,contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:'{"version":8,"sources":{},"layers":[{"id":"bg","type":"background","paint":{"background-color":"#e8edf0"}}],"elements":[],"results":[],"features":[]}'}); });
  const p=await ctx.newPage(); const errs=[]; p.on('console',m=>{ if(/error/i.test(m.type())) console.log('CE',m.text().slice(0,200)); }); p.on('pageerror',e=>errs.push(e.message));

  await p.addInitScript(()=>{ try{localStorage.setItem('sb_off','1'); localStorage.setItem('gps_pmr_onb_v1','1');}catch{} });
  await p.goto('http://localhost:'+PORT+'/'); await p.waitForFunction(()=>window.map&&map.getStyle(),null,{timeout:20000}); await p.waitForTimeout(2500);
  await p.evaluate(()=>closeTuto&&closeTuto());

  const co=[]; for(let k=0;k<=40;k++) co.push([-0.5600+k*0.0004,47.4700+k*0.00004]);
  await p.evaluate(co=>{
    const geojson={type:'Feature',geometry:{type:'LineString',coordinates:co}};
    currentRoute={geojson,coords:co,steps:[{instruction:'Tout droit',distance:1200,time:900,type:1,street:'Rue Test',streets:['Rue Test'],beginStreet:'Rue Test',beginIdx:0,endIdx:co.length-1,exit:0,verbalPost:''}],destLat:co[40][1],destLon:co[40][0],destName:'Gare',options:{},timeSec:900,alerts:[],mode:activeTransportTab};
    renderMapSourcesAndLayersNow();
    placePin('dest',co[40][1],co[40][0],'Gare');
  },co);
  await p.evaluate(()=>{ const src=map.getSource('route'); const o=src.setData.bind(src); window.__rd=currentRoute.geojson; src.setData=d=>{window.__rd=d; return o(d);}; });
  await p.waitForTimeout(300);
  const len=()=>p.evaluate(()=>{ const d=window.__rd; const c=d&&d.geometry&&d.geometry.coordinates; return c?{n:c.length,first:c[0]}:null; });
  const L0=await len(); ok(L0&&L0.n===41,'tracé complet au départ',L0);
  // positions réelles successives le long du trajet (GPS), point 20 puis point 30
  await p.evaluate(()=>{ startGuidance(false); }); await p.waitForTimeout(500);
  const at=async k=>{ await p.evaluate(([lat,lon])=>onPositionUpdate(lat,lon,90,1.2,8,false),[co[k][1],co[k][0]]); await p.waitForTimeout(700); };
  for(let k=1;k<=20;k++) await p.evaluate(([lat,lon])=>onPositionUpdate(lat,lon,90,1.2,8,false),[co[k][1],co[k][0]]); await p.waitForTimeout(800);
  const L1=await len(); ok(L1&&L1.n<=24&&Math.abs(L1.first[0]-co[20][0])<0.0008,'tronçon déjà parcouru effacé (tracé démarre à ma position)',L1);
  for(let k=21;k<=30;k++) await p.evaluate(([lat,lon])=>onPositionUpdate(lat,lon,90,1.2,8,false),[co[k][1],co[k][0]]); await p.waitForTimeout(800);
  const L2=await len(); ok(L2&&L2.n<L1.n&&Math.abs(L2.first[0]-co[30][0])<0.0008,'le tracé continue de se raccourcir',L2);
  // marche arrière / retour au point 15 : ne ré-affiche pas le parcouru
  await at(15); const L3=await len(); ok(L3&&L3.n<=L2.n+1&&L3.first[0]>=co[29][0],'pas de retour du tronçon parcouru',L3);
  await p.evaluate(()=>stopGuidance()); await p.waitForTimeout(500);
  const L4=await len(); ok(L4&&L4.n===41,'fin du guidage : trajet complet de nouveau affiché',L4);
  ok(errs.length===0,'aucune erreur de page',errs);
  await b.close(); srv.close(); console.log(fails?fails+' échec(s)':'OK'); process.exit(fails?1:0);
})();
