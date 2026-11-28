/* =====================================================================================
   route-clean.js — GPS PMR France
   Nettoie les itinéraires piéton / fauteuil dès leur calcul :
   1. Vrais noms de rues à la place de « dans l'allée », « sur le chemin », « sur le trottoir »…
        Niveau 1 (local) : entités MapLibre déjà chargées + cache persistant des noms OSM (Overpass)
        Niveau 2 : API Adresse (reverse, type=street) en parallèle, avec cache localStorage par grille (via StreetVoice)
   2. Suppression / fusion des micro-manœuvres de trottoir (« Gardez la gauche » à 5 m d'un passage piéton…)
        en recalculant distance et durée de l'étape qui les absorbe.
   3. Reformulation « Tournez à gauche sur la rue Larevellière », abréviations développées (via StreetVoice).
   Utilisable dans le navigateur (window.RouteClean) et sous Node (tests).
   ===================================================================================== */
(function (root, factory) {
  const api = factory(root);
  if (typeof module === "object" && module.exports) module.exports = api; else root.RouteClean = api;
})(typeof self !== "undefined" ? self : this, function (root) {
  "use strict";

  const cfg = {
    SV: null,                 // StreetVoice (cleanName, onto, directStreet, reverseStreet, geoEnabled)
    storage: null, now: () => Date.now(),
    local: null,              // (lat, lon) → nom | "" : entités de carte déjà chargées (synchrone)
    overpass: null,           // (requête) → Promise<JSON> | null
    online: () => { try { return root.navigator ? root.navigator.onLine !== false : true; } catch { return true; } },
    maxMicro: 25, nameRadius: 25, ahead: 17, concurrency: 4
  };
  const configure = o => { Object.assign(cfg, o || {}); return api; };
  const SV = () => cfg.SV || root.StreetVoice || null;
  const store = () => { if (cfg.storage) return cfg.storage; try { return root.localStorage || null; } catch { return null; } };
  const R = 6371008.8, RAD = Math.PI / 180;
  const norm = s => String(s == null ? "" : s).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
  const hav = (la1, lo1, la2, lo2) => { const dLa = (la2 - la1) * RAD, dLo = (lo2 - lo1) * RAD, a = Math.sin(dLa / 2) ** 2 + Math.cos(la1 * RAD) * Math.cos(la2 * RAD) * Math.sin(dLo / 2) ** 2; return 2 * R * Math.asin(Math.min(1, Math.sqrt(a))); };

  // ---------- Reconnaissance des instructions génériques ----------
  const GEN_WORDS = "allée|allee|allées|chemin|chemins|trottoir|passerelle|sentier|piste cyclable|piste|voie piétonne|voie pietonne|cheminement|passage piéton|passage pieton|traversée|traversee";
  const GEN_TAIL = new RegExp("(?:\\s+pour\\s+prendre|\\s+(?:dans|sur|vers|par|via))\\s+(?:l['’]\\s*|le\\s+|la\\s+|les\\s+|un\\s+|une\\s+)?(?:" + GEN_WORDS + ")(?:\\s+[^.,;]*)?$", "i");
  const GEN_ANY = new RegExp("(?:\\bpour\\s+prendre|\\b(?:dans|sur|vers|par|via)|\\bprenez|\\bempruntez)\\s+(?:l['’]\\s*|le\\s+|la\\s+|les\\s+|un\\s+|une\\s+)?(?:" + GEN_WORDS + ")\\b", "i");
  const GEN_NAME = new RegExp("^(?:" + GEN_WORDS + "|voie|passage|escalier|rampe)$", "i");
  const isArrival = s => !!s && (s.type === 4 || s.type === 5 || s.type === 6);
  const isTransit = s => !!(s && (s.transit || s.alightStop || s.mm));
  const isRound = s => !!s && (s.type === 26 || s.type === 27 || /rond[- ]point|giratoire/i.test(s.instruction || ""));
  const SPECIAL = /escalier|ascenseur|rampe|traverse|traversée|passage pour piétons|bateau|ferry|bus|tram|métro/i;

  function stepName(step) {
    const sv = SV(); if (!step) return "";
    let n = "";
    try { n = sv ? sv.directStreet(step) : (step.street || ""); } catch { n = step.street || ""; }
    return n && !GEN_NAME.test(n.trim()) ? n : "";
  }
  /** L'étape a-t-elle besoin d'un vrai nom de rue ? */
  function needsName(step) {
    if (!step || !step.instruction || isArrival(step) || isTransit(step) || isRound(step)) return false;
    if (GEN_ANY.test(step.instruction)) return true;
    return !stepName(step) && /(?:tournez|prenez|gardez|continuez|poursuivez|marchez|roulez|suivez)/i.test(step.instruction) && !/sur\s+[A-ZÀ-ÖØ-Ý0-9]/.test(step.instruction);
  }

  // ---------- Géométrie ----------
  /** Point situé ~17 m après le début du tronçon (sans dépasser sa fin) */
  function pointAfter(coords, step, metres) {
    if (!coords || coords.length < 2) return null;
    const i0 = Math.max(0, Math.min(coords.length - 1, Math.floor(step.beginIdx || 0)));
    const iEnd = Math.max(i0, Math.min(coords.length - 1, Math.floor(step.endIdx != null ? step.endIdx : coords.length - 1)));
    let len = 0; for (let k = i0; k < iEnd; k++) len += hav(coords[k][1], coords[k][0], coords[k + 1][1], coords[k + 1][0]);
    const want = Math.min(metres == null ? cfg.ahead : metres, len > 0 ? len / 2 : 0);
    let acc = 0, p = coords[i0];
    for (let k = i0; k < iEnd; k++) {
      const a = coords[k], b = coords[k + 1], d = hav(a[1], a[0], b[1], b[0]);
      if (acc + d >= want) { const t = d > 0 ? (want - acc) / d : 0; p = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]; return { lat: p[1], lon: p[0] }; }
      acc += d; p = b;
    }
    return { lat: p[1], lon: p[0] };
  }
  function distToLine(lat, lon, line) {           // line : [[lon,lat],…] → mètres
    let best = Infinity; const kx = Math.cos(lat * RAD) * R * RAD, ky = R * RAD;
    for (let i = 0; i < line.length - 1; i++) {
      const ax = (line[i][0] - lon) * kx, ay = (line[i][1] - lat) * ky, bx = (line[i + 1][0] - lon) * kx, by = (line[i + 1][1] - lat) * ky;
      const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy, t = l2 > 0 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / l2)) : 0;
      best = Math.min(best, Math.hypot(ax + t * dx, ay + t * dy));
    }
    if (line.length === 1) best = Math.hypot((line[0][0] - lon) * kx, (line[0][1] - lat) * ky);
    return best;
  }
  const NAMED_CLASS = { motorway: 6, trunk: 6, primary: 5, secondary: 4, tertiary: 3, residential: 2, unclassified: 2, living_street: 2, pedestrian: 2, road: 2, minor: 2, street: 2, primary_link: 5, secondary_link: 4, tertiary_link: 3, trunk_link: 6 };
  /** Voie nommée (résidentielle → primaire, piéton nommé) la plus proche (< 25 m). feats : [{name, cls, line:[[lon,lat],…]}] */
  function nearestNamed(feats, lat, lon, maxM) {
    let best = null; const lim = maxM == null ? cfg.nameRadius : maxM;
    for (const f of feats || []) {
      if (!f || !f.name || !f.line || !NAMED_CLASS[f.cls]) continue;
      const d = distToLine(lat, lon, f.line);
      if (d > lim) continue;
      if (!best || d < best.d - 2 || (Math.abs(d - best.d) <= 2 && NAMED_CLASS[f.cls] > NAMED_CLASS[best.cls])) best = { name: f.name, cls: f.cls, d };
    }
    return best;
  }

  // ---------- Cache persistant des noms (grille ~11 m) ----------
  const CK = "gps_pmr_rcnames_v1", CMAX = 1500;
  let mem = null;
  const cLoad = () => { if (mem) return mem; try { const s = store(), v = s && s.getItem(CK); mem = v ? JSON.parse(v) : {}; } catch { mem = {}; } return mem; };
  const cSave = () => { try { const s = store(), m = cLoad(), ks = Object.keys(m); if (ks.length > CMAX) ks.sort((a, b) => m[a][1] - m[b][1]).slice(0, ks.length - CMAX).forEach(k => delete m[k]); if (s) s.setItem(CK, JSON.stringify(m)); } catch {} };
  const gk = p => (+p.lat).toFixed(4) + "," + (+p.lon).toFixed(4);
  const cGet = p => { const e = cLoad()[gk(p)]; return e ? e[0] : undefined; };
  const cPut = (p, n) => { cLoad()[gk(p)] = [n || "", cfg.now()]; };
  const cacheClear = () => { mem = {}; try { const s = store(); if (s) s.removeItem(CK); } catch {} };

  // ---------- Overpass : voies nommées autour des points à résoudre ----------
  const OV_HW = "residential|tertiary|secondary|primary|unclassified|living_street|pedestrian|tertiary_link|secondary_link|primary_link|trunk";
  function overpassQuery(points) {
    return `[out:json][timeout:15];(${points.map(p => `way["highway"~"^(${OV_HW})$"]["name"](around:${cfg.nameRadius + 5},${(+p.lat).toFixed(6)},${(+p.lon).toFixed(6)});`).join("")});out tags geom qt;`;
  }
  function parseOverpass(json) {
    return ((json && json.elements) || []).filter(e => e.type === "way" && e.tags && e.tags.name && e.geometry && e.geometry.length).map(e => ({ name: String(e.tags.name).slice(0, 80), cls: e.tags.highway, line: e.geometry.map(g => [g.lon, g.lat]) }));
  }
  async function overpassNames(items) {             // items : [{pt}] → remplit it.ov (nom) ; résultats gardés en cache (y compris « aucun »)
    if (!cfg.overpass || !items.length) return;
    for (let i = 0; i < items.length; i += 20) {
      const batch = items.slice(i, i + 20); let json = null;
      try { json = await cfg.overpass(overpassQuery(batch.map(b => b.pt))); } catch { json = null; }
      if (!json) continue;
      const feats = parseOverpass(json);
      batch.forEach(b => { const n = nearestNamed(feats, b.pt.lat, b.pt.lon); b.ov = n ? n.name : ""; cPut(b.pt, b.ov); });
    }
    cSave();
  }

  // ---------- Reformulation ----------
  const ABBR = /\b(?:Bd|Bld|Av|Ave|Pl|Imp|Chem|Fg|Pte|Rte|Qu|Dr|Gén|Gal|Mal|Pdt|Cdt|Lt)\b\.?|\bSt[e]?[-\s]/;
  function rephrase(step, name) {
    const sv = SV(); if (!sv || !name) return step.instruction;
    const on = sv.onto(name); if (!on) return step.instruction;
    let base = String(step.instruction || "").replace(/[.\s]+$/, "");
    if (GEN_TAIL.test(base)) base = base.replace(GEN_TAIL, "");
    else if (/\s(?:sur|vers|dans)\s+[A-ZÀ-ÖØ-Ý0-9][^,;]*$/.test(base)) base = base.replace(/\s(?:sur|vers|dans)\s+[A-ZÀ-ÖØ-Ý0-9][^,;]*$/, "");
    if (!base.trim()) base = "Continuez";
    return base.replace(/\s+$/, "") + " " + on + ".";
  }

  // ---------- Résolution des noms (niveau 1 puis niveau 2 en parallèle) ----------
  async function pool(list, n, fn) { let i = 0; await Promise.all(Array.from({ length: Math.min(n, list.length) }, async () => { while (i < list.length) { const it = list[i++]; try { await fn(it); } catch {} } })); }
  /** Mute route.steps : step.street + step.instruction ; retourne { resolved, local, overpass, adresse } */
  async function resolveNames(route) {
    const sv = SV(), out = { resolved: 0, local: 0, overpass: 0, adresse: 0, todo: 0 };
    if (!route || !route.steps || !route.coords) return out;
    const todo = [];
    route.steps.forEach((s, i) => { if (i < route.steps.length - 1 && needsName(s)) { const pt = pointAfter(route.coords, s); if (pt) todo.push({ s, pt, i }); } });
    out.todo = todo.length; if (!todo.length) return out;
    for (const t of todo) {                                            // Niveau 1 : local (instantané, hors ligne)
      let n = cGet(t.pt); if (n) { t.name = n; t.via = "cache"; continue; }
      try { n = cfg.local ? cfg.local(t.pt.lat, t.pt.lon) : ""; } catch { n = ""; }
      if (n) { t.name = n; t.via = "local"; }
    }
    const rest = todo.filter(t => !t.name && cGet(t.pt) === undefined);
    const noneKnown = todo.filter(t => !t.name && cGet(t.pt) === "");
    const need = rest.concat(noneKnown);
    if (need.length && cfg.online()) {                                  // Overpass (cache) et API Adresse en parallèle
      const geo = sv && sv.geoEnabled && sv.geoEnabled();
      await Promise.all([
        overpassNames(rest),
        geo ? pool(need, cfg.concurrency, async t => { t.rev = await sv.reverseStreet(t.pt.lat, t.pt.lon); }) : Promise.resolve()
      ]);
      need.forEach(t => { if (t.ov) { t.name = t.ov; t.via = "overpass"; } else if (t.rev) { t.name = t.rev; t.via = "adresse"; } });
    }
    for (const t of todo) {
      const n = sv && t.name ? sv.cleanName(t.name) : "";
      if (!n || GEN_NAME.test(n)) continue;
      t.s.street = n; if (!t.s.streets || !t.s.streets.length) t.s.streets = [n];
      t.s.instruction = rephrase(t.s, n); t.s.rc = t.via;
      out.resolved++; out[t.via === "adresse" ? "adresse" : t.via === "overpass" ? "overpass" : "local"]++;
    }
    return out;
  }
  /** Développe les abréviations dans « … sur Bd Foch » même quand le nom vient de Valhalla */
  function tidyInstructions(steps) {
    const sv = SV(); if (!sv) return 0; let n = 0;
    for (const s of steps || []) {
      if (!s || !s.instruction || isTransit(s) || isRound(s) || isArrival(s)) continue;
      const m = /\s(?:sur|vers|dans)\s+([A-ZÀ-ÖØ-Ý0-9][^,;]*?)\.?\s*$/.exec(s.instruction);
      if (m && ABBR.test(m[1])) { const name = sv.cleanName(m[1]); if (name) { const r = rephrase(s, name); if (r !== s.instruction) { s.instruction = r; n++; } } }
    }
    return n;
  }

  // ---------- Micro-manœuvres ----------
  const SLIGHT_TYPES = new Set([7, 8, 9, 16, 22, 23, 24]);
  const SLIGHT_TXT = /\b(?:gardez la (?:gauche|droite)|restez sur|légèrement|continuez|poursuivez)\b/i;
  function isSlight(s) {
    if (!s || isArrival(s) || isTransit(s) || isRound(s) || SPECIAL.test(s.instruction || "")) return false;
    const turning = [10, 11, 12, 13, 14, 15].includes(s.type) || /(?:tournez|virage|demi-tour)/i.test(s.instruction || "");
    return SLIGHT_TYPES.has(s.type) || (!turning && SLIGHT_TXT.test(s.instruction || ""));
  }
  /** Fusionne les étapes parasites. Retourne { steps, merged, removed:[index d'origine] } — distance / durée de l'étape précédente recalculées. */
  function mergeMicro(steps, opts) {
    const lim = (opts && opts.maxMicro) || cfg.maxMicro, src = steps || [];
    const out = [], removed = [];
    for (let i = 0; i < src.length; i++) {
      const s = src[i], prev = out[out.length - 1], next = src[i + 1];
      const interior = i > 0 && i < src.length - 1;
      if (interior && prev && next && isSlight(s) && !isArrival(prev) && !isTransit(prev) && !isRound(prev)) {
        const dOwn = s.distance || 0, dPrev = prev.distance || 0;
        const shortConnector = dOwn < lim || dPrev < lim;
        const before = stepName(prev), after = stepName(s);
        const sameName = before && after ? norm(before) === norm(after) : (!after && shortConnector);
        if (shortConnector && sameName && !(before && after && norm(before) !== norm(after))) {
          prev.distance = dPrev + dOwn;
          if (prev.time != null || s.time != null) prev.time = (prev.time || 0) + (s.time || 0);
          if (s.endIdx != null) prev.endIdx = s.endIdx;
          prev.absorbed = (prev.absorbed || 0) + 1;
          removed.push(i); continue;
        }
      }
      out.push(s);
    }
    return { steps: out, merged: removed.length, removed };
  }
  /** « Puis : … » : prochaine vraie manœuvre (jamais un raccordement de trottoir). Retourne { step, index } ou null */
  function nextSignificant(steps, from, maxGap) {
    let gap = 0;
    for (let i = from; i < (steps || []).length; i++) {
      const s = steps[i], prev = steps[i - 1];
      if (isSlight(s) && i < steps.length - 1 && ((s.distance || 0) < cfg.maxMicro || (prev && (prev.distance || 0) < cfg.maxMicro))) { gap += s.distance || 0; continue; }
      return { step: s, index: i, gap };
    }
    return null;
  }

  async function process(route) {
    const m0 = mergeMicro(route.steps); route.steps = m0.steps;
    const r = await resolveNames(route); tidyInstructions(route.steps);
    const m1 = mergeMicro(route.steps); route.steps = m1.steps;
    return { resolved: r, merged: m0.merged + m1.merged };
  }

  const api = {
    configure, needsName, pointAfter, nearestNamed, distToLine, overpassQuery, parseOverpass, rephrase, tidyInstructions,
    resolveNames, mergeMicro, nextSignificant, isSlight, process, cacheClear, stepName, _cGet: cGet
  };
  return api;
});
