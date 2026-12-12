// Étape 3 : risque de glissade (météo + surface + pente), préréglage Accompagnateur, photo d'entrée compressée
const { chromium } = require('playwright'); const http=require('http'), fs=require('fs'), path=require('path');
const S=path.resolve('..'), ROOT='/tmp/deploy95', PORT=8845;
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
  const MODE=process.env.V==='1';
  for(const theme of ['day','night']) for(const [label,vp,mob] of [['PC',{width:1280,height:800},false],['mobile',{width:390,height:844},true]]){
    const c2=await b.newContext({viewport:vp,hasTouch:mob,isMobile:mob,serviceWorkers:'block'});
    await c2.addInitScript(t=>{ try{ localStorage.setItem('gps_pmr_theme',t); localStorage.setItem('sb_off','1'); localStorage.setItem('gps_pmr_onb_v1','1'); localStorage.setItem('gps_pmr_comfort_poi',JSON.stringify({bench:true,shelter:true})); }catch{} },theme);
    await c2.route('**/*',async r=>{ const u=r.request().url(); if(u.startsWith('http://localhost:'+PORT)) return r.fallback(); return r.fulfill({status:200,contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:'{"version":8,"sources":{},"layers":[{"id":"bg","type":"background","paint":{"background-color":"#e8edf0"}}],"elements":[],"results":[],"features":[]}'}); });
    const p=await c2.newPage(); const errs=[]; p.on('pageerror',e=>errs.push(e.message));
    await p.goto('http://localhost:'+PORT+'/'); await p.waitForFunction(()=>window.map&&map.getStyle(),null,{timeout:20000}); await p.waitForTimeout(1800);
    await p.addScriptTag({path:require.resolve('axe-core/axe.min.js')}); await p.evaluate(()=>{ try{closeTuto();}catch{} });
    const audit=async(name,sel)=>{ const v=await p.evaluate(async sel=>{ const r=await axe.run(sel||document,{runOnly:['color-contrast-enhanced']}); return r.violations.flatMap(v=>v.nodes.map(n=>{ const d=n.any[0]&&n.any[0].data||{}; return (n.target.join(' ')).slice(0,90)+' | '+(d.contrastRatio||'?')+' fg '+d.fgColor+' bg '+d.bgColor; })); },sel||null);
      if(v.length&&MODE) console.log('   ['+theme+'/'+label+'] '+name+'\n    '+[...new Set(v)].join('\n    ')); ok(v.length===0,'['+theme+'/'+label+'] AAA 7:1 — '+name,v.slice(0,3)); };
    // itinéraire simulé : cartes, alternatives, comparateur, alertes, bandeaux
    await p.evaluate(()=>{
      const co=[[-0.55,47.47],[-0.5496,47.4704],[-0.5492,47.4708],[-0.5488,47.4712]];
      const al=[{id:'a1',kind:'steps',severity:3,along:30,lat:47.4702,lon:-0.5498,short:'🪜 Escalier sur le tracé',voice:'x'},{id:'a2',kind:'curb',severity:2,along:60,lat:47.4706,lon:-0.5494,short:'⬆️ Bordure de 6 cm',voice:'x'},{id:'a3',kind:'slope',severity:1,along:90,lat:47.4709,lon:-0.549,short:'Pente 5 %',voice:'x'}];
      const rt={coords:co,steps:[{instruction:'Tournez à droite',distance:40,type:1},{instruction:'Vous êtes arrivé',distance:20,type:4}],destLat:47.4712,destLon:-0.5488,destName:'Mairie',timeSec:300,alerts:al,analysis:{slopes:'ok',hazards:'ok',unknownKerbs:2},variantKey:'balanced'};
      currentRoute=rt; selectedDest={name:'Mairie',lat:47.4712,lon:-0.5488};
      const V=(k,l,i,len,t,sc,mg)=>({key:k,label:l,ico:i,lengthM:len,timeSec:t,score:sc,maxGrade:mg,alerts:al,analysis:{slopes:'ok',hazards:'ok'},coords:co,steps:[]});
      variants.list=[V('balanced','Équilibré','⚖️',1000,720,62,7),V('flat','Plus plat','🏞️',1100,780,81,3.5),V('safe','Plus sûr','🛡️',1200,900,45,3)]; variants.sel='balanced'; variants.done=true;
      try{ renderAlerts(rt); }catch(e){} try{ renderAlts(); }catch(e){}
      lastWeather={t:1,rain:true,snow:false,wind:5,dir:null,ts:Date.now()}; lastSlope={coords:co,ds:[0,55,110,165],zs:[0,5,10,15]}; try{ updateSlipBanner(); }catch{}
      const bar=document.getElementById('routeHazardsBar'); if(bar) bar.innerHTML+= '<span class="badge b-yes">✅ ok</span><span class="badge b-no">⛔ non</span><span class="badge b-unk">❔ inconnu</span><span class="badge b-lim">⚠️ limité</span><span class="badge b-gov">🏛️ gov</span>';
      document.getElementById('routeComfortBar').innerHTML='<span class="badge b-yes">🪑 2 bancs · ☂️ 1 abri à moins de 40 m du tracé</span>';
      document.getElementById('routeToiletsBar').innerHTML='<span class="badge b-unk">🚻 Aucune toilette PMR recensée le long de ce tracé</span>';
      const z=document.getElementById('zeroVerdict'); 
    });
    await p.waitForTimeout(600);
    await audit('écran principal avec itinéraire (cartes, alternatives, comparateur, alertes, bandeaux)');
    await p.evaluate(()=>{ document.querySelectorAll('details').forEach(d=>d.open=true); }); await p.waitForTimeout(300);
    await p.evaluate(()=>switchTab('directory')); await p.waitForTimeout(400); await audit('Mon Espace, tous les accordéons ouverts');
    await p.evaluate(()=>switchTab('map'));
    for(const id of ['fabDlg','aboutDlg','profDlg','entDlg','bumpDlg','slotDlg','sosDlg','repDlg','tutoDlg']){
      const ex=await p.evaluate(id=>!!document.getElementById(id),id); if(!ex) continue;
      await p.evaluate(id=>{ document.querySelectorAll('dialog[open]').forEach(d=>d.close()); const d=document.getElementById(id); if(id==='profDlg'){ try{ openProfWizard(); }catch{} } else if(id==='aboutDlg'){ try{ openAbout(); }catch{} } else if(id==='entDlg'){ try{ entOpen(); }catch{ d.showModal(); } } else if(id==='fabDlg'){ openReportFab(); } else { try{ d.showModal(); }catch{} } },id); await p.waitForTimeout(250);
      await audit('dialogue #'+id,'#'+id);
    }
    await c2.close();
  }
  await b.close(); srv.close(); console.log(fails?('ÉCHECS: '+fails):'f95 OK'); process.exit(fails?1:0);
})();
