// Prépare www/, le dossier que Capacitor embarque dans l'application.
// Source unique : les fichiers à la racine du dépôt (les mêmes que ceux publiés par GitHub Pages).
// Échoue (code 1) si un fichier indispensable manque : mieux vaut une compilation qui s'arrête qu'une appli vide.
// MapLibre GL JS est embarqué en local (www/vendor/maplibre/) : la carte démarre sans réseau (Capacitor iOS/Android, PWA hors ligne).
//   Ordre de recherche : node_modules/maplibre-gl/dist → vendor/maplibre/ du dépôt → téléchargement de secours (unpkg puis jsDelivr).
import { mkdirSync, copyFileSync, existsSync, cpSync, readFileSync, writeFileSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";

const MAPLIBRE_VERSION = "4.7.1";
const REQUIRED = ["index.html", "sw.js", "manifest.json", "data-worker.js", "transit-engine.js", "multimodal-router.js", "map-engine.js", "street-voice.js", "habit-engine.js", "nav-plus.js", "route-clean.js"];   // modules multimodal PMR chargés par index.html
const OPTIONAL = ["accueil.html"];
const VENDOR = ["maplibre-gl.js", "maplibre-gl.css"];
const fail = msg => { console.error("✖ " + msg); process.exit(1); };

for (const f of REQUIRED) if (!existsSync(f)) fail(`${f} introuvable à la racine du dépôt (dossier courant : ${process.cwd()})`);

// Icônes et fichiers réellement exigés par le manifest et par le Service Worker
let manifest;
try { manifest = JSON.parse(readFileSync("manifest.json", "utf8")); } catch (e) { fail("manifest.json illisible : " + e.message); }
const icons = new Set((manifest.icons || []).map(i => i.src.replace(/^\.\//, "")));
const sw = readFileSync("sw.js", "utf8");
const shell = (sw.match(/const SHELL\s*=\s*\[([^\]]*)\]/) || [, ""])[1].match(/"([^"]+)"/g) || [];
for (const q of shell) { const f = q.slice(1, -1); if (f !== "./" && !/^https?:/.test(f) && !f.startsWith("vendor/")) icons.add(f); }
const missing = [...icons].filter(f => !existsSync(f));
if (missing.length) fail("fichiers cités par manifest.json / sw.js mais absents du dépôt : " + missing.join(", "));

rmSync("www", { recursive: true, force: true });                 // pas de vieux fichiers d'une compilation précédente
mkdirSync("www", { recursive: true });
for (const f of [...REQUIRED, ...OPTIONAL]) if (existsSync(f)) copyFileSync(f, join("www", f));
if (existsSync("icons")) cpSync("icons", "www/icons", { recursive: true });

// --- MapLibre en local ---
const vdir = join("www", "vendor", "maplibre");
mkdirSync(vdir, { recursive: true });
let how = "";
for (const [label, dir] of [["node_modules", join("node_modules", "maplibre-gl", "dist")], ["vendor/ du dépôt", join("vendor", "maplibre")]]) {
  if (VENDOR.every(f => existsSync(join(dir, f)))) { for (const f of VENDOR) copyFileSync(join(dir, f), join(vdir, f)); how = label; break; }
}
if (!how) {                                                     // node_modules pas encore installé : téléchargement de secours
  const bases = [`https://unpkg.com/maplibre-gl@${MAPLIBRE_VERSION}/dist/`, `https://cdn.jsdelivr.net/npm/maplibre-gl@${MAPLIBRE_VERSION}/dist/`];
  for (const f of VENDOR) {
    let ok = false;
    for (const base of bases) {
      try { const r = await fetch(base + f); if (r.ok) { writeFileSync(join(vdir, f), Buffer.from(await r.arrayBuffer())); ok = true; break; } } catch {}
    }
    if (!ok) fail(`MapLibre introuvable : lancez « npm install » (ou ajoutez vendor/maplibre/${f}), ou vérifiez la connexion pour le téléchargement de secours`);
  }
  how = "téléchargement de secours";
}
for (const f of VENDOR) if (!existsSync(join(vdir, f)) || statSync(join(vdir, f)).size < 10000) fail(`www/vendor/maplibre/${f} absent ou vide`);
if (existsSync("vendor") && how !== "vendor/ du dépôt") for (const d of ["vendor"]) cpSync(d, join("www", d), { recursive: true, filter: s => !/maplibre-gl\.(js|css)$/.test(s) });   // autres bibliothèques locales éventuelles

// L'application doit pouvoir s'ouvrir hors réseau : on vérifie ce que le Service Worker met en cache
const absent = shell.map(q => q.slice(1, -1)).filter(f => f !== "./" && !/^https?:/.test(f) && !existsSync(join("www", f)));
if (absent.length) fail("absents de www/ : " + absent.join(", "));
const idx = readFileSync(join("www", "index.html"), "utf8");
if (!idx.includes("vendor/maplibre/maplibre-gl.js")) fail("index.html ne charge pas ./vendor/maplibre/maplibre-gl.js");
const size = f => Math.round(statSync(join("www", f)).size / 1024);
console.log(`✔ www/ prêt — index.html ${size("index.html")} Ko, sw.js ${size("sw.js")} Ko, MapLibre ${MAPLIBRE_VERSION} embarqué (${size("vendor/maplibre/maplibre-gl.js")} Ko, source : ${how}), ${icons.size} fichiers d'icônes/shell vérifiés`);
