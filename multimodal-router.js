/* GPS PMR — France · multimodal-router.js
 * Itinéraire multimodal porte-à-porte 100 % pensé pour le fauteuil :
 *   trajet fauteuil → arrêt accessible → tram/métro/bus accessible → arrêt d'arrivée accessible → trajet fauteuil final.
 *
 * Sources, dans l'ordre :
 *   1. MOTIS / Transitous  GET https://api.transitous.org/api/v6/plan?pedestrianProfile=WHEELCHAIR  (horaires + temps réel, profil piéton fauteuil)
 *   2. Repli local : graphe lignes + arrêts OpenStreetMap (TransitEngine) — SANS horaires, durées estimées, signalé comme tel
 * Les tronçons fauteuil d'approche et finaux sont TOUJOURS recalculés avec le moteur fauteuil de l'application (Valhalla : pentes, bordures, largeur).
 * Filtres stricts PMR appliqués à chaque itinéraire (cf. evaluate) et marge d'embarquement configurable.
 */
(function (root) {
  "use strict";
  var BASES = ["https://api.transitous.org/api/v6/plan", "https://api.transitous.org/api/v5/plan"];
  var TRANSIT_MODES = "TRAM,SUBWAY,BUS,SUBURBAN,FUNICULAR";
  var SPEED = { tram: 5.0, subway: 8.0, bus: 4.0, trolleybus: 4.0 };      // m/s commerciaux (≈ 18 / 29 / 14 km/h)
  var HEADWAY_MIN = { tram: 6, subway: 4, bus: 10, trolleybus: 10 };      // attente moyenne estimée en repli local (aucun horaire)
  var QUOTA_KEY = "gps_pmr_mm_quota", QUOTA_MAX = 400;                      // < 720 requêtes /plan par 24 h (politique Transitous)
  var cfg = { marginMin: 4, maxTransferSlope: 8, strict: true, timeoutMs: 9000, numItineraries: 4, maxTransfers: 3, bases: BASES, walkSearchM: 900, enabled: true, localFallback: true };
  var H = {};     // hôte : walk, fetch, engine, liftAlerts, getWc, now
  var cacheMem = new Map();

  function init(host) { H = host || {}; if (H.config) Object.assign(cfg, H.config); return api; }
  function config(p) { if (p) Object.keys(p).forEach(function (k) { if (p[k] != null) cfg[k] = p[k]; }); return cfg; }

  // ───────── utilitaires ─────────
  function hav(la1, lo1, la2, lo2) { var r = Math.PI / 180, a = Math.sin((la2 - la1) * r / 2) ** 2 + Math.cos(la1 * r) * Math.cos(la2 * r) * Math.sin((lo2 - lo1) * r / 2) ** 2; return 12742000 * Math.asin(Math.sqrt(a)); }
  function pathLen(p) { var d = 0; for (var i = 1; i < p.length; i++) d += hav(p[i - 1][1], p[i - 1][0], p[i][1], p[i][0]); return d; }
  function cum(p) { var c = [0]; for (var i = 1; i < p.length; i++) c.push(c[i - 1] + hav(p[i - 1][1], p[i - 1][0], p[i][1], p[i][0])); return c; }
  function toMs(v) { if (v == null) return NaN; if (typeof v === "number") return v < 1e12 ? v * 1000 : v; var t = Date.parse(v); return isNaN(t) ? NaN : t; }
  function norm(s) { return String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim(); }
  function distFR(m) { m = Math.round(m); return m >= 1000 ? (m / 1000).toFixed(1).replace(".", ",") + " km" : (Math.round(m / 10) * 10 || m) + " m"; }
  function hhmm(ms) { var d = new Date(ms); return String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0"); }
  var DC = function () { return root.DataCore || (typeof require === "function" ? require("./data-worker.js") : null); };
  var MODE_FR = { tram: "Tram", subway: "Métro", bus: "Bus", trolleybus: "Trolleybus", suburban: "Train de banlieue", funicular: "Funiculaire" };
  var MODE_ICO = { tram: "🚊", subway: "🚇", bus: "🚌", trolleybus: "🚎", suburban: "🚆", funicular: "🚡" };
  function modeKey(m) { m = String(m || "").toLowerCase(); return m === "metro" ? "subway" : (m === "light_rail" ? "tram" : m); }

  // ───────── MOTIS / Transitous ─────────
  function quotaOk() {
    try {
      var d = new Date().toISOString().slice(0, 10), q = JSON.parse(localStorage.getItem(QUOTA_KEY) || "{}");
      if (q.d !== d) q = { d: d, n: 0 };
      if (q.n >= QUOTA_MAX) return false;
      q.n++; localStorage.setItem(QUOTA_KEY, JSON.stringify(q));
    } catch (e) { /* stockage indisponible : on laisse passer */ }
    return true;
  }
  function planUrl(base, ctx) {
    var o = ctx.origin, d = ctx.dest, q = [
      "fromPlace=" + o[1].toFixed(6) + "," + o[0].toFixed(6), "toPlace=" + d.lat.toFixed(6) + "," + d.lon.toFixed(6),
      "time=" + encodeURIComponent(new Date(ctx.when || Date.now()).toISOString()), "arriveBy=false",
      "pedestrianProfile=WHEELCHAIR", "transitModes=" + TRANSIT_MODES, "directModes=WALK",
      "numItineraries=" + cfg.numItineraries, "maxTransfers=" + cfg.maxTransfers,
      "additionalTransferTime=" + Math.round(cfg.marginMin), "useRoutedTransfers=true", "detailedTransfers=true", "language=fr"];
    return base + "?" + q.join("&");
  }
  async function fetchTransitous(ctx) {
    var key = [ctx.origin[1].toFixed(3), ctx.origin[0].toFixed(3), ctx.dest.lat.toFixed(3), ctx.dest.lon.toFixed(3), Math.floor((ctx.when || Date.now()) / 180000), cfg.marginMin].join("|");
    var hit = cacheMem.get(key); if (hit && Date.now() - hit.t < 180000) return hit.j;
    if (!quotaOk()) throw new Error("quota");
    var f = H.fetch || function (u, o, ms) { return fetch(u, o); }, err = null;
    for (var i = 0; i < cfg.bases.length; i++) {
      try {
        var res = await f(planUrl(cfg.bases[i], ctx), { signal: ctx.signal, headers: { Accept: "application/json" } }, cfg.timeoutMs);
        if (res.status === 404 || res.status === 410) { err = new Error("HTTP " + res.status); continue; }      // version d'API retirée : on essaie la précédente
        if (!res.ok) throw new Error("HTTP " + res.status);
        var j = await res.json();
        if (cacheMem.size > 20) cacheMem.clear();
        cacheMem.set(key, { t: Date.now(), j: j });
        return j;
      } catch (e) { err = e; if (e && e.name === "AbortError") throw e; }
    }
    throw err || new Error("transitous");
  }
  function normPlace(p) { p = p || {}; return { name: p.name || "", lat: +p.lat, lon: +p.lon, stopId: p.stopId || "", track: p.track || p.scheduledTrack || "", arr: toMs(p.arrival), dep: toMs(p.departure) }; }
  // Réponse MOTIS → format interne (indépendant du serveur : OTP / Navitia pourront produire le même format)
  function normalize(json) {
    var dc = DC(), out = [];
    ((json && json.itineraries) || []).forEach(function (it) {
      var legs = [], bad = false;
      (it.legs || []).forEach(function (l) {
        var mode = String(l.mode || "").toUpperCase();
        var pts = l.legGeometry && l.legGeometry.points ? dc.decodePolyline(l.legGeometry.points, l.legGeometry.precision == null ? 6 : l.legGeometry.precision) : [];
        var from = normPlace(l.from), to = normPlace(l.to);
        if (mode === "WALK") {
          legs.push({ kind: "walk", from: from, to: to, start: toMs(l.startTime), end: toMs(l.endTime), dur: +l.duration || 0, dist: +l.distance || (pts.length ? pathLen(pts) : 0), coords: pts, steps: (l.steps || []).map(function (s) { return { dist: +s.distance || 0, up: +s.elevationUp || 0, down: +s.elevationDown || 0, dir: String(s.relativeDirection || ""), street: s.streetName || "" }; }) });
        } else if (/^(TRAM|SUBWAY|METRO|BUS|COACH|SUBURBAN|FUNICULAR|RAIL|REGIONAL_RAIL|REGIONAL_FAST_RAIL|CABLE_CAR|AERIAL_LIFT|AREAL_LIFT|FERRY|TROLLEYBUS)$/.test(mode)) {
          var color = dc.normColor(l.routeColor, ""), ref = l.routeShortName || l.displayName || l.routeLongName || "";
          legs.push({ kind: "transit", mode: modeKey(mode), from: from, to: to, start: toMs(l.startTime), end: toMs(l.endTime), dur: +l.duration || 0, dist: +l.distance || (pts.length ? pathLen(pts) : 0), coords: pts,
            color: color || "", textColor: dc.normColor(l.routeTextColor, ""), ref: String(ref).slice(0, 14), headsign: l.headsign || "", agency: l.agencyName || "", tripId: l.tripId || "",
            wheelchair: l.wheelchairAccessible === "ACCESSIBLE" ? "ACCESSIBLE" : (l.wheelchairAccessible === "NOT_ACCESSIBLE" ? "NOT_ACCESSIBLE" : null),
            realTime: !!l.realTime, cancelled: !!l.cancelled, alerts: (l.alerts || []).map(function (a) { return a.headerText || a.descriptionText || ""; }).filter(Boolean).slice(0, 3),
            stops: [from].concat((l.intermediateStops || []).map(normPlace), [to]) });
        } else bad = true;       // vélo, voiture… : jamais dans un trajet fauteuil
      });
      if (bad || !legs.some(function (l) { return l.kind === "transit"; })) return;
      out.push({ legs: legs, start: toMs(it.startTime), end: toMs(it.endTime), dur: +it.duration || 0, transfers: +it.transfers || 0, source: "transitous" });
    });
    return out;
  }

  // ───────── Filtres stricts PMR ─────────
  function maxIncline(leg) {
    var m = null, stairs = false;
    (leg.steps || []).forEach(function (s) {
      if (/STAIRS|ESCALATOR/i.test(s.dir)) stairs = true;
      if (s.dist >= 12 && (s.up || s.down)) { var g = Math.max(s.up, s.down) / s.dist * 100; if (m == null || g > m) m = g; }
    });
    return { slope: m, stairs: stairs };
  }
  function engine() { return H.engine || root.TransitEngine || null; }
  function stopInfo(pl) {
    var E = engine(), st = E && E.stopAt ? E.stopAt(pl.lat, pl.lon, 45, pl.name) : null, status = E && st ? E.stopStatus(st) : { ok: true, level: "unknown", reasons: [] };
    var lifts = [];
    try { if (H.liftAlerts) lifts = H.liftAlerts(pl.name) || []; } catch (e) {}
    if (lifts.length) { status = Object.assign({}, status, { ok: false }); status.reasons = (status.reasons || []).concat(["Ascenseur / équipement signalé en panne"]); status.lift = lifts; }
    return { stop: st, status: status, lifts: lifts };
  }
  function evaluate(it, ctx) {
    ctx = ctx || {};
    var maxS = ctx.maxSlope != null ? ctx.maxSlope : cfg.maxTransferSlope, reasons = [], warns = [], full = true, tr = it.legs.filter(function (l) { return l.kind === "transit"; });
    var firstT = it.legs.indexOf(tr[0]), lastT = it.legs.indexOf(tr[tr.length - 1]), maxTransferSlope = null, quais = [];
    tr.forEach(function (l) {
      if (l.cancelled) reasons.push("Course supprimée sur " + (l.ref || l.mode));
      if (l.wheelchair === "NOT_ACCESSIBLE") reasons.push((MODE_FR[l.mode] || "Véhicule") + " " + l.ref + " : véhicule non accessible aux fauteuils (données du réseau)");
      else if (l.wheelchair !== "ACCESSIBLE") { full = false; warns.push((MODE_FR[l.mode] || "Véhicule") + " " + l.ref + " : accessibilité du véhicule non publiée"); }
      [l.from, l.to].forEach(function (pl, k) {
        var s = stopInfo(pl); l[k ? "toInfo" : "fromInfo"] = s;
        if (!s.status.ok) reasons.push("« " + pl.name + " » : " + s.status.reasons.join(" ; "));
        else if (s.status.level === "limited") { full = false; warns.push("« " + pl.name + " » : accessibilité limitée"); }
        else if (s.status.level === "unknown" && l.wheelchair !== "ACCESSIBLE") full = false;
        quais.push(s);
      });
    });
    it.legs.forEach(function (l, i) {
      if (l.kind !== "walk" || i <= firstT || i >= lastT) return;      // correspondances uniquement (approche et final : moteur fauteuil de l'app)
      var m = maxIncline(l);
      if (m.stairs) reasons.push("Correspondance avec escaliers");
      if (m.slope != null) { maxTransferSlope = Math.max(maxTransferSlope || 0, m.slope); if (m.slope > maxS) reasons.push("Correspondance trop pentue (" + Math.round(m.slope) + " % > " + maxS + " %)"); }
      else if (l.dist > 40) { full = false; warns.push("Pente de la correspondance inconnue"); }
    });
    if (it.source === "local") full = full && !!it.fullByData;
    return { ok: reasons.length === 0, level: reasons.length ? "no" : (full ? "full" : "partial"), reasons: reasons, warns: warns, maxTransferSlope: maxTransferSlope };
  }
  // Classement : plancher bas d'abord (tram/métro), pénalités bus / inconnu / correspondances
  function rank(it, ev) {
    var min = (it.dur || ((it.end - it.start) / 1000)) / 60, c = min;
    it.legs.forEach(function (l) { if (l.kind !== "transit") return; if (l.mode === "bus" || l.mode === "trolleybus") c += 2; if (l.wheelchair !== "ACCESSIBLE") c += 6; });
    c += (it.transfers || 0) * 3 + (ev.level === "partial" ? 12 : 0) + (ev.maxTransferSlope || 0) * 0.5;
    return c;
  }

  // ───────── Repli local : graphe OSM (lignes + arrêts), sans horaires ─────────
  function sliceLine(line, a, b) {
    var best = null;
    (line.parts || []).forEach(function (pts) {
      var ia = -1, ib = -1, da = 1e9, db = 1e9;
      pts.forEach(function (c, i) { var x = hav(a.lat, a.lon, c[1], c[0]); if (x < da) { da = x; ia = i; } var y = hav(b.lat, b.lon, c[1], c[0]); if (y < db) { db = y; ib = i; } });
      if (da > 90 || db > 90 || ia === ib) return;
      var s = ia < ib ? pts.slice(ia, ib + 1) : pts.slice(ib, ia + 1).reverse();
      if (!best || s.length > best.length) best = s;
    });
    return best;
  }
  function localPlan(ctx) {
    var E = engine(), net = E && E.getNetwork && E.getNetwork(); if (!net || !net.lines.length) return [];
    var o = ctx.origin, d = ctx.dest, R = cfg.walkSearchM;
    var A = E.nearStops(o[1], o[0], R, 40).filter(function (x) { return E.stopStatus(x.stop).ok; }), B = E.nearStops(d.lat, d.lon, R, 40).filter(function (x) { return E.stopStatus(x.stop).ok; });
    if (!A.length || !B.length) return [];
    var distA = new Map(A.map(function (x) { return [x.stop.id, x.d]; })), distB = new Map(B.map(function (x) { return [x.stop.id, x.d]; })), cands = [];
    net.lines.forEach(function (line) {
      var idx = new Map(); line.stops.forEach(function (id, i) { if (!idx.has(id)) idx.set(id, i); });
      var bestA = null, bestB = null;
      distA.forEach(function (dd, id) { if (idx.has(id) && (!bestA || dd < bestA.dd)) bestA = { id: id, dd: dd, i: idx.get(id) }; });
      if (!bestA) return;
      distB.forEach(function (dd, id) { if (idx.has(id) && idx.get(id) > bestA.i && (!bestB || dd < bestB.dd)) bestB = { id: id, dd: dd, i: idx.get(id) }; });
      if (!bestB || bestB.i - bestA.i < 1) return;
      var sa = net.byId.get(bestA.id), sb = net.byId.get(bestB.id);
      var seq = line.stops.slice(bestA.i, bestB.i + 1).map(function (id) { return net.byId.get(id); }).filter(Boolean);
      var slice = sliceLine(line, sa, sb), schem = false;
      if (!slice) { slice = seq.map(function (s) { return [s.lon, s.lat]; }); schem = true; }
      var rideM = pathLen(slice), sp = SPEED[line.mode] || 4, rideS = rideM / sp, wait = (HEADWAY_MIN[line.mode] || 10) * 60;
      var cost = (bestA.dd + bestB.dd) * 1.3 / 1.1 + rideS + wait;
      var stA = E.stopStatus(sa), stB = E.stopStatus(sb), lowMode = line.mode === "tram" || line.mode === "subway";
      var fullByData = lowMode && sa.wc === "yes" && sb.wc === "yes";
      cands.push({ cost: cost, it: { source: "local", fullByData: fullByData, schematic: schem, transfers: 0, dur: Math.round(cost), start: NaN, end: NaN,
        legs: [{ kind: "walk", from: { name: "Départ", lat: o[1], lon: o[0] }, to: placeOf(sa), dur: Math.round(bestA.dd * 1.3 / 1.1), dist: bestA.dd * 1.3, coords: [], steps: [] },
          { kind: "transit", mode: line.mode, from: placeOf(sa), to: placeOf(sb), start: NaN, end: NaN, dur: Math.round(rideS), dist: rideM, coords: slice, color: line.color, textColor: line.textColor, ref: line.ref, headsign: line.to || "", agency: line.operator || line.network || "",
            wheelchair: fullByData ? "ACCESSIBLE" : null, realTime: false, cancelled: false, alerts: [], estimatedWait: wait, stops: seq.map(placeOf) },
          { kind: "walk", from: placeOf(sb), to: { name: d.name || "Destination", lat: d.lat, lon: d.lon }, dur: Math.round(bestB.dd * 1.3 / 1.1), dist: bestB.dd * 1.3, coords: [], steps: [] }] } });
    });
    cands.sort(function (a, b) { return a.cost - b.cost; });
    var seen = new Set(), out = [];
    cands.forEach(function (c) { var k = c.it.legs[1].ref + c.it.legs[1].mode; if (seen.has(k) || out.length >= 3) return; seen.add(k); out.push(c.it); });
    return out;
    function placeOf(s) { return { name: s.name || "Arrêt", lat: s.lat, lon: s.lon, stopId: String(s.id), track: "" }; }
  }

  // ───────── Construction de la variante (itinéraire affichable / navigable) ─────────
  function slopeText(p) { return p == null ? "" : " (pente max " + Math.round(p) + " %)"; }
  function stopLabel(info) {
    if (!info || !info.stop) return "";
    var s = info.stop, b = [];
    if (s.wc === "yes") b.push("quai accessible ♿"); else if (s.wc === "limited") b.push("accessibilité limitée");
    if (s.lowFloor === true) b.push("quai surbaissé");
    if (s.audio) b.push("annonces sonores"); if (s.visual) b.push("affichage visuel");
    return b.length ? " (" + b.join(", ") + ")" : "";
  }
  async function walkLeg(from, to, fallbackLeg) {
    var t = null;
    try { t = H.walk ? await H.walk([from.lon, from.lat], to.lat, to.lon) : null; } catch (e) { t = null; }
    if (t && t.coords && t.coords.length > 1) return { coords: t.coords, steps: t.steps, timeSec: t.timeSec, lengthM: t.lengthM, engine: true };
    var c = fallbackLeg && fallbackLeg.coords && fallbackLeg.coords.length > 1 ? fallbackLeg.coords : [[from.lon, from.lat], [to.lon, to.lat]];
    var m = pathLen(c);
    return { coords: c, steps: [{ instruction: "Roulez " + distFR(m) + " jusqu'à « " + (to.name || "l'arrêt") + " ».", distance: Math.round(m), type: 0, verbalPost: "", beginIdx: 0, endIdx: c.length - 1 }, { instruction: "Vous êtes arrivé.", distance: 0, type: 4, verbalPost: "", beginIdx: c.length - 1, endIdx: c.length - 1 }], timeSec: Math.round(m / 1.1), lengthM: Math.round(m), engine: false };
  }
  async function buildVariant(it, ev, ctx) {
    var legs = it.legs, tIdx = [];
    legs.forEach(function (l, i) { if (l.kind === "transit") tIdx.push(i); });
    var f = tIdx[0], l = tIdx[tIdx.length - 1], first = legs[f], last = legs[l];
    var origin = ctx.origin, dest = ctx.dest, marginS = Math.round(cfg.marginMin * 60);
    var wA = await walkLeg({ lon: origin[0], lat: origin[1] }, first.from, legs.slice(0, f).filter(function (x) { return x.kind === "walk"; })[0]);
    var wB = await walkLeg(last.to, { lat: dest.lat, lon: dest.lon, name: dest.name }, legs.slice(l + 1).filter(function (x) { return x.kind === "walk"; })[0]);
    // faisabilité : on doit arriver à l'arrêt, + marge, avant le départ du véhicule (horaires connus uniquement)
    if (isFinite(first.start) && ctx.when) {
      var arrive = ctx.when + (wA.timeSec + marginS) * 1000;
      if (first.start < arrive - 20000) return { missed: true, by: Math.round((arrive - first.start) / 1000) };
    }
    var coords = wA.coords.slice(), steps = [], segs = [], rides = [], walkLegs = [], walkSec = wA.timeSec + wB.timeSec, rideSec = 0, rideM = 0, midWalkSec = 0;
    var push = function (pts) { if (!pts || !pts.length) return; var s = coords.length ? 1 : 0; for (var i = s; i < pts.length; i++) coords.push(pts[i]); };
    var addSteps = function (arr, off) { arr.forEach(function (s) { steps.push(Object.assign({}, s, { beginIdx: s.beginIdx + off, endIdx: s.endIdx + off })); }); };
    // 1. approche
    var nA = coords.length;
    addSteps(wA.steps.slice(0, -1), 0);
    segs.push({ kind: "walk", role: "approach", i0: 0, i1: nA - 1 });
    walkLegs.push([wA.coords, 0]);
    var curIdx = nA - 1;
    // 2. tronçons transport + correspondances
    for (var i = f; i <= l; i++) {
      var leg = legs[i];
      if (leg.kind === "transit") {
        var info = leg.fromInfo || stopInfo(leg.from), infoTo = leg.toInfo || stopInfo(leg.to);
        steps.push({ instruction: "Rejoignez l'arrêt « " + leg.from.name + " »" + stopLabel(info) + ".", distance: 0, type: 0, verbalPost: "", beginIdx: curIdx, endIdx: curIdx, boardStop: true });
        var rc = leg.coords && leg.coords.length > 1 ? leg.coords : leg.stops.map(function (s) { return [s.lon, s.lat]; });
        var off = coords.length - 1, b0 = coords.length - 1;
        coords.push.apply(coords, rc.slice(1));
        var b1 = coords.length - 1, nStops = Math.max(1, leg.stops.length - 1), mins = Math.max(1, Math.round(leg.dur / 60)), dm = pathLen(rc);
        var dep = isFinite(leg.start) ? "départ " + hhmm(leg.start) + (leg.realTime ? " (temps réel)" : "") + ", " : "";
        var label = (MODE_FR[leg.mode] || "Transport") + " " + leg.ref;
        steps.push({ instruction: "Prenez le " + label.replace(/^(Tram|Métro|Bus|Trolleybus)/, function (m) { return m.toLowerCase(); }) + (leg.headsign ? " direction " + leg.headsign : "") + " (" + dep + nStops + " arrêt" + (nStops > 1 ? "s" : "") + ", ~" + mins + " min).", distance: Math.round(dm), type: 0, transit: true, verbalPost: "", beginIdx: b0, endIdx: b1 });
        steps.push({ instruction: "Descendez à « " + leg.to.name + " »" + stopLabel(infoTo) + ".", distance: 0, type: 0, verbalPost: "", beginIdx: b1, endIdx: b1, alightStop: true });
        segs.push({ kind: "transit", i0: b0, i1: b1, color: leg.color || "#5856d6", textColor: leg.textColor || "#ffffff", ref: leg.ref, mode: leg.mode, headsign: leg.headsign });
        rides.push({ i0: b0, i1: b1, ref: leg.ref, mode: leg.mode, color: leg.color || "#5856d6", headsign: leg.headsign, agency: leg.agency, realTime: leg.realTime, depMs: leg.start, wheelchair: leg.wheelchair,
          board: { name: leg.from.name, lat: leg.from.lat, lon: leg.from.lon }, alight: { name: leg.to.name, lat: leg.to.lat, lon: leg.to.lon }, estimatedWait: leg.estimatedWait || 0,
          stops: leg.stops.map(function (s) { return { name: s.name, lat: s.lat, lon: s.lon, t: isFinite(s.arr) ? s.arr : (isFinite(s.dep) ? s.dep : NaN) }; }), alerts: leg.alerts || [], boardInfo: slim(info), alightInfo: slim(infoTo) });
        rideSec += leg.dur; rideM += dm; curIdx = b1;
      } else if (i > f && i < l) {                 // correspondance (géométrie du serveur)
        var wc = leg.coords && leg.coords.length > 1 ? leg.coords : [[leg.from.lon, leg.from.lat], [leg.to.lon, leg.to.lat]], s0 = coords.length - 1;
        coords.push.apply(coords, wc.slice(1)); var s1 = coords.length - 1, m = leg.dist || pathLen(wc), inc = maxIncline(leg);
        steps.push({ instruction: "Correspondance : roulez " + distFR(m) + slopeText(inc.slope) + " jusqu'à « " + leg.to.name + " ».", distance: Math.round(m), type: 0, verbalPost: "", beginIdx: s0, endIdx: s1 });
        segs.push({ kind: "walk", role: "transfer", i0: s0, i1: s1 }); walkLegs.push([wc, 0]); walkSec += leg.dur; midWalkSec += leg.dur; curIdx = s1;
      }
    }
    // 3. final
    var offB = coords.length - 1;
    coords.push.apply(coords, wB.coords.slice(1));
    addSteps(wB.steps, offB);
    segs.push({ kind: "walk", role: "final", i0: offB, i1: coords.length - 1 });
    walkLegs.push([wB.coords, 0]);
    // décalages le long du tracé des tronçons fauteuil (pour l'analyse pente / obstacles)
    var cc = cum(coords); walkLegs.forEach(function (w, k) { var seg = segs.filter(function (s) { return s.kind === "walk"; })[k]; w[1] = seg ? cc[seg.i0] : 0; });
    var apiTotal = isFinite(it.start) && isFinite(it.end) ? (it.end - it.start) / 1000 : NaN, apiWalkA = legs.slice(0, f).reduce(function (a, x) { return a + (x.dur || 0); }, 0), apiWalkB = legs.slice(l + 1).reduce(function (a, x) { return a + (x.dur || 0); }, 0);
    var total;
    if (isFinite(apiTotal)) total = Math.max(rideSec, apiTotal + (wA.timeSec - apiWalkA) + (wB.timeSec - apiWalkB) + marginS);
    else total = wA.timeSec + wB.timeSec + midWalkSec + rideSec + marginS + (first.estimatedWait || 0);
    var wait = Math.max(0, total - walkSec - rideSec);
    var transfers = tIdx.length - 1;
    return { missed: false, v: {
      key: "multi", ico: "🚇", label: "Multimodal PMR", coords: coords, steps: steps, timeSec: Math.round(total), lengthM: Math.round(wA.lengthM + wB.lengthM + rideM + midWalkSec * 1.1),
      walkM: Math.round(wA.lengthM + wB.lengthM), rideM: Math.round(rideM), chairSec: Math.round(walkSec), onboardSec: Math.round(rideSec), waitSec: Math.round(wait), transfers: transfers,
      level: ev.level, warns: ev.warns, maxTransferSlope: ev.maxTransferSlope, marginMin: cfg.marginMin, source: it.source, estimated: it.source === "local", schematic: !!it.schematic,
      segments: segs, rides: rides, legs: walkLegs, engineWalks: wA.engine && wB.engine, alerts: null, analysis: null, score: null, tsBuilt: Date.now(),
      attribution: it.source === "transitous" ? { text: "Horaires et itinéraires : Transitous (MOTIS) — données ouvertes des réseaux", url: "https://transitous.org/sources/" } : null
    } };
    function slim(i) { return i ? { wc: i.stop ? i.stop.wc : "unknown", low: i.stop ? i.stop.lowFloor : null, audio: !!(i.stop && i.stop.audio), visual: !!(i.stop && i.stop.visual), ok: i.status.ok, reasons: i.status.reasons || [] } : null; }
  }

  // ───────── Planification complète ─────────
  async function plan(ctx) {
    var notes = [], rejected = [], best = null, source = "none";
    ctx.when = ctx.when || Date.now();
    var maxSlope = ctx.maxSlope != null ? ctx.maxSlope : (H.getWc ? H.getWc().maxSlope : cfg.maxTransferSlope);
    var online = typeof navigator === "undefined" || navigator.onLine !== false;
    async function tryItins(list, src) {
      var scored = [];
      list.forEach(function (it) { var ev = evaluate(it, { maxSlope: maxSlope }); if (!ev.ok) { rejected.push({ source: src, reasons: ev.reasons }); return; } scored.push({ it: it, ev: ev, c: rank(it, ev) }); });
      scored.sort(function (a, b) { return a.c - b.c; });
      var missed = 0;
      for (var i = 0; i < Math.min(3, scored.length); i++) {
        if (ctx.signal && ctx.signal.aborted) return null;
        var r = await buildVariant(scored[i].it, scored[i].ev, ctx);
        if (r.missed) { missed++; continue; }
        r.v.alternatives = scored.length - 1; return r.v;
      }
      if (missed) notes.push("Les premiers départs sont trop proches pour rejoindre l'arrêt avec la marge PMR (" + cfg.marginMin + " min).");
      return null;
    }
    if (cfg.enabled && online) {
      try {
        var js = await fetchTransitous(ctx), its = normalize(js);
        if (!its.length) notes.push("Transitous ne propose aucun trajet avec transport en commun pour ce parcours.");
        best = await tryItins(its, "transitous"); if (best) source = "transitous";
        else if (its.length) notes.push("Aucun des " + its.length + " trajets proposés ne respecte vos critères PMR (ascenseurs, pentes, accessibilité).");
      } catch (e) {
        if (e && e.name === "AbortError") throw e;
        notes.push(e && e.message === "quota" ? "Quota quotidien de requêtes Transitous atteint : calcul local." : "Transitous indisponible (réseau ou accès navigateur refusé) : calcul local.");
      }
    } else if (!online) notes.push("Hors ligne : calcul local sans horaires.");
    if (!best && cfg.localFallback) {
      var loc = localPlan(ctx);
      if (loc.length) { best = await tryItins(loc, "local"); if (best) { source = "local"; notes.push("Trajet estimé sans horaires (graphe OpenStreetMap) : consultez les prochains passages avant de partir."); } }
      else notes.push("Pas de ligne accessible trouvée à moins de " + distFR(cfg.walkSearchM) + " du départ et de l'arrivée.");
    }
    return { variant: best, source: source, notes: notes, rejected: rejected };
  }

  // ───────── Comparaison « 100 % fauteuil » / « Multimodal PMR » ─────────
  function maxGradeOf(v) {
    var m = null;
    (v.alerts || []).forEach(function (a) { if (a.kind === "slope") m = Math.max(m || 0, a.peak || a.grade || 0); });
    if (v.maxGrade != null) m = Math.max(m || 0, v.maxGrade);
    return m;
  }
  function compare(base, multi) {
    var d = base.timeSec - multi.timeSec;
    return {
      chair: { timeSec: base.timeSec, lengthM: base.lengthM, maxGrade: maxGradeOf(base), climb: base.climb != null ? base.climb : null },
      multi: { timeSec: multi.timeSec, chairSec: multi.chairSec, onboardSec: multi.onboardSec, waitSec: multi.waitSec, transfers: multi.transfers, walkM: multi.walkM, rideM: multi.rideM, level: multi.level, maxGrade: maxGradeOf(multi), estimated: !!multi.estimated },
      deltaSec: d, better: Math.abs(d) < 120 ? "tie" : (d > 0 ? "multi" : "chair"),
      chairSavedM: Math.max(0, base.lengthM - multi.walkM)
    };
  }
  function summarize(c) {
    var m = Math.round(Math.abs(c.deltaSec) / 60);
    if (c.better === "tie") return "Durées équivalentes : choisissez selon votre fatigue (le multimodal économise " + distFR(c.chairSavedM) + " de roulage).";
    return c.better === "multi" ? "Multimodal PMR plus rapide de " + m + " min et " + distFR(c.chairSavedM) + " de roulage en moins." : "Tout en fauteuil plus rapide de " + m + " min (mais " + distFR(c.chairSavedM) + " de roulage en plus).";
  }
  // Feuille de route chronologique (texte), pentes issues de l'analyse quand elle est disponible
  function roadmap(v) {
    var out = [], n = 1, wi = 0, wk = v.segments.filter(function (s) { return s.kind === "walk"; });
    var cc = cum(v.coords);
    v.segments.forEach(function (s) {
      if (s.kind === "walk") {
        var m = cc[s.i1] - cc[s.i0], slope = s.maxGrade != null ? s.maxGrade : null, ride = v.rides, toStop;
        if (s.role === "approach") toStop = ride[0] && ride[0].board; else if (s.role === "transfer") { var k = v.segments.filter(function (x) { return x.kind === "transit"; }).findIndex(function (x) { return x.i0 >= s.i1; }); toStop = ride[k] && ride[k].board; }
        var info = s.role === "approach" ? ride[0] && ride[0].boardInfo : null;
        var q = info && info.wc === "yes" ? " (quai accessible ♿)" : (info && info.wc === "limited" ? " (⚠️ accessibilité limitée)" : (toStop ? " (accessibilité du quai à vérifier)" : ""));
        out.push({ n: n++, ico: "♿", walk: true, text: "Rouler " + distFR(m) + slopeText(slope) + (toStop ? " jusqu'à l'arrêt « " + toStop.name + " »" + q : " jusqu'à destination") });
        wi++;
      } else {
        var r = v.rides.find(function (x) { return x.i0 === s.i0; }), nst = Math.max(1, r.stops.length - 1);
        var rs = r.stops.length > 1 && isFinite(r.stops[r.stops.length - 1].t) && isFinite(r.stops[0].t) ? Math.max(1, Math.round((r.stops[r.stops.length - 1].t - r.stops[0].t) / 60000)) : Math.max(1, Math.round(pathLen(v.coords.slice(s.i0, s.i1 + 1)) / (SPEED[r.mode] || 4) / 60));
        out.push({ n: n++, ico: MODE_ICO[r.mode] || "🚌", ride: true, color: r.color, text: "Prendre le " + (MODE_FR[r.mode] || "transport") + " " + r.ref + (r.headsign ? " direction " + r.headsign : "") + " (" + nst + " arrêt" + (nst > 1 ? "s" : "") + ", ~" + rs + " min" + (isFinite(r.depMs) ? ", départ " + hhmm(r.depMs) : "") + ")" });
        out.push({ n: n++, ico: "⬇️", text: "Descendre à « " + r.alight.name + " »" + (r.alightInfo && r.alightInfo.wc === "yes" ? " (quai accessible ♿)" : "") });
      }
    });
    return out;
  }

  // ───────── Guidage multimodal (état + évènements ; l'app gère voix / vibration / HUD) ─────────
  function createGuide(v) {
    var rides = (v.rides || []).map(function (r) {
      var line = v.coords.slice(r.i0, r.i1 + 1), c = cum(line);
      var stops = r.stops.map(function (s) { var p = proj(line, c, s.lat, s.lon); return { name: s.name, lat: s.lat, lon: s.lon, t: s.t, along: p.along }; });
      // les arrêts sont ordonnés : on force la monotonie de la projection
      for (var i = 1; i < stops.length; i++) if (stops[i].along < stops[i - 1].along) stops[i].along = stops[i - 1].along;
      stops[0].along = 0; stops[stops.length - 1].along = c[c.length - 1];
      return { r: r, line: line, c: c, stops: stops, total: c[c.length - 1] };
    });
    var G = { k: 0, phase: "approach", speak: {}, fixes: 0, lastFix: 0, lastStopsLeft: null, boardedAt: 0, slowN: 0, board: 0 };
    function proj(line, c, lat, lon) {
      var best = { off: Infinity, along: 0 }, kx = 111320 * Math.cos(lat * Math.PI / 180), ky = 110540;
      for (var i = 0; i < line.length - 1; i++) {
        var ax = line[i][0] * kx, ay = line[i][1] * ky, bx = line[i + 1][0] * kx, by = line[i + 1][1] * ky, px = lon * kx, py = lat * ky, dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
        var t = l2 > 0 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l2)) : 0, d = Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
        if (d < best.off) best = { off: d, along: c[i] + t * Math.sqrt(l2) };
      }
      return best;
    }
    function stopsLeftAt(R, along) { var n = 0; for (var i = 1; i < R.stops.length; i++) if (R.stops[i].along > along + 20) n++; return Math.max(n, 0); }
    function once(key) { if (G.speak[key]) return false; G.speak[key] = 1; return true; }
    function ev(type, extra) { return Object.assign({ type: type, ride: G.k }, extra || {}); }
    function hud(R, extra) {
      var r = R && R.r; if (!r) return null;
      var base = { ico: MODE_ICO[r.mode] || "🚌", ref: r.ref, color: r.color, phase: G.phase, board: r.board.name, alight: r.alight.name, headsign: r.headsign };
      return Object.assign(base, extra || {});
    }
    function update(fix) {
      var out = [], R = rides[G.k];
      if (!R || G.phase === "done") return { phase: G.phase, events: out, hud: null, onboard: false };
      var lat = fix.lat, lon = fix.lon, speed = fix.speed != null && isFinite(fix.speed) ? fix.speed : null, now = fix.ts || Date.now();
      G.lastFix = now; G.fixes++;
      var p = proj(R.line, R.c, lat, lon), dBoard = hav(lat, lon, R.r.board.lat, R.r.board.lon), dAlight = hav(lat, lon, R.r.alight.lat, R.r.alight.lon);
      if (G.phase === "approach" || G.phase === "transfer") {
        if (dBoard <= 40) { G.phase = "wait"; if (once("wait" + G.k)) out.push(ev("at_stop", { stop: R.r.board.name, ref: R.r.ref, headsign: R.r.headsign, depMs: R.r.depMs })); }
      }
      if (G.phase === "wait" || G.phase === "approach" || G.phase === "transfer") {
        // monté à bord : on s'éloigne de l'arrêt en suivant la ligne, plus vite qu'un fauteuil (≥ 9 km/h), ou franchement loin
        var moved = p.along >= 70 && p.off <= 45 && ((speed != null && speed >= 2.5) || p.along >= 200);
        if (moved && (G.phase === "wait" || dBoard <= 120)) G.board++; else G.board = 0;
        if (G.board >= 2) { G.phase = "onboard"; G.lastStopsLeft = null; G.speak = Object.assign(G.speak, {}); out.push(ev("boarded", { stopsLeft: stopsLeftAt(R, p.along), alight: R.r.alight.name, ref: R.r.ref })); }
      }
      if (G.phase === "onboard") {
        var left = stopsLeftAt(R, p.along);
        if (G.lastStopsLeft != null && left < G.lastStopsLeft && left > 0) out.push(ev("stop_passed", { stopsLeft: left, next: nextName(R, p.along) }));
        G.lastStopsLeft = left;
        if (left <= 1 && once("next" + G.k)) out.push(ev("alight_next", { stop: R.r.alight.name, stopsLeft: left }));
        if (dAlight <= 80 && once("now" + G.k)) out.push(ev("alight_now", { stop: R.r.alight.name }));
        var stopped = speed != null ? speed <= 1.2 : true;
        if (dAlight <= 45 && stopped) G.slowN++; else if (dAlight > 70) G.slowN = 0;
        if (G.slowN >= 2) { out.push(ev("alighted", { stop: R.r.alight.name })); G.k++; G.slowN = 0; G.phase = G.k < rides.length ? "transfer" : "final"; if (G.phase === "final") out.push(ev("final")); }
        return { phase: G.phase, events: out, onboard: G.phase === "onboard", stopsLeft: left, hud: G.phase === "onboard" ? hud(R, { stopsLeft: left, next: nextName(R, p.along), etaMs: etaTo(R, p.along) }) : null };
      }
      return { phase: G.phase, events: out, onboard: false, hud: hud(R, { dist: Math.round(dBoard) }) };
    }
    function nextName(R, along) { for (var i = 1; i < R.stops.length; i++) if (R.stops[i].along > along + 20) return R.stops[i].name; return R.r.alight.name; }
    function etaTo(R, along) { var s = R.stops[R.stops.length - 1]; return isFinite(s.t) ? s.t : NaN; }
    // Souterrain / signal GPS perdu : estimation par horaires théoriques ou temps réel (valable uniquement avec Transitous)
    function estimate(now) {
      var R = rides[G.k]; if (!R || G.phase !== "onboard") return null;
      var passed = 0; for (var i = 1; i < R.stops.length; i++) if (isFinite(R.stops[i].t) && R.stops[i].t <= now) passed = i;
      var left = Math.max(0, R.stops.length - 1 - passed);
      var out = [];
      if (left !== G.lastStopsLeft && isFinite(R.stops[R.stops.length - 1].t)) {
        if (G.lastStopsLeft != null && left < G.lastStopsLeft && left > 0) out.push(ev("stop_passed", { stopsLeft: left, next: R.stops[passed + 1] ? R.stops[passed + 1].name : R.r.alight.name, estimated: true }));
        G.lastStopsLeft = left;
        if (left <= 1 && once("next" + G.k)) out.push(ev("alight_next", { stop: R.r.alight.name, stopsLeft: left, estimated: true }));
      }
      return { events: out, stopsLeft: left };
    }
    function manual(ev0) { // boutons « Je suis monté » / « Je suis descendu » (secours si la détection échoue)
      var R = rides[G.k]; if (!R) return [];
      if (ev0 === "board" && G.phase !== "onboard") { G.phase = "onboard"; G.lastStopsLeft = null; return [ev("boarded", { stopsLeft: R.stops.length - 1, alight: R.r.alight.name, ref: R.r.ref, manual: true })]; }
      if (ev0 === "alight" && G.phase === "onboard") { var e = [ev("alighted", { stop: R.r.alight.name })]; G.k++; G.phase = G.k < rides.length ? "transfer" : "final"; return e; }
      return [];
    }
    return { update: update, estimate: estimate, manual: manual, state: function () { return { phase: G.phase, ride: G.k, rides: rides.length, onboard: G.phase === "onboard", lastFix: G.lastFix }; }, rides: rides };
  }
  // Phrases françaises prêtes à être lues
  function say(e) {
    switch (e.type) {
      case "at_stop": return "Vous êtes à l'arrêt " + e.stop + ". " + (e.ref ? "Ligne " + e.ref : "") + (e.headsign ? ", direction " + e.headsign : "") + ". Placez-vous à l'emplacement réservé aux fauteuils.";
      case "boarded": return "Vous êtes à bord. " + e.stopsLeft + " arrêt" + (e.stopsLeft > 1 ? "s" : "") + " avant " + e.alight + ".";
      case "stop_passed": return e.stopsLeft === 1 ? "" : e.stopsLeft + " arrêts restants. Prochain arrêt : " + e.next + ".";
      case "alight_next": return "Prochain arrêt : " + e.stop + ". Préparez-vous à descendre. Demandez l'arrêt si nécessaire.";
      case "alight_now": return "Descendez ici : " + e.stop + ".";
      case "alighted": return "Vous êtes descendu à " + e.stop + ".";
      default: return "";
    }
  }

  var api = { init: init, config: config, cfg: cfg, plan: plan, normalize: normalize, evaluate: evaluate, rank: rank, localPlan: localPlan, fetchTransitous: fetchTransitous, planUrl: planUrl, buildVariant: buildVariant,
    compare: compare, summarize: summarize, roadmap: roadmap, createGuide: createGuide, say: say, maxGradeOf: maxGradeOf, MODE_ICO: MODE_ICO, MODE_FR: MODE_FR, distFR: distFR, _cache: cacheMem };
  root.MultimodalRouter = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof self !== "undefined" ? self : globalThis);
