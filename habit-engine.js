/* =====================================================================================
   habit-engine.js — GPS PMR France
   Moteur d'habitudes de trajets, 100 % local (localStorage « gps_pmr_habits_v1 »).
   • Aucun serveur, aucun compte : rien n'est envoyé. Seule l'adresse du lieu de départ peut être
     demandée (facultatif) à l'API Adresse via StreetVoice.reverseAddress, pour afficher un nom lisible.
   • Enregistre (zone de départ ~150 m → destination exacte), fréquence, jours/heures, mode, variante d'itinéraire.
   • Suggère les trajets les plus pertinents depuis la position actuelle (fréquence + jour/heure + récence).
   • Interface : bandeau « Trajets habituels depuis ici » + écran de gestion (voir / supprimer / réinitialiser).
   • Utilisable dans le navigateur (window.HabitEngine) et sous Node (tests unitaires, sans UI).
   ===================================================================================== */
(function (root, factory) {
  const api = factory(root);
  if (typeof module === "object" && module.exports) module.exports = api; else root.HabitEngine = api;
})(typeof self !== "undefined" ? self : this, function (root) {
  "use strict";

  const KEY = "gps_pmr_habits_v1";
  const cfg = {
    radius: 150,        // rayon de la « zone de départ » (m)
    destRadius: 40,     // deux destinations à moins de 40 m = la même
    minCount: 2,        // un trajet devient « habituel » dès la 2e fois
    max: 150,           // nombre maximal de trajets gardés
    storage: null, now: () => Date.now(),
    getPos: () => null, go: null, speak: null, toast: null, reverseAddress: null, isNavigating: () => false
  };
  let S = null, ui = null, lastShown = { key: "", at: 0 };

  // ---------- Utilitaires ----------
  const norm = s => String(s == null ? "" : s).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
  const R = 6371008.8, RAD = Math.PI / 180;
  function dist(a, b) {
    const dLa = (b.lat - a.lat) * RAD, dLo = (b.lon - a.lon) * RAD;
    const h = Math.sin(dLa / 2) ** 2 + Math.cos(a.lat * RAD) * Math.cos(b.lat * RAD) * Math.sin(dLo / 2) ** 2;
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
  }
  const okPt = p => p && isFinite(p.lat) && isFinite(p.lon) && Math.abs(p.lat) <= 90 && Math.abs(p.lon) <= 180;
  const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  function store() { if (cfg.storage) return cfg.storage; try { return root.localStorage || null; } catch { return null; } }
  const MODES = { wheelchair: "Fauteuil", car: "Voiture", multi: "Multimodal PMR" };
  const JOURS = ["dimanche", "lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi"];

  // ---------- Stockage ----------
  function blank() { return { v: 1, on: true, trips: [] }; }
  function load() {
    if (S) return S;
    S = blank();
    try {
      const st = store(), j = st && st.getItem(KEY);
      if (j) {
        const o = JSON.parse(j);
        if (o && o.v === 1 && Array.isArray(o.trips)) S = { v: 1, on: o.on !== false, trips: o.trips.filter(t => t && okPt(t.from) && okPt(t.to)) };
      }
    } catch { S = blank(); }
    return S;
  }
  function save() {
    const s = load();
    if (s.trips.length > cfg.max) {
      const t = cfg.now();
      s.trips.sort((a, b) => keep(b, t) - keep(a, t)); s.trips.length = cfg.max;
    }
    try { const st = store(); if (st) st.setItem(KEY, JSON.stringify(s)); } catch {}
  }
  const keep = (t, now) => t.n * Math.pow(0.5, (now - t.last) / (90 * 864e5));
  function reload() { S = null; return load(); }
  function configure(o) { Object.assign(cfg, o || {}); return api; }

  // ---------- Enregistrement ----------
  function bump(arr, i) { arr[i] = (arr[i] || 0) + 1; }
  function sameDest(t, to) {
    const d = dist(t.to, to);
    if (d <= cfg.destRadius) return true;
    const a = norm(t.to.name), b = norm(to.name);
    return !!a && a === b && d <= 150;
  }
  /** t = { from:{lat,lon,name?,addr?}, to:{lat,lon,name?,addr?}, mode, variant, offered:[keys], ts } → id (ou null) */
  function record(t) {
    const s = load();
    if (!s.on || !t || !okPt(t.from) || !okPt(t.to)) return null;
    if (dist(t.from, t.to) < 150) return null;                    // trajet trop court pour être « appris »
    const ts = t.ts || cfg.now(), d = new Date(ts);
    let tr = s.trips.find(x => dist(x.from, t.from) <= cfg.radius && sameDest(x, t.to));
    if (!tr) {
      tr = { id: "h" + ts.toString(36) + Math.random().toString(36).slice(2, 6), from: { lat: t.from.lat, lon: t.from.lon, name: t.from.name || "", addr: t.from.addr || "" },
             to: { lat: t.to.lat, lon: t.to.lon, name: t.to.name || "", addr: t.to.addr || "" },
             n: 0, done: 0, first: ts, last: ts, hours: new Array(24).fill(0), dows: new Array(7).fill(0), modes: {}, variants: {}, rejected: {} };
      s.trips.push(tr);
    }
    // centre de la zone de départ : moyenne glissante (la zone suit les vrais départs)
    tr.from.lat = (tr.from.lat * tr.n + t.from.lat) / (tr.n + 1); tr.from.lon = (tr.from.lon * tr.n + t.from.lon) / (tr.n + 1);
    if (t.from.name && !tr.from.name) tr.from.name = t.from.name;
    if (t.from.addr && !tr.from.addr) tr.from.addr = t.from.addr;
    if (t.to.name) tr.to.name = t.to.name;
    if (t.to.addr && !tr.to.addr) tr.to.addr = t.to.addr;
    tr.n++; tr.last = ts; bump(tr.hours, d.getHours()); bump(tr.dows, d.getDay());
    if (t.mode) tr.modes[t.mode] = (tr.modes[t.mode] || 0) + 1;
    if (t.variant) {
      tr.variants[t.variant] = (tr.variants[t.variant] || 0) + 1;
      (t.offered || []).forEach(k => { if (k && k !== t.variant) tr.rejected[k] = (tr.rejected[k] || 0) + 1; });   // propositions écartées = tronçons « évités »
    }
    save();
    return tr.id;
  }
  function confirmArrival(id) { const tr = load().trips.find(x => x.id === id); if (tr) { tr.done = (tr.done || 0) + 1; save(); } }
  function patch(id, fn) { const tr = load().trips.find(x => x.id === id); if (tr) { fn(tr); save(); } }

  // ---------- Suggestions ----------
  const topKey = o => Object.keys(o || {}).sort((a, b) => o[b] - o[a])[0] || "";
  function timeScore(tr, date) {
    const h = date.getHours(), n = tr.n || 1;
    const near = ((tr.hours[(h + 23) % 24] || 0) + 2 * (tr.hours[h] || 0) + (tr.hours[(h + 1) % 24] || 0)) / (4 * n);
    const day = (tr.dows[date.getDay()] || 0) / n;
    return { tw: Math.min(1, near), dw: Math.min(1, day) };
  }
  function score(tr, pos, date) {
    const { tw, dw } = timeScore(tr, date);
    const ageDays = Math.max(0, (date.getTime() - tr.last) / 864e5);
    const d = pos ? dist(pos, tr.from) : 0;
    return Math.log2(1 + tr.n) * (0.4 + 1.2 * tw + 0.8 * dw) * (0.5 + 0.5 * Math.pow(0.5, ageDays / 60)) * (1 - 0.3 * Math.min(1, d / cfg.radius));
  }
  /** Trajets habituels depuis la position pos, du plus pertinent au moins pertinent. */
  function suggest(o) {
    o = o || {};
    const s = load(); if (!s.on) return [];
    const pos = o.pos, date = o.now instanceof Date ? o.now : new Date(o.now || cfg.now());
    const min = o.minCount != null ? o.minCount : cfg.minCount;
    if (!okPt(pos)) return [];
    const list = s.trips.filter(t => t.n >= min && dist(pos, t.from) <= cfg.radius)
      .map(t => ({ trip: t, score: score(t, pos, date) })).sort((a, b) => b.score - a.score);
    // une même destination ne figure qu'une fois (départs voisins)
    const seen = [], out = [];
    for (const x of list) { if (seen.some(y => dist(y.to, x.trip.to) <= cfg.destRadius)) continue; seen.push(x.trip); out.push(x); }
    return out.slice(0, o.limit || 3);
  }
  function list() { return load().trips.slice().sort((a, b) => b.n - a.n || b.last - a.last); }
  function remove(id) { const s = load(), n = s.trips.length; s.trips = s.trips.filter(t => t.id !== id); save(); return s.trips.length < n; }
  function reset() { S = blank(); try { const st = store(); if (st) st.removeItem(KEY); } catch {} return true; }
  function setEnabled(on) { load().on = !!on; save(); }
  const isEnabled = () => load().on;

  // ---------- Libellés ----------
  function streetOf(addr) {
    if (!addr) return "";
    let a = String(addr).split(",")[0].trim();
    a = a.replace(/\s+\d{5}\b.*$/, "").replace(/^\d+\s*(?:bis|ter|quater)?\s+/i, "").trim();
    return a;
  }
  function title(tr) {
    const name = (tr.to.name || "").trim(), street = streetOf(tr.to.addr);
    if (name && street && !norm(name).includes(norm(street))) return name + " (" + street + ")";
    return name || street || "Destination enregistrée";
  }
  function fromLabel(tr) { return tr.from.name || tr.from.addr || "ce point de départ"; }
  function slot(tr) {
    const n = tr.n || 0; if (n < 2) return "";
    const di = tr.dows.map((v, i) => [v, i]).sort((a, b) => b[0] - a[0]);
    const days = di[0][0] / n >= 0.5 ? "le " + JOURS[di[0][1]] : (di[0][0] + di[1][0]) / n >= 0.7 ? "le " + JOURS[di[0][1]] + " ou le " + JOURS[di[1][1]] : "";
    const part = [["la nuit", "nuit", 0, 5], ["le matin", "matin", 5, 11], ["à midi", "midi", 11, 14], ["l'après-midi", "après-midi", 14, 18], ["le soir", "soir", 18, 24]];
    const tot = part.map(p => { let c = 0; for (let h = p[2]; h < p[3]; h++) c += tr.hours[h] || 0; return c; });
    const bi = tot.indexOf(Math.max(...tot));
    const when = tot[bi] / n >= 0.5 ? part[bi] : null;
    return days && when ? days + " " + when[1] : (days || (when ? when[0] : ""));
  }
  function subtitle(tr) {
    const bits = [tr.n + " fois"]; const sl = slot(tr); if (sl) bits.push(sl);
    const m = topKey(tr.modes); if (m && MODES[m]) bits.push(MODES[m]);
    return bits.join(" · ");
  }

  // ---------- Commande vocale ----------
  const STOP = new Set(["le", "la", "les", "l", "un", "une", "du", "de", "des", "au", "aux", "a", "chez", "vers", "dans", "en", "mon", "ma", "mes", "pour", "s", "il", "vous", "plait"]);
  function parseVoice(text) {
    const t = norm(text).replace(/['’\-]/g, " ").replace(/[.,!?;:]/g, " ").replace(/\s+/g, " ").trim();
    if (!t) return null;
    if (/\b(?:trajets?|destinations?|deplacements?)\s+habituel(?:le)?s?\b|\bmes\s+habitudes\b|\bhabitudes\s+de\s+trajet/.test(t) || /^(?:mes\s+)?trajets?\s+(?:appris|favoris|frequents?)$/.test(t)) return { kind: "habit" };
    const m = /^(?:(?:je\s+veux|je\s+voudrais|j\s+aimerais|on\s+va|allons|s\s+il\s+te\s+plait|s\s+il\s+vous\s+plait)\s+)?(?:aller|va|vas|allez|emmene(?:\s+moi)?|conduis(?:\s+moi)?|guide(?:\s+moi)?|direction|itineraire(?:\s+vers)?|route\s+vers)\s+(?:a\s+la\s+|a\s+l\s+|a\s+|au\s+|aux\s+|chez\s+|vers\s+|dans\s+)?(.+)$/.exec(t);
    if (m) { const q = m[1].split(" ").filter(w => w && !STOP.has(w)).join(" ").trim(); if (q.length >= 3) return { kind: "go", query: q }; }
    return null;
  }
  /** Retrouve le trajet appris qui correspond à « boucherie », « pathé »… (préfère ceux qui partent d'ici). */
  function find(query, pos, now) {
    const toks = norm(query).split(/[^a-z0-9]+/).filter(w => w.length >= 3 && !STOP.has(w));
    if (!toks.length) return null;
    const date = now instanceof Date ? now : new Date(now || cfg.now());
    const cands = load().trips.filter(t => {
      const h = " " + norm((t.to.name || "") + " " + (t.to.addr || "")).replace(/[^a-z0-9]+/g, " ") + " ";
      return toks.every(w => h.includes(" " + w) || h.includes(" " + w.replace(/s$/, "")));
    });
    if (!cands.length) return null;
    cands.sort((a, b) => {
      const ia = okPt(pos) && dist(pos, a.from) <= cfg.radius ? 1 : 0, ib = okPt(pos) && dist(pos, b.from) <= cfg.radius ? 1 : 0;
      return (ib - ia) || (score(b, ia ? pos : null, date) - score(a, ib ? pos : null, date));
    });
    return cands[0];
  }

  // ---------- Interface (navigateur uniquement) ----------
  const $ = id => (typeof document !== "undefined" ? document.getElementById(id) : null);
  function hideBanner() { const b = $("habitBanner"); if (b) b.hidden = true; }
  function renderBanner(sugg, pos) {
    const b = $("habitBanner"); if (!b) return false;
    if (!sugg.length) { b.hidden = true; return false; }
    const first = sugg[0].trip;
    b.innerHTML =
      '<div class="habit-head"><h3 id="habitTitle">⭐ Trajets habituels depuis ici</h3>' +
      '<button type="button" class="habit-x" data-habit="hide" aria-label="Masquer les trajets habituels">✕</button></div>' +
      '<p class="habit-from">Depuis : ' + esc(fromLabel(first)) + '</p>' +
      '<ul class="habit-list">' + sugg.map(x => {
        const t = x.trip, ttl = title(t);
        return '<li><button type="button" class="habit-go big-btn" data-habit="go" data-id="' + esc(t.id) + '" aria-label="Y aller : ' + esc(ttl) + ', ' + esc(subtitle(t)) + '">' +
          '<span class="habit-t">' + esc(ttl) + '</span><span class="habit-s">' + esc(subtitle(t)) + '</span><span class="habit-cta" aria-hidden="true">♿ Y aller</span></button></li>';
      }).join("") + '</ul>' +
      '<button type="button" class="habit-manage" data-habit="manage">⚙️ Gérer mes trajets appris</button>';
    b.hidden = false;
    return true;
  }
  /** Affiche le bandeau si la position correspond à un départ connu. force : ignore la discrétion (clic dans la recherche). */
  function show(force) {
    if (!ui || cfg.isNavigating()) { hideBanner(); return []; }
    const pos = cfg.getPos();
    const sugg = suggest({ pos, limit: 3 });
    if (!force && ui.dismissedUntil > cfg.now()) { hideBanner(); return sugg; }
    renderBanner(sugg, pos);
    return sugg;
  }
  function onFix(lat, lon) {
    if (!ui) return;
    const k = Math.round(lat * 400) + ":" + Math.round(lon * 400), now = cfg.now();
    if (k === lastShown.key && now - lastShown.at < 60000) return;
    lastShown = { key: k, at: now };
    show(false);
  }

  function renderManager() {
    const el = $("habitMgrList"); if (!el) return;
    const sw = $("habitOn"); if (sw) sw.checked = isEnabled();
    const l = list();
    el.innerHTML = l.length ? l.map(t =>
      '<li class="habit-row"><div class="habit-row-txt"><b>' + esc(title(t)) + '</b><span>Depuis ' + esc(fromLabel(t)) + '</span><span>' + esc(subtitle(t)) + (t.done ? " · arrivé " + t.done + " fois" : "") +
      (topKey(t.variants) ? " · itinéraire préféré : " + esc(topKey(t.variants)) : "") + '</span></div>' +
      '<button type="button" data-habit="del" data-id="' + esc(t.id) + '" aria-label="Supprimer le trajet vers ' + esc(title(t)) + '">🗑️ Supprimer</button></li>').join("")
      : '<li class="habit-empty">Aucun trajet appris pour le moment. Ils s\'ajoutent automatiquement quand vous lancez un guidage (« Y aller »).</li>';
  }
  function openManager() {
    renderManager();
    const d = $("habitDlg"); if (!d) return;
    if (d.showModal) { try { d.showModal(); } catch { d.setAttribute("open", ""); } } else d.setAttribute("open", "");
  }

  async function launch(tr, why) {
    if (!tr || !cfg.go) return false;
    hideBanner();
    if (cfg.speak && why !== "silent") try { cfg.speak("Trajet vers " + (tr.to.name || streetOf(tr.to.addr) || "votre destination") + ".", false); } catch {}
    await cfg.go(tr);
    return true;
  }

  /** Commande vocale : renvoie true si elle a été traitée ici (sinon l'appli continue sa recherche habituelle). */
  async function voice(text, now) {
    const cmd = parseVoice(text);
    if (!cmd || !isEnabled()) return false;
    const pos = cfg.getPos();
    if (cmd.kind === "habit") {
      const sg = suggest({ pos, now, limit: 3 });
      if (!sg.length) { const m = "Je n'ai pas encore de trajet habituel depuis ici."; if (cfg.toast) cfg.toast(m); if (cfg.speak) cfg.speak(m, false); return true; }
      show(true);
      const b = $("habitBanner"); if (b && b.scrollIntoView) try { b.scrollIntoView({ block: "nearest" }); } catch {}
      if (cfg.speak) cfg.speak("Trajets habituels : " + sg.map(x => title(x.trip)).join(", ") + ".", false);
      return true;
    }
    const tr = find(cmd.query, pos, now);
    if (!tr) return false;                              // rien d'appris sous ce nom : recherche normale
    return launch(tr);
  }

  function bind(o) {
    configure(o);
    if (typeof document === "undefined") return;
    ui = { dismissedUntil: 0 };
    document.addEventListener("click", ev => {
      const el = ev.target && ev.target.closest && ev.target.closest("[data-habit]"); if (!el) return;
      const a = el.getAttribute("data-habit"), id = el.getAttribute("data-id");
      if (a === "hide") { ui.dismissedUntil = cfg.now() + 30 * 60000; hideBanner(); }
      else if (a === "manage") openManager();
      else if (a === "go") { const tr = load().trips.find(t => t.id === id); if (tr) launch(tr); }
      else if (a === "del") { remove(id); renderManager(); show(false); }
      else if (a === "reset") { if (typeof confirm !== "function" || confirm("Oublier tous les trajets appris sur cet appareil ?")) { reset(); renderManager(); hideBanner(); } }
    });
    const sw = $("habitOn"); if (sw) sw.addEventListener("change", () => { setEnabled(sw.checked); if (!sw.checked) hideBanner(); else show(true); });
    const dest = $("destInput");
    if (dest) {
      ["focus", "click"].forEach(e => dest.addEventListener(e, () => { if (!dest.value.trim()) show(true); }));
      dest.addEventListener("input", () => { if (dest.value.trim()) hideBanner(); else show(false); });
    }
    show(false);
  }

  const api = {
    configure, bind, record, confirmArrival, patch, suggest, list, remove, reset, reload, setEnabled, isEnabled,
    find, parseVoice, voice, show, onFix, hide: hideBanner, openManager, renderManager, launch,
    title, subtitle, slot, streetOf, fromLabel, score, dist, MODES, KEY
  };
  return api;
});
