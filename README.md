# GPS PMR — France

Application web progressive (PWA) de navigation piéton pour personnes à mobilité réduite : lieux accessibles (OSM, Accèslibre), itinéraires fauteuil (Valhalla), transports (Transitous/MOTIS), guidage vocal, mode nuit, hors-ligne. Enveloppée avec Capacitor pour Android/iOS.

Les données de l'utilisateur (profil, favoris, trajets) restent **sur l'appareil**.

## Organisation

| Fichier | Rôle |
|---|---|
| `index.html` | L'application (HTML + CSS + script principal). Source unique. |
| `sw.js` | Service worker : cache hors-ligne, tuiles, données. |
| `manifest.json`, `icons/` | Installation PWA. |
| `map-engine.js` | Icônes de POI, anneaux de statut, contraste de carte. |
| `transit-engine.js`, `multimodal-router.js` | Transports et itinéraires multimodaux. |
| `street-voice.js`, `nav-plus.js`, `habit-engine.js`, `route-clean.js` | Voix de rue, aides au guidage, habitudes, nettoyage de tracé. |
| `data-worker.js` | Traitement des données en arrière-plan. |
| `vendor/maplibre`, `vendor/three` | Bibliothèques embarquées (Three.js est chargé seulement pour l'avatar 3D). |
| `scripts/prepare-web.mjs` | Construction : `npm run build` → dossier `www/`. |

## Construire

```bash
npm install
npm run build        # www/ : modules minifiés, script principal externe (app.<empreinte>.js), version du cache
npm run web:fast     # même chose sans minification (débogage)
```

`www/` est ce que publie GitHub Pages (workflow `pages.yml`) et ce que Capacitor embarque. Le dépôt peut aussi être servi tel quel (sans build) : `index.html` contient alors tout le script.

## Publier

- **Site** : Settings → Pages → Source « GitHub Actions », puis Actions → *Publier le site* → Run workflow.
- **Android** : `android-release.yml` produit un AAB signé (secrets `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`).
- **Mobile en local** : `npm run android:init` / `npm run ios:init`, puis `npm run sync` après chaque changement.

## Tester

Les tests de fumée (Playwright, réseau simulé) sont dans `tests/` : `npm i -D playwright axe-core`, puis `node tests/f72.js` (chaque fichier est autonome et affiche ✅/❌). `f74.js` teste la version construite (`WWW=www node tests/f74.js` après `npm run build`).

## Diagnostic

Réglages › Avancé › *Diagnostic technique* (ou `?diag=1` dans l'adresse) : images/s, mémoire, tâches longues, stockage, build et erreurs récentes. Tout reste local ; le bouton *Copier* sert à me transmettre un rapport.

## Idées de travail restantes

- Découper le script principal en modules chargés à la demande (profil, multimodal, guidage 3D).
- Séparer le CSS dans un fichier à part (gain de cache seulement).
