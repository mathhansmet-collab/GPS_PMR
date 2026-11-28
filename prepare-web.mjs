// Prépare www/, le dossier que Capacitor embarque dans l'application.
// Source unique : les fichiers à la racine du dépôt (les mêmes que ceux publiés par GitHub Pages).
// Échoue (code 1) si un fichier indispensable manque : mieux vaut une compilation qui s'arrête qu'une appli vide.
import { mkdirSync, copyFileSync, existsSync, cpSync, readFileSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";

const REQUIRED = ["index.html", "sw.js", "manifest.json", "data-worker.js", "transit-engine.js", "multimodal-router.js", "map-engine.js", "street-voice.js", "habit-engine.js", "nav-plus.js"];   // modules multimodal PMR chargés par index.html
const OPTIONAL = ["accueil.html"];
const fail = msg => { console.error("✖ " + msg); process.exit(1); };

for (const f of REQUIRED) if (!existsSync(f)) fail(`${f} introuvable à la racine du dépôt (dossier courant : ${process.cwd()})`);

// Icônes réellement exigées par le manifest et par le Service Worker
let manifest;
try { manifest = JSON.parse(readFileSync("manifest.json", "utf8")); } catch (e) { fail("manifest.json illisible : " + e.message); }
const icons = new Set((manifest.icons || []).map(i => i.src.replace(/^\.\//, "")));
const sw = readFileSync("sw.js", "utf8");
const shell = (sw.match(/const SHELL\s*=\s*\[([^\]]*)\]/) || [, ""])[1].match(/"([^"]+)"/g) || [];
for (const q of shell) { const f = q.slice(1, -1); if (f !== "./" && !/^https?:/.test(f)) icons.add(f); }
const missing = [...icons].filter(f => !existsSync(f));
if (missing.length) fail("fichiers cités par manifest.json / sw.js mais absents du dépôt : " + missing.join(", "));

rmSync("www", { recursive: true, force: true });                 // pas de vieux fichiers d'une compilation précédente
mkdirSync("www", { recursive: true });
for (const f of [...REQUIRED, ...OPTIONAL]) if (existsSync(f)) copyFileSync(f, join("www", f));
if (existsSync("icons")) cpSync("icons", "www/icons", { recursive: true });

// L'application doit pouvoir s'ouvrir hors réseau : on vérifie ce que le Service Worker met en cache
const absent = shell.map(q => q.slice(1, -1)).filter(f => f !== "./" && !/^https?:/.test(f) && !existsSync(join("www", f)));
if (absent.length) fail("absents de www/ : " + absent.join(", "));
const size = f => Math.round(statSync(join("www", f)).size / 1024);
console.log(`✔ www/ prêt — index.html ${size("index.html")} Ko, sw.js ${size("sw.js")} Ko, ${icons.size} fichiers d'icônes/shell vérifiés`);
