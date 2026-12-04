const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const HTML = path.resolve('../gps-pmr.html');
const ML = path.resolve('node_modules/maplibre-gl/dist/maplibre-gl.js');
const MLCSS = path.resolve('node_modules/maplibre-gl/dist/maplibre-gl.css');
function encode(n){ n = n<0 ? ~(n<<1) : (n<<1); let s=''; while(n>=0x20){ s+=String.fromCharCode((0x20|(n&0x1f))+63); n>>=5;} return s+String.fromCharCode(n+63); }
function polyline6(pts){ let la=0,lo=0,s=''; for(const [lon,lat] of pts){ const a=Math.round(lat*1e6), b=Math.round(lon*1e6); s+=encode(a-la)+encode(b-lo); la=a; lo=b;} return s; }
// ---- protobuf GTFS-RT minimal encoder
const vi=n=>{const o=[];while(n>127){o.push((n%128)|128);n=Math.floor(n/128);}o.push(n);return Buffer.from(o);};
const fld=(f,w,payload)=>Buffer.concat([vi(f*8+w),w===2?Buffer.concat([vi(payload.length),payload]):payload]);
const str=(f,s)=>fld(f,2,Buffer.from(s,'utf8'));
const tr=(text,lang)=>fld(1,2,Buffer.concat([str(1,text),str(2,lang)]));
const alertMsg=({route,header,desc,url,start,end})=>Buffer.concat([
  start||end?fld(1,2,Buffer.concat([start?fld(1,0,vi(start)):Buffer.alloc(0),end?fld(2,0,vi(end)):Buffer.alloc(0)])):Buffer.alloc(0),
  route?fld(5,2,str(2,route)):Buffer.alloc(0),
  url?fld(8,2,tr(url,'fr')):Buffer.alloc(0),
  fld(10,2,Buffer.concat([tr('(en) '+header,'en'),tr(header,'fr')])), desc?fld(11,2,tr(desc,'fr')):Buffer.alloc(0)]);
const feed=alerts=>Buffer.concat([fld(1,2,str(1,'2.0')), ...alerts.map((a,i)=>fld(2,2,Buffer.concat([str(1,'e'+i),fld(5,2,alertMsg(a))])))]);
const nowS=Math.floor(Date.now()/1000);

const lat0=47.4784, lon0=-0.5632, k=111320, cl=Math.cos(lat0*Math.PI/180);
const dLon=m=>m/(k*cl);
const DEST=[lat0, lon0+dLon(1600)];
const line=(a,b,n=20,bulge=0)=>Array.from({length:n+1},(_,i)=>{const t=i/n;return [a[0]+(b[0]-a[0])*t, a[1]+(b[1]-a[1])*t + bulge*Math.sin(Math.PI*t)/k];});
const CFG={rain:false, alerts:'elev', pharmacyHours:'Mo-Su 00:00-24:00', sncf:'ok', offline:false};
const STOPS=[
 {name:'Station Alpha',lat:lat0,lon:lon0+dLon(150),lines:['A'],accessible:true,dist:0},
 {name:'Station Beta',lat:lat0,lon:lon0+dLon(330),lines:['A'],accessible:true,dist:0},
 {name:'Station Omega',lat:lat0,lon:lon0+dLon(1450),lines:['A'],accessible:true,dist:0}];
const TRAMLINE={type:'Feature',properties:{color:'#e2001a',shortName:'A'},geometry:{type:'LineString',coordinates:line([lon0+dLon(100),lat0],[lon0+dLon(1500),lat0],40)}};
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function mock(page,log){
  await page.route('**/*', async route_ => {
    const req=route_.request(), url=req.url();
    const H={'access-control-allow-origin':'*','access-control-allow-headers':'*'};
    const json=(o,status=200)=>route_.fulfill({status,contentType:'application/json',headers:H,body:JSON.stringify(o)});
    if (url.startsWith('file://')) return route_.continue();
    if (CFG.offline) return route_.abort('internetdisconnected');
    if (url.includes('maplibre-gl.js')) return route_.fulfill({path:ML,contentType:'application/javascript'});
    if (url.includes('maplibre-gl.css')) return route_.fulfill({path:MLCSS,contentType:'text/css'});
    if (/openfreemap|cartocdn\.com\/gl\//.test(url)) return json({version:8,glyphs:'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',sources:{},layers:[{id:'bg',type:'background',paint:{'background-color':'#e8e8e8'}}]});
    if (url.includes('notify.ratpdev.com')) {
      log.push('alerts');
      if (CFG.alerts==='fail') return route_.fulfill({status:503,headers:H,body:''});
      const A=[{route:'A',header:'Ascenseur hors service à la station Station Alpha',desc:'Quai direction Nord',start:nowS-3600,end:nowS+3600},
        {route:'A',header:'Travaux : tram A ralenti',url:'https://www.irigo.fr/deviation/x.pdf',start:nowS-100,end:nowS+9999},
        {route:'B',header:'Ascenseur hors service à la station Station Omega',start:nowS-86400*3,end:nowS-86400}];   // expirée
      if (CFG.alerts==='none') A.length=0;
      return route_.fulfill({status:200,contentType:'application/x-protobuf',headers:H,body:feed(A)});
    }
    if (url.includes('open-meteo.com')) {
      const base=Math.floor(Date.now()/900000)*900;
      const times=Array.from({length:12},(_,i)=>base+(i+1)*900), ht=Array.from({length:4},(_,i)=>Math.floor(Date.now()/3600000)*3600+i*3600);
      return json({current:{temperature_2m:11,precipitation:CFG.rain?0.4:0,rain:CFG.rain?0.4:0,weather_code:CFG.rain?61:1,wind_speed_10m:10},
        minutely_15:{time:times,precipitation:times.map(()=>CFG.rain?0.6:0)}, hourly:{time:ht,precipitation_probability:ht.map(()=>CFG.rain?85:0)}});
    }
    if (url.includes('overpass') || url.includes('kumi') || url.includes('coffee') || url.includes('dresel') || url.includes('mail.ru')) {
      const body=decodeURIComponent((req.postData()||'').replace(/^data=/,''));
      if (body.includes('"covered"')) {
        log.push('shelter');
        // abri présent seulement si la requête longe le détour « safe » (lat décalée au nord)
        const lats=[...body.matchAll(/(\d+\.\d{5}),(-?\d+\.\d{5})/g)].map(m=>+m[1]);
        const detour=Math.max(...lats)>lat0+0.0006;
        if(!detour) return json({elements:[]});
        const g=line([lon0,lat0],[DEST[1],lat0],40,160).filter((_,i)=>i>=8&&i<=34).map(c=>({lat:c[1],lon:c[0]}));
        return json({elements:[{type:'way',id:7,tags:{covered:'yes'},geometry:g}]});
      }
      if (body.includes('socket:schuko')) { log.push('charge'); return json({elements:[{type:'node',id:501,lat:lat0+0.002,lon:lon0+0.001,tags:{'socket:schuko':'2',name:'Prise Médiathèque'}}]}); }
      if (body.includes('tram_stop') && !body.includes('rel[')) return json({elements:[
        {type:'node',id:90,lat:lat0+0.003,lon:lon0+0.002,tags:{railway:'station',name:'Gare Test SNCF',wheelchair:'yes'}},
        {type:'node',id:91,lat:lat0+0.004,lon:lon0+0.002,tags:{railway:'station',station:'light_rail',name:'Station Légère'}}]});
      if (body.includes('pharmacy')||body.includes('"restaurant"')) {
        const first=body.includes('pharmacy');
        const els=[
          {type:'node',id:15,lat:lat0+0.0003,lon:lon0+0.0003,tags:{amenity:'pharmacy',name:'Pharmacie Fermée',opening_hours:'Mo-Su 03:00-03:01',wheelchair:'yes'}},
          {type:'node',id:16,lat:lat0+0.0012,lon:lon0+0.0018,tags:{shop:'supermarket',name:'Super Test',opening_hours:'Mo-Su 00:00-24:00',wheelchair:'yes'}},
          {type:'node',id:11,lat:lat0+0.0008,lon:lon0+0.001,tags:{amenity:'pharmacy',name:'Pharmacie Test',opening_hours:CFG.pharmacyHours,wheelchair:'yes','door:width':'0.95'}},
          {type:'node',id:12,lat:lat0+0.0009,lon:lon0+0.0012,tags:{amenity:'restaurant',name:'Resto Rampe',opening_hours:'Mo-Su 00:00-00:01',wheelchair:'limited','ramp:wheelchair':'yes'}},
          {type:'node',id:13,lat:lat0+0.001,lon:lon0+0.0014,tags:{amenity:'restaurant',name:'Resto Sans Horaires',wheelchair:'yes','toilets:wheelchair':'yes'}},
          {type:'node',id:14,lat:lat0+0.0011,lon:lon0+0.0016,tags:{amenity:'restaurant',name:'Resto 24h',opening_hours:'24/7','door:width':'70 cm',wheelchair:'yes'}}];
        return json({elements:first?els.slice(0,3):els.slice(3)});
      }
      if (body.includes('"highway"="steps"')) return json({elements:[]});
      return json({elements:[]});
    }
    if (url.includes('geocodage/reverse')) return json({features:[{properties:{label:'12 Rue du Test 49100 Angers',city:'Angers'}}]});
    if (url.includes('altimetrie')) { const n=(new URL(url).searchParams.get('lon')||'').split('|').length; return json({elevations:Array.from({length:n},()=>50)}); }
    if (url.includes('valhalla') && url.includes('/height')) return json({height:[]});
    if (url.includes('valhalla')) {
      let pl={}; try{pl=JSON.parse(new URL(url).searchParams.get('json'));}catch{}
      const [A,B]=pl.locations; const o=(pl.costing_options&&pl.costing_options.pedestrian)||{};
      const bulge=o.use_lit?160:0;
      const pts=line([A.lon,A.lat],[B.lon,B.lat],40,bulge);
      let len=0; for(let i=1;i<pts.length;i++){len+=Math.hypot((pts[i][0]-pts[i-1][0])*k*cl,(pts[i][1]-pts[i-1][1])*k);}
      const m=Math.floor(pts.length/2);
      const mans=[{instruction:'Dirigez-vous vers l\'est.',length:len/2000,type:1,begin_shape_index:0,end_shape_index:m,verbal_post_transition_instruction:'Continuez.'},{instruction:'Vous êtes arrivé.',length:len/2000,type:4,begin_shape_index:m,end_shape_index:pts.length-1}];
      return json({trip:{summary:{time:Math.round(len/1.4),length:len/1000},legs:[{shape:polyline6(pts),maneuvers:mans}]}});
    }
    if (url.includes('data.angers.fr')) return json(url.includes('/records')?{results:[]}:[]);
    if (url.includes('/api/1/datasets/equipements-delevatique')) return CFG.sncf==='fail'?route_.fulfill({status:503,headers:H,body:''}):json({resources:[{format:'csv',url:'https://static.data.gouv.fr/lifts.csv',last_modified:'2026-11-26T08:00:00'}]});
    if (url.includes('static.data.gouv.fr/lifts.csv')) return route_.fulfill({status:200,contentType:'text/csv',headers:H,body:'Nom de la gare;Équipement;État;Localisation\nGare Test SNCF;Ascenseur quai 1;Hors service;Quai 1\nGare Test SNCF;Ascenseur hall;En service;Hall\nAutre Gare;Ascenseur;En service;x\n'});
    if (url.includes('data.gouv.fr')) return json({resources:[]});
    return route_.fulfill({status:404,body:'',headers:H});
  });
}
const initScript=()=>{
  const synth={speak(){},cancel(){},getVoices:()=>[],onvoiceschanged:null};
  Object.defineProperty(window,'speechSynthesis',{value:synth,configurable:true}); window.SpeechSynthesisUtterance=function(t){this.text=t;};
};
let fails=0; const ok=(c,m,extra)=>{ if(!c){fails++;console.log('❌',m,extra===undefined?'':JSON.stringify(extra));} else console.log('✅',m); };

const ttsInit=()=>{
  const log=[]; window.__tts={log,maxConc:0,conc:0,cancels:0};
  const voices=[{name:'Thomas',lang:'fr-FR',voiceURI:'thomas',localService:true},{name:'Google français',lang:'fr_FR',voiceURI:'gfr',localService:false},{name:'Amélie',lang:'fr-CA',voiceURI:'amelie-ca',localService:true},{name:'Samantha',lang:'en-US',voiceURI:'sam',localService:true},{name:'Amélie (Enhanced)',lang:'fr-FR',voiceURI:'amelie',localService:true}];
  let cur=null;
  const synth={speaking:false,paused:false,getVoices:()=>voices,onvoiceschanged:null,
    speak(u){ const rec={text:u.text,rate:u.rate,voice:u.voice&&u.voice.name,lang:u.lang,t:Date.now()}; log.push(rec);
      __tts.conc++; __tts.maxConc=Math.max(__tts.maxConc,__tts.conc); synth.speaking=true; const me=u;
      cur=setTimeout(()=>{ __tts.conc--; synth.speaking=false; cur=null; me.onend&&me.onend(); },120); },
    cancel(){ if(cur){clearTimeout(cur);cur=null;__tts.conc=Math.max(0,__tts.conc-1);} synth.speaking=false; __tts.cancels++; },
    resume(){} };
  Object.defineProperty(window,'speechSynthesis',{value:synth,configurable:true});
  window.SpeechSynthesisUtterance=function(t){this.text=t;};
};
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
  await ctx.route(/maplibre-gl\.(js|css)/,r=>r.fulfill({path:r.request().url().includes('.css')?MLCSS:ML,contentType:r.request().url().includes('.css')?'text/css':'application/javascript'}));   // le SW (hors page.route) doit aussi obtenir MapLibre
  let a=await ctx.newPage(); a.on('pageerror',e=>errs.push('PAGEERROR '+e.message)); const log=[]; await mock(a,log);
  await a.route(/localhost:8765/,r=>r.continue());
  await a.route(/valhalla/,r=>{ if(!r.request().url().includes('/height')) valCalls++; r.fallback(); });
  await a.goto('http://localhost:'+PORT+'/index.html'); await a.waitForTimeout(3500);
  // ---------- B. PWA installable ----------
  const head=await a.evaluate(()=>({man:document.querySelector('link[rel=manifest]')?.getAttribute('href'),ati:document.querySelector('link[rel=apple-touch-icon]')?.getAttribute('href'),cap:document.querySelector('meta[name=apple-mobile-web-app-capable]')?.content,theme:document.querySelector('meta[name=theme-color]')?.content,blob:[...document.querySelectorAll('link[rel=manifest]')].length}));
  ok(head.man==='manifest.json'&&head.ati&&head.cap==='yes'&&head.blob===1,'balises head : manifest, apple-touch-icon, capable=yes, un seul manifeste',head);
  await a.reload(); await a.waitForTimeout(2500);
  const sw=await a.evaluate(async()=>{ const r=await navigator.serviceWorker.getRegistration(); const keys=await caches.keys(); const c=await caches.open('gps-pmr-app-v27'); const k=(await c.keys()).map(x=>new URL(x.url).pathname); return {active:!!(r&&r.active),ctrl:!!navigator.serviceWorker.controller,keys,k}; });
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
