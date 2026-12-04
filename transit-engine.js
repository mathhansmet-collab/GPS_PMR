/* GPS PMR — France · transit-engine.js
 * Registre des réseaux de transport des métropoles françaises, découverte dynamique (transport.data.gouv.fr),
 * chargement + cache (IndexedDB, Web Worker) des lignes colorées tram / métro / bus / trolleybus et des arrêts avec leur accessibilité PMR,
 * état des ascenseurs (alertes temps réel fournies par l'application).
 *
 * Aucune dépendance. Intégration : TransitEngine.init({ queryOverpass, fetchJson, workerUrl, onNetwork })
 */
(function (root) {
  "use strict";
  var PAN_URL = "https://transport.data.gouv.fr/api/datasets";
  var DB_NAME = "gpspmr_transit", STORE = "nets", SCHEMA = 3, TTL_MS = 7 * 864e5, REFRESH_MS = 2 * 864e5;
  var ELEVATOR_RE = /ascenseur|[ée]l[ée]vateur|escalator|elevator|lift|escalier m[eé]canique|monte[- ]?charge|(panne|indisponible|hors service).{0,40}accessibilit[eé]|accessibilit[eé].{0,40}(panne|indisponible|hors service)/i;

  // ─────────── Registre ───────────
  // c : villes desservies (sans accents, minuscules) · center : [lat, lon] · rail/bus : rayon de chargement en km
  // pan : expression qui reconnaît le jeu de données du réseau dans transport.data.gouv.fr · osm : réseau / opérateur dans OpenStreetMap
  function R(id, name, operator, c, center, o) { o = o || {}; return { id: id, name: name, operator: operator, cities: c, center: center, railKm: o.rail || 12, busKm: o.bus == null ? 4.5 : o.bus, pan: o.pan || new RegExp(name.replace(/[^a-z0-9]+/gi, ".?"), "i"), osm: o.osm || new RegExp(name.replace(/[^a-z0-9]+/gi, ".?"), "i"), site: o.site || "", modes: o.modes || ["tram", "bus"], rtJson: !!o.rtJson }; }
  var REGISTRY = [
    R("irigo", "Irigo", "Keolis Angers", ["angers", "avrille", "trelaze", "les ponts de ce", "saint barthelemy d anjou", "beaucouze", "bouchemaine", "ecouflant", "montreuil juigne", "saint sylvain d anjou", "verrieres en anjou"], [47.4784, -0.5632], { rail: 8, bus: 5, site: "https://www.irigo.fr", modes: ["tram", "bus"], rtJson: true, pan: /irigo|angers/i }),
    R("bibus", "Bibus", "Bibus (Brest métropole)", ["brest", "guipavas", "le relecq kerhuon", "gouesnou", "plouzane", "bohars"], [48.3904, -4.4861], { rail: 8, site: "https://www.bibus.fr", modes: ["tram", "bus"], pan: /bibus|brest/i }),
    R("naolib", "Naolib", "Semitan / Nantes Métropole", ["nantes", "reze", "saint herblain", "orvault", "vertou", "saint sebastien sur loire", "carquefou", "bouguenais", "la chapelle sur erdre", "couëron", "coueron"], [47.2184, -1.5536], { rail: 12, site: "https://naolib.fr", modes: ["tram", "bus"], pan: /naolib|nantes/i }),
    R("star", "STAR", "Keolis Rennes", ["rennes", "cesson sevigne", "saint gregoire", "chantepie", "betton", "pace", "vern sur seiche", "bruz"], [48.1173, -1.6778], { rail: 10, site: "https://www.star.fr", modes: ["subway", "bus"], pan: /\bstar\b|rennes/i, osm: /star|rennes/i }),
    R("tcl", "TCL", "SYTRAL Mobilités", ["lyon", "villeurbanne", "venissieux", "vaulx en velin", "caluire et cuire", "bron", "saint priest", "oullins", "decines charpieu"], [45.764, 4.8357], { rail: 14, site: "https://www.tcl.fr", modes: ["subway", "tram", "trolleybus", "bus"], pan: /\btcl\b|sytral|lyon/i }),
    R("tbm", "TBM", "Keolis Bordeaux Métropole", ["bordeaux", "merignac", "pessac", "talence", "begles", "bruges", "le bouscat", "cenon", "floirac", "lormont"], [44.8378, -0.5792], { rail: 12, site: "https://www.infotbm.com", modes: ["tram", "bus"], pan: /\btbm\b|bordeaux/i }),
    R("tisseo", "Tisséo", "Tisséo Voyageurs", ["toulouse", "blagnac", "colomiers", "tournefeuille", "balma", "ramonville saint agne", "cugnaux", "labege"], [43.6047, 1.4442], { rail: 12, site: "https://www.tisseo.fr", modes: ["subway", "tram", "bus"], pan: /tiss[ée]o|toulouse/i, osm: /tiss[ée]o|toulouse/i }),
    R("ilevia", "Ilévia", "Keolis Lille Métropole", ["lille", "roubaix", "tourcoing", "villeneuve d ascq", "villeneuve dascq", "marcq en baroeul", "lambersart", "wasquehal", "mons en baroeul"], [50.6292, 3.0573], { rail: 13, site: "https://www.ilevia.fr", modes: ["subway", "tram", "bus"], pan: /il[ée]via|lille/i, osm: /il[ée]via|lille/i }),
    R("cts", "CTS", "Compagnie des Transports Strasbourgeois", ["strasbourg", "schiltigheim", "illkirch graffenstaden", "bischheim", "lingolsheim", "hoenheim", "ostwald"], [48.5734, 7.7521], { rail: 10, site: "https://www.cts-strasbourg.eu", modes: ["tram", "bus"], pan: /\bcts\b|strasbourg/i }),
    R("rtm", "RTM", "Régie des transports métropolitains", ["marseille", "aubagne", "la ciotat", "marignane", "vitrolles"], [43.2965, 5.3698], { rail: 12, site: "https://www.rtm.fr", modes: ["subway", "tram", "bus"], pan: /\brtm\b|marseille|aix.marseille/i }),
    R("tam", "TaM", "TaM Montpellier Méditerranée", ["montpellier", "castelnau le lez", "lattes", "juvignac", "saint jean de vedas", "le cres", "pérols", "perols"], [43.6108, 3.8767], { rail: 11, site: "https://www.tam-voyages.com", modes: ["tram", "bus"], pan: /\btam\b|montpellier/i, osm: /tam|montpellier/i }),
    R("lda", "Lignes d'Azur", "Lignes d'Azur", ["nice", "cagnes sur mer", "saint laurent du var", "villefranche sur mer", "cap d ail", "la trinite"], [43.7102, 7.262], { rail: 9, site: "https://www.lignesdazur.com", modes: ["tram", "bus"], pan: /lignes? d.azur|nice/i }),
    R("mreso", "M réso", "SMMAG / M réso", ["grenoble", "echirolles", "saint martin d heres", "fontaine", "seyssinet pariset", "meylan", "eybens", "saint egreve", "sassenage", "la tronche"], [45.1885, 5.7245], { rail: 10, site: "https://www.tag.fr", modes: ["tram", "bus"], pan: /m.?r[ée]so|tag|smmag|grenoble/i, osm: /tag|m.?r[ée]so|smmag|grenoble/i }),
    R("idfm", "Île-de-France Mobilités", "IDFM", ["paris", "boulogne billancourt", "saint denis", "montreuil", "nanterre", "versailles", "creteil", "argenteuil", "vitry sur seine"], [48.8566, 2.3522], { rail: 14, bus: 3.5, site: "https://www.iledefrance-mobilites.fr", modes: ["subway", "tram", "bus"], pan: /le-de-france|idfm|ratp|iledefrance/i, osm: /ratp|le-de-france|idfm/i }),
    R("divia", "Divia", "Keolis Dijon", ["dijon", "chenove", "talant", "quetigny", "longvic", "fontaine les dijon"], [47.322, 5.0415], { rail: 8, site: "https://www.divia.fr", modes: ["tram", "bus"], pan: /divia|dijon/i }),
    R("filbleu", "Fil Bleu", "Keolis Tours", ["tours", "joue les tours", "saint pierre des corps", "saint cyr sur loire", "chambray les tours", "la riche"], [47.3941, 0.6848], { rail: 8, site: "https://www.filbleu.fr", modes: ["tram", "bus"], pan: /fil.?bleu|tours/i }),
    R("setram", "Setram", "Setram Le Mans", ["le mans", "allonnes", "coulaines", "arnage", "yvre l eveque"], [48.0061, 0.1996], { rail: 8, site: "https://www.setram.fr", modes: ["tram", "bus"], pan: /setram|le mans/i }),
    R("stas", "STAS", "STAS Saint-Étienne", ["saint etienne", "villars", "la ricamarie", "saint chamond", "firminy"], [45.4397, 4.3872], { rail: 8, site: "https://www.reseau-stas.fr", modes: ["tram", "trolleybus", "bus"], pan: /stas|saint.?[ée]tienne/i }),
    R("citura", "Citura", "Citura Reims", ["reims", "cormontreuil", "tinqueux", "bezannes", "bethény", "betheny"], [49.2583, 4.0317], { rail: 8, site: "https://www.citura.fr", modes: ["tram", "bus"], pan: /citura|reims/i }),
    R("astuce", "Astuce", "Métropole Rouen Normandie", ["rouen", "sotteville les rouen", "le grand quevilly", "le petit quevilly", "mont saint aignan", "canteleu", "bois guillaume"], [49.4432, 1.0993], { rail: 9, site: "https://www.reseau-astuce.fr", modes: ["subway", "tram", "bus"], pan: /astuce|rouen/i }),
    R("t2c", "T2C", "T2C Clermont-Ferrand", ["clermont ferrand", "cournon d auvergne", "chamalieres", "aubiere", "beaumont", "ceyrat", "royat"], [45.7772, 3.087], { rail: 8, site: "https://www.t2c.fr", modes: ["tram", "bus"], pan: /t2c|clermont/i }),
    R("stan", "Stan", "Keolis Nancy", ["nancy", "vandoeuvre les nancy", "laxou", "villers les nancy", "maxeville", "essey les nancy"], [48.6921, 6.1844], { rail: 8, site: "https://www.reseau-stan.com", modes: ["trolleybus", "bus"], pan: /\bstan\b|nancy/i }),
    R("lemet", "Le Met'", "Metz Métropole", ["metz", "woippy", "montigny les metz", "marly", "longeville les metz"], [49.1193, 6.1757], { rail: 8, site: "https://lemet.fr", modes: ["bus"], pan: /le met|metz/i }),
    R("mistral", "Réseau Mistral", "Métropole Toulon Provence Méditerranée", ["toulon", "la seyne sur mer", "la garde", "hyeres", "six fours les plages", "ollioules"], [43.1242, 5.928], { rail: 8, site: "https://www.reseaumistral.com", modes: ["bus"], pan: /mistral|toulon/i }),
    R("tao", "TAO", "TAO Orléans", ["orleans", "saint jean de braye", "fleury les aubrais", "olivet", "saran", "la chapelle saint mesmin"], [47.9029, 1.9093], { rail: 8, site: "https://www.reseau-tao.fr", modes: ["tram", "bus"], pan: /\btao\b|orl[ée]ans/i }),
    R("twisto", "Twisto", "Keolis Caen", ["caen", "herouville saint clair", "mondeville", "ifs", "bretteville sur odon"], [49.1829, -0.3707], { rail: 8, site: "https://www.twisto.fr", modes: ["tram", "bus"], pan: /twisto|caen/i }),
    R("ginko", "Ginko", "Ginko Besançon", ["besancon", "ecole valentin", "thise", "chalezeule"], [47.2378, 6.0241], { rail: 7, site: "https://www.ginkobus.com", modes: ["tram", "bus"], pan: /ginko|besan/i }),
    R("solea", "Soléa", "Soléa Mulhouse", ["mulhouse", "illzach", "riedisheim", "kingersheim", "wittenheim"], [47.7508, 7.3359], { rail: 8, site: "https://www.solea.info", modes: ["tram", "bus"], pan: /sol[ée]a|mulhouse/i })
  ];

  function norm(s) { return String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim(); }
  function hav(la1, lo1, la2, lo2) { var r = Math.PI / 180, a = Math.sin((la2 - la1) * r / 2) ** 2 + Math.cos(la1 * r) * Math.cos(la2 * r) * Math.sin((lo2 - lo1) * r / 2) ** 2; return 12742000 * Math.asin(Math.sqrt(a)); }

  var S = { host: {}, net: null, loading: null, listeners: [], worker: null, wid: 0, wpend: new Map(), lifts: [], panList: null, panAt: 0, token: 0 };

  function init(host) {
    S.host = host || {};
    if (host && host.onNetwork) S.listeners.push(host.onNetwork);
    return api;
  }

  // ─────────── Détection du réseau ───────────
  // Immédiate pour les métropoles du registre (par nom de commune, sinon par proximité du centre) ; sinon null (voir discover)
  function detect(q) {
    q = q || {};
    var c = norm(q.city);
    if (c) for (var i = 0; i < REGISTRY.length; i++) if (REGISTRY[i].cities.some(function (x) { return norm(x) === c; })) return REGISTRY[i];
    if (q.lat != null && q.lon != null) {
      var best = null, bd = Infinity;
      REGISTRY.forEach(function (n) { var d = hav(q.lat, q.lon, n.center[0], n.center[1]); if (d < n.railKm * 1000 * 1.1 && d < bd) { bd = d; best = n; } });
      if (best) return best;
    }
    return null;
  }
  // Découverte dynamique : catalogue officiel (Point d'Accès National). Retourne un descripteur du même format, centré sur la position demandée.
  async function discover(q) {
    var list = await loadPan(); if (!list) return null;
    var c = norm(q.city); if (!c) return null;
    var re = new RegExp("(^| )" + c.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "( |$)"), best = null;
    list.forEach(function (d) {
      var inArea = d.a.some(function (x) { return x === c || re.test(x); }), inTitle = re.test(norm(d.t));
      if (!inArea && !inTitle) return;
      var score = (inTitle ? 3 : 0) + (inArea ? 2 : 0) - Math.min(2, d.a.length / 15);
      if (!best || score > best.score) best = { d: d, score: score };
    });
    if (!best) return null;
    var lat = q.lat, lon = q.lon; if (lat == null && S.host.cityCenter) { var cc = S.host.cityCenter(q.city); if (cc) { lat = cc[0]; lon = cc[1]; } }
    if (lat == null) return null;
    var t = best.d.t || q.city;
    return { id: "pan-" + c.replace(/ /g, "-"), name: t.replace(/^(r[ée]seau|donn[ée]es|gtfs)\s+/i, "").slice(0, 40), operator: t, cities: [c], center: [lat, lon], railKm: 9, busKm: 4, pan: new RegExp(norm(t).split(" ")[0] || c, "i"), osm: new RegExp(c, "i"), site: "", modes: ["tram", "bus"], dynamic: true, panTitle: t };
  }
  async function loadPan() {
    if (S.panList && Date.now() - S.panAt < 6 * 3600e3) return S.panList;
    try {
      var j = S.host.fetchJson ? await S.host.fetchJson(PAN_URL, 25000) : await (await fetch(PAN_URL)).json();
      var out = [];
      (j || []).forEach(function (d) {
        if (!d || d.type !== "public-transit") return;
        out.push({ t: d.title || "", a: (d.covered_area || []).map(function (x) { return norm(x && x.nom); }).filter(Boolean).slice(0, 40) });
      });
      if (out.length) { S.panList = out; S.panAt = Date.now(); }
    } catch (e) { /* hors-ligne : pas de découverte */ }
    return S.panList;
  }

  // ─────────── Web Worker (repli : DataCore en direct) ───────────
  function core(op, args) {
    if (S.host.workerUrl && typeof Worker !== "undefined" && S.worker !== false) {
      try {
        if (!S.worker) {
          S.worker = new Worker(S.host.workerUrl);
          S.worker.onmessage = function (ev) { var d = ev.data || {}, p = S.wpend.get(d.id); if (!p) return; S.wpend.delete(d.id); d.ok ? p.res(d.res) : p.rej(new Error(d.err)); };
          S.worker.onerror = function () { S.worker = false; S.wpend.forEach(function (p) { p.rej(new Error("worker")); }); S.wpend.clear(); };
        }
        return new Promise(function (res, rej) { var id = ++S.wid; S.wpend.set(id, { res: res, rej: rej }); S.worker.postMessage({ id: id, op: op, args: args }); })
          .catch(function () { return localCore(op, args); });
      } catch (e) { S.worker = false; }
    }
    return Promise.resolve().then(function () { return localCore(op, args); });
  }
  function localCore(op, args) {
    var dc = root.DataCore || (typeof require === "function" ? require("./data-worker.js") : null);
    if (!dc) throw new Error("DataCore indisponible");
    return dc[op].apply(null, args);
  }

  // ─────────── Cache IndexedDB ───────────
  var dbp = null;
  function idb() {
    if (dbp) return dbp;
    dbp = new Promise(function (res, rej) {
      if (!root.indexedDB) return rej(new Error("no-idb"));
      var rq = root.indexedDB.open(DB_NAME, 1);
      rq.onupgradeneeded = function () { rq.result.createObjectStore(STORE, { keyPath: "id" }); };
      rq.onsuccess = function () { res(rq.result); }; rq.onerror = function () { rej(rq.error); };
    }).catch(function (e) { dbp = null; throw e; });
    return dbp;
  }
  function idbGet(id) { return idb().then(function (db) { return new Promise(function (res) { var rq = db.transaction(STORE).objectStore(STORE).get(id); rq.onsuccess = function () { res(rq.result || null); }; rq.onerror = function () { res(null); }; }); }).catch(function () { return null; }); }
  function idbPut(rec) { return idb().then(function (db) { return new Promise(function (res) { var tx = db.transaction(STORE, "readwrite"); tx.objectStore(STORE).put(rec); tx.oncomplete = function () { res(true); }; tx.onerror = function () { res(false); }; }); }).catch(function () { return false; }); }

  // ─────────── Chargement d'un réseau ───────────
  function bbox(c, km) { var dl = km / 111, dn = km / (111 * Math.cos(c[0] * Math.PI / 180)); return (c[0] - dl).toFixed(4) + "," + (c[1] - dn).toFixed(4) + "," + (c[0] + dl).toFixed(4) + "," + (c[1] + dn).toFixed(4); }
  function overpassQuery(n) {
    var parts = ['rel["route"~"^(tram|subway|light_rail|trolleybus)$"](' + bbox(n.center, n.railKm) + ");"];
    if (n.busKm > 0 && n.modes.some(function (m) { return m === "bus"; })) parts.push('rel["route"="bus"](' + bbox(n.center, n.busKm) + ");");
    return "[out:json][timeout:50];(" + parts.join("") + ");out geom qt 800;node(r);out qt;";
  }
  async function build(raw) {
    var parsed = await core("parseOverpass", [raw, { maxLines: 800 }]);
    return parsed;
  }
  function finalize(n, data, ts, fromCache) {
    var net = { desc: n, lines: data.lines || [], stops: data.stops || [], ts: ts || Date.now(), fromCache: !!fromCache, grid: null, geo: null, byId: new Map() };
    net.stops.forEach(function (s) { net.byId.set(s.id, s); });
    var dc = root.DataCore || null;
    return Promise.all([core("buildGrid", [net.stops]), core("toGeoJSON", [{ lines: net.lines, stops: net.stops }])]).then(function (r) {
      net.grid = r[0]; net.geo = r[1];
      var acc = net.stops.filter(function (s) { return s.wc === "yes"; }).length;
      net.stats = { lines: net.lines.length, stops: net.stops.length, accessible: acc, modes: Array.from(new Set(net.lines.map(function (l) { return l.mode; }))) };
      return net;
    });
  }
  function emit(net, phase) { S.listeners.forEach(function (f) { try { f(net, phase); } catch (e) {} }); }

  // Affiche tout de suite le cache (SWR) puis rafraîchit en arrière-plan si besoin. Idempotent par réseau.
  async function activate(n, opts) {
    opts = opts || {};
    if (!n) return null;
    if (S.net && S.net.desc.id === n.id && !opts.force) return S.net;
    var token = ++S.token;
    var cached = await idbGet(n.id + ":" + SCHEMA);
    if (token !== S.token) return null;
    var cachedNet = null;
    if (cached && cached.data && Date.now() - cached.ts < TTL_MS) { cachedNet = await finalize(n, cached.data, cached.ts, true); if (token !== S.token) return null; S.net = cachedNet; emit(cachedNet, "cache"); }
    var stale = !cached || Date.now() - cached.ts > REFRESH_MS;
    if (cachedNet && !stale && !opts.force) return cachedNet;
    var online = typeof navigator === "undefined" || navigator.onLine !== false;
    if (!online || !S.host.queryOverpass) return cachedNet;
    try {
      var raw = await S.host.queryOverpass(overpassQuery(n), opts.signal, 45000);
      if (token !== S.token) return cachedNet;
      if (!raw || !raw.elements) return cachedNet;
      var data = await build(raw);
      if (token !== S.token) return cachedNet;
      if (!data.lines.length && cachedNet) return cachedNet;
      var net = await finalize(n, data, Date.now(), false);
      if (token !== S.token) return cachedNet;
      S.net = net; emit(net, "fresh");
      idbPut({ id: n.id + ":" + SCHEMA, ts: net.ts, data: { lines: data.lines, stops: data.stops } });
      return net;
    } catch (e) { return cachedNet; }
  }
  // Point d'entrée « changement de ville »
  async function onCity(q, opts) {
    var n = detect(q) || await discover(q);
    if (!n) { if (S.net) { S.net = null; S.token++; emit(null, "none"); } return null; }
    return activate(n, opts);
  }

  // ─────────── Accessibilité des arrêts & alertes ───────────
  function setLiftAlerts(list) {
    S.lifts = (list || []).map(function (a) { var t = (a && (a.header || "")) + " " + (a && (a.desc || a.description) || ""); return { text: norm(t), raw: a, elevator: ELEVATOR_RE.test(t) }; });
  }
  function liftAlertsFor(name) {
    var n = norm(name); if (n.length < 4) return [];
    return S.lifts.filter(function (a) { return a.elevator && a.text.indexOf(n) >= 0; }).map(function (a) { return a.raw; });
  }
  function nearStops(lat, lon, radius, limit) {
    if (!S.net) return [];
    return core0("nearest", [S.net.stops, S.net.grid, lat, lon, radius, limit]);
  }
  function core0(op, args) { return localCore(op, args); }       // calcul léger et synchrone : pas besoin du Worker
  // Statut PMR d'un arrêt : ok = utilisable, level = yes | unknown | limited | no
  function stopStatus(stop, opts) {
    opts = opts || {};
    var out = { ok: true, level: stop && stop.wc || "unknown", reasons: [], low: stop ? stop.lowFloor : null };
    if (!stop) return out;
    if (stop.wc === "no") { out.ok = false; out.reasons.push("Arrêt signalé non accessible (wheelchair=no)"); }
    else if (stop.wc === "limited") out.reasons.push("Accessibilité limitée signalée");
    else if (stop.wc === "unknown") out.reasons.push("Accessibilité non renseignée");
    var l = liftAlertsFor(stop.name);
    if (l.length) { out.ok = false; out.reasons.push("Ascenseur / équipement signalé en panne"); out.lift = l; }
    return out;
  }
  // Arrêt du réseau chargé le plus proche d'un point (≤ radius m), avec son statut
  function stopAt(lat, lon, radius, name) {
    var c = nearStops(lat, lon, radius || 40, 6); if (!c.length) return null;
    var n = norm(name), pick = c[0];
    if (n) { var m = c.find(function (x) { var s = norm(x.stop.name); return s && (s === n || s.indexOf(n) >= 0 || n.indexOf(s) >= 0); }); if (m) pick = m; }
    return pick.stop;
  }
  function lineByRef(ref, mode) { if (!S.net) return null; return S.net.lines.filter(function (l) { return l.ref === String(ref) && (!mode || l.mode === mode); }); }

  var api = {
    REGISTRY: REGISTRY, norm: norm, init: init, detect: detect, discover: discover, activate: activate, onCity: onCity,
    getNetwork: function () { return S.net; }, onNetwork: function (f) { S.listeners.push(f); },
    setLiftAlerts: setLiftAlerts, liftAlertsFor: liftAlertsFor, nearStops: nearStops, stopStatus: stopStatus, stopAt: stopAt, lineByRef: lineByRef,
    overpassQuery: overpassQuery, ELEVATOR_RE: ELEVATOR_RE,
    register: function (n) { REGISTRY.push(n); },
    _state: S
  };
  root.TransitEngine = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof self !== "undefined" ? self : globalThis);
