// Ajoute les autorisations natives nécessaires, puis VÉRIFIE qu'elles sont bien présentes.
// Usage : node patch-native.mjs ios | android      (idempotent : on peut le relancer sans créer de doublons)
//  • Android : position précise + arrière-plan, service de premier plan, notifications, vibration, écran allumé,
//              et visibilité des applis « téléphone / SMS / WhatsApp » (liens 112, SMS, partage).
//  • iOS     : localisation (utilisation + toujours), boussole, modes d'arrière-plan audio + location, déclaration de chiffrement.
import { readFileSync, writeFileSync, existsSync } from "node:fs";

const platform = process.argv[2];
const fail = msg => { console.error("✖ " + msg); process.exit(1); };
const esc = t => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

if (platform === "android") {
  const file = "android/app/src/main/AndroidManifest.xml";
  if (!existsSync(file)) fail("AndroidManifest.xml introuvable : " + file);
  let x = readFileSync(file, "utf8");
  if (!/<\/manifest>\s*$/.test(x)) fail("AndroidManifest.xml : balise </manifest> finale introuvable, format inattendu");
  const perms = ["ACCESS_FINE_LOCATION", "ACCESS_COARSE_LOCATION", "ACCESS_BACKGROUND_LOCATION", "FOREGROUND_SERVICE",
    "FOREGROUND_SERVICE_LOCATION", "POST_NOTIFICATIONS", "VIBRATE", "WAKE_LOCK", "MODIFY_AUDIO_SETTINGS"];
  let add = "";
  for (const p of perms) if (!x.includes(`android.permission.${p}"`)) add += `    <uses-permission android:name="android.permission.${p}" />\n`;
  if (!x.includes("android.hardware.location.gps")) add += `    <uses-feature android:name="android.hardware.location.gps" android:required="false" />\n`;
  if (!/<queries>/.test(x)) add += `    <queries>\n        <intent><action android:name="android.intent.action.DIAL" /><data android:scheme="tel" /></intent>\n        <intent><action android:name="android.intent.action.SENDTO" /><data android:scheme="smsto" /></intent>\n        <intent><action android:name="android.intent.action.VIEW" /><data android:scheme="https" /></intent>\n    </queries>\n`;
  if (add) x = x.replace(/<\/manifest>\s*$/, add + "</manifest>\n");
  writeFileSync(file, x);
  const bad = perms.filter(p => !x.includes(`android.permission.${p}"`));
  if (bad.length) fail("permissions absentes après patch : " + bad.join(", "));
  console.log(`✔ AndroidManifest.xml : ${perms.length} permissions vérifiées`);
  process.exit(0);
}
if (platform !== "ios") fail("plateforme inconnue : " + (platform || "(aucune)") + " — utilisez « ios » ou « android »");

const file = "ios/App/App/Info.plist";
if (!existsSync(file)) fail("Info.plist introuvable : " + file);
let plist = readFileSync(file, "utf8");
if (plist.lastIndexOf("</dict>") < 0) fail("Info.plist : balise </dict> introuvable, format inattendu");

const strings = {
  NSLocationWhenInUseUsageDescription: "GPS PMR utilise votre position pour vous guider.",
  NSLocationAlwaysAndWhenInUseUsageDescription: "GPS PMR continue de vous guider, écran verrouillé.",
  NSLocationAlwaysUsageDescription: "GPS PMR continue de vous guider, écran verrouillé.",
  NSMotionUsageDescription: "GPS PMR utilise la boussole et les capteurs de mouvement (détection de sol irrégulier)."
};
let additions = "";
for (const [key, text] of Object.entries(strings)) if (!plist.includes(`<key>${key}</key>`)) additions += `\t<key>${key}</key>\n\t<string>${esc(text)}</string>\n`;
// Évite la question « chiffrement » à chaque envoi TestFlight / App Store (l'appli n'utilise que le HTTPS standard)
if (!plist.includes("<key>ITSAppUsesNonExemptEncryption</key>")) additions += "\t<key>ITSAppUsesNonExemptEncryption</key>\n\t<false/>\n";

if (plist.includes("<key>UIBackgroundModes</key>")) {
  plist = plist.replace(/(<key>UIBackgroundModes<\/key>\s*<array>)([\s\S]*?)(<\/array>)/, (m, a, body, c) => {
    let b = body;
    for (const mode of ["audio", "location"]) if (!b.includes(`<string>${mode}</string>`)) b += `\n\t\t<string>${mode}</string>`;
    return a + b + "\n\t" + c;
  });
} else additions += "\t<key>UIBackgroundModes</key>\n\t<array>\n\t\t<string>audio</string>\n\t\t<string>location</string>\n\t</array>\n";

const idx = plist.lastIndexOf("</dict>");
plist = plist.slice(0, idx) + additions + plist.slice(idx);
writeFileSync(file, plist);
const need = [...Object.keys(strings), "UIBackgroundModes"].filter(k => !plist.includes(`<key>${k}</key>`));
if (need.length || !/<string>location<\/string>/.test(plist) || !/<string>audio<\/string>/.test(plist)) fail("Info.plist incomplet après patch : " + need.join(", "));
console.log("✔ Info.plist : localisation, boussole, arrière-plan audio + location vérifiés");
