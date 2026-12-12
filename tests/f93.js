// Étape 3 : risque de glissade (météo + surface + pente), préréglage Accompagnateur, photo d'entrée compressée
const { chromium } = require('playwright'); const http=require('http'), fs=require('fs'), path=require('path');
const S=path.resolve('..'), ROOT='/tmp/deploy93', PORT=8843;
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
  const seen=[]; let proxyMode='ok';
  await ctx.route('**/*',async r=>{ const rq=r.request(), u=rq.url(); if(u.startsWith('http://localhost:'+PORT)) return r.fallback();
    seen.push({u,h:rq.headers()}); if(/valhalla/.test(u)) return r.fulfill({status:200,contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:JSON.stringify({trip:{legs:[],summary:{length:1,time:60}}})});
    if(/^https:\/\/corsproxy\.io\//.test(u)) return proxyMode==='ok'?r.fulfill({status:200,contentType:'application/octet-stream',headers:{'access-control-allow-origin':'*'},body:'PROXY'}):r.fulfill({status:429,body:'no'});
    if(/feed\.example\.org/.test(u)) return r.abort('failed');
    return r.fulfill({status:200,contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:'{"version":8,"sources":{},"layers":[{"id":"bg","type":"background","paint":{"background-color":"#e8edf0"}}],"elements":[],"results":[],"features":[]}'}); });
  const p=await ctx.newPage(); const errs=[]; p.on('pageerror',e=>errs.push(e.message));
  await p.addInitScript(()=>{ try{localStorage.setItem('sb_off','1'); localStorage.setItem('gps_pmr_onb_v1','1');}catch{} });
  await p.goto('http://localhost:'+PORT+'/'); await p.waitForFunction(()=>window.map&&map.getStyle(),null,{timeout:20000}); await p.waitForTimeout(2500);
  await p.evaluate(()=>closeTuto&&closeTuto());
  const R=await p.evaluate(()=>{
    const co=[[-0.55,47.47],[-0.5496,47.4704],[-0.5492,47.4708],[-0.5488,47.4712]];
    const feat=(id,sf,a,b)=>({type:'Feature',properties:{id,kind:'sidewalk',surface:sf},geometry:{type:'LineString',coordinates:[a,b]}});
    const geo=makeRouteGeo(co), tot=geo.total;
    // profil de surface : enrobé sur tout le tracé vs pavés sur la moitié
    const all=[feat('a','asphalt',co[0],co[1]),feat('b','asphalt',co[1],co[2]),feat('c','asphalt',co[2],co[3])];
    const mix=[feat('a','asphalt',co[0],co[1]),feat('b','sett',co[1],co[2]),feat('c','sett',co[2],co[3])];
    const sA=surfaceBins(co,all), sM=surfaceBins(co,mix);
    const ref={key:'balanced',label:'Équilibré',lengthM:1000,timeSec:720,maxGrade:7.4,alerts:[{severity:3},{severity:2}],analysis:{},surf:sM,score:70};
    const safe={key:'safe',label:'Plus sûr',lengthM:1200,timeSec:900,maxGrade:3.2,alerts:[],analysis:{},surf:sA,score:95};
    const txt=altSummary(safe,ref), same=altSummary(Object.assign({},ref,{key:'flat',label:'Plus plat'}),ref);
    // rendu
    currentRoute={coords:co,destLat:47.4712,destLon:-0.5488,destName:'x'}; variants.list=[ref,safe]; variants.sel='balanced'; variants.done=true; renderAltCompare();
    const el=document.getElementById('altCompare'); const shown=!el.hidden, btn=!!el.querySelector('button'), role=el.getAttribute('role');
    variants.sel='safe'; renderAltCompare(); const txt2=el.textContent, btn2=!!el.querySelector('button');
    variants.list=[ref]; variants.done=true; variants.sel='balanced'; renderAltCompare(); const none=el.textContent;
    return {sA:[sA.known,sA.n,sA.smooth],sM:[sM.known,sM.smooth,sM.rough],txt,same,shown,btn,role,txt2,btn2,none}; });
  ok(R.sA[0]===R.sA[1]&&R.sA[2]===R.sA[1],'surface : 100 % lisse sur tracé entièrement renseigné',R.sA);
  ok(R.sM[2]>0&&R.sM[1]>0,'surface : lisse et irrégulier distingués',R.sM);
  ok(/^Itinéraire confort : \+200 m \(\+3 min\), mais /.test(R.txt),'phrase : delta distance/durée puis « mais »',R.txt);
  ok(/100 % d'enrobé lisse/.test(R.txt)&&/de sol irrégulier\)/.test(R.txt)&&/aucune pente supérieure à 4 %/.test(R.txt)&&/contre 7 %/.test(R.txt)&&/2 points de vigilance en moins/.test(R.txt),'phrase : enrobé, pente max, vigilance',R.txt);
  ok(/même distance et même durée/.test(R.same)&&/Aucune différence mesurable/.test(R.same),'alternative identique : pas de faux gain',R.same);
  ok(R.shown&&R.btn&&R.role==='status','bloc comparatif visible, bouton « Choisir », role=status',R);
  ok(/par rapport|Itinéraire confort/.test(R.txt2)&&!R.btn2,'confort déjà choisi : comparaison avec l\'équilibré, sans bouton',R.txt2);
  ok(/Aucune alternative plus confortable/.test(R.none),'aucune alternative : message explicite',R.none);
  ok(errs.length===0,'aucune erreur de page',errs);
  await b.close(); srv.close(); console.log(fails?fails+' échec(s)':'OK'); process.exit(fails?1:0);
})();
