// Barre à 3 boutons + panneau « Options d'affichage » (PC et mobile)
const { chromium } = require('playwright'); const http=require('http'), fs=require('fs'), path=require('path');
const S=path.resolve('..'), ROOT='/tmp/deploy71', PORT=8796, SHOT=process.env.SHOT==='1';
fs.rmSync(ROOT,{recursive:true,force:true}); fs.mkdirSync(ROOT+'/icons',{recursive:true});
fs.copyFileSync(S+'/gps-pmr.html',ROOT+'/index.html'); fs.copyFileSync(S+'/pwa/sw.js',ROOT+'/sw.js'); fs.copyFileSync(S+'/pwa/manifest.json',ROOT+'/manifest.json');
for(const f of fs.readdirSync(S)) if(/\.js$/.test(f)&&!/^(sw)\.js$/.test(f)) fs.copyFileSync(S+'/'+f,ROOT+'/'+f);
fs.cpSync(S+'/vendor',ROOT+'/vendor',{recursive:true}); for(const f of fs.readdirSync(S+'/icons')) fs.copyFileSync(S+'/icons/'+f,ROOT+'/icons/'+f);
const T={'.html':'text/html','.js':'text/javascript','.json':'application/json','.png':'image/png','.css':'text/css'};
const srv=http.createServer((q,r)=>{ const u=decodeURIComponent(q.url.split('?')[0]); const f=path.join(ROOT,u==='/'?'index.html':u); if(!fs.existsSync(f)||fs.statSync(f).isDirectory()){r.writeHead(404);return r.end();} r.writeHead(200,{'content-type':T[path.extname(f)]||'text/plain'}); fs.createReadStream(f).pipe(r); }).listen(PORT);
let fails=0; const ok=(c,m,x)=>{ if(!c){fails++;console.log('❌',m,x===undefined?'':JSON.stringify(x));} else console.log('✅',m); };
(async()=>{
  const b=await chromium.launch({args:['--use-gl=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist']});
  const poly=(x,y,w,h)=>({type:'Feature',properties:{},geometry:{type:'Polygon',coordinates:[[[x,y],[x+w,y],[x+w,y+h],[x,y+h],[x,y]]]}});
  const line=(x,y,x2,y2)=>({type:'Feature',properties:{},geometry:{type:'LineString',coordinates:[[x,y],[x2,y2]]}});
  const gj=f=>({type:'geojson',data:{type:'FeatureCollection',features:f}});
  const STYLE={version:8,sources:{a:gj([poly(-0.57,47.47,0.004,0.002)]),b:gj([line(-0.57,47.472,-0.56,47.472)])},layers:[
    {id:'background',type:'background',paint:{'background-color':'#fafaf8'}},
    {id:'park_national_park',type:'fill',source:'a',paint:{'fill-color':'rgba(234,241,233,0.5)'}},
    {id:'landuse_residential',type:'fill',source:'a',paint:{'fill-color':'rgba(237,237,237,0.5)'}},
    {id:'water',type:'fill',source:'a',paint:{'fill-color':'#d4dadc'}},
    {id:'water_shadow',type:'fill',source:'a',paint:{'fill-color':'transparent'}},
    {id:'waterway',type:'line',source:'b',paint:{'line-color':'#d1dbdf'}},
    {id:'road_minor_case',type:'line',source:'b',paint:{'line-color':'#e6e6e6'}},
    {id:'road_minor_fill',type:'line',source:'b',paint:{'line-color':'#fdfdfd'}},
    {id:'road_path',type:'line',source:'b',paint:{'line-color':'#d5d5d5'}},
    {id:'tunnel_path',type:'line',source:'b',paint:{'line-color':'#d5d5d5'}},
    {id:'building',type:'fill',source:'a',paint:{'fill-color':'#dfdfdf'}},
    {id:'building-top',type:'fill',source:'a',paint:{'fill-color':'#ededed'}},
    {id:'roadname_minor',type:'symbol',source:'b',paint:{'text-color':'#838383'}},
    {id:'place_town',type:'symbol',source:'b',paint:{'text-color':'#697b89'}},
    {id:'place_country_1',type:'symbol',source:'b',paint:{'text-color':'#8a99a4'}},
    {id:'watername_lake',type:'symbol',source:'b',paint:{'text-color':'#7a96a0'}},
    {id:'poi_park',type:'symbol',source:'b',paint:{'text-color':'#7d9c83'}}]};
  const ctx=await b.newContext({viewport:{width:1100,height:760}});
  await ctx.route('**/*',async r=>{ const u=r.request().url(); if(u.startsWith('http://localhost:'+PORT)) return r.fallback(); if(/positron-gl-style/.test(u)) return r.fulfill({status:200,contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:JSON.stringify(STYLE)}); return r.fulfill({status:200,contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:'{"results":[],"elements":[],"features":[]}'}); });
  const p=await ctx.newPage(); const errs=[]; p.on('pageerror',e=>errs.push(e.message));
  await p.goto('http://localhost:'+PORT+'/'); await p.waitForFunction(()=>window.map&&map.getLayer&&map.getLayer('park_national_park'),null,{timeout:20000}); await p.waitForTimeout(1500);
  const G=(id,pr)=>p.evaluate(([id,pr])=>map.getPaintProperty(id,pr),[id,pr]);
  const lum=c=>{ const f=v=>{ v/=255; return v<=.03928?v/12.92:Math.pow((v+.055)/1.055,2.4); }; return .2126*f(c[0])+.7152*f(c[1])+.0722*f(c[2]); };
  const hex=h=>[1,3,5].map(i=>parseInt(h.slice(i,i+2),16)); const ratio=(a,b)=>{ const x=lum(a),y=lum(b); return (Math.max(x,y)+.05)/(Math.min(x,y)+.05); };
  const over=(rgba,bg)=>{ const m=rgba.match(/[\d.]+/g).map(Number); return [0,1,2].map(i=>m[i]*m[3]+bg[i]*(1-m[3])); };
  const bg=hex('#fafaf8');
  const park=await G('park_national_park','fill-color'), water=await G('water','fill-color');
  ok(/rgba\(186, ?222, ?178/.test(String(park))||String(park).includes('186'),'parcs : vert plus marqué',park);
  const pr1=ratio(over('rgba(234,241,233,0.5)',bg),bg), pr2=ratio(over(String(park).includes('rgba')?park.replace(/ /g,''):'rgba(186,222,178,0.62)',bg),bg);
  ok(pr2>pr1*1.1,'parc / fond : contraste augmenté ('+pr1.toFixed(2)+' → '+pr2.toFixed(2)+')');
  const wr=ratio(hex(String(water)),bg); const w0=ratio(hex('#d4dadc'),bg); ok(wr>=1.4&&wr>w0*1.1,'eau : contraste fond '+w0.toFixed(2)+' → '+wr.toFixed(2),[w0,wr]);
  ok(await G('waterway','line-color')==='#86bfe0','cours d\'eau renforcés');
  ok(await G('landuse_residential','fill-color')==='rgba(237,237,237,0.5)','zones résidentielles inchangées (pas de sur-saturation)');
  ok(await G('water_shadow','fill-color')==='transparent','ombre d\'eau inchangée');
  ok(await G('road_minor_case','line-color')==='#c4cad1'&&await G('road_minor_fill','line-color')==='#fdfdfd','liseré des routes plus net, chaussée inchangée');
  const w=await G('road_path','line-width'), da=await G('road_path','line-dasharray');
  ok(await G('road_path','line-color')==='#6b7684'&&Array.isArray(w)&&JSON.stringify(da)==='[1.4,1.1]','trottoirs/chemins : gris foncé, plus épais, pointillés');
  ok(await G('tunnel_path','line-color')==='#6b7684'&&(await G('tunnel_path','line-dasharray'))===undefined,'chemins en tunnel renforcés (sans pointillés)');
  ok(await G('building','fill-color')==='#d0d4da'&&await G('building-top','fill-color')==='#e1e4e8','bâtiments : gris un peu plus soutenu');
  const tc=await Promise.all([['roadname_minor'],['place_town'],['watername_lake'],['poi_park']].map(([i])=>G(i,'text-color')));
  const rr=tc.map(c=>ratio(hex(c),[255,255,255])); ok(rr.every(v=>v>=7),'noms (rues, villes, lacs, parcs) : contraste ≥ 7:1 sur blanc (AAA)',rr.map(v=>+v.toFixed(2)));
  ok(await G('place_country_1','text-color')==='#8a99a4','étiquettes pays/continents inchangées');
  // --- bouton + retour au rendu standard
  await p.click('#settingsBtn'); await p.waitForTimeout(300);
  ok(await p.evaluate(()=>document.getElementById('mapContrastBtn').getAttribute('aria-pressed')==='true'&&document.getElementById('mapContrastBtn').getBoundingClientRect().height>=48),'bouton « Fond de carte contrasté » dans Options, actif, ≥ 48 px');
  await p.click('#mapContrastBtn'); await p.waitForTimeout(400);
  ok(await G('park_national_park','fill-color')==='rgba(234,241,233,0.5)'&&await G('road_path','line-color')==='#d5d5d5'&&await G('roadname_minor','text-color')==='#838383'&&await G('building','fill-color')==='#dfdfdf','désactivé → rendu standard restauré');
  ok(await p.evaluate(()=>document.getElementById('mapContrastBtn').getAttribute('aria-pressed')==='false'&&localStorage.getItem('gps_pmr_map_contrast')==='off'),'état mémorisé (off)');
  await p.click('#mapContrastBtn'); await p.waitForTimeout(400);
  ok(await G('water','fill-color')==='#a6d1ea','réactivé → rendu contrasté');
  // --- rechargement du style (changement de fond / repli hors-ligne)
  await p.evaluate(STYLE=>{ map.setStyle(STYLE); },STYLE); await p.waitForTimeout(1500);
  ok(await G('road_path','line-color')==='#6b7684','après rechargement du style : réappliqué');
  // --- persistance
  await p.click('#mapContrastBtn'); await p.waitForTimeout(300); await p.reload(); await p.waitForFunction(()=>window.map&&map.getLayer&&map.getLayer('road_path'),null,{timeout:20000}); await p.waitForTimeout(1200);
  ok(await G('road_path','line-color')==='#d5d5d5','préférence « standard » conservée après rechargement');
  ok(!errs.length,'aucune erreur JS',errs);
  await ctx.close();
  await b.close(); srv.close(); console.log(fails?('ÉCHECS: '+fails):'f71 OK'); process.exit(fails?1:0);
})();
