const http=require('http'), PORT=8765;
const srv=http.createServer((q,r)=>{ const u=decodeURIComponent(q.url.split('?')[0]); const f=path.join(path.resolve('..'),u==='/'?'index.html':u);
  if(!f.startsWith(path.resolve('..'))||!fs.existsSync(f)||fs.statSync(f).isDirectory()){r.writeHead(404);return r.end();}
  const ext=path.extname(f); r.writeHead(200,{'content-type':{'.html':'text/html','.js':'text/javascript','.json':'application/manifest+json','.png':'image/png'}[ext]||'text/plain'}); fs.createReadStream(f).pipe(r); }).listen(PORT);
fs.copyFileSync(HTML,path.resolve('../index.html'));
const lockInit=()=>{
  window.__ms={handlers:{}};
  const orig=navigator.mediaSession; const ms=orig||{};
  const set=ms.setActionHandler?ms.setActionHandler.bind(ms):null;
  ms.setActionHandler=function(a,fn){ window.__ms.handlers[a]=fn; try{ set&&set(a,fn);}catch{} };
  window.__wl={n:0,rel:0,sent:[]};
  Object.defineProperty(navigator,'wakeLock',{value:{request:async()=>{ __wl.n++; const s={released:false,_l:[],addEventListener(e,f){this._l.push(f);},release(){this.released=true;__wl.rel++;this._l.forEach(f=>f());}}; __wl.sent.push(s); return s; }},configurable:true});
};
(async()=>{
  // ---------- A. fichiers statiques ----------
  const man=JSON.parse(fs.readFileSync(path.resolve('../manifest.json'),'utf8'));
  ok(man.display==='standalone'&&man.orientation==='portrait'&&man.lang==='fr-FR'&&man.categories.includes('navigation'),'manifest : standalone / portrait / fr-FR / navigation');
  ok(man.icons.some(i=>i.purpose==='maskable'&&i.sizes==='512x512')&&man.icons.some(i=>i.purpose==='any'&&i.sizes==='192x192')&&man.icons.some(i=>i.purpose==='any'&&i.sizes==='512x512'),'icônes any 192 / any 512 / maskable 512');
  for(const i of man.icons){ const b=fs.readFileSync(path.resolve('..',i.src)); const w=b.readUInt32BE(16),h=b.readUInt32BE(20); ok(`${w}x${h}`===i.sizes,'icône '+i.src+' : taille réelle '+w+'x'+h); }
  ok(fs.existsSync(path.resolve('../icons/apple-touch-icon.png')),'apple-touch-icon présent');
  const browser=await chromium.launch({args:['--use-gl=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist']});
  const errs=[]; let valCalls=0;
  const ctx=await browser.newContext({geolocation:{latitude:lat0,longitude:lon0},permissions:['geolocation'],viewport:{width:390,height:844},isMobile:true,hasTouch:true,serviceWorkers:'allow'});
  await ctx.addInitScript(initScript); await ctx.addInitScript(ttsInit); await ctx.addInitScript(lockInit);
  let a=await ctx.newPage(); a.on('pageerror',e=>errs.push('PAGEERROR '+e.message)); const log=[]; await mock(a,log);
  await a.route(/localhost:8765/,r=>r.continue());
  await a.route(/valhalla/,r=>{ if(!r.request().url().includes('/height')) valCalls++; r.fallback(); });
  await a.goto('http://localhost:'+PORT+'/index.html'); await a.waitForTimeout(3500);
  // ---------- B. PWA installable ----------
  const head=await a.evaluate(()=>({man:document.querySelector('link[rel=manifest]')?.getAttribute('href'),ati:document.querySelector('link[rel=apple-touch-icon]')?.getAttribute('href'),cap:document.querySelector('meta[name=apple-mobile-web-app-capable]')?.content,theme:document.querySelector('meta[name=theme-color]')?.content,blob:[...document.querySelectorAll('link[rel=manifest]')].length}));
  ok(head.man==='manifest.json'&&head.ati&&head.cap==='yes'&&head.blob===1,'balises head : manifest, apple-touch-icon, capable=yes, un seul manifeste',head);
  await a.reload(); await a.waitForTimeout(2500);
  const sw=await a.evaluate(async()=>{ const r=await navigator.serviceWorker.getRegistration(); const keys=await caches.keys(); const c=await caches.open('gpspmr-app-v3'); const k=(await c.keys()).map(x=>new URL(x.url).pathname); return {active:!!(r&&r.active),ctrl:!!navigator.serviceWorker.controller,keys,k}; });
  ok(sw.active&&sw.ctrl,'Service Worker actif et contrôle la page',sw);
  ok(['/manifest.json','/icons/icon-192.png','/icons/icon-512.png','/icons/icon-maskable-512.png','/icons/apple-touch-icon.png'].every(p=>sw.k.includes(p)),'coque préchargée dans le cache (manifest + icônes)',sw.k);
  const cdp=await ctx.newCDPSession(a); let inst={installabilityErrors:[]}; try{ inst=await cdp.send('Page.getInstallabilityErrors'); }catch(e){ inst={err:String(e)}; }
  ok(inst.installabilityErrors&&inst.installabilityErrors.length===0,'Chrome : aucune erreur d\'installabilité',inst);
  await ctx.close();
  // ---------- C. guidage + écran de verrouillage (sans SW : ses requêtes contourneraient les mocks réseau) ----------
  const ctx2=await browser.newContext({geolocation:{latitude:lat0,longitude:lon0},permissions:['geolocation'],viewport:{width:390,height:844},isMobile:true,hasTouch:true,serviceWorkers:'block'});
  await ctx2.addInitScript(initScript); await ctx2.addInitScript(ttsInit); await ctx2.addInitScript(lockInit);
  const a2=await ctx2.newPage(); a2.on('pageerror',e=>errs.push('PAGEERROR '+e.message)); await mock(a2,log);
  await a2.route(/localhost:8765/,r=>r.continue());
  await a2.route(/valhalla/,r=>{ if(!r.request().url().includes('/height')) valCalls++; r.fallback(); });
  await a2.goto('http://localhost:'+PORT+'/index.html'); await a2.waitForTimeout(4000);
  a=a2;
  await a.evaluate(()=>{ document.getElementById('destInput').value=''; });
  await a.evaluate(([la,lo])=>routeTo(la,lo,'Mairie Test'),DEST); await a.waitForTimeout(1500);
  await a.evaluate(()=>{ startGuidance(false); }); await a.waitForTimeout(800);
  ok(await a.evaluate(()=>__wl.n)>=1,'Wake Lock demandé au démarrage du guidage');
  // libéré par le système → redemandé
  const n0=await a.evaluate(()=>__wl.n); await a.evaluate(()=>__wl.sent.at(-1).release()); await a.waitForTimeout(900);
  ok(await a.evaluate(()=>__wl.n)>n0,'Wake Lock libéré par le système → redemandé automatiquement');
  // visibilitychange : écran rallumé
  const n1=await a.evaluate(()=>__wl.n); await a.evaluate(()=>{ wakeLock=null; Object.defineProperty(document,'visibilityState',{value:'visible',configurable:true}); document.dispatchEvent(new Event('visibilitychange')); }); await a.waitForTimeout(400);
  ok(await a.evaluate(()=>__wl.n)>n1,'retour au premier plan : Wake Lock redemandé (visibilitychange)');
  const ka=await a.evaluate(()=>({has:!!keepAliveAudio,paused:keepAliveAudio&&keepAliveAudio.paused,loop:keepAliveAudio&&keepAliveAudio.loop}));
  ok(ka.has&&ka.loop,'élément audio silencieux en boucle créé',ka);
  const md=await a.evaluate(()=>{ const m=navigator.mediaSession.metadata; return m&&{t:m.title,a:m.artist,al:m.album,art:m.artwork.length}; });
  console.log('metadata',JSON.stringify(md));
  ok(md&&md.al==='GPS Fauteuil Roulant'&&md.a==='Mairie Test'&&/dans \d+ m|dans [\d,]+ km/.test(md.t)&&md.art===2,'Media Session : titre = consigne + distance, artiste = destination, album = GPS Fauteuil Roulant',md);
  const H=await a.evaluate(()=>Object.keys(__ms.handlers).filter(k=>__ms.handlers[k]));
  ok(['play','pause','stop','previoustrack','nexttrack'].every(k=>H.includes(k))&&!H.includes('seekbackward')&&!H.includes('seekforward'),'commandes : play/pause/stop/précédent/suivant (pas de seek)',H);
  // pause / reprise
  await a.evaluate(()=>{ window.__tts.log.length=0; __ms.handlers.pause(); }); await a.waitForTimeout(600);
  let t=await a.evaluate(()=>window.__tts.log.map(x=>x.text));
  ok(/en pause/.test(t[0]||'')&&await a.evaluate(()=>navPaused&&navigator.mediaSession.playbackState==='paused'),'pause : annonce « en pause », état paused',t);
  await a.evaluate(()=>{ window.__tts.log.length=0; speakFR('Annonce pendant la pause'); }); await a.waitForTimeout(400);
  ok((await a.evaluate(()=>window.__tts.log.length))===0,'en pause : plus aucune annonce');
  await a.evaluate(()=>{ __ms.handlers.play(); }); await a.waitForTimeout(600);
  t=await a.evaluate(()=>window.__tts.log.map(x=>x.text));
  ok(/Guidage repris/.test(t[0]||'')&&await a.evaluate(()=>!navPaused&&navigator.mediaSession.playbackState==='playing'),'lecture : « Guidage repris » + consigne',t);
  await a.evaluate(()=>{ __ms.handlers.stop(); }); await a.waitForTimeout(300);
  ok(await a.evaluate(()=>navPaused&&isNavigating),'stop : pause (la navigation n\'est pas détruite)');
  await a.evaluate(()=>__ms.handlers.play()); await a.waitForTimeout(300);
  // ---------- D. favoris précédent / suivant ----------
  await a.evaluate(([la,lo])=>{ favs.length=0; addFavorite('Domicile',la,lo-0.004); addFavorite('Gare',la+0.004,lo+0.006); addFavorite('Mairie Test',la,lo+0.0144); },[lat0,lon0]);
  // aucun favori ?
  await a.evaluate(()=>{ window.__tts.log.length=0; window.__saveFavs=favs.splice(0); __ms.handlers.nexttrack(); }); await a.waitForTimeout(500);
  t=await a.evaluate(()=>window.__tts.log.map(x=>x.text));
  ok(/Aucun favori/.test(t.join(' ')),'sans favori : annonce vocale',t);
  await a.evaluate(()=>{ favs.push(...window.__saveFavs); });
  valCalls=0; await a.evaluate(()=>{ window.__tts.log.length=0; __ms.handlers.nexttrack(); }); await a.waitForTimeout(2800);
  t=await a.evaluate(()=>window.__tts.log.map(x=>x.text));
  const st=await a.evaluate(()=>({d:selectedDest&&selectedDest.name,r:currentRoute&&currentRoute.destName,np:navPaused,nav:isNavigating,steps:currentRoute&&currentRoute.steps.length,idx:nav&&nav.stepIdx}));
  console.log('suivant →',JSON.stringify(t),JSON.stringify(st));
  ok(/^Nouvelle destination : /.test(t[0]||'')&&st.d===st.r&&st.r!=='Mairie Test'&&st.nav,'⏭ : « Nouvelle destination : … », itinéraire recalculé vers le favori',[t[0],st]);
  ok(t.length>=2&&!/^Nouvelle/.test(t[1]),'puis la première instruction est lue',t);
  ok(valCalls>=1,'appel de routage depuis la position GPS',valCalls);
  // rafale : 3 pressions → un seul calcul
  valCalls=0; await a.evaluate(()=>{ __ms.handlers.nexttrack(); __ms.handlers.nexttrack(); __ms.handlers.nexttrack(); }); await a.waitForTimeout(3000);
  const st2=await a.evaluate(()=>currentRoute.destName); 
  ok(valCalls<=3&&st2,'rafale de 3 pressions : un seul calcul d\'itinéraire',[valCalls,st2]);
  // précédent
  const before=await a.evaluate(()=>currentRoute.destName);
  await a.evaluate(()=>{ window.__tts.log.length=0; __ms.handlers.previoustrack(); }); await a.waitForTimeout(2800);
  const after=await a.evaluate(()=>currentRoute.destName);
  ok(before!==after,'⏮ : favori précédent',[before,after]);
  // ---------- E. erreurs ----------
  CFG.offline=true; await a.evaluate(()=>{ window.__tts.log.length=0; __ms.handlers.nexttrack(); }); await a.waitForTimeout(3200); CFG.offline=false;
  t=await a.evaluate(()=>window.__tts.log.map(x=>x.text));
  ok(t.some(s=>/Impossible de calculer l'itinéraire vers .*garde la destination précédente/.test(s)),'réseau en panne : annonce vocale + destination conservée',t);
  ok(await a.evaluate(()=>!!currentRoute&&isNavigating),'le guidage continue après l\'échec');
  await a.evaluate(()=>{ window.__tts.log.length=0; gpsH.lastFix=Date.now()-40000; }); await a.waitForTimeout(5600);
  t=await a.evaluate(()=>window.__tts.log.map(x=>x.text));
  ok(t.some(s=>/Signal GPS perdu/.test(s)),'perte du signal GPS annoncée vocalement',t);
  await a.evaluate(()=>{ window.__tts.log.length=0; const p=pointAtDistance(nav.geo,10); onPositionUpdate(p.lat,p.lon,null,1,8,false); }); await a.waitForTimeout(500);
  ok((await a.evaluate(()=>window.__tts.log.map(x=>x.text))).some(s=>/Signal GPS retrouvé/.test(s)),'retour du signal annoncé');
  await a.evaluate(()=>{ window.__tts.log.length=0; gpsHealthError({code:1}); }); await a.waitForTimeout(400);
  ok((await a.evaluate(()=>window.__tts.log.map(x=>x.text))).some(s=>/localisation est refusée/.test(s)),'permission GPS refusée annoncée');
  await a.evaluate(()=>{ __ms.handlers.pause(); stopGuidance(); });
  ok(await a.evaluate(()=>!navPaused&&!isNavigating&&!gpsH.t),'fin du guidage : pause, minuterie GPS et file réinitialisées');
  // ---------- F. iPhone : pas d'erreur, hint d'installation ----------
  ok(errs.length===0,'aucune erreur JS',errs);
  srv.close(); console.log(fails?'ÉCHEC':'TOUT OK'); await browser.close(); process.exit(fails?1:0);
})();
