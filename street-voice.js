/* =====================================================================================
   street-voice.js — GPS PMR France
   Noms de rues parlés (style Google Maps) + machine à états des annonces de manœuvre.
   • Aucun serveur propre, aucun compte : tout est calculé sur l'appareil.
   • Seul appel réseau facultatif : reverse-geocoding « API Adresse » (api-adresse.data.gouv.fr)
     pour retrouver le nom d'une voie manquante (trottoirs OSM cartographiés à part). Résultats gardés
     en cache local (localStorage « gps_pmr_streetcache_v1 »), désactivable (« gps_pmr_sv_geo » = "0").
   • Utilisable dans le navigateur (window.StreetVoice) et sous Node (tests unitaires).
   ===================================================================================== */
(function (root, factory) {
  const api = factory(root);
  if (typeof module === "object" && module.exports) module.exports = api; else root.StreetVoice = api;
})(typeof self !== "undefined" ? self : this, function (root) {
  "use strict";

  // ---------- Utilitaires ----------
  const norm = s => String(s == null ? "" : s).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
  const isUpper = c => !!c && c !== c.toLowerCase() && c === c.toUpperCase();
  const cap1 = s => s ? s.charAt(0).toUpperCase() + s.slice(1) : s;
  const low1 = s => s ? s.charAt(0).toLowerCase() + s.slice(1) : s;
  const VOWEL = /^[aeiouyàâäéèêëîïôöùûüœæ]/i;
  const cfg = { distWords: null, fetch: null, storage: null, now: () => Date.now() };

  function configure(o) { Object.assign(cfg, o || {}); return api; }
  function store() {
    if (cfg.storage) return cfg.storage;
    try { return root.localStorage || null; } catch { return null; }
  }

  function defaultDistWords(m) {
    m = Math.max(0, Math.round(m));
    if (m >= 950) { const km = Math.round(m / 100) / 10; return km === 1 ? "1 kilomètre" : String(km).replace(".", ",") + " kilomètres"; }
    const r = m >= 100 ? Math.round(m / 10) * 10 : Math.round(m / 5) * 5;
    return r <= 1 ? "1 mètre" : r + " mètres";
  }
  const dw = m => (cfg.distWords || defaultDistWords)(m);

  // ---------- 1. Nettoyage / développement des abréviations ----------
  // Abréviations sûres (toujours développées) et ambiguës (seulement avec un point ou avant un nom propre).
  const SAFE = {
    bd: "Boulevard", bld: "Boulevard", bvd: "Boulevard", blvd: "Boulevard", boul: "Boulevard",
    av: "Avenue", ave: "Avenue", avn: "Avenue", pl: "Place", imp: "Impasse", fbg: "Faubourg", fg: "Faubourg",
    chem: "Chemin", rte: "Route", crs: "Cours", sq: "Square", dr: "Docteur", cdt: "Commandant", cmdt: "Commandant",
    pdt: "Président", prof: "Professeur", mgr: "Monseigneur", st: "Saint", ste: "Sainte", sts: "Saints", stes: "Saintes",
    nd: "Notre-Dame", jj: "Jean-Jacques", jb: "Jean-Baptiste", zi: "zone industrielle", za: "zone d'activités",
    gen: "Général", "gén": "Général", "rés": "Résidence"
  };
  const AMBIG = { all: "Allée", mal: "Maréchal", gal: "Général", pt: "Pont", pass: "Passage", res: "Résidence", ch: "Chemin",
                  pr: "Professeur", lt: "Lieutenant", qu: "Quai", r: "Rue" };
  const SMALL = new Set(["de", "du", "des", "la", "le", "les", "l", "d", "et", "en", "sur", "sous", "aux", "au", "à", "a", "un", "une"]);
  const JUNK = /^(?:sans nom|nom inconnu|inconnu|inconnue|unnamed|undefined|null|nan|none|n\/a|-+|\?+|voie sans nom|rue sans nom|chemin sans nom)$/i;
  const NUM_FR = { "1er": "premier", "1re": "première", "1ère": "première", "1ere": "première" };

  function titleIfShouting(s) {
    const letters = s.replace(/[^A-Za-zÀ-ÿ]/g, "");
    if (letters.length < 4 || letters !== letters.toUpperCase()) return s;
    return s.toLowerCase().replace(/(^|[\s\-'’])([a-zà-ÿ])/g, (m, p, c, off) => {
      const word = s.toLowerCase().slice(off + p.length).split(/[\s\-'’]/)[0];
      return p + (off > 0 && SMALL.has(word) ? c : c.toUpperCase());
    });
  }

  function expandToken(tok, ctx) {
    // tok sans ponctuation finale ; ctx : { dot, first, next, prev }
    const k = norm(tok).replace(/\.$/, "");
    if (Object.prototype.hasOwnProperty.call(SAFE, k) && (k.length > 1 || ctx.dot)) {
      if (k === "dr" && !isUpper(tok.charAt(0))) return tok;
      return SAFE[k];
    }
    if (Object.prototype.hasOwnProperty.call(AMBIG, k)) {
      if (!isUpper(tok.charAt(0))) return tok;
      const nextProper = ctx.next && isUpper(ctx.next.charAt(0));
      if (k === "r") return (ctx.first && (ctx.dot || nextProper)) ? "Rue" : tok;
      if (ctx.dot || nextProper) return AMBIG[k];
    }
    return tok;
  }

  // Développe les abréviations dans un nom de voie ou une phrase.
  function expand(text, light) {
    let s = String(text == null ? "" : text).replace(/[\u00a0\t]+/g, " ");
    if (light) s = s.replace(/\s+/g, " ").trim();                        // phrase entière : seules les abréviations sont développées
    else {
      s = s.replace(/\(.*?\)/g, " ").replace(/[;|]+/g, " ").replace(/&/g, " et ").replace(/\s*\/\s*/g, " ").replace(/\s+/g, " ").trim();
      s = s.replace(/\bGrand['’]\s*Rue\b/gi, "Grande Rue");
      s = titleIfShouting(s);
    }
    const words = s.split(" ");
    const out = words.map((w, i) => {
      const m = /^([^A-Za-zÀ-ÿ0-9]*)(.*?)([^A-Za-zÀ-ÿ0-9]*)$/.exec(w);
      const lead = m[1], core = m[2], tail = m[3];
      if (!core) return w;
      if (NUM_FR[core.toLowerCase()]) return lead + NUM_FR[core.toLowerCase()] + tail;
      const next = (words[i + 1] || "").replace(/^[^A-Za-zÀ-ÿ0-9]+/, "");
      const dotted = /\.$/.test(tail);
      const parts = core.split("-");
      const done = parts.map((p, pi) => {
        if (!p) return p;
        const ctx = { dot: dotted && pi === parts.length - 1, first: i === 0 && pi === 0,
                      next: pi < parts.length - 1 ? parts[pi + 1] : next, prev: i > 0 ? words[i - 1] : "" };
        // Dans « St-Laud », « Gén-Leclerc » : le 1er morceau est développé même sans point
        if (parts.length > 1 && pi === 0) ctx.dot = true;
        return expandToken(p, ctx);
      });
      const res = done.join("-");
      return lead + res + (dotted && res !== core ? tail.replace(/^\./, "") : tail);   // le point d'abréviation disparaît
    });
    const joined = out.join(" ");
    return (light ? joined : joined.replace(/\s+([,.;:!?])/g, "$1")).replace(/\s+/g, " ").trim();
  }

  // Pour les phrases entières déjà composées (instruction Valhalla brute) : développement prudent
  function cleanSpeech(text) { return expand(text, true); }

  // ---------- 2. Genre, article, préposition ----------
  // [genre, préposition par défaut]
  const TYPES = {
    rue: ["f"], avenue: ["f"], boulevard: ["m"], place: ["f"], impasse: ["f", "dans"], allee: ["f", "dans"], chemin: ["m"],
    route: ["f"], quai: ["m"], cours: ["m"], square: ["m", "dans"], passage: ["m", "dans"], pont: ["m"], faubourg: ["m"],
    esplanade: ["f"], promenade: ["f"], parvis: ["m"], mail: ["m"], sentier: ["m"], ruelle: ["f", "dans"], venelle: ["f", "dans"],
    villa: ["f", "dans"], cite: ["f", "dans"], residence: ["f", "dans"], cour: ["f", "dans"], clos: ["m", "dans"], hameau: ["m"],
    lotissement: ["m"], traverse: ["f"], montee: ["f"], descente: ["f"], rampe: ["f"], chaussee: ["f"], voie: ["f"],
    autoroute: ["f"], rocade: ["f"], peripherique: ["m"], carrefour: ["m"], "rond-point": ["m"], port: ["m"], digue: ["f"],
    berge: ["f"], parc: ["m", "dans"], jardin: ["m", "dans"], domaine: ["m"], zone: ["f"], galerie: ["f", "dans"], tunnel: ["m"],
    escalier: ["m"], "contre-allee": ["f"], boulevard_: ["m"], pointe: ["f"], butte: ["f"], cote: ["f"], corniche: ["f"],
    levee: ["f"], chaussee_: ["f"], sente: ["f"], piste: ["f"], allees: ["F"], quais: ["M"], berges: ["F"], ruelles: ["F"],
    arcades: ["F"], halles: ["F"]
  };
  const ADJ = { grande: "f", petite: "f", vieille: "f", nouvelle: "f", haute: "f", basse: "f", ancienne: "f", belle: "f",
                grand: "m", petit: "m", vieux: "m", nouveau: "m", haut: "m", bas: "m", ancien: "m", beau: "m" };
  const ASPIRATED = new Set(["hameau", "haut", "haute"]);

  // Références routières : « D 523 » → « la départementale 523 »
  function roadRef(name) {
    let m;
    if ((m = /^(?:RD|D)\s*0*(\d+[A-Za-z]?)$/i.exec(name))) return { art: "la ", body: "départementale " + m[1], gender: "f" };
    if ((m = /^(?:RN|N)\s*0*(\d+[A-Za-z]?)$/i.exec(name))) return { art: "la ", body: "nationale " + m[1], gender: "f" };
    if ((m = /^A\s*0*(\d+[A-Za-z]?)$/i.exec(name))) return { art: "l'", body: "autoroute A " + m[1], gender: "f" };
    if ((m = /^E\s*0*(\d+)$/i.exec(name))) return { art: "la ", body: "route européenne E " + m[1], gender: "f" };
    return null;
  }

  // Décompose un nom de voie (déjà valide) : { body, art, prep, kind }
  function describe(rawName) {
    const clean = cleanName(rawName);
    if (!clean) return null;
    const ref = roadRef(clean);
    if (ref) return { name: clean, art: ref.art, body: ref.body, prep: "sur", kind: "ref" };
    const toks = clean.split(" ");
    const t0 = norm(toks[0]);
    // Article déjà présent : « La Croix Verte », « Les Halles », « L'Esplanade »
    if (/^(le|la|les)$/.test(t0) && toks.length > 1) return { name: clean, art: "", body: low1(toks[0]) + " " + toks.slice(1).join(" "), prep: "sur", kind: "article" };
    if (/^l['’]/i.test(toks[0])) return { name: clean, art: "", body: "l'" + clean.slice(2), prep: "sur", kind: "article" };
    // Adjectif + type : « Grande Rue », « Ancienne Route »
    if (ADJ[t0] && toks[1] && TYPES[norm(toks[1])]) {
      const g = ADJ[t0], el = VOWEL.test(toks[0]) && !ASPIRATED.has(t0);
      return { name: clean, art: el ? "l'" : (g === "f" ? "la " : "le "), body: low1(toks[0]) + " " + low1(toks[1]) + (toks.length > 2 ? " " + toks.slice(2).join(" ") : ""), prep: "sur", kind: "type" };
    }
    const T = TYPES[t0];
    if (T) {
      const g = T[0], plural = g === "F" || g === "M";
      const el = !plural && VOWEL.test(toks[0]) && !ASPIRATED.has(t0);
      const art = plural ? "les " : el ? "l'" : (g === "f" ? "la " : "le ");
      return { name: clean, art, body: low1(toks[0]) + (toks.length > 1 ? " " + toks.slice(1).join(" ") : ""), prep: T[1] || "sur", kind: "type" };
    }
    // Nom propre ou lieu-dit (« Pathé », « Zone Industrielle Nord ») : on le dit tel quel
    return { name: clean, art: "", body: clean, prep: "sur", kind: "proper" };
  }

  function cleanName(raw) {
    if (raw == null) return "";
    let s = Array.isArray(raw) ? raw[0] : raw;
    if (s == null) return "";
    s = String(s).trim();
    if (!s || JUNK.test(s)) return "";
    s = expand(s);
    if (!s || JUNK.test(s) || /undefined|null/i.test(s)) return "";
    return s;
  }

  // « sur la rue Tarin » / « vers l'avenue Pasteur » / « dans l'impasse des Lilas »
  function onto(rawName, opts) {
    const d = describe(rawName);
    if (!d) return "";
    opts = opts || {};
    let prep = d.prep;
    if (opts.approx) prep = "vers";
    else if (opts.prep) prep = opts.prep;
    return prep + " " + d.art + d.body;
  }
  // « la rue Tarin » (sans préposition)
  function spoken(rawName) { const d = describe(rawName); return d ? d.art + d.body : ""; }

  // ---------- 3. Étapes d'itinéraire ----------
  function streetFromInstruction(instr) {
    const s = String(instr || "").replace(/[.\s]+$/, "");
    const m = /\s(?:sur|vers|dans)\s+((?:[A-ZÀ-ÖØ-Ý0-9][^,;]*))$/.exec(s);
    if (!m) return "";
    const n = cleanName(m[1]);
    return n;
  }
  function directStreet(step) {
    if (!step) return "";
    const c = cleanName(step.street) || cleanName(step.streets && step.streets[0]);
    return c || streetFromInstruction(step.instruction);
  }
  function isTransit(step) { return !!(step && (step.transit || step.alightStop || step.mm)); }
  function isArrival(step) { const t = step && step.type; return t === 4 || t === 5 || t === 6; }
  // Valhalla + étapes personnalisées qui ont une phrase en français exploitable
  function eligible(step) { return !!(step && !isTransit(step) && !isArrival(step) && step.instruction); }

  const geoSeen = new WeakMap();      // step → nom trouvé par reverse-geocoding (cette session)
  const triedSet = new WeakSet();

  function pointForStep(coords, step) {
    if (!coords || !coords.length) return null;
    let i = Math.max(0, Math.min(coords.length - 1, step.beginIdx || 0));
    let acc = 0, p = coords[i];
    for (let k = i; k < Math.min(coords.length - 1, i + 12) && acc < 12; k++) {
      acc += hav(coords[k][1], coords[k][0], coords[k + 1][1], coords[k + 1][0]); p = coords[k + 1];
    }
    return { lat: p[1], lon: p[0] };
  }
  function hav(la1, lo1, la2, lo2) {
    const R = 6371008.8, r = Math.PI / 180, dLa = (la2 - la1) * r, dLo = (lo2 - lo1) * r;
    const a = Math.sin(dLa / 2) ** 2 + Math.cos(la1 * r) * Math.cos(la2 * r) * Math.sin(dLo / 2) ** 2;
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
  }

  // Résout la voie cible de l'étape i : { name, via } avec via ∈ direct | geo | next | null
  function resolve(steps, i, ctx) {
    const s = steps && steps[i];
    if (!s) return { name: "", via: null };
    const prevName = i > 0 ? directStreet(steps[i - 1]) : "";
    const d = directStreet(s);
    if (d) return { name: d, via: "direct" };
    let g = geoSeen.get(s) || "";
    if (!g && ctx && ctx.coords) {
      const pt = pointForStep(ctx.coords, s);
      if (pt) g = cacheGet(pt.lat, pt.lon, "s") || "";
    }
    g = cleanName(g);
    if (g && !(prevName && norm(g) === norm(prevName))) return { name: g, via: "geo" };
    // Repli : voie suivante, si elle est toute proche (trottoir parallèle)
    let gap = s.distance || 0;
    for (let k = 1; k <= 2 && steps[i + k]; k++) {
      const n = directStreet(steps[i + k]);
      if (n && gap <= 120 && !isArrival(steps[i + k]) && !(prevName && norm(n) === norm(prevName))) return { name: n, via: "next" };
      gap += steps[i + k].distance || 0;
    }
    return { name: "", via: null };
  }

  // ---------- 4. Phrases ----------
  const ORD = ["", "première", "deuxième", "troisième", "quatrième", "cinquième", "sixième", "septième", "huitième", "neuvième", "dixième"];
  function exitOf(step) {
    if (!step) return 0;
    if (step.exit > 0) return step.exit | 0;
    const t = norm(step.instruction);
    let m = /(\d+)\s*(?:e|er|eme|re|ere)?\s+sortie/.exec(t);
    if (m) return +m[1];
    m = /(premiere|deuxieme|troisieme|quatrieme|cinquieme|sixieme|septieme|huitieme|neuvieme|dixieme)\s+sortie/.exec(t);
    if (m) return ORD.map(norm).indexOf(m[1]);
    return 0;
  }
  const isRoundabout = step => !!step && (step.type === 26 || /rond[- ]point|giratoire/i.test(step.instruction || "")) && step.type !== 27;

  // Consigne sans nom de rue (« tournez à droite »), 1re lettre en minuscule, sans point final
  function verbOnly(step, name) {
    let s = String(step.instruction || "").replace(/\s+/g, " ").trim().replace(/[.\s]+$/, "");
    if (name) {
      const raw = (step.street || (step.streets && step.streets[0]) || name) + "";
      const tailM = /\s(?:sur|vers|dans)\s+([A-ZÀ-ÖØ-Ý0-9][^,;]*?)[.\s]*$/.exec(s);
      const cands = [raw, tailM && tailM[1], name].filter(Boolean);
      for (const c of cands) {
        const idx = norm(s).lastIndexOf(norm(c));
        if (idx > 0 && norm(s).length === s.length) {
          let left = s.slice(0, idx).replace(/\s+$/, "");
          left = left.replace(/\s+(?:sur|vers|dans)(?:\s+(?:le|la|les|l['’]))?$/i, "");
          return low1(left);
        }
      }
    } else {
      // le nom étant illisible/absent, on retire un éventuel « sur X » inutilisable
      const m = /^(.*?)\s+(?:sur|vers|dans)\s+[A-ZÀ-ÖØ-Ý0-9].*$/.exec(s);
      if (m && /undefined|null/i.test(s)) return low1(m[1]);
    }
    return low1(s);
  }

  // Cœur : consigne complète « tournez à droite sur la rue Tarin » ou null (étape non prise en charge)
  function actionPhrase(steps, i, ctx) {
    const s = steps && steps[i];
    if (!eligible(s)) return null;
    const r = resolve(steps, i, ctx);
    const ex = isRoundabout(s) ? exitOf(s) : 0;
    if (ex > 0) {
      const base = "au rond-point, prenez la " + (ORD[ex] || ex + "e") + " sortie";
      return r.name ? base + " " + onto(r.name, { approx: r.via !== "direct" }) : base;
    }
    const v = verbOnly(s, r.name);
    if (!v) return null;
    return r.name ? v + " " + onto(r.name, { approx: r.via !== "direct" }) : v;
  }

  // Paliers d'annonce : approche (~200 m, ~100 m en fauteuil lent), imminent (~35 m), « maintenant »
  function tiers(car, slow) {
    if (car) return { far: [500, 200], imminent: 60, now: 25 };
    return { far: [slow ? 100 : 200], imminent: 35, now: 15 };
  }
  function approach(steps, i, dist, ctx) {
    const a = actionPhrase(steps, i, ctx);
    return a ? "Dans " + dw(dist) + ", " + a : null;
  }
  function imminent(steps, i, alertText, ctx) {
    const a = actionPhrase(steps, i, ctx);
    if (!a) return null;
    let t = cap1(a) + ".";
    if (alertText) t += " " + String(alertText).trim().replace(/\.?$/, ".");
    return t;
  }
  // « Continuez sur la rue Tarin pendant 300 mètres. » (rue connue, tronçon assez long)
  function after(steps, i, remain, ctx) {
    const s = steps && steps[i];
    if (!s || isTransit(s) || isArrival(s)) return null;
    const r = resolve(steps, i, ctx);
    if (!r.name || r.via === "next") return null;
    return "Continuez " + onto(r.name, { prep: "sur", approx: r.via !== "direct" }) + " pendant " + dw(remain) + ".";
  }
  function lead(steps, i, ctx) {
    const s = steps && steps[i];
    if (!s || isTransit(s) || isArrival(s)) return null;
    const r = resolve(steps, i, ctx);
    if (!r.name || r.via === "next") return null;
    return "Continuez " + onto(r.name, { prep: "sur", approx: r.via !== "direct" }) + ".";
  }

  // ---------- 5. Reverse-geocoding léger + cache local ----------
  const CK = "gps_pmr_streetcache_v1", CMAX = 500, NEG_TTL = 3 * 864e5;
  let mem = null;
  function load() {
    if (mem) return mem;
    mem = {};
    try { const st = store(); const j = st && st.getItem(CK); if (j) mem = JSON.parse(j) || {}; } catch { mem = {}; }
    return mem;
  }
  function save() {
    const m = load(), ks = Object.keys(m);
    if (ks.length > CMAX) ks.sort((a, b) => (m[a][1] || 0) - (m[b][1] || 0)).slice(0, ks.length - CMAX).forEach(k => delete m[k]);
    try { const st = store(); if (st) st.setItem(CK, JSON.stringify(m)); } catch {}
  }
  const ckey = (lat, lon, t) => t + ":" + (+lat).toFixed(4) + "," + (+lon).toFixed(4);
  function cacheGet(lat, lon, t) {
    const e = load()[ckey(lat, lon, t)];
    if (!e) return null;
    if (!e[0] && cfg.now() - (e[1] || 0) > NEG_TTL) return null;
    return e[0] || "";
  }
  function cachePut(lat, lon, t, v) { load()[ckey(lat, lon, t)] = [v || "", cfg.now()]; save(); }
  function cacheClear() { mem = {}; try { const st = store(); if (st) st.removeItem(CK); } catch {} }
  function geoEnabled() { try { const st = store(); return !(st && st.getItem("gps_pmr_sv_geo") === "0"); } catch { return true; } }
  function online() { try { return root.navigator ? root.navigator.onLine !== false : true; } catch { return true; } }

  const inflight = new Map();
  async function reverse(lat, lon, type) {
    const t = type === "housenumber" ? "a" : "s";
    const hit = cacheGet(lat, lon, t);
    if (hit !== null && (hit || !online())) return hit || null;
    if (hit === "" ) return null;                 // absence récemment constatée
    if (!geoEnabled() || !online()) return null;
    const k = ckey(lat, lon, t);
    if (inflight.has(k)) return inflight.get(k);
    const f = cfg.fetch || (typeof root.fetch === "function" ? root.fetch.bind(root) : null);
    if (!f) return null;
    const p = (async () => {
      const ac = typeof AbortController !== "undefined" ? new AbortController() : null;
      const to = setTimeout(() => { try { ac && ac.abort(); } catch {} }, 3500);
      try {
        const url = "https://api-adresse.data.gouv.fr/reverse/?lon=" + (+lon).toFixed(6) + "&lat=" + (+lat).toFixed(6) + "&type=" + type + "&limit=1";
        const res = await f(url, { signal: ac ? ac.signal : undefined, headers: { Accept: "application/json" } });
        if (!res || !res.ok) return null;                      // erreur réseau : on ne mémorise pas l'échec
        const j = await res.json();
        const ft = j && j.features && j.features[0];
        const pr = ft && ft.properties;
        const near = pr && (pr.distance == null || pr.distance <= (type === "housenumber" ? 80 : 60));
        const v = near ? (t === "a" ? (pr.label || "") : (pr.name || pr.street || "")) : "";
        cachePut(lat, lon, t, v);
        return v || null;
      } catch { return null; } finally { clearTimeout(to); inflight.delete(k); }
    })();
    inflight.set(k, p);
    return p;
  }
  const reverseStreet = (lat, lon) => reverse(lat, lon, "street");
  // Adresse complète (« 140 Rue Larevellière 49100 Angers ») pour les trajets habituels
  const reverseAddress = (lat, lon) => reverse(lat, lon, "housenumber");

  // Complète les noms manquants des n prochaines étapes (appel sans attente, à chaque tick de guidage)
  async function prefetch(route, fromIdx, max) {
    if (!route || !route.steps || !geoEnabled() || !online()) return 0;
    let done = 0;
    for (let i = Math.max(1, fromIdx | 0); i < route.steps.length - 1 && done < (max || 4); i++) {
      const s = route.steps[i];
      if (!eligible(s) || directStreet(s) || triedSet.has(s)) continue;
      triedSet.add(s);
      const pt = pointForStep(route.coords, s);
      if (!pt) continue;
      done++;
      try { const n = await reverseStreet(pt.lat, pt.lon); if (n) geoSeen.set(s, n); } catch {}
    }
    return done;
  }

  const api = {
    configure, norm, expand, cleanSpeech, cleanName, describe, spoken, onto,
    directStreet, resolve, eligible, exitOf, actionPhrase, tiers, approach, imminent, after, lead,
    reverseStreet, reverseAddress, prefetch, cacheClear, geoEnabled, _hav: hav
  };
  return api;
});
