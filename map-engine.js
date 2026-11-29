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


  // =====  Icônes sémantiques de POI (générées au canvas, enregistrées avec map.addImage)  =====
  // Chaque icône = pastille de catégorie + glyphe vectoriel blanc + ANNEAU DE STATUT + pastille de statut (✓ ! ✕).
  // Le statut n'est donc jamais porté par la couleur seule (daltonisme) : la forme du badge le répète.
  var POI_RING = { yes: "#10B981", limited: "#F59E0B", no: "#EF4444", unknown: "#94A3B8" };   // émeraude · ambre · corail · neutre
  var POI_BG = { parking: "#0b5fd1", toilet: "#0e7490", pharmacy: "#047857", medical: "#be123c", market: "#b45309", admin: "#1d4ed8",
                 restaurant: "#c2410c", bar: "#7e22ce", venue: "#be185d", bus: "#a16207", tram: "#4338ca", crossing: "#334155", generic: "#475569" };
  var POI_KINDS = Object.keys(POI_BG), POI_STATUS = Object.keys(POI_RING);
  // Statut d'accessibilité normalisé : accepte les valeurs de l'appli (yes/limited/no), les booléens des arrêts et les états PMR (ok/warning/blocked)
  function poiStatus(v) {
    if (v === true || v === "yes" || v === "ok" || v === "true") return "yes";
    if (v === "limited" || v === "warning" || v === "partial") return "limited";
    if (v === false || v === "no" || v === "blocked" || v === "false") return "no";
    return "unknown";
  }
  function poiKind(cat) { return POI_BG[cat] ? cat : "generic"; }
  function poiIconName(cat, access) { return "poi-" + poiKind(cat) + "-" + poiStatus(access); }
  var GLYPH = {   // dessinés dans un repère 64×64, trait blanc arrondi
    parking: function (c) { c.beginPath(); c.arc(29, 17, 3.6, 0, 6.3); c.fill(); c.beginPath(); c.moveTo(29, 24); c.lineTo(29, 35); c.lineTo(38, 35); c.lineTo(42, 45); c.moveTo(29, 28); c.lineTo(37, 28); c.stroke(); c.beginPath(); c.arc(28, 38, 8.5, 1.1 * Math.PI, 2.55 * Math.PI, true); c.stroke(); },
    toilet: function (c) { c.font = "800 21px system-ui, Arial, sans-serif"; c.textAlign = "center"; c.textBaseline = "middle"; c.fillText("WC", 32, 33); },
    pharmacy: function (c) { c.fillRect(27, 15, 10, 30); c.fillRect(17, 25, 30, 10); },
    medical: function (c) { c.beginPath(); c.moveTo(13, 34); c.lineTo(23, 34); c.lineTo(28, 21); c.lineTo(36, 46); c.lineTo(41, 34); c.lineTo(51, 34); c.stroke(); },
    market: function (c) { c.beginPath(); c.moveTo(19, 27); c.lineTo(45, 27); c.lineTo(43, 47); c.lineTo(21, 47); c.closePath(); c.fill(); c.beginPath(); c.arc(32, 27, 7, Math.PI, 0); c.stroke(); },
    admin: function (c) { c.beginPath(); c.moveTo(32, 13); c.lineTo(50, 24); c.lineTo(14, 24); c.closePath(); c.fill(); [19, 28, 37, 46].forEach(function (x) { c.fillRect(x - 2, 28, 4, 14); }); c.fillRect(14, 45, 36, 4); },
    restaurant: function (c) { c.beginPath(); c.moveTo(24, 14); c.lineTo(24, 48); c.moveTo(18, 14); c.lineTo(18, 26); c.quadraticCurveTo(18, 31, 24, 31); c.quadraticCurveTo(30, 31, 30, 26); c.lineTo(30, 14); c.stroke(); c.beginPath(); c.moveTo(44, 48); c.lineTo(44, 14); c.quadraticCurveTo(37, 20, 38, 33); c.lineTo(44, 33); c.stroke(); },
    bar: function (c) { c.beginPath(); c.moveTo(16, 16); c.lineTo(48, 16); c.lineTo(32, 36); c.closePath(); c.fill(); c.beginPath(); c.moveTo(32, 36); c.lineTo(32, 48); c.moveTo(23, 48); c.lineTo(41, 48); c.stroke(); },
    venue: function (c) { c.beginPath(); for (var i = 0; i < 10; i++) { var r = i % 2 ? 8 : 19, a = -Math.PI / 2 + i * Math.PI / 5; c[i ? "lineTo" : "moveTo"](32 + r * Math.cos(a), 33 + r * Math.sin(a)); } c.closePath(); c.fill(); },
    bus: function (c) { rr(c, 17, 15, 30, 29, 5); c.stroke(); c.beginPath(); c.moveTo(17, 29); c.lineTo(47, 29); c.stroke(); c.beginPath(); c.arc(25, 38, 2.4, 0, 6.3); c.arc(39, 38, 2.4, 0, 6.3); c.fill(); c.fillRect(21, 46, 5, 5); c.fillRect(38, 46, 5, 5); },
    tram: function (c) { rr(c, 18, 22, 28, 24, 5); c.stroke(); c.beginPath(); c.moveTo(32, 22); c.lineTo(32, 13); c.moveTo(24, 13); c.lineTo(40, 13); c.moveTo(18, 34); c.lineTo(46, 34); c.stroke(); c.beginPath(); c.arc(26, 41, 2.2, 0, 6.3); c.arc(38, 41, 2.2, 0, 6.3); c.fill(); },
    crossing: function (c) { [14, 23, 32, 41].forEach(function (x) { c.fillRect(x, 15, 6, 34); }); },
    generic: function (c) { c.beginPath(); c.arc(32, 32, 8, 0, 6.3); c.fill(); }
  };
  function rr(c, x, y, w, h, r) { c.beginPath(); c.moveTo(x + r, y); c.lineTo(x + w - r, y); c.quadraticCurveTo(x + w, y, x + w, y + r); c.lineTo(x + w, y + h - r); c.quadraticCurveTo(x + w, y + h, x + w - r, y + h); c.lineTo(x + r, y + h); c.quadraticCurveTo(x, y + h, x, y + h - r); c.lineTo(x, y + r); c.quadraticCurveTo(x, y, x + r, y); c.closePath(); }
  // Dessine une icône 64×64 dans un contexte 2D (pur : testable avec un faux contexte)
  function drawPoiIcon(c, kind, status) {
    kind = poiKind(kind); status = POI_RING[status] ? status : "unknown";
    c.clearRect(0, 0, 64, 64);
    c.beginPath(); c.arc(32, 32, 30, 0, 6.3); c.fillStyle = POI_RING[status]; c.fill();                         // anneau de statut
    c.beginPath(); c.arc(32, 32, 25.5, 0, 6.3); c.fillStyle = "#ffffff"; c.fill();                              // liseré blanc (sépare l'anneau du fond)
    c.beginPath(); c.arc(32, 32, 23, 0, 6.3); c.fillStyle = POI_BG[kind]; c.fill();                             // pastille de catégorie
    c.fillStyle = "#ffffff"; c.strokeStyle = "#ffffff"; c.lineWidth = 3.6; c.lineCap = "round"; c.lineJoin = "round";
    GLYPH[kind](c);
    // pastille de statut (forme répétée : ✓ / ! / ✕ / ?)
    c.beginPath(); c.arc(50, 50, 12, 0, 6.3); c.fillStyle = "#ffffff"; c.fill();
    c.beginPath(); c.arc(50, 50, 9.5, 0, 6.3); c.fillStyle = POI_RING[status]; c.fill();
    c.strokeStyle = status === "limited" ? "#1f2937" : "#ffffff"; c.fillStyle = c.strokeStyle; c.lineWidth = 3; c.beginPath();
    if (status === "yes") { c.moveTo(45.5, 50.5); c.lineTo(49, 54); c.lineTo(55, 46.5); c.stroke(); }
    else if (status === "no") { c.moveTo(46, 46); c.lineTo(54, 54); c.moveTo(54, 46); c.lineTo(46, 54); c.stroke(); }
    else if (status === "limited") { c.moveTo(50, 44.5); c.lineTo(50, 51); c.stroke(); c.beginPath(); c.arc(50, 55, 1.8, 0, 6.3); c.fill(); }
    else { c.font = "800 15px system-ui, Arial, sans-serif"; c.textAlign = "center"; c.textBaseline = "middle"; c.fillText("?", 50, 51); }
  }
  var _poiImg = {};
  // Enregistre toutes les icônes (idempotent, à rappeler après un changement de style : MapLibre efface les images). Renvoie true si le canvas est disponible.
  function registerPoiIcons(map) {
    if (!map || typeof document === "undefined") return false;
    try {
      for (var i = 0; i < POI_KINDS.length; i++) for (var j = 0; j < POI_STATUS.length; j++) {
        var name = "poi-" + POI_KINDS[i] + "-" + POI_STATUS[j];
        if (map.hasImage(name)) continue;
        if (!_poiImg[name]) {
          var cv = document.createElement("canvas"); cv.width = cv.height = 64;
          var cx = cv.getContext("2d"); if (!cx) return false;
          drawPoiIcon(cx, POI_KINDS[i], POI_STATUS[j]);
          _poiImg[name] = cx.getImageData(0, 0, 64, 64);
        }
        map.addImage(name, _poiImg[name], { pixelRatio: 2 });
      }
      return true;
    } catch (e) { return false; }
  }
  // Mise en page commune des couches d'icônes : taille adaptée au zoom, jamais masquées par la collision (les anneaux restent lisibles)
  var POI_ICON_LAYOUT = { "icon-size": ["interpolate", ["linear"], ["zoom"], 11, 0.5, 14, 0.72, 17, 0.95], "icon-allow-overlap": true, "icon-ignore-placement": true, "icon-anchor": "center" };

  var api = { poiStatus: poiStatus, poiKind: poiKind, poiIconName: poiIconName, drawPoiIcon: drawPoiIcon, registerPoiIcons: registerPoiIcons, POI_ICON_LAYOUT: POI_ICON_LAYOUT, POI_KINDS: POI_KINDS, POI_RING: POI_RING, sliceByDistance: sliceByDistance, multiFeatures: multiFeatures, setNetwork: setNetwork, setNetworkVisible: setNetworkVisible, drawMulti: drawMulti, clearMulti: clearMulti, redraw: redraw, SLOPE_COLOR: SLOPE_COLOR, _state: S };
  root.MapEngine = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof self !== "undefined" ? self : globalThis);
