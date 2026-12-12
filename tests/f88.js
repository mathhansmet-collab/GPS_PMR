// UX : accueil en un geste, bouton flottant unique, onglets Naviguer / Mon Espace
const { chromium } = require('playwright'); const http=require('http'), fs=require('fs'), path=require('path');
const S=path.resolve('..'), ROOT='/tmp/deploy88', PORT=8838;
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
  const p=await ctx.newPage(); const errs=[]; p.on('pageerror',e=>errs.push(e.message)); p.on('console',m=>{ if(/Content Security Policy|Refused to/i.test(m.text())) errs.push(m.text().slice(0,200)); });
  await p.goto('http://localhost:'+PORT+'/'); await p.waitForFunction(()=>window.map&&map.getStyle(),null,{timeout:20000}); await p.waitForTimeout(1200);
  // --- Onglets
  const tabs=await p.evaluate(()=>[...document.querySelectorAll('.tabs button')].map(b=>b.textContent.trim()));
  ok(tabs.length===2&&/Naviguer/.test(tabs[0])&&/Mon Espace/.test(tabs[1]),'deux onglets : Naviguer / Mon Espace',tabs);
  const where=await p.evaluate(()=>({navHas:['battCard','packCard','pmrProfileAcc','pmrDataCard'].filter(i=>document.querySelector('#tabMap #'+i)),spaceHas:['spaceProfile','battCard','packCard','pmrProfileAcc','pmrDataCard','spacePrac','spaceAdv','supabaseStatusText'].filter(i=>document.querySelector('#tabDirectory #'+i)),plan:!!document.querySelector('#tabMap #plannerCard'),dest:!!document.querySelector('#tabMap #destInput'),old:!!document.querySelector('.emerg-grid')}));
  ok(where.navHas.length===0&&where.plan&&where.dest,'Naviguer : recherche et itinéraire, plus de réglages',where);
  ok(where.spaceHas.length===8,'Mon Espace : profil, batterie, hors-ligne, pratiques, réglages avancés',where);
  ok(!where.old,'plus de grille de boutons Signaler / Trottoir / Aide dans l\'onglet carte');
  // --- Accueil en un geste
  await p.evaluate(()=>{ localStorage.clear(); }); await p.reload(); await p.waitForFunction(()=>window.map&&map.getStyle(),null,{timeout:20000});
  ok(await p.evaluate(()=>profNeeded()),'1re visite : accueil nécessaire');
  await p.evaluate(()=>openProfWizard()); await p.waitForFunction(()=>document.getElementById('profDlg').open);
  const opts=await p.evaluate(()=>[...document.querySelectorAll('#profBody .prof-opt')].map(b=>b.dataset.t));
  ok(opts.join()==='manual,companion,electric','3 profils : manuel, électrique, accompagnateur',opts);
  ok(await p.evaluate(()=>!document.getElementById('profDone').hidden&&/détail/.test(document.getElementById('profNext').textContent)),'« Commencer » en un geste + « Régler en détail »');
  await p.click('.prof-opt[data-t="companion"]'); await p.click('#profDone'); await p.waitForTimeout(500);
  const st=await p.evaluate(()=>({onb:localStorage.getItem('gps_pmr_onb_v1'),role:localStorage.getItem('gps_pmr_role'),prof:localStorage.getItem('gps_pmr_profile_v1'),open:document.getElementById('profDlg').open,exp:document.getElementById('expertAcc').open}));
  ok(st.onb==='1'&&st.role==='companion'&&st.prof!=='electric'&&!st.open,'choix enregistré dans localStorage (accompagnateur)',st);
  ok(st.exp===false,'réglages experts masqués par défaut');
  await p.evaluate(()=>switchTab('directory')); ok(/Accompagnateur/.test(await p.textContent('#spaceRole')),'Mon Espace rappelle le profil choisi');
  ok(!await p.evaluate(()=>profNeeded()),'accueil non reproposé');
  await p.waitForTimeout(700); await p.evaluate(()=>{ try{ closeTuto(); }catch{} });
  // --- Bouton flottant unique
  await p.evaluate(()=>switchTab('map'));
  await p.evaluate(()=>{ window.__c=[]; reportBlockedSidewalk=()=>__c.push('blocked'); reportObstacleAtCenter=()=>__c.push('obstacle'); openRepair=()=>__c.push('repair'); });
  await p.click('#fabReport'); await p.waitForFunction(()=>document.getElementById('fabDlg').open);
  ok(await p.evaluate(()=>document.activeElement.classList.contains('fab-act')),'focus sur la première action à l\'ouverture');
  const lab=await p.evaluate(()=>[...document.querySelectorAll('#fabDlg .fab-act')].map(b=>b.textContent.replace(/\s+/g,' ').trim()));
  ok(lab.length===4&&/Obstacle/.test(lab[0])&&/Trottoir/.test(lab[1])&&/Panne/.test(lab[2])&&/SOS/.test(lab[3]),'une seule fenêtre : obstacle, trottoir barré, panne, SOS',lab);
  await p.keyboard.press('Escape'); ok(await p.evaluate(()=>!document.getElementById('fabDlg').open),'Échap ferme la fenêtre');
  for(const k of ['obstacle','blocked','repair']){ await p.click('#fabReport'); await p.click('#fabDlg .fab-act:nth-child('+({obstacle:1,blocked:2,repair:3}[k])+')'); await p.waitForTimeout(150); }
  ok((await p.evaluate(()=>__c)).join()==='obstacle,blocked,repair','chaque tuile déclenche la bonne action');
  await p.click('#fabReport'); await p.click('#fabDlg .fab-act.sos'); await p.waitForTimeout(250);
  ok(await p.evaluate(()=>document.getElementById('sosDlg').open&&!document.getElementById('fabDlg').open),'SOS ouvre l\'écran d\'aide complet');
  ok(errs.length===0,'aucune erreur de page',errs);
  await b.close(); srv.close(); console.log(fails?fails+' échec(s)':'OK'); process.exit(fails?1:0);
})();
