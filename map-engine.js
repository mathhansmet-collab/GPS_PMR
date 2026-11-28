/* GPS PMR — France · map-engine.js
 * Rendu MapLibre GL : (1) réseau de transport de la ville (lignes aux couleurs officielles + arrêts colorés selon l'accessibilité PMR),
 * (2) itinéraire multimodal : tronçons fauteuil colorés par pente (continu = pente vérifiée, pointillé = non vérifiée),
 * tronçon transport épais aux couleurs de la ligne, repères « Monter » / « Descendre ».
 * Toutes les fonctions sont idempotentes : on peut les rappeler après un changement de style de carte.
 */
(function (root) {
  "use strict";
  var SLOPE_COLOR = ["#22c55e", "#f59e0b", "#ef4444"];        // 🟢 confortable · 🟠 proche de votre limite · 🔴 au-delà
  var WC_COLOR = { yes: "#16a34a", limited: "#f59e0b", no: "#dc2626", unknown: "#64748b" };
  var S = { markers: [], net: null, netVisible: true, multi: null, hid: false };
  var EMPTY = { type: "FeatureCollection", features: [] };
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }

  // Coupe une polyligne entre deux abscisses curvilignes (mètres) — fonction pure
  function sliceByDistance(coords, a, b) {
    if (!coords || coords.length < 2 || b <= a) return [];
    var out = [], d = 0, kx = 111320 * Math.cos(coords[0][1] * Math.PI / 180), ky = 110540;
    for (var i = 0; i < coords.length - 1; i++) {
      var p = coords[i], q = coords[i + 1], L = Math.hypot((q[0] - p[0]) * kx, (q[1] - p[1]) * ky), s = d, e = d + L;
      if (e > a && s < b && L > 0) {
        var t0 = Math.max(0, (a - s) / L), t1 = Math.min(1, (b - s) / L);
        var A = [p[0] + (q[0] - p[0]) * t0, p[1] + (q[1] - p[1]) * t0], B = [p[0] + (q[0] - p[0]) * t1, p[1] + (q[1] - p[1]) * t1];
        if (!out.length) out.push(A); out.push(B);
      }
      d = e; if (d >= b) break;
    }
    return out;
  }
  function polyLength(c) { var d = 0, kx = 111320 * Math.cos((c[0] ? c[0][1] : 0) * Math.PI / 180), ky = 110540; for (var i = 1; i < c.length; i++) d += Math.hypot((c[i][0] - c[i - 1][0]) * kx, (c[i][1] - c[i - 1][1]) * ky); return d; }

  // Entités à dessiner pour une variante multimodale — fonction pure (testée sous Node)
  function multiFeatures(v) {
    var walk = [], transit = [], pins = [];
    (v.segments || []).forEach(function (s, k) {
      var pts = v.coords.slice(s.i0, s.i1 + 1);
      if (pts.length < 2) return;
      if (s.kind === "walk") {
        var verified = !!(s.runs && s.runs.length);
        if (verified) {
          var total = polyLength(pts), covered = 0;
          s.runs.slice().sort(function (a, b) { return a.a - b.a; }).forEach(function (r) {
            var part = sliceByDistance(pts, r.a, Math.min(r.b, total));
            if (part.length > 1) walk.push({ type: "Feature", properties: { c: SLOPE_COLOR[r.level] || SLOPE_COLOR[0], dash: 0, role: s.role, level: r.level }, geometry: { type: "LineString", coordinates: part } });
            covered = Math.max(covered, r.b);
          });
          if (covered < total - 3) { var rest = sliceByDistance(pts, covered, total); if (rest.length > 1) walk.push({ type: "Feature", properties: { c: SLOPE_COLOR[0], dash: 0, role: s.role, level: 0 }, geometry: { type: "LineString", coordinates: rest } }); }
        } else walk.push({ type: "Feature", properties: { c: SLOPE_COLOR[0], dash: 1, role: s.role, level: -1 }, geometry: { type: "LineString", coordinates: pts } });
      } else {
        transit.push({ type: "Feature", properties: { c: s.color || "#5856d6", tc: s.textColor || "#fff", ref: s.ref || "", mode: s.mode || "" }, geometry: { type: "LineString", coordinates: pts } });
      }
    });
    (v.rides || []).forEach(function (r, k) {
      pins.push({ kind: "board", lat: r.board.lat, lon: r.board.lon, name: r.board.name, ref: r.ref, color: r.color, ride: k, mode: r.mode, acc: r.boardInfo && r.boardInfo.wc });
      pins.push({ kind: "alight", lat: r.alight.lat, lon: r.alight.lon, name: r.alight.name, ref: r.ref, color: r.color, ride: k, mode: r.mode, acc: r.alightInfo && r.alightInfo.wc });
    });
    return { walk: { type: "FeatureCollection", features: walk }, transit: { type: "FeatureCollection", features: transit }, pins: pins };
  }

  function addSrc(map, id, data) { if (map.getSource(id)) map.getSource(id).setData(data); else map.addSource(id, { type: "geojson", data: data }); }
  function addLayer(map, def, before) { if (!map.getLayer(def.id)) map.addLayer(def, before && map.getLayer(before) ? before : undefined); }
  function vis(on) { return on ? "visible" : "none"; }

  // ───────── réseau de la ville ─────────
  function setNetwork(map, geo, opts) {
    opts = opts || {};
    if (!map || !map.getStyle()) return false;
    S.net = geo; if (opts.visible != null) S.netVisible = !!opts.visible;
    if (!geo) { if (map.getSource("mm-net-lines")) { map.getSource("mm-net-lines").setData(EMPTY); map.getSource("mm-net-stops").setData(EMPTY); } return true; }
    addSrc(map, "mm-net-lines", geo.lines); addSrc(map, "mm-net-stops", geo.stops);
    var LJ = { "line-cap": "round", "line-join": "round", visibility: vis(S.netVisible) };
    var before = map.getLayer("route-casing") ? "route-casing" : undefined;
    addLayer(map, { id: "mm-net-casing", type: "line", source: "mm-net-lines", minzoom: 11, layout: LJ, filter: ["!=", ["get", "mode"], "bus"], paint: { "line-color": "#ffffff", "line-opacity": 0.8, "line-width": ["interpolate", ["linear"], ["zoom"], 11, 3.5, 15, 8] } }, before);
    addLayer(map, { id: "mm-net-rail", type: "line", source: "mm-net-lines", minzoom: 11, layout: LJ, filter: ["!=", ["get", "mode"], "bus"], paint: { "line-color": ["get", "color"], "line-opacity": 0.95, "line-width": ["interpolate", ["linear"], ["zoom"], 11, 2, 15, 5] } }, before);
    addLayer(map, { id: "mm-net-bus", type: "line", source: "mm-net-lines", minzoom: 13, layout: LJ, filter: ["==", ["get", "mode"], "bus"], paint: { "line-color": ["get", "color"], "line-opacity": 0.7, "line-width": ["interpolate", ["linear"], ["zoom"], 13, 1.2, 17, 3] } }, before);
    addLayer(map, { id: "mm-net-stops", type: "circle", source: "mm-net-stops", minzoom: 14, layout: { visibility: vis(S.netVisible) },
      paint: { "circle-color": ["match", ["get", "wc"], "yes", WC_COLOR.yes, "limited", WC_COLOR.limited, "no", WC_COLOR.no, WC_COLOR.unknown], "circle-radius": ["interpolate", ["linear"], ["zoom"], 14, 3, 18, 8], "circle-stroke-width": ["case", [">", ["get", "low"], 0], 3, 1.6], "circle-stroke-color": ["case", [">", ["get", "low"], 0], "#0b2a4a", "#ffffff"], "circle-opacity": 0.95 } });
    setNetworkVisible(map, S.netVisible);
    if (!map.__mmNetClick) {
      map.__mmNetClick = true;
      map.on("click", "mm-net-stops", function (e) {
        var p = e.features && e.features[0] && e.features[0].properties; if (!p) return;
        var wc = { yes: "♿ Arrêt accessible (wheelchair=yes)", limited: "⚠️ Accessibilité limitée", no: "🚫 Non accessible aux fauteuils", unknown: "Accessibilité non renseignée" }[p.wc] || "";
        var box = document.createElement("div");
        box.innerHTML = '<div style="display:flex;flex-direction:column;gap:3px;max-width:240px"><b>' + esc(p.name || "Arrêt") + '</b><div class="sub">' + wc + '</div>' +
          '<div class="sub">' + [Number(p.low) ? "quai surbaissé" : "", Number(p.audio) ? "annonces sonores" : "", Number(p.visual) ? "affichage visuel" : ""].filter(Boolean).join(" • ") + '</div>' +
          '<div class="sub">Source : OpenStreetMap. Vérifiez auprès du réseau (rampe, ascenseur).</div></div>';
        new root.maplibregl.Popup().setLngLat(e.lngLat).setDOMContent(box).addTo(map);
      });
      map.on("mouseenter", "mm-net-stops", function () { map.getCanvas().style.cursor = "pointer"; });
      map.on("mouseleave", "mm-net-stops", function () { map.getCanvas().style.cursor = ""; });
    }
    return true;
  }
  function setNetworkVisible(map, on) {
    S.netVisible = !!on;
    ["mm-net-casing", "mm-net-rail", "mm-net-bus", "mm-net-stops"].forEach(function (id) { if (map.getLayer(id)) map.setLayoutProperty(id, "visibility", vis(on)); });
  }

  // ───────── itinéraire multimodal ─────────
  function clearPins() { S.markers.forEach(function (m) { try { m.remove(); } catch (e) {} }); S.markers = []; }
  function drawMulti(map, v, opts) {
    opts = opts || {};
    if (!map || !v || !map.getStyle()) return false;
    S.multi = v;
    var f = multiFeatures(v);
    addSrc(map, "mm-walk", f.walk); addSrc(map, "mm-transit", f.transit);
    var LJ = { "line-cap": "round", "line-join": "round" };
    addLayer(map, { id: "mm-walk-casing", type: "line", source: "mm-walk", layout: LJ, paint: { "line-color": "#0b2a4a", "line-opacity": 0.95, "line-width": ["interpolate", ["linear"], ["zoom"], 10, 5, 14, 8, 19, 12] } });
    addLayer(map, { id: "mm-walk-solid", type: "line", source: "mm-walk", layout: LJ, filter: ["==", ["get", "dash"], 0], paint: { "line-color": ["get", "c"], "line-width": ["interpolate", ["linear"], ["zoom"], 10, 3, 14, 5, 19, 8] } });
    addLayer(map, { id: "mm-walk-dash", type: "line", source: "mm-walk", layout: { "line-cap": "butt", "line-join": "round" }, filter: ["==", ["get", "dash"], 1], paint: { "line-color": ["get", "c"], "line-dasharray": [1.1, 1.5], "line-width": ["interpolate", ["linear"], ["zoom"], 10, 3, 14, 5, 19, 8] } });
    addLayer(map, { id: "mm-transit-casing", type: "line", source: "mm-transit", layout: LJ, paint: { "line-color": "#ffffff", "line-width": ["interpolate", ["linear"], ["zoom"], 10, 7, 14, 12, 19, 18] } });
    addLayer(map, { id: "mm-transit-line", type: "line", source: "mm-transit", layout: LJ, paint: { "line-color": ["get", "c"], "line-width": ["interpolate", ["linear"], ["zoom"], 10, 4, 14, 8, 19, 12] } });
    ["mm-walk-casing", "mm-walk-solid", "mm-walk-dash", "mm-transit-casing", "mm-transit-line"].forEach(function (id) { if (map.getLayer(id)) map.setLayoutProperty(id, "visibility", "visible"); });
    // la ligne bleue standard est remplacée par le tracé multimodal (les flèches de direction restent)
    ["route-line", "route-casing"].forEach(function (id) { if (map.getLayer(id)) map.setLayoutProperty(id, "visibility", "none"); }); S.hid = true;
    clearPins();
    if (root.maplibregl) f.pins.forEach(function (p) {
      var el = document.createElement("div");
      el.className = "mm-pin " + p.kind; el.style.setProperty("--mm-c", p.color || "#5856d6");
      el.setAttribute("role", "img");
      el.setAttribute("aria-label", (p.kind === "board" ? "Monter à " : "Descendre à ") + p.name + (p.ref ? ", ligne " + p.ref : ""));
      el.innerHTML = '<span class="mm-pin-t">' + (p.kind === "board" ? "⬆️ Monter" : "⬇️ Descendre") + '</span><span class="mm-pin-n">' + esc(p.ref ? p.ref + " · " : "") + esc((p.name || "").slice(0, 28)) + '</span>';
      S.markers.push(new root.maplibregl.Marker({ element: el, anchor: "bottom" }).setLngLat([p.lon, p.lat]).addTo(map));
    });
    if (opts.fit && root.maplibregl) {
      var b = new root.maplibregl.LngLatBounds(); v.coords.forEach(function (c) { b.extend(c); });
      try { map.fitBounds(b, { padding: opts.padding || 70, duration: 700, maxZoom: 16 }); } catch (e) {}
    }
    return true;
  }
  function clearMulti(map) {
    S.multi = null; clearPins();
    if (!map) return;
    ["mm-walk", "mm-transit"].forEach(function (id) { if (map.getSource(id)) map.getSource(id).setData(EMPTY); });
    ["mm-walk-casing", "mm-walk-solid", "mm-walk-dash", "mm-transit-casing", "mm-transit-line"].forEach(function (id) { if (map.getLayer(id)) map.setLayoutProperty(id, "visibility", "none"); });
    if (S.hid) { ["route-line", "route-casing"].forEach(function (id) { if (map.getLayer(id)) map.setLayoutProperty(id, "visibility", "visible"); }); S.hid = false; }
  }
  // Après un changement de style de carte : tout redessiner
  function redraw(map) { try { if (S.net) setNetwork(map, S.net); if (S.multi) drawMulti(map, S.multi); } catch (e) {} }

  var api = { sliceByDistance: sliceByDistance, multiFeatures: multiFeatures, setNetwork: setNetwork, setNetworkVisible: setNetworkVisible, drawMulti: drawMulti, clearMulti: clearMulti, redraw: redraw, SLOPE_COLOR: SLOPE_COLOR, _state: S };
  root.MapEngine = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof self !== "undefined" ? self : globalThis);
