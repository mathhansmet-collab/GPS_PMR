// Prépare www/, le dossier que Capacitor embarque dans l'application.
// Source unique : les fichiers à la racine du dépôt (les mêmes que ceux publiés par GitHub Pages).
// Échoue (code 1) si un fichier indispensable manque : mieux vaut une compilation qui s'arrête qu'une appli vide.
//
//  • MapLibre GL JS et Three.js sont embarqués en local (www/vendor/…) : démarrage sans réseau.
//      Ordre de recherche : node_modules → vendor/ du dépôt → téléchargement de secours (unpkg puis jsDelivr).
//  • Si esbuild est installé (npm install), les modules JS, le service worker et le JS/CSS en ligne de index.html sont minifiés.
//      Sans esbuild : copie telle quelle (avertissement). Forcer sans minification : NO_MINIFY=1 npm run web
//  • Un identifiant de version automatique (empreinte du contenu) renomme le cache du service worker : chaque build invalide l'ancien cache.
import { mkdirSync, copyFileSync, existsSync, cpSync, readFileSync, writeFileSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";
import { createHash } from "node:crypto";

const MAPLIBRE_VERSION = "5.24.1", THREE_VERSION = "0.149.0";
const JS_MODULES = ["data-worker.js", "transit-engine.js", "multimodal-router.js", "map-engine.js", "street-voice.js", "habit-engine.js", "nav-plus.js", "route-clean.js", "tools.js"];   // modules chargés par index.html
const REQUIRED = ["index.html", "sw.js", "manifest.json", ...JS_MODULES];
const OPTIONAL = ["accueil.html"];
const fail = msg => { console.error("✖ " + msg); process.exit(1); };
const warn = msg => console.warn("⚠ " + msg);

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
if (existsSync("vendor")) cpSync("vendor", "www/vendor", { recursive: true });

// --- Bibliothèques embarquées (MapLibre obligatoire, Three.js facultatif : chargé à la demande) ---
async function vendorLib({ name, version, files, nodeDir, required }) {
  const dest = join("www", "vendor", name); mkdirSync(dest, { recursive: true });
  for (const [label, dir] of [["node_modules", nodeDir], ["vendor/ du dépôt", join("vendor", name)]]) {
    if (files.every(f => existsSync(join(dir, f)))) { for (const f of files) copyFileSync(join(dir, f), join(dest, f)); return label; }
  }
  const bases = [`https://unpkg.com/${nodeDir.split("node_modules/")[1].split("/")[0]}@${version}/${nodeDir.split("/").slice(2).join("/")}/`, `https://cdn.jsdelivr.net/npm/${nodeDir.split("node_modules/")[1].split("/")[0]}@${version}/${nodeDir.split("/").slice(2).join("/")}/`];
  for (const f of files) {
    let ok = false;
    for (const base of bases) { try { const r = await fetch(base + f); if (r.ok) { writeFileSync(join(dest, f), Buffer.from(await r.arrayBuffer())); ok = true; break; } } catch {} }
    if (!ok) { if (required) fail(`${name} introuvable : lancez « npm install » (ou ajoutez vendor/${name}/${f}), ou vérifiez la connexion pour le téléchargement de secours`); return null; }
  }
  return "téléchargement de secours";
}
const mlHow = await vendorLib({ name: "maplibre", version: MAPLIBRE_VERSION, files: ["maplibre-gl.js", "maplibre-gl.css"], nodeDir: "node_modules/maplibre-gl/dist", required: true });
const thHow = await vendorLib({ name: "three", version: THREE_VERSION, files: ["three.min.js"], nodeDir: "node_modules/three/build", required: false });
if (!thHow) warn("Three.js non embarqué : l'avatar 3D le chargera depuis un CDN (réseau requis la première fois)");
for (const f of ["maplibre-gl.js", "maplibre-gl.css"]) if (!existsSync(join("www/vendor/maplibre", f)) || statSync(join("www/vendor/maplibre", f)).size < 10000) fail(`www/vendor/maplibre/${f} absent ou vide`);

// --- Identifiant de version automatique (empreinte du contenu source) ---
const h = createHash("sha256");
for (const f of [...REQUIRED, ...OPTIONAL]) if (existsSync(f)) h.update(readFileSync(f));
const d = new Date(), pad = n => String(n).padStart(2, "0");
const BUILD_ID = `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}-${h.digest("hex").slice(0, 8)}`;
let swText = readFileSync("www/sw.js", "utf8");
if (!/const APP_CACHE\s*=\s*"gps-pmr-app-[^"]+"/.test(swText)) fail("APP_CACHE introuvable dans sw.js");
swText = swText.replace(/(const APP_CACHE\s*=\s*)"gps-pmr-app-[^"]+"/, `$1"gps-pmr-app-${BUILD_ID}"`);
writeFileSync("www/sw.js", swText);
let html = readFileSync("www/index.html", "utf8");
html = html.replace(/<meta name="gps-pmr-build"[^>]*>\s*/, "").replace("<head>", `<head>\n  <meta name="gps-pmr-build" content="${BUILD_ID}" />`);
writeFileSync("www/index.html", html);
writeFileSync("www/build.json", JSON.stringify({ build: BUILD_ID, maplibre: MAPLIBRE_VERSION, three: THREE_VERSION }) + "\n");

// --- Minification (esbuild) ---
let esbuild = null, saved = 0;
if (process.env.NO_MINIFY !== "1") { try { esbuild = await import("esbuild"); } catch { warn("esbuild absent (npm install) : fichiers copiés sans minification"); } }
if (esbuild) {
  const before = f => statSync(join("www", f)).size;
  const jsOpts = { minify: true, target: "es2019", legalComments: "none" };
  for (const f of [...JS_MODULES, "sw.js"]) {
    const src = readFileSync(join("www", f), "utf8"), b = before(f);
    try { writeFileSync(join("www", f), esbuild.transformSync(src, { ...jsOpts, loader: "js" }).code); saved += b - before(f); }
    catch (e) { fail(`minification de ${f} impossible : ${e.message.split("\n")[0]}`); }
  }
  // index.html : <style> en ligne → CSS minifié ; <script> en ligne → espaces + syntaxe seulement (les noms globaux appelés par onclick="…" restent intacts)
  let page = readFileSync("www/index.html", "utf8"); const b0 = Buffer.byteLength(page);
  page = page.replace(/<style>([\s\S]*?)<\/style>/g, (m, css) => { try { return "<style>" + esbuild.transformSync(css, { loader: "css", minify: true, legalComments: "none" }).code.trim() + "</style>"; } catch { return m; } });
  page = page.replace(/<script>([\s\S]*?)<\/script>/g, (m, js) => {
    if (!js.trim()) return m;
    try { return "<script>" + esbuild.transformSync(js, { loader: "js", minifyWhitespace: true, minifySyntax: true, target: "es2019", legalComments: "none" }).code.trim() + "</script>"; }
    catch (e) { warn("script en ligne conservé tel quel : " + e.message.split("\n")[0]); return m; }
  });
  writeFileSync("www/index.html", page); saved += b0 - Buffer.byteLength(page);
}

// --- Feuille de style sortie de index.html (styles.<empreinte>.css), à la même place : l'ordre de la cascade ne change pas ---
if (process.env.NO_EXTERNAL !== "1") {
  const page = readFileSync("www/index.html", "utf8");
  const re = /<style>([\s\S]*?)<\/style>/g; let best = null, m;
  while ((m = re.exec(page))) if (!best || m[1].length > best[1].length) best = m;
  if (best && best[1].length > 20000 && !/@import/.test(best[1]) && !/url\((?!["']?data:)/.test(best[1])) {   // pas d'@import ni d'url() relative : rien à recalculer
    const cssFile = "styles." + createHash("sha256").update(best[1]).digest("hex").slice(0, 10) + ".css";
    writeFileSync(join("www", cssFile), best[1].trim() + "\n");
    writeFileSync("www/index.html", page.slice(0, best.index) + `<link rel="stylesheet" href="${cssFile}">` + page.slice(best.index + best[0].length));
    let s = readFileSync("www/sw.js", "utf8");
    if (!/\bSHELL\s*=\s*\[/.test(s)) fail("SHELL introuvable dans sw.js");
    writeFileSync("www/sw.js", s.replace(/(\bSHELL\s*=\s*\[)/, `$1"${cssFile}", `));
    shell.push(`"${cssFile}"`);
  } else warn("feuille de style principale conservée dans index.html (absente, trop petite, @import ou url() relative)");
}

// --- Script principal sorti de index.html (app.<empreinte>.js) ---
// Le HTML s'affiche plus vite (petit document), le script est mis en cache à part et profite du cache de code de V8 ;
// le nom contient l'empreinte du contenu : jamais de vieux script servi par le cache HTTP avec un nouvel index.html.
// Le fichier source reste un seul index.html (les tests et GitHub Pages direct fonctionnent toujours) ; NO_EXTERNAL=1 désactive.
let appFile = null;
if (process.env.NO_EXTERNAL !== "1") {
  const page = readFileSync("www/index.html", "utf8");
  const re = /<script>([\s\S]*?)<\/script>/g; let best = null, m;
  while ((m = re.exec(page))) if (!best || m[1].length > best[1].length) best = m;
  if (best && best[1].length > 100000) {
    const code = best[1];
    appFile = "app." + createHash("sha256").update(code).digest("hex").slice(0, 10) + ".js";
    writeFileSync(join("www", appFile), code.trim() + "\n");
    writeFileSync("www/index.html", page.slice(0, best.index) + `<script src="${appFile}"></script>` + page.slice(best.index + best[0].length));
    let s = readFileSync("www/sw.js", "utf8");
    if (!/\bSHELL\s*=\s*\[/.test(s)) fail("SHELL introuvable dans sw.js");
    s = s.replace(/(\bSHELL\s*=\s*\[)/, `$1"${appFile}", `);
    writeFileSync("www/sw.js", s);
    shell.push(`"${appFile}"`);
  } else warn("script principal introuvable : conservé dans index.html");
}

// L'application doit pouvoir s'ouvrir hors réseau : on vérifie ce que le Service Worker met en cache
const absent = shell.map(q => q.slice(1, -1)).filter(f => f !== "./" && !/^https?:/.test(f) && !existsSync(join("www", f)));
if (absent.length) fail("absents de www/ : " + absent.join(", "));
const idx = readFileSync(join("www", "index.html"), "utf8");
if (!idx.includes("vendor/maplibre/maplibre-gl.js")) fail("index.html ne charge pas ./vendor/maplibre/maplibre-gl.js");
const size = f => Math.round(statSync(join("www", f)).size / 1024);
console.log(`✔ www/ prêt — version ${BUILD_ID} — index.html ${size("index.html")} Ko, sw.js ${size("sw.js")} Ko, MapLibre ${MAPLIBRE_VERSION} (${mlHow}), Three.js ${thHow || "CDN"} ${esbuild ? `— minifié, ${Math.round(saved / 1024)} Ko économisés` : "— non minifié"}`);
