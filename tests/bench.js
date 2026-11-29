// Barre à 3 boutons + panneau « Options d'affichage » (PC et mobile)
const { chromium } = require('playwright'); const http=require('http'), fs=require('fs'), path=require('path');
const S=path.resolve('..'), ROOT='/tmp/deploy_b', PORT=8830, SHOT=process.env.SHOT==='1';
fs.rmSync(ROOT,{recursive:true,force:true}); fs.mkdirSync(ROOT+'/icons',{recursive:true});
fs.copyFileSync(S+'/gps-pmr.html',ROOT+'/index.html'); fs.copyFileSync(S+'/pwa/sw.js',ROOT+'/sw.js'); fs.copyFileSync(S+'/pwa/manifest.json',ROOT+'/manifest.json');
for(const f of fs.readdirSync(S)) if(/\.js$/.test(f)&&!/^(sw)\.js$/.test(f)) fs.copyFileSync(S+'/'+f,ROOT+'/'+f);
fs.cpSync(S+'/vendor',ROOT+'/vendor',{recursive:true}); for(const f of fs.readdirSync(S+'/icons')) fs.copyFileSync(S+'/icons/'+f,ROOT+'/icons/'+f);
const T={'.html':'text/html','.js':'text/javascript','.json':'application/json','.png':'image/png','.css':'text/css'};
const srv=http.createServer((q,r)=>{ const u=decodeURIComponent(q.url.split('?')[0]); const f=path.join(ROOT,u==='/'?'index.html':u); if(!fs.existsSync(f)||fs.statSync(f).isDirectory()){r.writeHead(404);return r.end();} r.writeHead(200,{'content-type':T[path.extname(f)]||'text/plain'}); fs.createReadStream(f).pipe(r); }).listen(PORT);
let fails=0; const ok=(c,m,x)=>{ if(!c){fails++;console.log('❌',m,x===undefined?'':JSON.stringify(x));} else console.log('✅',m); };
(async()=>{
  const b=await chromium.launch({args:['--use-gl=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist']});
  const ctx=await b.newContext({viewport:{width:1280,height:800},serviceWorkers:'block'});
  const cats=['parking','toilet','restaurant','bar','venue','pharmacy','medical','market','admin'];
  const acc=['yes','limited','no','unknown'];
  const places=[]; for(let i=0;i<1700;i++){ const c=cats[i%cats.length]; places.push({id:'osm_n'+i,cat:c,name:c+' '+i,address:'rue '+i,lat:47.4784+((i*37)%1000-500)/9000,lon:-0.5632+((i*53)%1000-500)/6000,access:acc[i%4],accessLabel:acc[i%4],al:{},hours:'Mo-Fr 09:00-18:00',details:'x',toiletsPMR:null,features:[],isAcceslibre:false,isCommunityVerified:false,webUrl:null}); }
  const tram=[],bus=[]; for(let i=0;i<40;i++) tram.push({id:'t'+i,name:'Tram '+i,lat:47.47+i*0.0005,lon:-0.56+i*0.0007,wheelchair:'yes'}); for(let i=0;i<300;i++) bus.push({id:'b'+i,name:'Bus '+i,lat:47.46+(i%30)*0.001,lon:-0.58+(i%20)*0.002,wheelchair:'unknown'});
  await ctx.addInitScript(([pl,tr,bu])=>{ try{ if(localStorage.__seeded) return; localStorage.__seeded='1'; const e={ts:Date.now()-60e3,osmPlaces:pl,osmTramStops:tr,osmBusStops:bu}; localStorage.setItem('gps_pmr_zone_v1_47.48_-0.56',JSON.stringify(e)); localStorage.setItem('gps_pmr_zone_index_v1',JSON.stringify(['47.48_-0.56'])); localStorage.setItem('gps_pmr_lastpos',JSON.stringify({lat:47.4784,lon:-0.5632,ts:Date.now()})); }catch{} },[places,tram,bus]);
    await ctx.route('**/*',async r=>{ const u=r.request().url(); if(u.startsWith('http://localhost:'+PORT)) return r.fallback(); return r.fulfill({status:200,contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:'{"version":8,"sources":{},"layers":[{"id":"bg","type":"background","paint":{"background-color":"#e8edf0"}}],"elements":[],"results":[],"features":[]}'}); });
  const p=await ctx.newPage(); const errs=[]; p.on('pageerror',e=>errs.push(e.message));
  await p.goto('http://localhost:'+PORT+'/'); await p.waitForFunction(()=>window.map&&map.getStyle(),null,{timeout:20000}); await p.waitForTimeout(4000);   // 1er chargement (remplit les caches)
  await p.addInitScript(()=>{ window.__marks={}; const t0=performance.now(); const poll=()=>{ try{ if(!__marks.pois&&typeof allPlaces!=='undefined'&&allPlaces.length>100) __marks.pois=Math.round(performance.now()); if(!__marks.mapReady&&window.map&&map.getStyle&&map.getStyle()) __marks.mapReady=Math.round(performance.now()); if(!__marks.layers&&window.map&&map.getStyle&&map.getStyle()&&map.getLayer('places-icons-parking')||false) __marks.layers=Math.round(performance.now()); }catch{} if(!(__marks.pois&&__marks.mapReady)) requestAnimationFrame(poll); }; requestAnimationFrame(poll); });
  const cdp=await ctx.newCDPSession(p); await cdp.send('Profiler.enable'); await cdp.send('Profiler.setSamplingInterval',{interval:300});
  await cdp.send('Profiler.start'); await p.reload(); await p.waitForFunction(()=>window.__marks&&__marks.pois&&__marks.mapReady,null,{timeout:20000}); await p.waitForTimeout(2500);
  const {profile}=await cdp.send('Profiler.stop');
  const m=await p.evaluate(()=>({marks:window.__marks,n:typeof allPlaces!=='undefined'?allPlaces.length:null,nav:(()=>{const n=performance.getEntriesByType('navigation')[0];return {dcl:Math.round(n.domContentLoadedEventEnd),load:Math.round(n.loadEventEnd)};})()}));
  console.log('MARQUES',JSON.stringify(m));
  const self={}; const byId={}; profile.nodes.forEach(n=>byId[n.id]=n); profile.samples.forEach((s,k)=>{ const n=byId[s]; const key=n.callFrame.functionName+' '+n.callFrame.url.split('/').pop()+':'+n.callFrame.lineNumber; self[key]=(self[key]||0)+profile.timeDeltas[k]/1000; });
  Object.entries(self).filter(([k])=>!/^\(/.test(k)).sort((x,y)=>y[1]-x[1]).slice(0,16).forEach(([k,v])=>console.log(Math.round(v)+'ms',k));
  console.log('erreurs',errs.length); await b.close(); srv.close();
})();
