(async()=>{
  const browser=await chromium.launch({args:['--use-gl=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist']});
  const errs=[];
  const mk=async(w,h,opts={})=>{
    const log=[]; const ctx=await browser.newContext({geolocation:{latitude:lat0,longitude:lon0},permissions:['geolocation'],viewport:{width:w,height:h},...opts});
    await ctx.addInitScript(initScript);
    const p=await ctx.newPage(); p.on('pageerror',e=>errs.push('PAGEERROR '+e.message)); await mock(p,log);
    await p.goto('file://'+HTML); await p.waitForTimeout(3000);
    return {ctx,p,log};
  };
  const M=await mk(1366,768); const a=M.p;
  await a.evaluate(()=>refreshCurrentZone(true)); await a.waitForTimeout(5000);
  const cats=await a.evaluate(()=>allPlaces.map(p=>p.name+'|'+p.cat));
  console.log('places',JSON.stringify(cats));

  // ===== 1. TOURNÉE =====
  ok(await a.evaluate(()=>!!document.getElementById('tripCard')&&!!document.getElementById('battCard')&&!!document.getElementById('packCard')),'cartes Tournée / Batterie / Hors ligne présentes');
  await a.evaluate(()=>tripQuickAdd('pharmacy'));
  let T=await a.evaluate(()=>trip.stops.map(s=>s.name));
  ok(T[0]==='Pharmacie Test','pharmacie ouverte préférée à la pharmacie fermée plus proche',T);
  await a.evaluate(()=>tripQuickAdd('market'));
  T=await a.evaluate(()=>trip.stops.map(s=>s.name));
  ok(T.length===2&&T[1]==='Super Test','supermarché ajouté',T);
  await a.evaluate(()=>tripQuickAdd('pharmacy')); // la seule restante est la fermée
  await a.evaluate(()=>tripRemove(trip.stops.length-1));
  await a.evaluate(()=>tripAdd(allPlaces.find(p=>p.name==='Pharmacie Test'))); // doublon
  ok(await a.evaluate(()=>trip.stops.length)===2,'doublon refusé');
  const res=await a.evaluate(async()=>{const r=await tripCompute(); return r&&{st:r.sched.items.map(x=>x.status),back:!!r.sched.backAt,legs:r.legs.length,n:r.coords.length};});
  ok(res&&res.st.join()==='open,open'&&res.back&&res.legs===3,'tournée calculée : 2 étapes ouvertes + retour',res);
  ok(await a.evaluate(()=>document.getElementById('tripSummary').textContent.includes('Tous les lieux sont ouverts')),'résumé « tous ouverts »');
  await a.waitForTimeout(400);
  ok(await a.evaluate(()=>{const s=map.getSource('trip-line'); return !!s&&s.serialize().data&&s.serialize().data.geometry.coordinates.length>10;}),'tracé de la tournée sur la carte');
  ok(await a.evaluate(()=>document.querySelectorAll('#tripList .trip-row').length===2&&document.querySelectorAll('#tripList .badge.b-yes').length===2),'2 lignes avec badge « ouvert »');
  // lieu fermé
  await a.evaluate(()=>tripAdd(allPlaces.find(p=>p.name==='Pharmacie Fermée')));
  const res2=await a.evaluate(async()=>{const r=await tripCompute(); return r.sched.items.map(x=>x.status);});
  ok(res2[2]==='closed','pharmacie fermée détectée à l\'arrivée',res2);
  ok(await a.evaluate(()=>/fermé/.test(document.getElementById('tripSummary').textContent)&&document.querySelectorAll('#tripList .badge.b-no').length===1),'avertissement « fermé » affiché');
  await a.evaluate(()=>tripOptimize()); await a.waitForTimeout(500);
  const ord=await a.evaluate(()=>trip.stops.map(s=>s.name));
  ok(ord.length===3&&ord.indexOf('Pharmacie Fermée')>=0,'Meilleur ordre exécuté',ord);
  await a.evaluate(()=>tripRemove(trip.stops.findIndex(s=>s.name==='Pharmacie Fermée')));
  await a.evaluate(()=>tripMove(0,1));
  ok(await a.evaluate(()=>trip.stops[0].name)==='Super Test','▲▼ réordonne');
  await a.evaluate(()=>tripMove(0,1));
  // heure de départ en soirée : départ à 03:00 → pharmacie fermée... on teste surtout le champ
  await a.evaluate(()=>tripSetStart('03:00'));
  const r3=await a.evaluate(async()=>{const r=await tripCompute(); return r.sched.items.map(x=>x.status);});
  ok(Array.isArray(r3)&&r3.length===2,'départ programmé accepté',r3);
  await a.evaluate(()=>tripSetStart(''));
  // guidage étape par étape
  await a.evaluate(()=>tripGo()); await a.waitForTimeout(2500);
  ok(await a.evaluate(()=>trip.active&&currentRoute&&currentRoute.destName===trip.stops[0].name),'étape 1 : itinéraire lancé vers '+await a.evaluate(()=>trip.stops[0].name));
  await a.evaluate(()=>tripGo()); await a.waitForTimeout(2500);
  ok(await a.evaluate(()=>trip.done===1&&currentRoute.destName===trip.stops[1].name),'étape 2 lancée après « étape faite »');
  ok(await a.evaluate(()=>document.querySelectorAll('#tripList .trip-done').length===1),'étape 1 marquée faite');
  await a.evaluate(()=>tripGo()); await a.waitForTimeout(2500);
  ok(await a.evaluate(()=>trip.back&&currentRoute.destName==='Retour au départ'),'retour au départ lancé');
  await a.evaluate(()=>tripOnArrived());
  ok(await a.evaluate(()=>!trip.active&&!trip.back),'fin de tournée à l\'arrivée');
  // persistance
  ok(await a.evaluate(()=>JSON.parse(localStorage.getItem('gps_pmr_trip_v1')).stops.length===2),'tournée sauvegardée');
  await a.reload(); await a.waitForTimeout(3000);
  ok(await a.evaluate(()=>trip.stops.length===2&&document.querySelectorAll('#tripList .trip-row').length===2),'tournée restaurée après rechargement');
  await a.evaluate(()=>tripClear());
  ok(await a.evaluate(()=>trip.stops.length===0&&document.getElementById('tripGoBtn').disabled),'tournée vidée');
  // points d'entrée
  await a.evaluate(()=>refreshCurrentZone(true)); await a.waitForTimeout(4000);
  await a.evaluate(()=>switchTab('places')); await a.waitForTimeout(300);
  ok(await a.evaluate(()=>document.querySelectorAll('#dirList .trip-btn').length>=3),'bouton « ➕ Étape » dans la liste');
  await a.evaluate(()=>document.querySelector('#dirList .trip-btn').click());
  ok(await a.evaluate(()=>trip.stops.length===1),'ajout depuis la liste');
  await a.evaluate(()=>{ openPlacePopup(allPlaces.find(p=>p.name==='Super Test')); });
  await a.waitForTimeout(200);
  ok(await a.evaluate(()=>!!document.querySelector('.maplibregl-popup .trip-add-btn')),'bouton dans la fenêtre du lieu');
  await a.evaluate(()=>document.querySelector('.maplibregl-popup .trip-add-btn').click());
  ok(await a.evaluate(()=>trip.stops.length===2),'ajout depuis la fenêtre');
  await a.evaluate(()=>{ selectedDest={name:'Resto 24h',lat:lat=47.4795,lon:-0.5616}; tripAddDest(); });
  ok(await a.evaluate(()=>trip.stops.length===3),'ajout de la destination saisie');
  for(let i=0;i<5;i++) await a.evaluate(i=>tripAdd({name:'X'+i,lat:47.48+i*0.001,lon:-0.56,cat:''}),i);
  ok(await a.evaluate(()=>trip.stops.length===6),'maximum 6 étapes');
  await a.evaluate(()=>tripClear());

  // ===== 2. BATTERIE =====
  await a.evaluate(()=>switchTab('map'));
  await a.evaluate(()=>{ document.getElementById('battPct').value='30'; document.getElementById('battRange').value='20'; battChanged(); });
  await a.evaluate(()=>routeTo(47.4784,-0.5632+1600/(111320*Math.cos(47.4784*Math.PI/180)),'Destination test'));
  await a.waitForTimeout(3500);
  let bt=await a.evaluate(()=>[...document.querySelectorAll('.batt-slot')].map(e=>e.textContent.trim().slice(0,60)));
  console.log('slots',JSON.stringify(bt));
  ok(await a.evaluate(()=>!!document.querySelector('#routeBox .batt-slot .batt-box.batt-danger, #routeBox .batt-slot .batt-box.batt-warn')),'alerte batterie (30 % / 20 km / 3,2 km A/R)');
  ok(await a.evaluate(()=>/Aller-retour risqué|Batterie insuffisante/.test(document.querySelector('#battCard .batt-slot').textContent)),'alerte aussi dans la carte Batterie');
  ok(await a.evaluate(()=>document.getElementById('battBadge').textContent!==''),'pastille d\'alerte sur le titre');
  await a.evaluate(()=>document.querySelector('#routeBox .batt-slot button.primary').click());
  await a.waitForTimeout(1500);
  const chg=await a.evaluate(()=>({n:document.querySelectorAll('#routeBox .batt-charge .batt-item').length,txt:document.querySelector('#routeBox .batt-charge').textContent}));
  ok(chg.n>=2&&/Prise Médiathèque/.test(chg.txt)&&/sans garantie/i.test(chg.txt),'recharge : prise OSM + lieux où demander',chg);
  ok(M.log.includes('charge'),'requête Overpass « socket:schuko » émise');
  await a.evaluate(()=>{ document.getElementById('battPct').value='95'; document.getElementById('battRange').value='40'; battChanged(); });
  ok(await a.evaluate(()=>!!document.querySelector('#routeBox .batt-slot .batt-ok')&&!document.querySelector('#battBadge').textContent.includes('⚠')),'batterie suffisante : plus d\'alerte');
  await a.evaluate(()=>{ document.getElementById('battPct').value=''; battChanged(); });
  ok(await a.evaluate(()=>/niveau de batterie/.test(document.querySelector('#routeBox .batt-slot').textContent)),'sans niveau saisi : invitation à le renseigner');
  // tournée + batterie
  await a.evaluate(()=>{ document.getElementById('battPct').value='20'; document.getElementById('battRange').value='20'; battChanged(); tripQuickAdd('pharmacy'); tripQuickAdd('market'); });
  await a.evaluate(()=>tripCompute()); await a.waitForTimeout(1200);
  ok(await a.evaluate(()=>/Ces lieux/.test(document.querySelector('#tripCard .batt-slot').textContent)||/Batterie insuffisante|Aller-retour risqué|Batterie suffisante/.test(document.querySelector('#tripCard .batt-slot').textContent)),'batterie évaluée sur la tournée');
  await a.evaluate(()=>tripClear());

  // ===== 3. GARES SNCF =====
  ok(await a.evaluate(()=>{const g=osmTramStops.find(s=>s.name==='Gare Test SNCF'), l=osmTramStops.find(s=>s.name==='Station Légère'); return !!g&&g.isSncf===true&&!!l&&l.isSncf===false;}),'OSM : gare SNCF détectée, station légère exclue');
  await a.evaluate(()=>{ openTramStopPopup(osmTramStops.find(s=>s.name==='Gare Test SNCF')); });
  await a.waitForTimeout(1500);
  const sn=await a.evaluate(()=>document.querySelector('.maplibregl-popup .sncf-card').textContent);
  ok(/Assist'enGare/.test(sn)&&/32 12/.test(sn)&&/24 h/.test(sn),'bloc Assist\'enGare (32 12, 24 h)');
  ok(/1 équipement\(s\) en panne/.test(sn)&&/Ascenseur quai 1/.test(sn)&&/Ascenseur hall/.test(sn)&&!/Autre Gare/.test(sn),'ascenseurs : 1 en panne, 1 en service, bonne gare',sn.slice(-260));
  ok(await a.evaluate(()=>!!document.querySelector('.maplibregl-popup a[href="tel:3212"]')&&!!document.querySelector('.maplibregl-popup a[href*="garesetconnexions.sncf"]')),'liens téléphone + réservation');
  ok(await a.evaluate(()=>!!document.querySelector('.maplibregl-popup button.primary')&&document.querySelector('.maplibregl-popup').textContent.includes('Définir comme arrivée')),'bouton « Définir comme arrivée » conservé');
  await a.evaluate(()=>{ sncfMem=null; }); CFG.sncf='fail';
  await a.evaluate(()=>{ document.querySelector('.maplibregl-popup-close-button').click(); openTramStopPopup(osmTramStops.find(s=>s.name==='Gare Test SNCF')); });
  await a.waitForTimeout(1500);
  ok(await a.evaluate(()=>/indisponible/.test(document.querySelector('.maplibregl-popup .sncf-lifts').textContent)),'source SNCF en échec : message honnête');
  await a.evaluate(()=>{ document.querySelector('.maplibregl-popup-close-button').click(); openTramStopPopup(osmTramStops.find(s=>s.name==='Station Légère')); });
  ok(await a.evaluate(()=>!document.querySelector('.maplibregl-popup .sncf-card')),'pas de bloc SNCF sur une station de tram');
  CFG.sncf='ok'; await a.evaluate(()=>{ document.querySelector('.maplibregl-popup-close-button').click(); });

  // ===== 4. PACK HORS LIGNE =====
  await a.evaluate(()=>{ map.jumpTo({center:[-0.5632,47.4784],zoom:13}); });
  await a.evaluate(()=>packDownload()); await a.waitForTimeout(9000);
  const pk=await a.evaluate(async()=>{const l=await packList(true); return l.map(p=>({n:p.name,pl:p.osmPlaces.length,tr:p.osmTramStops.length,t:p.tiles,lifts:Object.keys(p.lifts||{}),al:(p.al||[]).length}));});
  console.log('packs',JSON.stringify(pk));
  ok(pk.length===1&&pk[0].pl>=4&&pk[0].tr>=1,'pack enregistré dans IndexedDB',pk);
  ok(pk[0]&&pk[0].lifts.includes('test sncf')||(pk[0]&&pk[0].lifts.length===1),'pack : état des ascenseurs de la gare mémorisé',pk[0]&&pk[0].lifts);
  ok(pk[0]&&pk[0].t&&pk[0].t.ok===false&&pk[0].t.reason==='sw','sans Service Worker : carte non mémorisée, message prévu');
  ok(await a.evaluate(()=>/carte ✗/.test(document.getElementById('packList').textContent)&&/HTTPS/.test(document.getElementById('packSwNote').textContent)),'liste des packs + note HTTPS');
  // coupure réseau : on vide les caches de zone et on recharge la zone
  await a.evaluate(()=>{ zoneMemoryCache.clear(); Object.keys(localStorage).filter(k=>k.startsWith('gps_pmr_zone')).forEach(k=>localStorage.removeItem(k)); osmPlaces=[];osmTramStops=[];osmBusStops=[];acceslibreRawItems=[]; rebuildMergedPlacesAndRefreshUI(); });
  ok(await a.evaluate(()=>allPlaces.length===0),'(avant) zone vidée');
  CFG.offline=true; await M.ctx.setOffline(true);
  await a.evaluate(()=>loadZoneData(47.4784,-0.5632,true)); await a.waitForTimeout(2500);
  const off=await a.evaluate(()=>({n:allPlaces.map(p=>p.name),tr:tramStops.map(s=>s.name),st:document.getElementById('statusBox').textContent}));
  ok(off.n.includes('Pharmacie Test')&&off.n.includes('Super Test'),'hors ligne : lieux restitués par le pack',off.n);
  ok(off.tr.includes('Gare Test SNCF'),'hors ligne : stations/gares restituées',off.tr);
  ok(/pack hors ligne/i.test(off.st),'message « pack hors ligne »',off.st);
  await a.evaluate(()=>{ openTramStopPopup(tramStops.find(s=>s.name==='Gare Test SNCF')); sncfMem=null; }); await a.waitForTimeout(800);
  ok(await a.evaluate(()=>/Dernier état connu/.test(document.querySelector('.maplibregl-popup .sncf-lifts').textContent)||/en panne/.test(document.querySelector('.maplibregl-popup .sncf-lifts').textContent)),'hors ligne : ascenseurs depuis le pack (dernier état connu)');
  const offRoute=await a.evaluate(async()=>{ const ok=await routeTo(47.48,-0.56,'Hors ligne test'); return ok; });
  ok(offRoute===false,'hors ligne : nouveau calcul refusé proprement');
  await M.ctx.setOffline(false); CFG.offline=false;
  await a.evaluate(()=>packDelete(packsMem[0].id)); await a.waitForTimeout(300);
  ok(await a.evaluate(async()=>(await packList(true)).length===0),'suppression d\'un pack');
  await a.screenshot({path:'shot_f18_pc.png'});

  // ===== 5. Fonctions pures dans la page =====
  ok(await a.evaluate(()=>batteryRisk({pct:80,rangeKm:40,km:3,ascentM:10}).level==='ok'&&tripBestOrder({lat:0,lon:0},[],0,1,()=>null,false).order.length===0),'fonctions pures chargées dans la page');

  // ===== 6. PC : pas de débordement ; mobiles émulés =====
  for (const [name,w,h,extra] of [['iPhone13',390,844,{isMobile:true,hasTouch:true,deviceScaleFactor:3,userAgent:'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1'}],['Pixel7',412,915,{isMobile:true,hasTouch:true,deviceScaleFactor:2.6,userAgent:'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Mobile Safari/537.36'}]]) {
    const D=await mk(w,h,extra); const d=D.p;
    await d.evaluate(()=>refreshCurrentZone(true)); await d.waitForTimeout(4500);
    await d.evaluate(()=>{ tripQuickAdd('pharmacy'); tripQuickAdd('market'); document.getElementById('battPct').value='25'; document.getElementById('battRange').value='20'; battChanged(); });
    await d.evaluate(()=>tripCompute()); await d.waitForTimeout(1500);
    const lay=await d.evaluate(()=>{ const c=document.getElementById('tripCard'); c.scrollIntoView(); return {sw:document.documentElement.scrollWidth,iw:innerWidth,cw:c.getBoundingClientRect().width,over:[...document.querySelectorAll('#tripCard *')].filter(e=>e.getBoundingClientRect().right>innerWidth+1).length}; });
    ok(lay.sw<=lay.iw+1&&lay.over===0,name+' : carte Lieux sans débordement horizontal',lay);
    await d.screenshot({path:'shot_f18_'+name+'.png'});
    await d.evaluate(()=>{ document.getElementById('battCard').open=true; document.getElementById('packCard').open=true; document.getElementById('battCard').scrollIntoView(); });
    const lay2=await d.evaluate(()=>({sw:document.documentElement.scrollWidth,iw:innerWidth,over:[...document.querySelectorAll('#battCard *,#packCard *')].filter(e=>e.getBoundingClientRect().right>innerWidth+1).length}));
    ok(lay2.sw<=lay2.iw+1&&lay2.over===0,name+' : cartes Batterie / Hors ligne sans débordement',lay2);
    await D.ctx.close();
  }

  ok(errs.length===0,'aucune erreur JavaScript de page',errs);
  console.log(fails?`\n${fails} ÉCHEC(S)`:'\nTOUT OK');
  await browser.close(); process.exit(fails?1:0);
})();
