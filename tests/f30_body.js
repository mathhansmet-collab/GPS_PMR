(async()=>{
  const browser=await chromium.launch({args:['--use-gl=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist']});
  const errs=[];
  const ctx=await browser.newContext({geolocation:{latitude:lat0,longitude:lon0},permissions:['geolocation'],viewport:{width:390,height:844},isMobile:true,hasTouch:true});
  await ctx.addInitScript(initScript);
  const a=await ctx.newPage(); a.on('pageerror',e=>errs.push('PAGEERROR '+e.message)); const log=[]; await mock(a,log);
  await a.goto('file://'+HTML); await a.waitForTimeout(3000);
  ok(await a.evaluate(()=>document.getElementById('lastRouteBox')===null&&!document.body.innerText.includes('Dernier itinéraire :')),'bloc « Dernier itinéraire » supprimé');
  await a.evaluate(([la,lo])=>routeTo(la,lo,'Mairie Test'),DEST); await a.waitForTimeout(1500);
  ok(await a.evaluate(()=>document.getElementById('routeBox').style.display==='block'&&!!localStorage.getItem('pmr_last_route_v1')),'itinéraire calculé et enregistré en local');
  // on referme l'itinéraire, puis plus de réseau
  await a.evaluate(()=>{ stopGuidance(); document.getElementById('routeBox').style.display='none'; currentRoute=null; });
  CFG.offline=true; await a.evaluate(()=>{ Object.defineProperty(navigator,'onLine',{value:false,configurable:true}); });
  await a.evaluate(([la,lo])=>routeTo(la,lo,'Mairie Test'),DEST); await a.waitForTimeout(800);
  const r=await a.evaluate(()=>({box:document.getElementById('routeBox').style.display,has:!!currentRoute,name:currentRoute&&currentRoute.destName,st:document.body.innerText.includes('rechargé')}));
  ok(r.box==='block'&&r.has&&r.name==='Mairie Test','hors ligne : un récent déjà parcouru retrouve son tracé enregistré',r);
  // autre lieu hors ligne : erreur claire
  await a.evaluate(()=>{ document.getElementById('routeBox').style.display='none'; currentRoute=null; });
  await a.evaluate(([la,lo])=>routeTo(la+0.01,lo,'Ailleurs'),DEST); await a.waitForTimeout(600);
  ok(await a.evaluate(()=>document.getElementById('routeBox').style.display!=='block'&&/Hors ligne/.test(document.body.innerText)),'hors ligne, lieu inconnu : message d\'erreur, rien de cassé');
  ok(errs.length===0,'aucune erreur JS',errs);
  console.log(fails?'ÉCHEC':'TOUT OK'); await browser.close(); process.exit(fails?1:0);
})();
