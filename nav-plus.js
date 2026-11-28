/* =====================================================================================
   nav-plus.js — GPS PMR France
   Quatre ajouts de navigation, 100 % locaux (localStorage), compatibles toute la France :
   1. Repères OSM dans les annonces (feu, passage piéton, pharmacie, boulangerie, arrêt) + côté d'arrivée
   2. Jauge de dénivelé (pente max, D+, vert / orange / rouge) + repli sur les tags OSM « incline »
   3. Aides au signalement d'obstacle en navigation (durée de validité, signal doux)
   4. Fiche d'accessibilité du lieu d'arrivée (tags OSM wheelchair…) + note personnelle locale
   Utilisable dans le navigateur (window.NavPlus) et sous Node (tests unitaires).
   Réseau : uniquement des requêtes Overpass de lecture (points de manœuvre / destination), mises en cache.
   ===================================================================================== */
(function (root, factory) {
  const api = factory(root);
  if (typeof module === "object" && module.exports) module.exports = api; else root.NavPlus = api;
})(typeof self !== "undefined" ? self : this, function (root) {
  "use strict";

  const R = 6371008.8, RAD = Math.PI / 180;
  const cfg = { storage: null, now: () => Date.now() };
  const configure = o => { Object.assign(cfg, o || {}); return api; };
  const store = () => { if (cfg.storage) return cfg.storage; try { return root.localStorage || null; } catch { return null; } };
  const jget = (k, d) => { try { const s = store(), v = s && s.getItem(k); return v ? JSON.parse(v) : d; } catch { return d; } };
  const jset = (k, v) => { try { const s = store(); if (s) s.setItem(k, JSON.stringify(v)); } catch {} };
  const norm = s => String(s == null ? "" : s).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const vec = (a, b) => [(b.lon - a.lon) * RAD * Math.cos((a.lat + b.lat) / 2 * RAD) * R, (b.lat - a.lat) * RAD * R];
  const dist = (a, b) => { const v = vec(a, b); return Math.hypot(v[0], v[1]); };
  const fr = n => String(n).replace(".", ",");

  // ===================================================================================
  // 1a. Côté d'arrivée : produit vectoriel entre le déplacement et le point de destination
  // ===================================================================================
  /** prev → cur : déplacement (position d'il y a ~10 m → position actuelle) ; dest : lieu. side = left | right | front | behind */
  function arrivalSide(prev, cur, dest) {
    const v = vec(prev, cur), d = vec(cur, dest), len = Math.hypot(v[0], v[1]);
    if (len < 1) return null;
    const cross = v[0] * d[1] - v[1] * d[0];                 // > 0 : la destination est à gauche du sens de marche
    const lateral = cross / len, along = (v[0] * d[0] + v[1] * d[1]) / len;
    let side = Math.abs(lateral) < 3 ? "front" : (lateral > 0 ? "left" : "right");
    if (along < -6) side = "behind";
    return { side, lateral: Math.round(lateral * 10) / 10, along: Math.round(along * 10) / 10 };
  }
  function arrivalPhrase(o) {
    if (!o || !o.side || o.side === "behind") return null;
    let name = String(o.name || "").split(",")[0].trim();
    if (!name || name.length > 60 || /^-?\d+[.,]\d+/.test(name)) name = "";
    const addr = /^\d/.test(name);
    const subject = o.entrance ? (name ? "L'entrée de " + name : "L'entrée") : (name ? (addr ? "Le " + name : name.charAt(0).toUpperCase() + name.slice(1)) : "Votre destination");
    const where = o.side === "left" ? "sur votre gauche" : o.side === "right" ? "sur votre droite" : "juste devant vous";
    return "Vous arrivez à destination. " + subject + " se trouve " + where + ".";
  }

  // ===================================================================================
  // 1b. Repères OSM aux intersections
  // ===================================================================================
  const LM_KEY = "gps_pmr_landmarks_v1", LM_MAX = 700, LM_R = { traffic_signals: 22, crossing: 22, pharmacy: 30, bakery: 30, bus_stop: 30 }, LM_PRI = { traffic_signals: 1, crossing: 2, pharmacy: 3, bakery: 4, bus_stop: 5 };
  let lmMem = null;
  const lmLoad = () => lmMem || (lmMem = jget(LM_KEY, {}));
  const lmSave = () => { const m = lmLoad(), ks = Object.keys(m); if (ks.length > LM_MAX) ks.sort((a, b) => (m[a].t || 0) - (m[b].t || 0)).slice(0, ks.length - LM_MAX).forEach(k => delete m[k]); jset(LM_KEY, m); };
  const lmKey = p => (+p.lat).toFixed(4) + "," + (+p.lon).toFixed(4);
  function classify(el) {
    const t = el.tags || {}, lat = el.lat != null ? el.lat : el.center && el.center.lat, lon = el.lon != null ? el.lon : el.center && el.center.lon;
    if (lat == null || lon == null) return null;
    let kind = null;
    if (t.highway === "traffic_signals") kind = "traffic_signals";
    else if (t.highway === "crossing" || t.railway === "crossing" ? t.highway === "crossing" : false) kind = "crossing";
    else if (t.amenity === "pharmacy") kind = "pharmacy";
    else if (t.shop === "bakery") kind = "bakery";
    else if (t.highway === "bus_stop") kind = "bus_stop";
    return kind ? { kind, lat, lon, name: String(t.name || "").slice(0, 40) } : null;
  }
  function parseLandmarks(json) { return ((json && json.elements) || []).map(classify).filter(Boolean); }
  function landmarkQuery(points) {
    const parts = points.map(p => { const a = `(around:30,${(+p.lat).toFixed(5)},${(+p.lon).toFixed(5)})`; return `node["highway"~"^(traffic_signals|crossing|bus_stop)$"]${a};nwr["amenity"="pharmacy"]${a};nwr["shop"="bakery"]${a};`; });
    return `[out:json][timeout:15];(${parts.join("")});out center qt;`;
  }
  /** Charge (réseau si besoin, sinon cache local) les repères autour des points de manœuvre. overpass(q) → JSON */
  let extras = [];
  /** Repères déjà chargés ailleurs dans l'appli (passages piétons, pharmacies…) : [{kind,lat,lon,name}] */
  const setExtras = list => { extras = (list || []).filter(e => e && LM_PRI[e.kind] && isFinite(e.lat) && isFinite(e.lon)).slice(0, 4000); };
  async function ensureLandmarks(points, overpass) {
    const m = lmLoad(), now = cfg.now();
    const todo = points.filter(p => !m[lmKey(p)]).slice(0, 60);
    if (todo.length && overpass) {
      for (let i = 0; i < todo.length; i += 25) {
        const batch = todo.slice(i, i + 25);
        let json = null; try { json = await overpass(landmarkQuery(batch)); } catch { json = null; }
        if (!json) continue;                                                     // échec réseau : pas de cache négatif
        const all = parseLandmarks(json);
        batch.forEach(p => { m[lmKey(p)] = { t: now, l: all.filter(l => dist(p, l) <= 40).map(l => [l.kind, +l.lat.toFixed(6), +l.lon.toFixed(6), l.name]) }; });
      }
      lmSave();
    }
  }
  function nearLandmarks(p) {
    const e = lmLoad()[lmKey(p)], out = e ? e.l.map(a => ({ kind: a[0], lat: a[1], lon: a[2], name: a[3] })) : [];
    extras.forEach(x => { if (dist(p, x) <= 40) out.push(x); });
    return out;
  }
  // Abscisse curviligne d'un point sur le tracé [lon,lat]
  function alongOf(coords, pt) {
    let best = { off: Infinity, along: 0 }, cum = 0;
    for (let i = 0; i < coords.length - 1; i++) {
      const a = { lat: coords[i][1], lon: coords[i][0] }, b = { lat: coords[i + 1][1], lon: coords[i + 1][0] };
      const ab = vec(a, b), ap = vec(a, pt), l2 = ab[0] * ab[0] + ab[1] * ab[1];
      const t = l2 > 0 ? Math.min(1, Math.max(0, (ap[0] * ab[0] + ap[1] * ab[1]) / l2)) : 0;
      const d = Math.hypot(ap[0] - t * ab[0], ap[1] - t * ab[1]);
      if (d < best.off) best = { off: d, along: cum + t * Math.sqrt(l2) };
      cum += Math.sqrt(l2);
    }
    return best;
  }
  /** Meilleur repère pour la manœuvre en P (sur le tracé). → { kind, pre?, post? } ou null */
  function pickLandmark(P, coords) {
    const cands = nearLandmarks(P).filter(l => dist(P, l) <= LM_R[l.kind]).sort((a, b) => LM_PRI[a.kind] - LM_PRI[b.kind] || dist(P, a) - dist(P, b));
    const l = cands[0]; if (!l) return null;
    if (l.kind === "traffic_signals") return { kind: l.kind, pre: "au feu tricolore" };
    if (l.kind === "pharmacy") return { kind: l.kind, pre: "au niveau de la pharmacie" };
    if (l.kind === "bakery") return { kind: l.kind, pre: "au niveau de la boulangerie" };
    if (l.kind === "bus_stop") return { kind: l.kind, pre: l.name ? "à l'arrêt " + l.name : "à l'arrêt de bus" };
    if (l.kind === "crossing") {
      const dA = coords && coords.length > 1 ? alongOf(coords, l).along - alongOf(coords, P).along : 0;
      if (dA < -4) return { kind: l.kind, post: "juste après le passage piéton" };
      if (dA > 4) return { kind: l.kind, post: "juste avant le passage piéton" };
      return { kind: l.kind, pre: "au passage piéton" };
    }
    return null;
  }

  /** Insère le repère juste après « tournez à droite/gauche » : « …tournez à droite au feu tricolore sur la rue Tarin » */
  function decorate(text, lm) {
    const phrase = lm && (lm.pre || lm.post);
    if (!text || !phrase || text.indexOf(phrase) >= 0) return text;
    const m = /^([^.!?]*?\b(?:tournez|tourner)\b[^.!?]*?\b(?:droite|gauche)\b)([\s\S]*)$/i.exec(text);
    return m ? m[1] + " " + phrase + m[2] : text;
  }

  // ===================================================================================
  // 2. Dénivelé : pente max, D+, niveau fauteuil
  // ===================================================================================
  const SLOPE_LV = {
    green: { ico: "🟢", label: "Plat / pente douce", advice: "Sans effort particulier", color: "#137333" },
    orange: { ico: "🟠", label: "Pente modérée", advice: "Effort nécessaire", color: "#b45309" },
    red: { ico: "🔴", label: "Pente forte", advice: "Assistance recommandée", color: "#c5221f" }
  };
  const slopeLevel = pct => pct < 4 ? "green" : pct <= 6 ? "orange" : "red";
  /** ds : distances cumulées (m), zs : altitudes (m). Pente max sur ~40 m glissants (lissée), D+ / D−. */
  function slopeStats(ds, zs) {
    const n = ds && zs ? Math.min(ds.length, zs.length) : 0;
    if (n < 3 || !(ds[n - 1] > 20)) return null;
    const spacing = (ds[n - 1] - ds[0]) / (n - 1);
    // Lissage léger seulement si les points sont rapprochés (bruit du MNT) ; sinon on garde la mesure telle quelle
    const sm = spacing < 25 ? zs.slice(0, n).map((z, i) => (zs[Math.max(0, i - 1)] + z + zs[Math.min(n - 1, i + 1)]) / 3) : zs.slice(0, n);
    const k = Math.max(1, Math.ceil(40 / Math.max(1, spacing)));
    let max = 0;
    for (let i = 0; i + k < n; i++) { const dd = ds[i + k] - ds[i]; if (dd >= 15) max = Math.max(max, Math.abs((sm[i + k] - sm[i]) / dd) * 100); }
    let up = 0, down = 0;
    for (let i = 1; i < n; i++) { const d = sm[i] - sm[i - 1]; if (d > 0.3) up += d; else if (d < -0.3) down -= d; }
    const maxPct = Math.round(max * 10) / 10;
    return { maxPct, ascent: Math.round(up), descent: Math.round(down), level: slopeLevel(maxPct), total: ds[n - 1] };
  }
  function gaugeHTML(st, prof) {
    if (!st) return "";
    const lv = SLOPE_LV[st.level], pos = Math.min(100, Math.max(0, st.maxPct * 10));
    let spark = "";
    if (prof && prof.zs && prof.zs.length > 2) {
      const zs = prof.zs, mn = Math.min(...zs), mx = Math.max(...zs), rg = Math.max(2, mx - mn);
      spark = '<svg class="sg-spark" viewBox="0 0 100 24" preserveAspectRatio="none" aria-hidden="true" focusable="false"><polyline fill="none" stroke="currentColor" stroke-width="1.6" points="' +
        zs.map((z, i) => (i * 100 / (zs.length - 1)).toFixed(1) + "," + (22 - (z - mn) / rg * 20).toFixed(1)).join(" ") + '"/></svg>';
    }
    const txt = `Dénivelé : pente maximale estimée ${fr(st.maxPct)} %, dénivelé positif ${st.ascent} m. ${lv.label} : ${lv.advice.toLowerCase()}.`;
    return `<div class="sg sg-${st.level}" role="img" aria-label="${esc(txt)}">` +
      `<div class="sg-head"><b>⛰️ Dénivelé</b><span class="sg-tag" style="--sg:${lv.color}">${lv.ico} ${esc(lv.label)}</span></div>` +
      `<div class="sg-bar" aria-hidden="true"><i class="g"></i><i class="o"></i><i class="r"></i><u style="left:${pos}%"></u></div>` +
      `<div class="sg-scale" aria-hidden="true"><span>0 %</span><span>4 %</span><span>6 %</span><span>10 %+</span></div>` +
      `<div class="sg-foot"><span>Pente max <b>${fr(st.maxPct)} %</b></span><span>D+ <b>${st.ascent} m</b> · D− <b>${st.descent} m</b></span></div>` +
      `<div class="sg-adv">♿ Fauteuil : ${lv.ico} ${esc(lv.advice)}</div>${spark}</div>`;
  }
  // Repli : tags OSM « incline » (8 %, -6 %, 10°) sur les tronçons de la route
  function inclineParse(v) {
    if (v == null) return null; const s = String(v).trim().toLowerCase();
    let m = /^(-?\d+(?:[.,]\d+)?)\s*%$/.exec(s); if (m) return Math.abs(parseFloat(m[1].replace(",", ".")));
    m = /^(-?\d+(?:[.,]\d+)?)\s*°$/.exec(s); if (m) return Math.round(Math.abs(Math.tan(parseFloat(m[1].replace(",", ".")) * RAD)) * 1000) / 10;
    return null;
  }
  function inclineQuery(coords) {
    const step = Math.max(1, Math.floor((coords.length - 1) / 40)), pts = [];
    for (let i = 0; i < coords.length; i += step) pts.push(coords[i][1].toFixed(5) + "," + coords[i][0].toFixed(5));
    return `[out:json][timeout:15];way["incline"]["highway"](around:18,${pts.join(",")});out tags center qt;`;
  }
  function inclineList(json) {
    return ((json && json.elements) || []).map(e => ({ pct: inclineParse(e.tags && e.tags.incline), name: (e.tags && (e.tags.name || e.tags.ref)) || "" })).filter(x => x.pct != null && x.pct > 0).sort((a, b) => b.pct - a.pct);
  }
  function inclineHTML(list) {
    if (!list.length) return `<div class="sg sg-unk" role="note"><div class="sg-head"><b>⛰️ Dénivelé</b><span class="sg-tag" style="--sg:#5f6368">⚪ Non disponible</span></div><div class="sg-adv">Altimétrie indisponible et aucun tronçon marqué « incline » dans OpenStreetMap : restez attentif aux pentes.</div></div>`;
    const top = list[0], lv = slopeLevel(top.pct), L = SLOPE_LV[lv];
    return `<div class="sg sg-${lv}" role="note"><div class="sg-head"><b>⛰️ Dénivelé</b><span class="sg-tag" style="--sg:${L.color}">${L.ico} ${esc(L.label)}</span></div>` +
      `<div class="sg-adv">⚠️ Altimétrie indisponible. Pente signalée dans OpenStreetMap : <b>${fr(top.pct)} %</b>${top.name ? " (" + esc(top.name) + ")" : ""}${list.length > 1 ? " — " + (list.length - 1) + " autre(s) tronçon(s) en pente" : ""}. ${esc(L.advice)}.</div></div>`;
  }

  // ===================================================================================
  // 3. Obstacles en navigation : durée de validité, signal doux
  // ===================================================================================
  const OBS_TTL_KEY = "gps_pmr_obs_ttl";
  const OBS_CHOICES = [
    { id: "block", cat: "Trottoir bloqué / travaux", ico: "🚧", label: "Trottoir bloqué / Travaux" },
    { id: "curb", cat: "Bateau de trottoir obstrué / marche", ico: "⛔", label: "Bateau de trottoir obstrué / Marche" },
    { id: "lift", cat: "Ascenseur / rampe hors service", ico: "🛗", label: "Ascenseur / Rampe hors service" }
  ];
  const OBS_TTLS = [{ days: 1, label: "24 h" }, { days: 7, label: "7 jours" }, { days: 3650, label: "Permanent" }];
  function obsTtl() { try { const s = store(), v = s && +s.getItem(OBS_TTL_KEY); return OBS_TTLS.some(t => t.days === v) ? v : 1; } catch { return 1; } }
  function setObsTtl(d) { if (!OBS_TTLS.some(t => t.days === +d)) return; try { const s = store(); if (s) s.setItem(OBS_TTL_KEY, String(d)); } catch {} }
  function softCue() {
    try { if (root.navigator && root.navigator.vibrate) root.navigator.vibrate([25, 50, 25]); } catch {}
    try {
      const AC = root.AudioContext || root.webkitAudioContext; if (!AC) return;
      const c = softCue._c || (softCue._c = new AC()), o = c.createOscillator(), g = c.createGain();
      o.type = "sine"; o.frequency.value = 660; g.gain.value = 0.0001; o.connect(g); g.connect(c.destination);
      const t = c.currentTime; g.gain.exponentialRampToValueAtTime(0.05, t + 0.03); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.22); o.start(t); o.stop(t + 0.25);
    } catch {}
  }

  // ===================================================================================
  // 4. Fiche d'accessibilité du lieu + note locale
  // ===================================================================================
  const A11Y = {
    yes: { cls: "yes", ico: "🟢", label: "Entrée accessible en fauteuil" },
    limited: { cls: "limited", ico: "🟠", label: "Accessibilité limitée" },
    no: { cls: "no", ico: "🔴", label: "Non accessible en fauteuil" },
    unknown: { cls: "unknown", ico: "⚪", label: "Accessibilité non renseignée" }
  };
  function a11yFromTags(t) {
    t = t || {}; const wc = String(t.wheelchair || "").toLowerCase();
    const level = wc === "yes" || wc === "designated" ? "yes" : wc === "limited" ? "limited" : wc === "no" ? "no" : "unknown";
    const lines = [];
    if (t["wheelchair:description"]) lines.push(String(t["wheelchair:description"]).slice(0, 200));
    if (t["toilets:wheelchair"] === "yes") lines.push("Toilettes accessibles PMR");
    else if (t["toilets:wheelchair"] === "no") lines.push("Toilettes non accessibles PMR");
    if (t.ramp === "yes" || t["ramp:wheelchair"] === "yes" || t["wheelchair:ramp"] === "yes") lines.push("Rampe d'accès");
    else if (t.ramp === "no") lines.push("Pas de rampe");
    return { level, ...A11Y[level], lines, name: t.name || "" };
  }
  /** Lieu déjà chargé par l'appli (access / details / al / toiletsPMR) */
  function a11yFromPlace(p) {
    const level = p && A11Y[p.access] ? p.access : "unknown", lines = [];
    if (p && p.details) lines.push(String(p.details).slice(0, 200));
    if (p && p.al && p.al.ramp) lines.push("Rampe d'accès");
    if (p && p.toiletsPMR === "yes") lines.push("Toilettes accessibles PMR");
    return { level, ...A11Y[level], lines, name: (p && p.name) || "" };
  }
  function destQuery(lat, lon) { const a = `(around:35,${(+lat).toFixed(5)},${(+lon).toFixed(5)})`; return `[out:json][timeout:12];(nwr["name"]${a};nwr["wheelchair"]${a};);out tags center qt;`; }
  function pickDest(json, dest) {
    const els = ((json && json.elements) || []).filter(e => e.tags);
    const dn = norm(dest.name), score = e => {
      const la = e.lat != null ? e.lat : e.center && e.center.lat, lo = e.lon != null ? e.lon : e.center && e.center.lon;
      const d = la == null ? 999 : dist(dest, { lat: la, lon: lo }), en = norm(e.tags.name);
      let s = -d; if (dn && en && (dn.includes(en) || en.includes(dn))) s += 200; if (e.tags.wheelchair) s += 25; if (!/^(shop|amenity|tourism|office|leisure)$/.test(Object.keys(e.tags).find(k => /^(shop|amenity|tourism|office|leisure)$/.test(k)) || "")) s -= 30; return s;
    };
    return els.sort((a, b) => score(b) - score(a))[0] || null;
  }
  const A11_KEY = "gps_pmr_a11y_v1", A11_TTL = 30 * 864e5;
  const a11Key = (lat, lon) => (+lat).toFixed(4) + "," + (+lon).toFixed(4);
  function a11yCached(lat, lon) { const e = jget(A11_KEY, {})[a11Key(lat, lon)]; return e && cfg.now() - e.t < A11_TTL ? e.r : null; }
  /** Tags OSM du lieu : cache local 30 jours ; overpass(q) → JSON. Retourne null si réseau indisponible. */
  async function lookupPlace(dest, overpass) {
    const c = a11yCached(dest.lat, dest.lon); if (c) return c;
    if (!overpass) return null;
    let json = null; try { json = await overpass(destQuery(dest.lat, dest.lon)); } catch {}
    if (!json) return null;
    const el = pickDest(json, dest), r = el ? a11yFromTags(el.tags) : { ...a11yFromTags({}), name: "" };
    const m = jget(A11_KEY, {}); m[a11Key(dest.lat, dest.lon)] = { t: cfg.now(), r };
    const ks = Object.keys(m); if (ks.length > 200) ks.sort((a, b) => m[a].t - m[b].t).slice(0, ks.length - 200).forEach(k => delete m[k]);
    jset(A11_KEY, m); return r;
  }
  const reset = () => { lmMem = null; extras = []; };
  // Notes personnelles (clé = position arrondie à ~11 m)
  const NOTE_KEY = "gps_pmr_place_notes_v1";
  const noteKey = (lat, lon) => (+lat).toFixed(4) + "," + (+lon).toFixed(4);
  const Notes = {
    get(lat, lon) { const n = jget(NOTE_KEY, {})[noteKey(lat, lon)]; return n ? n.note : ""; },
    set(lat, lon, name, note) { const m = jget(NOTE_KEY, {}), k = noteKey(lat, lon); note = String(note || "").trim().slice(0, 300); if (!note) delete m[k]; else m[k] = { note, name: String(name || "").slice(0, 80), lat: +lat, lon: +lon, ts: cfg.now() }; jset(NOTE_KEY, m); return note; },
    remove(lat, lon) { const m = jget(NOTE_KEY, {}); delete m[noteKey(lat, lon)]; jset(NOTE_KEY, m); },
    list() { return Object.values(jget(NOTE_KEY, {})).sort((a, b) => b.ts - a.ts); },
    clear() { try { const s = store(); if (s) s.removeItem(NOTE_KEY); } catch {} }
  };
  // Export des données locales de l'utilisateur (JSON) — rien n'est envoyé
  const EXPORT_KEYS = ["gps_pmr_habits_v1", NOTE_KEY, "angers_local_obstacles_v1", "gps_pmr_favs_v1", "gps_pmr_hist_v1", "gps_pmr_cities_v1", OBS_TTL_KEY];
  function exportData() {
    const out = { app: "GPS PMR — France", exportedAt: new Date(cfg.now()).toISOString(), data: {} };
    EXPORT_KEYS.forEach(k => { try { const s = store(), v = s && s.getItem(k); if (v != null) out.data[k] = JSON.parse(v); } catch {} });
    return out;
  }

  const api = {
    configure, reset, arrivalSide, arrivalPhrase, decorate, setExtras, a11yCached, lookupPlace,
    classify, parseLandmarks, landmarkQuery, ensureLandmarks, nearLandmarks, pickLandmark, alongOf,
    slopeStats, slopeLevel, gaugeHTML, inclineParse, inclineQuery, inclineList, inclineHTML, SLOPE_LV,
    OBS_CHOICES, OBS_TTLS, obsTtl, setObsTtl, softCue,
    a11yFromTags, a11yFromPlace, destQuery, pickDest, Notes, exportData, EXPORT_KEYS, dist
  };
  return api;
});
