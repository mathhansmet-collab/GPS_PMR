/* tools.js — outils techniques chargés à la demande (Réglages › Avancé) : diagnostic et « Mes données ».
   Tout reste sur l'appareil : rien n'est envoyé. Chargé seulement au premier usage (PmrTools.load()). */
(function (root) {
  "use strict";
  var $ = function (id) { return document.getElementById(id); };
  var SECRET = /^(sb_key|sb_url|acceslibre_key)$/;                      // clés d'accès : jamais exportées
  var OWN = /^(gps_pmr|gpspmr|gps-pmr|pmr_|angers_local|sb_|acceslibre_)/;
  var CATS = [
    ["Favoris", /favs|slots|parked/],
    ["Historique et trajets", /hist|trip|last_route|activity|habits/],
    ["Notes, repères et obstacles", /place_notes|landmarks|a11y|obstacles|entrances|corrections|bumpy|safety/],
    ["Profil PMR, réglages et affichage", /wc_settings|energy|actset|theme|dark|eco|glove|large|voice|tts|legend|contrast|avatar|fine|sheet|sb_|places_|acc_open|consent|tuto|meter|batt|saver|watch|slope|mm_|obs_ttl|live_layer|rt_proxy|bg_audio|cities|city_last|ios_hint|al_id|sync|tomb|rcnames/],
    ["Dernière vue de la carte (position)", /cam_v1|lastpos|snap_v\d|sv_geo/],
    ["Données en cache (lieux, rues, transports)", /zone|streetcache|muni|irigo|pan_v2|pmr_cols|offline|transit/]
  ];
  function cat(k) { for (var i = 0; i < CATS.length; i++) if (CATS[i][1].test(k)) return CATS[i][0]; return "Autres réglages"; }
  function ownKeys() { var out = []; try { for (var i = 0; i < localStorage.length; i++) { var k = localStorage.key(i); if (OWN.test(k)) out.push(k); } } catch (e) {} return out; }
  function summary() {
    var by = {}; ownKeys().forEach(function (k) { var v = localStorage.getItem(k) || "", c = cat(k); (by[c] = by[c] || { n: 0, b: 0, keys: [] }); by[c].n++; by[c].b += (k.length + v.length) * 2; by[c].keys.push(k); });
    return by;
  }
  function kb(b) { return b < 1024 ? b + " o" : b < 1048576 ? Math.round(b / 102.4) / 10 + " Ko" : Math.round(b / 104857.6) / 10 + " Mo"; }
  function say(m) { try { root.setStatus(m, "ok"); } catch (e) {} }

  // ---------- Mes données ----------
  function dataDialog() {
    var d = $("dataDlg");
    if (!d) {
      d = document.createElement("dialog"); d.id = "dataDlg"; d.className = "big-dlg"; d.setAttribute("aria-labelledby", "dataTitle");
      d.innerHTML = '<div class="row between"><h2 id="dataTitle">🔒 Mes données</h2><button type="button" id="dataClose" aria-label="Fermer">✕</button></div>' +
        '<p class="sub">Tout est enregistré <b>sur cet appareil</b> uniquement. Rien n\'est envoyé à un serveur, sauf si vous activez vous-même le partage ou la synchronisation.</p>' +
        '<div id="dataList" role="list"></div>' +
        '<div class="row" style="flex-wrap:wrap;gap:8px;margin-top:10px">' +
        '<button type="button" id="dataExport">📤 Exporter (fichier JSON)</button>' +
        '<button type="button" id="dataObsReport">📝 Dossier de mes signalements (mairie)</button>' +
        '<button type="button" id="dataErasePos">🧭 Effacer position et historique</button>' +
        '<button type="button" id="dataEraseAll" style="color:#b91c1c">🗑 Tout effacer</button></div>' +
        '<p class="sub" id="dataNote">L\'export ne contient jamais vos clés d\'accès (Supabase, Accèslibre).</p>';
      document.body.appendChild(d);
      $("dataClose").onclick = function () { d.close(); };
      $("dataExport").onclick = exportAll;
      $("dataObsReport").onclick = exportReport;
      $("dataErasePos").onclick = function () { if (confirm("Effacer la dernière vue de la carte, la dernière position, l'historique et les trajets enregistrés sur cet appareil ?")) { erase(/cam_v1|lastpos|snap_v\d|hist|trip|last_route|activity|habits|sv_geo|parked/); say("🧹 Position et historique effacés."); fill(); } };
      $("dataEraseAll").onclick = function () { if (confirm("Tout effacer sur cet appareil : profil, favoris, notes, historique, cartes hors ligne ? Cette action est définitive.")) eraseEverything(); };
    }
    fill(); if (!d.open) d.showModal();
  }
  function fill() {
    var l = $("dataList"); if (!l) return; var s = summary(), names = Object.keys(s);
    l.innerHTML = names.length ? names.map(function (n) { return '<div role="listitem" class="row between" style="padding:6px 0;border-bottom:1px solid var(--border)"><span>' + n + '</span><span class="sub">' + s[n].n + ' élément' + (s[n].n > 1 ? 's' : '') + ' · ' + kb(s[n].b) + '</span></div>'; }).join("") : '<p class="sub">Aucune donnée enregistrée.</p>';
  }
  function exportAll() {
    var out = { app: "GPS PMR", exporte: new Date().toISOString(), donnees: {} };
    ownKeys().forEach(function (k) { if (SECRET.test(k) || /snap_v\d/.test(k)) return; var v = localStorage.getItem(k); try { out.donnees[k] = JSON.parse(v); } catch (e) { out.donnees[k] = v; } });
    var a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([JSON.stringify(out, null, 2)], { type: "application/json" })); a.download = "gps-pmr-export-complet.json";
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(function () { URL.revokeObjectURL(a.href); }, 4000); say("📤 Export créé (fichier sur votre appareil, rien n'est envoyé).");
  }
  function erase(re) { ownKeys().forEach(function (k) { if (re.test(k) && !SECRET.test(k)) { try { localStorage.removeItem(k); } catch (e) {} } }); }
  async function eraseEverything() {
    ownKeys().forEach(function (k) { try { localStorage.removeItem(k); } catch (e) {} });
    try { ["gpspmr_offline", "gpspmr_city", "gpspmr_transit", PDB].forEach(function (n) { indexedDB.deleteDatabase(n); }); } catch (e) {}
    try { var ks = await caches.keys(); await Promise.all(ks.filter(function (k) { return /gpspmr|gps-pmr-(data|pmrpack|tiles)/.test(k); }).map(function (k) { return caches.delete(k); })); } catch (e) {}
    say("🗑 Données effacées. Rechargement…"); setTimeout(function () { location.reload(); }, 600);
  }

  // ---------- Diagnostic ----------
  var box = null, raf = 0, timer = 0, frames = 0, t0 = 0, fps = 0, fpsMin = 999, fpsSum = 0, fpsN = 0;
  function dstate() { return root.__pmrDiag || { errs: [], longN: 0, longMax: 0 }; }
  async function render() {
    if (!box) return; var d = dstate();
    var m = performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) + " Mo" : "n/d", st = "n/d";
    try { var e = await navigator.storage.estimate(); st = Math.round(e.usage / 1048576) + " Mo / " + Math.round(e.quota / 1048576) + " Mo"; } catch (x) {}
    var nav = performance.getEntriesByType("navigation")[0], paint = performance.getEntriesByName("first-contentful-paint")[0];
    var build = (document.querySelector('meta[name="gps-pmr-build"]') || {}).content || "source";
    var M = null; try { M = d.getMap && d.getMap(); } catch (x) {}
    var mp = M ? "zoom " + M.getZoom().toFixed(1) + " · pitch " + Math.round(M.getPitch()) + "° · " + (M.getStyle() ? M.getStyle().layers.length : 0) + " couches" : "carte: n/d";
    var dev = (navigator.userAgent.match(/\(([^)]+)\)/) || [, ""])[1] + " · " + screen.width + "×" + screen.height + " @" + (devicePixelRatio || 1) + (navigator.deviceMemory ? " · " + navigator.deviceMemory + " Go" : "") + (navigator.hardwareConcurrency ? " · " + navigator.hardwareConcurrency + " cœurs" : "");
    var c = navigator.connection ? " · " + (navigator.connection.effectiveType || "") + (navigator.connection.saveData ? " (éco données)" : "") : "";
    box.firstChild.textContent = "Diagnostic · build " + build + "\n" + dev + "\nimages/s: " + fps + " (min " + (fpsMin === 999 ? "–" : fpsMin) + ", moy " + (fpsN ? Math.round(fpsSum / fpsN) : "–") + ")\ntas JS: " + m + "\nstockage: " + st +
      "\ntâches longues: " + d.longN + " (max " + Math.round(d.longMax) + " ms)\nchargement: " + (nav ? Math.round(nav.domContentLoadedEventEnd) + " ms (DCL)" : "n/d") + (paint ? " · 1er affichage " + Math.round(paint.startTime) + " ms" : "") +
      "\n" + mp + "\nréseau: " + (navigator.onLine ? "en ligne" : "hors ligne") + c + " · SW: " + (navigator.serviceWorker && navigator.serviceWorker.controller ? "actif" : "inactif") +
      "\nerreurs (" + d.errs.length + "):\n" + (d.errs.join("\n") || "aucune");
  }
  function tick(t) { frames++; if (!t0) t0 = t; if (t - t0 >= 1000) { fps = Math.round(frames * 1000 / (t - t0)); if (!document.hidden) { fpsMin = Math.min(fpsMin, fps); fpsSum += fps; fpsN++; } frames = 0; t0 = t; } raf = requestAnimationFrame(tick); }
  function diagOpen() {
    if (box) return;
    box = document.createElement("div"); box.id = "diagBox"; box.setAttribute("role", "region"); box.setAttribute("aria-label", "Diagnostic technique"); box.appendChild(document.createTextNode(""));
    var c = document.createElement("button"); c.textContent = "Copier"; c.onclick = function () { try { navigator.clipboard.writeText(box.firstChild.textContent); } catch (e) {} };
    var x = document.createElement("button"); x.textContent = "Fermer"; x.onclick = diagClose; box.appendChild(c); box.appendChild(x); document.body.appendChild(box);
    t0 = 0; frames = 0; fpsMin = 999; fpsSum = 0; fpsN = 0; raf = requestAnimationFrame(tick); timer = setInterval(render, 1000); render();
  }
  function diagClose() { if (!box) return; cancelAnimationFrame(raf); clearInterval(timer); box.remove(); box = null; }

  // ---------- Signalements : photos locales + dossier à transmettre (mairie, gestionnaire de voirie) ----------
  var PDB = "gpspmr_obsphotos";
  function pdb() { return new Promise(function (ok, ko) { var r = indexedDB.open(PDB, 1); r.onupgradeneeded = function () { r.result.createObjectStore("p"); }; r.onsuccess = function () { ok(r.result); }; r.onerror = function () { ko(r.error); }; }); }
  function ptx(mode, fn) { return pdb().then(function (db) { return new Promise(function (ok, ko) { var t = db.transaction("p", mode), st = t.objectStore("p"), q = fn(st); t.oncomplete = function () { db.close(); ok(q && q.result); }; t.onerror = t.onabort = function () { db.close(); ko(t.error); }; }); }); }
  function shrink(file) {   // JPEG ≤ 1000 px (≈ 100 Ko) : assez pour être lisible, assez léger pour le stockage local
    return new Promise(function (ok, ko) {
      var u = URL.createObjectURL(file), im = new Image();
      im.onload = function () { var k = Math.min(1, 1000 / Math.max(im.width, im.height)), c = document.createElement("canvas"); c.width = Math.max(1, Math.round(im.width * k)); c.height = Math.max(1, Math.round(im.height * k)); c.getContext("2d").drawImage(im, 0, 0, c.width, c.height); URL.revokeObjectURL(u); ok(c.toDataURL("image/jpeg", 0.72)); };
      im.onerror = function () { URL.revokeObjectURL(u); ko(new Error("image illisible")); }; im.src = u;
    });
  }
  function savePhoto(id, file) { return shrink(file).then(function (d) { return ptx("readwrite", function (s) { return s.put(d, id); }); }); }
  function getPhoto(id) { return ptx("readonly", function (s) { return s.get(id); }).catch(function () { return null; }); }
  function localObs() { try { var a = JSON.parse(localStorage.getItem("angers_local_obstacles_v1") || "[]"); return Array.isArray(a) ? a : []; } catch (e) { return []; } }
  function esc(t) { return String(t == null ? "" : t).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function dFR(t) { try { return new Date(t).toLocaleDateString("fr-FR"); } catch (e) { return ""; } }
  async function buildReport() {
    var list = localObs().filter(function (o) { return isFinite(o.lat) && isFinite(o.lon); }), rows = [];
    for (var i = 0; i < list.length; i++) {
      var o = list[i], ph = o.hasPhoto ? await getPhoto(o.id) : null, la = (+o.lat).toFixed(6), lo = (+o.lon).toFixed(6);
      rows.push('<article style="border:1px solid #ccc;border-radius:8px;padding:12px;margin:12px 0;break-inside:avoid"><h2 style="margin:0 0 6px;font-size:17px">' + (i + 1) + ". " + esc(o.category || "Obstacle") + "</h2>" +
        "<p style='margin:4px 0'>" + esc(o.description || "") + "</p>" +
        "<p style='margin:4px 0;color:#444'>Signalé le " + esc(dFR(o.created || (o.expires ? o.expires - 14 * 864e5 : Date.now()))) + (o.created ? "" : " (date approximative)") + " · Position : " + la + ", " + lo + " · " +
        '<a href="https://www.openstreetmap.org/?mlat=' + la + "&amp;mlon=" + lo + "#map=19/" + la + "/" + lo + '">Voir sur la carte</a></p>' +
        (ph ? '<img alt="Photo de l\'obstacle" style="max-width:100%;max-height:420px;border-radius:6px" src="' + ph + '">' : "") + "</article>");
    }
    var html = '<!doctype html><html lang="fr"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Signalements d\'obstacles — GPS PMR</title>' +
      '<body style="font:15px/1.45 system-ui,sans-serif;max-width:760px;margin:0 auto;padding:16px"><h1 style="font-size:22px">Signalements d\'obstacles à l\'accessibilité</h1>' +
      "<p>Document généré le " + esc(dFR(Date.now())) + " par l'application GPS PMR : " + list.length + " signalement" + (list.length > 1 ? "s" : "") + " pour personnes à mobilité réduite. Les positions sont celles indiquées sur la carte ; elles sont à vérifier sur place.</p>" +
      (rows.join("") || "<p><em>Aucun signalement enregistré sur cet appareil.</em></p>") + "</body></html>";
    return { html: html, n: list.length };
  }
  async function exportReport() {
    var r = await buildReport();
    if (!r.n) { say("Aucun signalement à exporter pour l'instant."); return; }
    var name = "signalements-obstacles-" + new Date().toISOString().slice(0, 10) + ".html", f = null;
    try { f = new File([r.html], name, { type: "text/html" }); } catch (e) {}
    if (f && navigator.canShare && navigator.canShare({ files: [f] })) { try { await navigator.share({ files: [f], title: "Signalements d'obstacles" }); return; } catch (e) { if (e && e.name === "AbortError") return; } }
    var a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([r.html], { type: "text/html" })); a.download = name;
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(function () { URL.revokeObjectURL(a.href); }, 4000); say("📝 Dossier créé (" + r.n + " signalement" + (r.n > 1 ? "s" : "") + ").");
  }

  root.PmrTools = {
    ready: true,
    obs: { savePhoto: savePhoto, getPhoto: getPhoto, buildReport: buildReport, exportReport: exportReport },
    diag: { open: diagOpen, close: diagClose, toggle: function () { box ? diagClose() : diagOpen(); }, isOpen: function () { return !!box; } },
    data: { open: dataDialog, summary: summary, exportAll: exportAll }
  };
  document.dispatchEvent(new Event("pmr-tools-ready"));
})(typeof window !== "undefined" ? window : this);
