const { chromium } = require('playwright');
const TAG='feat';
const fs = require('fs');
const path = require('path');
const HTML = path.resolve('../gps-pmr.html');
const ML = path.resolve('node_modules/maplibre-gl/dist/maplibre-gl.js');
const MLCSS = path.resolve('node_modules/maplibre-gl/dist/maplibre-gl.css');

function encode(n){ n = n<0 ? ~(n<<1) : (n<<1); let s=''; while(n>=0x20){ s+=String.fromCharCode((0x20|(n&0x1f))+63); n>>=5;} return s+String.fromCharCode(n+63); }
function polyline6(pts){ let la=0,lo=0,s=''; for(const [lon,lat] of pts){ const a=Math.round(lat*1e6), b=Math.round(lon*1e6); s+=encode(a-la)+encode(b-lo); la=a; lo=b;} return s; }

const lat0=47.4784, lon0=-0.5632, k=111320, cl=Math.cos(lat0*Math.PI/180);
const P=(e,n)=>[lon0+e/(k*cl), lat0+n/k];
const route=[]; for(let e=0;e<=300;e+=10) route.push(P(e,0)); for(let n=10;n<=250;n+=10) route.push(P(300,n));


const STORE={sync:new Map(), live:new Map(), calls:[]};
const diag=[]; for(let i=0;i<=30;i++) diag.push(P(300*i/30,250*i/30));
const flat=[]; for(let n=0;n<=250;n+=10) flat.push(P(0,n)); for(let e=10;e<=300;e+=10) flat.push(P(e,250));
const safe=[]; for(let e=0;e<=150;e+=10) safe.push(P(e,0)); for(let n=10;n<=120;n+=10) safe.push(P(150,n)); for(let e=160;e<=300;e+=10) safe.push(P(e,120)); for(let n=130;n<=250;n+=10) safe.push(P(300,n));
function mans(r,len){return [{instruction:"Dirigez-vous vers l'est.",length:len*0.5,type:1,begin_shape_index:0,end_shape_index:Math.floor(r.length/2),verbal_post_transition_instruction:'Continuez.'},{instruction:'Tournez à gauche.',length:len*0.5,type:15,begin_shape_index:Math.floor(r.length/2),end_shape_index:r.length-1},{instruction:'Vous êtes arrivé.',length:0,type:4,begin_shape_index:r.length-1,end_shape_index:r.length-1}];}

async function mock(page){
  await page.route('**/*', async route_ => {
    const req=route_.request(), url=req.url();
    const json=(o,status=200)=>route_.fulfill({status,contentType:'application/json',headers:{'access-control-allow-origin':'*','access-control-allow-headers':'*'},body:JSON.stringify(o)});
    if (url.startsWith('file://')) return route_.continue();
    if (url.includes('maplibre-gl.js')) return route_.fulfill({path:ML,contentType:'application/javascript'});
    if (url.includes('maplibre-gl.css')) return route_.fulfill({path:MLCSS,contentType:'text/css'});
    if (/openfreemap|cartocdn\.com\/gl\//.test(url)) return json({version:8,glyphs:'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',sources:{},layers:[{id:'bg',type:'background',paint:{'background-color':'#e8e8e8'}}]});
    if (url.includes('mock.supabase.co')) {
      if (req.method()==='OPTIONS') return route_.fulfill({status:204,headers:{'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'*'}});
      const name=url.split('/rpc/')[1]; let b={}; try{b=JSON.parse(req.postData()||'{}');}catch{}
      STORE.calls.push(name);
      if(name==='pmr_sync_get') return json(STORE.sync.get(b.p_code)||null);
      if(name==='pmr_sync_put'){ STORE.sync.set(b.p_code,b.p_data); return route_.fulfill({status:204,headers:{'access-control-allow-origin':'*'}}); }
      if(name==='pmr_live_put'){ STORE.live.set(b.p_id,{data:b.p_data,t:Date.now()}); return route_.fulfill({status:204,headers:{'access-control-allow-origin':'*'}}); }
      if(name==='pmr_live_get'){ const r=STORE.live.get(b.p_id); return json(r?{...r.data,age_s:Math.round((Date.now()-r.t)/1000)}:null); }
      if(name==='pmr_live_stop'){ const r=STORE.live.get(b.p_id); if(r) r.data.status='stopped'; return route_.fulfill({status:204,headers:{'access-control-allow-origin':'*'}}); }
      return json({},404);
    }
    if (url.includes('overpass') || url.includes('kumi') || url.includes('mail.ru')) {
      const body=decodeURIComponent((req.postData()||'').replace(/^data=/,''));
      if (body.includes('"highway"="steps"')) return json({elements:[{type:'way',id:1,center:{lat:lat0+2/k,lon:lon0+120/(k*cl)},tags:{highway:'steps'}}]});
      return json({elements:[]});
    }
    if (url.includes('geocodage/reverse')) return json({features:[{properties:{label:'12 Rue du Test 49100 Angers',city:'Angers'}}]});
    if (url.includes('altimetrie')) { const n=(new URL(url).searchParams.get('lon')||'').split('|').length; return json({elevations:Array.from({length:n},()=>50)}); }
    if (url.includes('valhalla') && url.includes('/height')) return json({height:[]});
    if (url.includes('valhalla')) {
      let pl={}; try{pl=JSON.parse(new URL(url).searchParams.get('json'));}catch{}
      const o=(pl.costing_options&&pl.costing_options.pedestrian)||{};
      let r=route,len=550,time=420;
      if(o.shortest){r=diag;len=390;time=300;}
      else if(o.use_lit){r=safe;len=590;time=470;}
      else if(o.use_hills===0){r=flat;len=550;time=440;}
      return json({trip:{summary:{time,length:len/1000},legs:[{shape:polyline6(r),maneuvers:mans(r,len/1000)}]}});
    }
    if (url.includes('data.angers.fr')) return json(url.includes('/records')?{results:[]}:[]);
    if (url.includes('data.gouv.fr')) return json({resources:[]});
    return route_.fulfill({status:404,body:'',headers:{'access-control-allow-origin':'*'}});
  });
}
const initScript=()=>{
  localStorage.setItem('sb_url','https://mock.supabase.co'); localStorage.setItem('sb_key','sb_publishable_testkey1234567890');
  const synth={speak(){},cancel(){},getVoices:()=>[],onvoiceschanged:null};
  Object.defineProperty(window,'speechSynthesis',{value:synth,configurable:true}); window.SpeechSynthesisUtterance=function(t){this.text=t;};
};
const sleep=ms=>new Promise(r=>setTimeout(r,ms));

(async()=>{
  const browser=await chromium.launch({args:['--use-gl=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist']});
  const out={}; const errs=[];
  const mk=async(w,h,query='',hash='')=>{
    const ctx=await browser.newContext({geolocation:{latitude:lat0,longitude:lon0},permissions:['geolocation','clipboard-read','clipboard-write'],viewport:{width:w,height:h}});
    await ctx.addInitScript(initScript);
    const p=await ctx.newPage(); p.on('pageerror',e=>errs.push('PAGEERROR '+e.message)); await mock(p);
    await p.goto('file://'+HTML+query+hash); await p.waitForTimeout(3000); return {ctx,p};
  };
  // ---------- A : PC ----------
  const A=await mk(1366,768); const a=A.p;
  await a.evaluate(()=>routeTo(47.4806,-0.5600,'Gare Saint-Laud'));
  await a.waitForTimeout(7000);
  out.alts=await a.evaluate(()=>variants.list.map(v=>[v.key,Math.round(v.timeSec/60),v.lengthM,v.score,v.alerts&&v.alerts.length]));
  out.altLines=await a.evaluate(()=>map.getSource('route-alts')?map.getSource('route-alts').serialize().data.features.map(f=>f.properties.key):null);
  await a.screenshot({path:'shot_feat_alts.png'});
  await a.evaluate(()=>selectRouteVariant('short')); await a.waitForTimeout(1500);
  out.selected=await a.evaluate(()=>({k:currentRoute.variantKey,title:document.getElementById('routeTitle').textContent,lines:map.getSource('route-alts').serialize().data.features.map(f=>f.properties.key)}));
  // ---------- Synchro ----------
  await a.evaluate(()=>{ addFavorite('Domicile',47.4784,-0.5632); });
  await a.evaluate(()=>createSyncCode()); await a.waitForTimeout(1500);
  out.syncCode=await a.evaluate(()=>syncCode); out.storeSync=[...STORE.sync.values()].map(d=>d.favs.map(f=>f.name));
  await a.evaluate(()=>openSync()); await a.screenshot({path:'shot_feat_sync.png'}); await a.evaluate(()=>document.getElementById('syncDlg').close());
  const B=await mk(420,860); const b=B.p;
  await b.evaluate(c=>{ document.getElementById('syncCodeInput').value=c; return useSyncCode(); }, out.syncCode); await b.waitForTimeout(2000);
  out.bFavs=await b.evaluate(()=>favs.map(f=>f.name));
  await b.evaluate(()=>{ removeFavorite(favs[0].id); }); await b.waitForTimeout(5500);
  await a.evaluate(()=>syncNow(true)); await a.waitForTimeout(1500);
  out.aFavsAfterDelete=await a.evaluate(()=>favs.map(f=>f.name));
  // code texte
  await a.evaluate(()=>{ addFavorite('Travail',47.49,-0.55); exportTransferCode(); });
  const code=await a.evaluate(()=>document.getElementById('transferBox').value);
  await b.evaluate(c=>{ document.getElementById('transferBox').value=c; importTransferCode(); }, code);
  out.transferFavs=await b.evaluate(()=>favs.map(f=>f.name));
  // ---------- SOS + Suivi ----------
  await a.evaluate(()=>{ safety.name='Mathieu'; safety.cName='Maman'; safety.cPhone='+33612345678'; safety.baseUrl='https://exemple.test/gps-pmr.html'; persistSafety(); });
  await a.evaluate(()=>openSos()); await a.waitForTimeout(2500);
  out.sos=await a.evaluate(()=>({sms114:document.getElementById('sos114').href.slice(0,60),contact:!document.getElementById('sosContactSms').hidden,contactHref:document.getElementById('sosContactSms').href.slice(0,40),msg:document.getElementById('sosMessagePreview').textContent.slice(0,140),live:live.active,status:live.status,addr:document.getElementById('sosAddressText').textContent}));
  await a.screenshot({path:'shot_feat_sos.png'});
  const liveLink=await a.evaluate(()=>liveUrl()); out.liveLink=liveLink.slice(0,70)+'…';
  await a.evaluate(()=>closeSos());
  const q=liveLink.replace('https://exemple.test/gps-pmr.html','');
  const V=await mk(420,860,q.split('#')[0],'#'+q.split('#')[1]); const v=V.p;
  await v.waitForTimeout(2500);
  out.viewerHelp=await v.evaluate(()=>({cls:document.getElementById('viewerCard').className,title:document.getElementById('viewerTitle').textContent,line:document.getElementById('viewerLine').textContent,marker:!!document.querySelector('.maplibregl-marker')}));
  await v.screenshot({path:'shot_feat_viewer_help.png'});
  await a.evaluate(()=>{ live.status='moving'; return pushLive(); }); await v.waitForTimeout(5500);
  out.viewerMoving=await v.evaluate(()=>({cls:document.getElementById('viewerCard').className,title:document.getElementById('viewerTitle').textContent}));
  await a.evaluate(()=>{ live.status='arrived'; return pushLive(); }); await v.waitForTimeout(5500);
  out.viewerArrived=await v.evaluate(()=>({cls:document.getElementById('viewerCard').className,title:document.getElementById('viewerTitle').textContent}));
  await v.screenshot({path:'shot_feat_viewer_arrived.png'});
  await a.evaluate(()=>stopLiveShare()); await v.waitForTimeout(5500);
  out.viewerStopped=await v.evaluate(()=>document.getElementById('viewerLine').textContent);
  out.viewerHidesUi=await v.evaluate(()=>getComputedStyle(document.querySelector('.sidebar')).display);
  out.rpcCalls=[...new Set(STORE.calls)];
  console.log(JSON.stringify(out,null,1)); console.log('ERRORS',errs);
  await browser.close();
})();
