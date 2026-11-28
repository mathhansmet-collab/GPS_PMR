/* GPS PMR — France · data-worker.js
 * Calculs lourds hors du fil principal : décodage de polylignes (MOTIS : précision 6 ou 7 ; Valhalla : 6),
 * analyse des réponses Overpass (lignes + arrêts + accessibilité), index spatial des arrêts.
 * Le fichier fonctionne de 3 façons : Web Worker (new Worker("data-worker.js")), script classique (window.DataCore)
 * et module Node (tests). TransitEngine bascule automatiquement sur window.DataCore si le Worker est indisponible.
 */
(function (root) {
  "use strict";
  var MODE_COLOR = { tram: "#0ea5a4", subway: "#e11d48", light_rail: "#0ea5a4", trolleybus: "#16a34a", bus: "#f97316" };
  var NAMED = { red: "#e11d48", blue: "#2563eb", green: "#16a34a", yellow: "#eab308", orange: "#f97316", purple: "#7c3aed", pink: "#ec4899",
    brown: "#92400e", black: "#111827", white: "#ffffff", grey: "#6b7280", gray: "#6b7280", cyan: "#06b6d4", magenta: "#d946ef", lime: "#84cc16", violet: "#7c3aed" };

  function decodePolyline(str, precision) {
    var f = Math.pow(10, precision == null ? 6 : precision), i = 0, lat = 0, lon = 0, out = [];
    str = str || "";
    while (i < str.length) {
      var s = 0, r = 0, b;
      do { b = str.charCodeAt(i++) - 63; r |= (b & 31) << s; s += 5; } while (b >= 32 && i <= str.length);
      lat += (r & 1) ? ~(r >> 1) : (r >> 1);
      s = 0; r = 0;
      do { b = str.charCodeAt(i++) - 63; r |= (b & 31) << s; s += 5; } while (b >= 32 && i <= str.length);
      lon += (r & 1) ? ~(r >> 1) : (r >> 1);
      out.push([lon / f, lat / f]);
    }
    return out;
  }
  function normColor(c, fallback) {
    if (!c) return fallback;
    c = String(c).trim().toLowerCase();
    if (/^#?[0-9a-f]{6}$/.test(c)) return c[0] === "#" ? c : "#" + c;
    if (/^#[0-9a-f]{3}$/.test(c)) return "#" + c[1] + c[1] + c[2] + c[2] + c[3] + c[3];
    return NAMED[c] || fallback;
  }
  function textOn(hex) {      // blanc ou noir selon la luminance (WCAG)
    var h = String(hex || "#888888").replace("#", ""), n = parseInt(h, 16);
    if (!isFinite(n)) return "#ffffff";
    var r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255, L = 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
    return L > 0.4 ? "#111827" : "#ffffff";
    function lin(v) { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }
  }
  function wcState(v) {
    v = String(v == null ? "" : v).toLowerCase();
    if (v === "yes" || v === "designated") return "yes";
    if (v === "limited") return "limited";
    if (v === "no") return "no";
    return "unknown";
  }
  function stopFromTags(id, lat, lon, tags, mode) {
    tags = tags || {};
    var kerb = tags.kerb || "", lowFloor = null;
    if (/^(raised|flush|lowered)$/.test(kerb) || tags["kerb:height"] || tags.level_boarding === "yes") lowFloor = true;
    else if (kerb === "no" || kerb === "rolled") lowFloor = false;
    var audio = /^(yes|button|automatic)$/.test(tags.speech_output || "") || tags["speech_output"] === "yes" || tags.announcement === "yes" || tags["departures_board:speech_output"] === "yes";
    var visual = /^(yes|realtime|timetable|multiple)$/.test(tags.departures_board || "") || tags.passenger_information_display === "yes" || tags["passenger_information_display"] === "yes";
    return { id: id, lat: lat, lon: lon, name: tags.name || tags["name:fr"] || "", wc: wcState(tags.wheelchair), lowFloor: lowFloor, tactile: tags.tactile_paving === "yes" ? true : (tags.tactile_paving === "no" ? false : null),
      audio: audio || null, visual: visual || null, shelter: tags.shelter === "yes" ? true : null, bench: tags.bench === "yes" ? true : null, mode: mode || "" };
  }

  // Assemble les segments (ways) d'une relation en une polyligne continue, quand c'est possible (sinon plusieurs morceaux)
  function chainWays(ways) {
    var pieces = ways.filter(function (w) { return w && w.length > 1; }).map(function (w) { return w.slice(); }), out = [];
    var eq = function (a, b) { return Math.abs(a[0] - b[0]) < 1e-6 && Math.abs(a[1] - b[1]) < 1e-6; };
    while (pieces.length) {
      var cur = pieces.shift(), grew = true;
      while (grew) {
        grew = false;
        for (var i = 0; i < pieces.length; i++) {
          var p = pieces[i], e = cur[cur.length - 1], s = cur[0];
          if (eq(e, p[0])) { cur = cur.concat(p.slice(1)); }
          else if (eq(e, p[p.length - 1])) { cur = cur.concat(p.slice(0, -1).reverse()); }
          else if (eq(s, p[p.length - 1])) { cur = p.concat(cur.slice(1)); }
          else if (eq(s, p[0])) { cur = p.slice(1).reverse().concat(cur); }
          else continue;
          pieces.splice(i, 1); grew = true; break;
        }
      }
      out.push(cur);
    }
    out.sort(function (a, b) { return b.length - a.length; });
    return out;
  }

  /* Réponse Overpass (relations `out geom` + nœuds membres `node(r); out`) → { lines, stops }
   * lines : { id, ref, name, mode, color, textColor, operator, network, from, to, parts:[[ [lon,lat]… ]], stops:[stopId…] }
   * stops : { id, lat, lon, name, wc, lowFloor, tactile, audio, visual, shelter, bench, mode }                               */
  function parseOverpass(json, opts) {
    opts = opts || {};
    var els = (json && json.elements) || [], nodes = new Map(), stops = new Map(), lines = [], seen = new Map();
    els.forEach(function (e) { if (e.type === "node" && e.lat != null) nodes.set(e.id, e); });
    els.forEach(function (e) {
      if (e.type !== "relation" || !e.tags) return;
      var t = e.tags, mode = t.route === "light_rail" ? "tram" : t.route;
      if (!/^(tram|subway|bus|trolleybus)$/.test(mode)) return;
      var ways = [], stopIds = [], seenStop = new Set(), platformsFirst = [], stopPos = [];
      (e.members || []).forEach(function (m) {
        if (m.type === "way" && m.geometry && !/^(platform|stop|stop_entry_only|stop_exit_only)/.test(m.role || "")) ways.push(m.geometry.map(function (g) { return [g.lon, g.lat]; }));
        else if (m.type === "node") {
          var role = m.role || "", nd = nodes.get(m.ref) || (m.lat != null ? { id: m.ref, lat: m.lat, lon: m.lon, tags: {} } : null);
          if (!nd) return;
          if (/^platform/.test(role)) platformsFirst.push(nd); else if (/^stop/.test(role)) stopPos.push(nd);
        }
      });
      var seq = platformsFirst.length >= 2 ? platformsFirst : stopPos;      // on préfère les quais (ce sont eux qui portent wheelchair=*)
      seq.forEach(function (nd) {
        if (seenStop.has(nd.id)) return; seenStop.add(nd.id);
        if (!stops.has(nd.id)) stops.set(nd.id, stopFromTags(nd.id, nd.lat, nd.lon, nd.tags, mode));
        stopIds.push(nd.id);
      });
      if (stopIds.length < 2 && !ways.length) return;
      var ref = t.ref || t.name || String(e.id), color = normColor(t.colour || t.color, MODE_COLOR[mode] || "#6b7280");
      var line = { id: e.id, ref: String(ref).slice(0, 12), name: t.name || "", mode: mode, color: color, textColor: normColor(t["text_colour"] || t["text_color"], textOn(color)),
        operator: t.operator || "", network: t.network || "", from: t.from || "", to: t.to || "", parts: chainWays(ways).slice(0, 6), stops: stopIds };
      var key = mode + "|" + line.ref + "|" + (t.network || t.operator || "") + "|" + (t.from || "") + ">" + (t.to || "");
      var old = seen.get(key);
      if (!old || line.stops.length > old.stops.length) seen.set(key, line);
    });
    seen.forEach(function (l) { lines.push(l); });
    var max = opts.maxLines || 900;
    if (lines.length > max) lines = lines.slice(0, max);
    var used = new Set(); lines.forEach(function (l) { l.stops.forEach(function (s) { used.add(s); }); });
    var stopArr = []; stops.forEach(function (s, id) { if (used.has(id)) stopArr.push(s); });
    return { lines: lines, stops: stopArr };
  }

  // GeoJSON d'affichage (une entrée par ligne et par sens ; géométries simplifiées au pas de ~1 m)
  function toGeoJSON(net) {
    var lf = [], sf = [];
    (net.lines || []).forEach(function (l) {
      var pts = l.parts && l.parts.length ? l.parts : [];
      if (!pts.length) return;
      lf.push({ type: "Feature", properties: { id: l.id, ref: l.ref, mode: l.mode, color: l.color, name: l.name || ("Ligne " + l.ref), w: l.mode === "bus" ? 0 : 1 },
        geometry: pts.length === 1 ? { type: "LineString", coordinates: pts[0] } : { type: "MultiLineString", coordinates: pts } });
    });
    (net.stops || []).forEach(function (s) {
      sf.push({ type: "Feature", properties: { id: s.id, name: s.name, wc: s.wc, low: s.lowFloor === true ? 1 : 0, audio: s.audio ? 1 : 0, visual: s.visual ? 1 : 0, mode: s.mode },
        geometry: { type: "Point", coordinates: [s.lon, s.lat] } });
    });
    return { lines: { type: "FeatureCollection", features: lf }, stops: { type: "FeatureCollection", features: sf } };
  }

  // Index spatial simple (grille ~220 m) pour retrouver les arrêts proches sans parcourir tout le réseau
  var CELL = 0.002;
  function buildGrid(stops) {
    var g = {};
    (stops || []).forEach(function (s, i) { var k = Math.floor(s.lat / CELL) + "," + Math.floor(s.lon / (CELL * 1.5)); (g[k] || (g[k] = [])).push(i); });
    return g;
  }
  function hav(la1, lo1, la2, lo2) {
    var R = 6371000, r = Math.PI / 180, a = Math.sin((la2 - la1) * r / 2) ** 2 + Math.cos(la1 * r) * Math.cos(la2 * r) * Math.sin((lo2 - lo1) * r / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(a));
  }
  function nearest(stops, grid, lat, lon, radiusM, limit) {
    var rc = Math.ceil(radiusM / 200) + 1, cy = Math.floor(lat / CELL), cx = Math.floor(lon / (CELL * 1.5)), out = [];
    for (var dy = -rc; dy <= rc; dy++) for (var dx = -rc; dx <= rc; dx++) {
      var arr = grid[(cy + dy) + "," + (cx + dx)]; if (!arr) continue;
      for (var i = 0; i < arr.length; i++) { var s = stops[arr[i]], d = hav(lat, lon, s.lat, s.lon); if (d <= radiusM) out.push({ stop: s, d: d }); }
    }
    out.sort(function (a, b) { return a.d - b.d; });
    return limit ? out.slice(0, limit) : out;
  }

  var DataCore = { decodePolyline: decodePolyline, parseOverpass: parseOverpass, toGeoJSON: toGeoJSON, buildGrid: buildGrid, nearest: nearest, chainWays: chainWays, normColor: normColor, textOn: textOn, wcState: wcState, hav: hav };
  root.DataCore = DataCore;
  if (typeof module !== "undefined" && module.exports) module.exports = DataCore;
  if (typeof importScripts === "function" && typeof window === "undefined" && typeof root.postMessage === "function") {
    root.onmessage = function (ev) {
      var d = ev.data || {};
      try { root.postMessage({ id: d.id, ok: true, res: DataCore[d.op].apply(null, d.args || []) }); }
      catch (err) { root.postMessage({ id: d.id, ok: false, err: String(err && err.message || err) }); }
    };
  }
})(typeof self !== "undefined" ? self : globalThis);
