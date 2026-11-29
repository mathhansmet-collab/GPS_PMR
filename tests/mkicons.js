const { chromium } = require('playwright');
const art = (rounded) => `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024">
<defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2f8cff"/><stop offset="1" stop-color="#0062d6"/></linearGradient></defs>
${rounded ? '<rect width="1024" height="1024" rx="230" fill="url(#g)"/>' : '<rect width="1024" height="1024" fill="url(#g)"/>'}
<circle cx="512" cy="512" r="300" fill="#fff" fill-opacity="0.16"/>
<path d="M512 222 L706 742 L512 636 L318 742 Z" fill="#fff" stroke="#fff" stroke-width="22" stroke-linejoin="round"/></svg>`;
(async()=>{
  const b=await chromium.launch(); const out='../icons/';
  for (const [name,size,rounded,transparent] of [['icon-192.png',192,true,true],['icon-512.png',512,true,true],['icon-maskable-512.png',512,false,false],['apple-touch-icon.png',180,false,false]]) {
    const p=await b.newPage({viewport:{width:size,height:size}});
    await p.setContent(`<body style="margin:0;background:transparent"><div style="width:${size}px;height:${size}px">${art(rounded).replace('width="1024" height="1024"',`width="${size}" height="${size}"`)}</div></body>`);
    await p.screenshot({path:out+name, omitBackground:transparent}); await p.close();
  }
  await b.close();
})();
