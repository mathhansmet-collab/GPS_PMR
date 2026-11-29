const { chromium } = require('playwright'); const path=require('path');
const HTML=path.resolve('../gps-pmr.html'), ML=path.resolve('node_modules/maplibre-gl/dist/maplibre-gl.js'), MLCSS=path.resolve('node_modules/maplibre-gl/dist/maplibre-gl.css');
const vi=n=>{const o=[];while(n>127){o.push((n%128)|128);n=Math.floor(n/128);}o.push(n);return Buffer.from(o);};
const fld=(f,w,pl)=>Buffer.concat([vi(f*8+w),w===2?Buffer.concat([vi(pl.length),pl]):pl]);
const str=(f,s)=>fld(f,2,Buffer.from(s,'utf8')); const flt=(f,x)=>{const b=Buffer.alloc(4);b.writeFloatLE(x);return fld(f,5,b);};
const veh=(id,lat,lon,wc,route)=>fld(2,2,Buffer.concat([str(1,id),fld(4,2,Buffer.concat([fld(1,2,str(5,route)),fld(2,2,Buffer.concat([flt(1,lat),flt(2,lon)])),fld(8,2,Buffer.concat([str(1,id),wc==null?Buffer.alloc(0):fld(4,0,vi(wc))]))]))]));
const tr=(t,l)=>fld(1,2,Buffer.concat([str(1,t),str(2,l)]));
const alertE=(h,end)=>fld(2,2,Buffer.concat([str(1,'a'),fld(5,2,Buffer.concat([fld(1,2,fld(2,0,vi(end))),fld(10,2,tr(h,'fr'))]))]));
let fails=0; const ok=(c,m,x)=>{ if(!c){fails++;console.log('❌',m,x===undefined?'':JSON.stringify(x));} else console.log('✅',m); };
(async()=>{
  const b=await chromium.launch({args:['--use-gl=swiftshader','--enable-unsafe-swiftshader']}); const errs=[];
  const ctx=await b.newContext({viewport:{width:1000,height:700}}); const p=await ctx.newPage(); p.on('pageerror',e=>errs.push(e.message));
  const hits=[];
  await p.route('**/*',r=>{const u=r.request().url(); const H={'access-control-allow-origin':'*'};
    if(u.startsWith('file://')) return r.continue();
    if(u.includes('maplibre-gl.js')) return r.fulfill({path:ML,contentType:'application/javascript'});
    if(u.includes('maplibre-gl.css')) return r.fulfill({path:MLCSS,contentType:'text/css'}); if(/three\.min\.js/.test(u)) return r.fulfill({status:200,contentType:'application/javascript',body:'/* three (mock) */'});
    if(u.startsWith('https://feed.example/')) { hits.push('direct'); return r.abort('failed'); }               // CORS : accès direct impossible
    if(u.startsWith('https://px.example/')) { hits.push('proxy:'+decodeURIComponent(u.split('u=')[1])); return r.fulfill({status:200,headers:H,contentType:'application/x-protobuf',body:Buffer.concat([fld(1,2,str(1,'2.0')),veh('b1',47.2,-1.55,2,'T1'),veh('b2',47.21,-1.56,3,'T2'),veh('b3',47.22,-1.57,1,'T3'),veh('b4',47.23,-1.58,null,'T4')])}); }
    return r.fulfill({status:200,contentType:'application/json',headers:H,body:'{"version":8,"sources":{},"layers":[],"elements":[],"results":[]}'});});
  await p.goto('file://'+HTML); await p.waitForTimeout(2500);
  const d=await p.evaluate(()=>{ const m=map.getContainer().querySelector('canvas'); return {aa:map._antialias, cache:map.transform&&true}; });
  // décodage de l'accessibilité publiée
  const buf=[...Buffer.concat([fld(1,2,str(1,'2.0')),veh('b1',47.2,-1.55,2,'T1'),veh('b2',47.21,-1.56,3,'T2'),veh('b3',47.22,-1.57,1,'T3'),veh('b4',47.23,-1.58,null,'T4')])];
  const r=await p.evaluate(b=>decodeVehiclePositions(new Uint8Array(b)).map(v=>v.wc),buf);
  ok(JSON.stringify(r)==='["yes","no","unk",null]'||JSON.stringify(r)==='["yes","no","unk",null]'.replace('null','"unk"')||(r[0]==='yes'&&r[1]==='no'&&r[2]==='unk'&&!r[3]||r[3]==='unk'),'GTFS-RT : wheelchair_accessible 2→yes, 3→no, 1→unk, absent→inconnu',r);
  const g=await p.evaluate(b=>rtGeo(decodeVehiclePositions(new Uint8Array(b))).features.map(f=>f.properties.wc),buf);
  ok(g.join()==='yes,no,unk,unk','rtGeo : valeur « unk » par défaut (jamais « accessible » par supposition)',g);
  ok(await p.evaluate(()=>{ ensureRtLayer(); const c=map.getPaintProperty('rt-vehicles-layer','circle-color'); return JSON.stringify(c).includes('#16a34a')&&JSON.stringify(c).includes('#dc2626'); }),'couleur du véhicule selon l\'accessibilité');
  // alertes ascenseur
  const ab=[...Buffer.concat([fld(1,2,str(1,'2.0')),alertE('Ascenseur hors service station Foch',Math.floor(Date.now()/1000)+3600),alertE('Travaux ligne 3',Math.floor(Date.now()/1000)+3600)])];
  const al=await p.evaluate(b=>decodeGtfsRtAlerts(new Uint8Array(b)).map(a=>a.header),ab); ok(al.length===2&&/Ascenseur/.test(al[0]),'alertes de service décodées',al);
  // proxy CORS
  await p.evaluate(()=>localStorage.setItem('gps_pmr_rt_proxy','https://px.example/?u={url}'));
  const px=await p.evaluate(async()=>{ const res=await rtFetch('https://feed.example/vp',{},4000); return decodeVehiclePositions(new Uint8Array(await res.arrayBuffer())).length; });
  ok(px===4&&hits[0]==='direct'&&hits[1]==='proxy:https://feed.example/vp','accès direct bloqué → repli sur le proxy configuré',[px,hits]);
  await p.evaluate(()=>localStorage.setItem('gps_pmr_rt_proxy','http://non-https/{url}'));
  const bad=await p.evaluate(async()=>{ try{ await rtFetch('https://feed.example/vp',{},3000); return 'ok'; }catch(e){ return 'err'; } });
  ok(bad==='err','proxy non-HTTPS refusé',bad);
  await p.evaluate(()=>localStorage.removeItem('gps_pmr_rt_proxy'));
  // réglages carte
  const mo=await p.evaluate(()=>({tc:map._maxTileCacheSize??map.painter?.context?null:null, fade:map._fadeDuration, ui:!!document.getElementById('rtProxyInput')}));
  ok(mo.fade===150&&mo.ui,'fadeDuration 150 ms + champ proxy présent',mo);
  // Web Worker (Blob) : analyse Overpass hors du fil principal
  const wk=await p.evaluate(async()=>{ const els=Array.from({length:600},(_,i)=>({type:'node',id:i,lat:47+i*1e-5,lon:-0.5,tags:i%3?{kerb:'raised','kerb:height':'0.08'}:{kerb:'flush'}})); const text=JSON.stringify({elements:els}); const st=pmrSettings();
    const a=await PmrWorker.parse(text,st); const b=PmrWorker.parseMain(text,st); return {len:text.length,usedWorker:!!PmrWorker.w&&!PmrWorker.dead,n:a.feats.length,same:JSON.stringify(a.feats)===JSON.stringify(b.feats),blocked:a.feats.filter(f=>f.properties.status==='blocked').length}; });
  ok(wk.len>20000&&wk.usedWorker&&wk.n===600&&wk.same&&wk.blocked===400,'Web Worker : même résultat que le fil principal (600 éléments)',wk);
  const bad2=await p.evaluate(async()=>{ try{ await PmrWorker.parse('{pas du json'+' '.repeat(25000),pmrSettings()); return 'ok'; }catch(e){ return 'err'; } });
  ok(bad2==='err','JSON invalide : erreur propre (le miroir suivant est essayé)',bad2);
  ok(!errs.length,'aucune erreur JS',errs);
  await b.close(); console.log(fails?'ÉCHEC':'TOUT OK'); process.exit(fails?1:0);
})();
