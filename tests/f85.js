// Carnet d'entretien, météo/glissance, aperçu Mapillary, ascenseurs en panne
const { chromium } = require('playwright'); const http=require('http'), fs=require('fs'), path=require('path');
const S=path.resolve('..'), ROOT='/tmp/deploy85', PORT=8835;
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
  await ctx.route('**/*',async r=>{ const u=r.request().url(); if(u.startsWith('http://localhost:'+PORT)) return r.fallback(); return r.fulfill({status:200,contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:'{"version":8,"sources":{},"layers":[{"id":"bg","type":"background","paint":{"background-color":"#e8edf0"}}],"elements":[],"results":[],"features":[]}'}); });
  await ctx.route('https://graph.mapillary.com/**',r=>r.fulfill({status:200,contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:JSON.stringify({data:[
    {id:'far',thumb_256_url:'https://img.test/far.jpg',captured_at:1700000000000,geometry:{coordinates:[0.0003,0.0003]}},
    {id:'near',thumb_256_url:'https://img.test/near.jpg',captured_at:1700000000000,geometry:{coordinates:[0.00005,0.00005]}}]})}));
  const p=await ctx.newPage(); const errs=[]; p.on('pageerror',e=>errs.push(e.message)); p.on('console',m=>{ if(/Content Security Policy|Refused to/i.test(m.text())) errs.push(m.text().slice(0,200)); });
  await p.goto('http://localhost:'+PORT+'/'); await p.waitForFunction(()=>window.map&&map.getStyle(),null,{timeout:20000}); await p.waitForTimeout(1500);
  // 4) carnet d'entretien
  let r=await p.evaluate(()=>{ const out={}; out.dot0=document.querySelector('#settingsBtn .maint-dot').hidden;
    updateMaintenanceTracker(51000,20000); out.dot1=document.querySelector('#settingsBtn .maint-dot').hidden; out.st=maintStatus(MAINT_ITEMS[0]).due; out.stB=maintStatus(MAINT_ITEMS[1]).due;
    out.saved=JSON.parse(localStorage.getItem('gps_pmr_maint_v1')).totalM; maintRender(); out.html=document.getElementById('maintBody').textContent;
    maintDone('tires'); out.dot2=document.querySelector('#settingsBtn .maint-dot').hidden; out.st2=maintStatus(MAINT_ITEMS[0]).due; return out; });
  ok(r.dot0===true,'pas de pastille au départ'); ok(r.st===true&&r.stB===false,'pneus dus après 51 km, roulements non',r); ok(r.dot1===false,'pastille visible quand dû'); ok(r.saved===51000,'distance cumulée enregistrée');
  ok(/Carnet d'entretien/.test(r.html)&&/Marquer comme fait/.test(r.html)&&/20000 tours/.test(r.html),'section et jauges rendues',r.html.slice(0,200));
  ok(r.dot2===true&&r.st2===false,'« Marquer comme fait » remet à zéro et retire la pastille');
  // 2) météo
  r=await p.evaluate(()=>{ const w=(o)=>Object.assign({t:10,rain:false,snow:false,wind:0,dir:0,ts:Date.now()},o); const o={};
    o.none=evaluateWeatherRisk(w({}),8); o.ice=evaluateWeatherRisk(w({t:1}),null); o.slope=evaluateWeatherRisk(w({rain:true}),5); o.flat=evaluateWeatherRisk(w({rain:true}),2); o.snow=evaluateWeatherRisk(w({t:0,snow:true}),6);
    currentRoute={coords:[[0,0],[0,0.1]],destLat:0.1,destLon:0};
    lastWeather=w({t:10,wind:0}); o.f0=weatherConsumptionFactor();
    lastWeather=w({t:-5}); o.cold=weatherConsumptionFactor();
    lastWeather=w({wind:40,dir:0}); o.head=weatherConsumptionFactor();
    lastWeather=w({wind:40,dir:180}); o.tail=weatherConsumptionFactor();
    lastWeather=w({t:0,rain:true}); lastSlope=null; updateSlipBanner(); o.banner=document.getElementById('slipBar').textContent; return o; });
  ok(r.none===null&&r.flat===null,'rien à signaler par temps sec ou pluie sans pente'); ok(r.ice&&/verglas/.test(r.ice.text),'gel → verglas',r.ice);
  ok(r.slope&&r.slope.text==='Vigilance : chaussée glissante sur pente > 4 % (risque de patinage)','pluie + pente > 4 % : texte demandé',r.slope); ok(r.snow&&r.snow.level==='bad','neige + pente → niveau rouge');
  ok(r.f0.mult===1&&r.f0.notes.length===0,'facteur neutre à 10 °C'); ok(r.cold.mult>1.17&&r.cold.mult<1.34&&/❄️/.test(r.cold.notes[0]),'froid : autonomie −25 % à −5 °C',r.cold);
  ok(r.head.mult>1.1&&/💨/.test(r.head.notes[0]),'vent de face > 25 km/h pénalisé',r.head); ok(r.tail.mult===1,'vent arrière sans pénalité',r.tail); ok(/verglas/.test(r.banner),'bandeau affiché',r.banner);
  // 1) aperçu
  r=await p.evaluate(async()=>{ const o={}; const c=document.createElement('div'); document.body.appendChild(c);
    localStorage.removeItem('mapillary_token'); await attachPhotoPreview(c,0,0); o.sv=c.innerHTML;
    localStorage.setItem('mapillary_token','TESTTOKEN'); const c2=document.createElement('div'); document.body.appendChild(c2); await attachPhotoPreview(c2,0,0); await new Promise(r=>setTimeout(r,1200)); o.img=c2.innerHTML;
    mlyCache.clear(); o.none=await fetchMapillaryPreview(10,10,25); return o; });
  ok(/Voir la rue \(Google Street View\)/.test(r.sv)&&/map_action=pano/.test(r.sv)&&/target="_blank"/.test(r.sv),'sans jeton : bouton Street View',r.sv);
  ok(/near\.jpg/.test(r.img)&&!/far\.jpg/.test(r.img),'avec jeton : photo la plus proche choisie',r.img); ok(/Voir la rue/.test(r.img),'bouton Street View aussi présent');
  ok(r.none===null,'aucune image dans le rayon → null (repli Street View)');
  // 3) ascenseurs
  r=await p.evaluate(()=>{ const o={}; const c=map.getCenter(); TransitEngine.getNetwork=()=>({}); TransitEngine.nearStops=()=>[{stop:{name:'Gare Test',lat:c.lat,lon:c.lng}},{stop:{name:'Autre',lat:c.lat,lon:c.lng}}];
    TransitEngine.liftAlertsFor=n=>n==='Gare Test'?[{header:'Ascenseur hors service',desc:'Panne ascenseur quai 2'}]:[];
    o.names=checkElevatorAlerts(); o.n=document.querySelectorAll('.lift-blink').length; document.querySelector('.lift-blink').click(); return o; });
  await p.waitForTimeout(500);
  ok(r.n===1&&r.names[0]==='Gare Test','un marqueur clignotant pour l\'arrêt en panne seulement',r);
  ok(await p.evaluate(()=>/Gare Test/.test((document.querySelector('.maplibregl-popup')||{}).textContent||'')&&/évitant cet arrêt/.test(document.querySelector('.maplibregl-popup').textContent)),'popup avec détail et bouton de recalcul');
  const kw=await p.evaluate(()=>/ascenseur|[ée]l[ée]vateur|(panne|indisponible|hors service).{0,40}accessibilit[eé]/i.test('Élévateur indisponible'));
  ok(kw,'mots-clés élévateur');
  ok(errs.length===0,'aucune erreur de page',errs);
  await b.close(); srv.close(); console.log(fails?fails+' échec(s)':'OK'); process.exit(fails?1:0);
})();
