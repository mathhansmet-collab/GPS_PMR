# GPS PMR — France

Application web progressive (PWA) de navigation piéton pour personnes à mobilité réduite : lieux accessibles (OSM, Accèslibre), itinéraires fauteuil (Valhalla), transports (Transitous/MOTIS), guidage vocal, mode nuit, hors-ligne. Enveloppée avec Capacitor pour Android/iOS.

Les données de l'utilisateur (profil, favoris, trajets) restent **sur l'appareil**.

**Application en ligne :** https://mathhansmet-collab.github.io/GPS_PMR/

## Fonctionnalités principales

- **Accueil en un geste** : choix du profil (manuel seul, manuel + accompagnateur, électrique), puis deux onglets **Naviguer** et **Mon Espace**. Les réglages experts sont repliés.
- **Profils PMR** avec préréglages modifiables par curseurs :

  | Profil | Pente max | Ressaut max | Marge de largeur |
  |---|---|---|---|
  | ♿ Manuel seul | 4 % | 2 cm | 0 cm |
  | 🤝 Manuel + accompagnateur | 7 % | 4 cm | 0 cm |
  | ⚡ Électrique | 9 % | 5 cm | 10 cm |

  Escaliers et ressauts sont strictement exclus. Une alerte signale les passages étroits et les dévers (profil électrique).
- **Risque de glissade** estimé à partir de la météo (Open-Meteo), du revêtement OSM et de la pente.
- **Bouton flottant unique** pour signaler un obstacle ou demander de l'aide, avec photo d'entrée compressée.
- Itinéraires fauteuil (Valhalla), transports en commun (Transitous/MOTIS, GTFS-RT), guidage vocal, mode nuit, hors ligne, aperçu Mapillary ou Street View.
- **Partage communautaire actif par défaut** (Supabase), avec une configuration avancée pour l'auto-hébergement.

## Sources de données et API

| Source | Usage |
|---|---|
| OpenStreetMap via Overpass | Lieux, entrées, obstacles, revêtements. Cascade de miroirs (overpass-api.de, private.coffee, dresel.systems, VK Maps) avec 2 miroirs de secours PMR |
| Accèslibre (data.gouv.fr) | Accessibilité des établissements |
| Valhalla (`valhalla1.openstreetmap.de`) | Calcul d'itinéraires fauteuil |
| Transitous / MOTIS, transport.data.gouv.fr | Transports en commun et temps réel |
| IGN Géoplateforme (`data.geopf.fr`), geo.api.gouv.fr | Géocodage, altimétrie |
| Open-Meteo | Météo (risque de glissade) |
| data.angers.fr | Données locales d'Angers |
| CARTO basemaps | Fonds de carte |
| Supabase (projet partagé avec Roule & Sors) | Signalements, suivi en direct, synchro des favoris |

Constantes en haut du script de `index.html` :

| Constante | Rôle |
|---|---|
| `APP_CONFIG` | Mentions légales affichées dans « À propos » (`PUBLISHER_NAME`, `CONTACT_EMAIL`, `HOST_NAME`) |
| `SUPABASE_URL`, `SUPABASE_ANON_KEY` | Partage communautaire (clé *publishable*, protégée par RLS) |
| `CORS_PROXY_URL` | Relais utilisé seulement **en secours** pour les flux GTFS-RT, avec limitation de débit ; vide = aucun relais |
| `MAPILLARY_TOKEN` | Jeton Mapillary facultatif |

Ces valeurs peuvent être surchargées sur un appareil dans Mon Espace › Réglages avancés › « Configuration avancée / Auto-hébergement ».

## Ouvrir GPS PMR avec une destination (lien depuis Roule & Sors)

```
https://mathhansmet-collab.github.io/GPS_PMR/?lat=…&lon=…&name=…&addr=…&profile=manual|assist|electric&parking=LAT,LON|libellé&from=gps|LAT,LON|libellé
```

- `lat`, `lon`, `name`, `addr` : destination. L'itinéraire est calculé à l'ouverture.
- `profile` : profil fauteuil appliqué (`manual`, `assist`/`electric`).
- `parking` : place PMR affichée sur la carte.
- `from` : départ, soit `gps` (position en direct, valeur par défaut), soit une adresse `lat,lon|libellé`.
- L'ancien format `dest_lat`, `dest_lon`, `dest_name`, `dest_addr` est toujours accepté.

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
| `accueil.html` | Page d'accueil autonome. |
| `v67-anti-debordement.css` | Correctifs de mise en page (débordements sur petits écrans). |
| `supabase/schema.sql` | Schéma de la base partagée. |
| `capacitor.config.json`, `patch-native.mjs` | Configuration et correctifs des projets natifs Android/iOS. |
| `.github/workflows/` | `pages.yml` (site), `android.yml`, `android-release.yml`, `ios.yml`. |
| `tests/` | Tests de fumée Playwright (≈ 120 scripts). |
| `TEST-TERRAIN.md` | Liste de contrôle pour les essais réels. |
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

## Lancer en local

Sans construction : `python3 -m http.server 8080` à la racine, puis http://localhost:8080/ (le service worker ne fonctionne pas en `file://`). Avec construction : `npm run build` puis servez le dossier `www/`.

## Changements récents

**12/12/2026 (SW v30 → v36)**
- Étape 1 (UX) : accueil en un geste (manuel / électrique / accompagnateur), bouton flottant unique Signaler/Aide, onglets Naviguer / Mon Espace, réglages experts repliés (test `f88`).
- Étape 2 : partage communautaire actif par défaut (`SUPABASE_URL` / `SUPABASE_ANON_KEY`), configuration avancée / auto-hébergement, `CORS_PROXY_URL` utilisé seulement en secours.
- Étape 3 : risque de glissade (météo + surface OSM + pente), préréglage Accompagnateur, photo d'entrée compressée.
- Étape 4 : `APP_CONFIG` centralise les mentions légales (À propos).
- Profils PMR : préréglages 4 / 7 / 9 %, curseurs, exclusion stricte des escaliers et ressauts, alerte largeur et dévers.
- Lien Roule & Sors : nouveau format `?lat&lon&name&addr&profile&parking` (ancien format `dest_*` conservé), profil fauteuil appliqué, parking PMR sur la carte, paramètre `from` pour le point de départ.

**04 → 06/12/2026 (SW v29)**
- Miroirs Overpass mis à jour (VK Maps ajouté, kumi retiré), cascade corrigée (plus de POST vers `/undefined`), 2 miroirs de secours PMR.
- Bouton Accueil déplacé sur la ligne du titre (plus de hauteur pour le tiroir mobile).
- Nouveaux tests de fumée dans `tests/` (dont `f88` à `f92`).
