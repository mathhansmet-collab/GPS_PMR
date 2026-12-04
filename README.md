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
| `tools.js` | Outils techniques chargés à la demande : diagnostic et « Mes données » (voir, exporter, effacer). |
| `vendor/maplibre`, `vendor/three` | Bibliothèques embarquées (Three.js est chargé seulement pour l'avatar 3D). |
| `prepare-web.mjs` | Construction : `npm run build` → dossier `www/`. |

## Construire

```bash
npm install
npm run build        # www/ : modules minifiés, script principal et feuille de style externes (app.<empreinte>.js, styles.<empreinte>.css), version du cache
npm run web:fast     # même chose sans minification (débogage)
```

`www/` est ce que publie GitHub Pages (workflow `pages.yml`) et ce que Capacitor embarque. Le dépôt peut aussi être servi tel quel (sans build) : `index.html` contient alors tout le script.

## Publier

- **Site** : Settings → Pages → Source « GitHub Actions », puis Actions → *Publier le site* → Run workflow.
- **Android** : `android-release.yml` produit un AAB signé (secrets `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`).
- **Mobile en local** : `npm run android:init` / `npm run ios:init`, puis `npm run sync` après chaque changement.

## Tester

Les tests de fumée (Playwright, réseau simulé) sont dans `tests/` : `npm i -D playwright axe-core`, puis `node tests/f72.js` (chaque fichier est autonome et affiche ✅/❌). `f74.js` teste la version construite (`WWW=www node tests/f74.js` après `npm run build`) et `f75.js` vérifie que ses styles calculés sont identiques à ceux de la page source.

## Rechargement instantané

La dernière vue de la carte est mémorisée avec une petite image ; au rechargement, l'image s'affiche au premier rendu puis laisse la place à la vraie carte. Le service worker sert la page et les fichiers à empreinte depuis le cache puis les met à jour en arrière-plan (un message « Nouvelle version prête : rechargez » apparaît quand une mise à jour est disponible).

## Base de données partagée (Supabase, facultatif)

Sans Supabase, tout reste sur l'appareil. Pour partager les signalements, le suivi en direct et la synchro des favoris :

1. Créez un projet gratuit sur supabase.com.
2. **SQL Editor › New query** : collez le contenu de [`supabase/schema.sql`](supabase/schema.sql) puis **Run** (relançable sans risque).
3. Dans l'application : Réglages › Partage, collez l'URL du projet et la clé **anon** (Settings › API). Ne mettez jamais la clé `service_role`.
   Pour la fixer pour tous les utilisateurs, renseignez `DEFAULT_SUPABASE_URL` / `DEFAULT_SUPABASE_KEY` en haut du script de `index.html`.

Sécurité : RLS partout, aucun `DELETE` pour le rôle anonyme ; obstacles lisibles seulement s'ils sont non expirés (validation GPS, texte ≤ 200 car., durée ≤ 90 j) ; suivi en direct et synchro **jamais lisibles par liste**, uniquement par jeton aléatoire (24 car.), suivi expiré après 4 h. Si Supabase est absent ou hors ligne, l'application bascule en local sans message bloquant.

## Sécurité et vie privée

Une politique de sécurité (CSP) est déclarée dans `index.html` : pas de plugins, pas de `<base>` détourné, scripts limités à l'application et aux CDN de secours, connexions en HTTPS. Options › Avancé › *Mes données* liste ce qui est enregistré sur l'appareil, l'exporte (sans les clés d'accès) ou l'efface.

## Diagnostic

Réglages › Avancé › *Diagnostic technique* (ou `?diag=1` dans l'adresse) : images/s, mémoire, tâches longues, stockage, build et erreurs récentes. Tout reste local ; le bouton *Copier* sert à me transmettre un rapport.

Une liste de contrôle pour les essais réels est dans `TEST-TERRAIN.md`.

## Idées de travail restantes

- Découper encore le script principal en modules chargés à la demande (profil, multimodal, guidage 3D) : `tools.js` ouvre la voie (chargeur `PmrToolsLoader`).

## Aperçu visuel des lieux (Mapillary / Street View)
Dans la fiche d'une entrée PMR, d'un passage difficile ou d'un obstacle, l'appli affiche la photo Mapillary la plus proche (≤ 25 m).
Il faut un jeton gratuit (mapillary.com/developer) : collez-le dans ⚙️ › Partage communautaire › « Jeton Mapillary » (ou dans la constante `MAPILLARY_TOKEN` en haut du bloc « Aperçu visuel » de `index.html`).
Sans jeton ou sans photo, un bouton « Voir la rue (Google Street View) » ouvre la vue panoramique dans un nouvel onglet.
