# SOS Pharma 24 — API

API Laravel de SOS Pharma 24 : trouver une pharmacie ouverte ou de garde près de soi. C'est le seul point d'accès aux données pour l'app mobile (Expo) et le back-office (Angular). Elle se déploie sur l'hébergement mutualisé o2switch.

Le document de référence est `specs/architecture.md`, validé par le client. Ce dépôt correspond à l'**étape 1 de la feuille de route** (socle API), complétée par les **assurances multiples** et le module **Relevés** (agents terrain).

> Le socle a d'abord été écrit sans pouvoir être exécuté (Packagist inaccessible). Depuis le 23 oct. 2026, il est installé et tourne : migrations sur MySQL, suite Pest lancée (176 tests au 12 nov. 2026), API en ligne sur o2switch (`https://api.oculismanager.com/api/v1`). La section « À faire / non vérifié » liste ce qui reste à contrôler.

---

## Sommaire

1. [Prérequis](#prérequis)
2. [Installation locale](#installation-locale)
3. [Fichier `.env`](#fichier-env)
4. [Commandes utiles](#commandes-utiles)
5. [Architecture du code](#architecture-du-code)
6. [Format des réponses](#format-des-réponses)
7. [Liste des routes](#liste-des-routes)
8. [Déploiement sur o2switch](#déploiement-sur-o2switch-pas-à-pas)
9. [Décisions](#décisions)
10. [Incohérences relevées dans le document d'architecture](#incohérences-relevées-dans-le-document-darchitecture)
11. [À faire / non vérifié](#à-faire--non-vérifié)

---

## Prérequis

- **PHP 8.3 ou plus.** Laravel 13, la version stable du squelette, exige PHP 8.3. Le document disait « 8.2 ou plus » : voir les incohérences.
- Extensions PHP : `pdo_mysql`, `mbstring`, `intl`, `fileinfo`, `openssl`, `zip`, `zlib` (pour la compression des sauvegardes), et `pdo_sqlite` pour les tests.
- Composer 2.
- MySQL 8 ou MariaDB 10.6 et plus.
- `mysqldump`, pour la commande de sauvegarde.

## Installation locale

```bash
git clone <dépôt> sospharma-api && cd sospharma-api
composer install                 # installe Laravel, Sanctum, Scramble, Pest…
cp .env.example .env
php artisan key:generate
# créer la base MySQL « sospharma », puis renseigner DB_* dans .env
php artisan migrate
php artisan db:seed              # données de TEST (Abidjan, 20 pharmacies fictives, assurances, comptes)
php artisan storage:link         # photos de façade publiques (storage/app/public → public/storage)
php artisan serve                # http://localhost:8000
```

- Documentation interactive : <http://localhost:8000/docs/api> (libre en local).
- Exemple d'appel : `curl "http://localhost:8000/api/v1/pharmacies/proches?lat=5.355&lng=-3.97"`

Comptes de test créés par le seeder, tous avec le mot de passe `SEED_MOT_DE_PASSE` du `.env` :

| E-mail | Rôle |
| --- | --- |
| `SEED_ADMIN_EMAIL` (par défaut `admin@sospharma.test`) | admin |
| `editeur.abidjan@sospharma.test` | editeur_ville (Abidjan) |
| `pharmacien.test01@sospharma.test` | pharmacien, rattaché à `ph_test01` |
| `agent.abidjan@sospharma.test` | agent_terrain, rattaché à Abidjan |

Assurances de test : les régimes publics **CMU** (`as_cmu`) et **MUGEF-CI** (`as_mugefci`), puis des mutuelles et assureurs **fictifs** nommés entre crochets (`[Mutuelle fictive A]`, `[Assureur privé A]`…). Chaque pharmacie de test en accepte quelques-unes : le tirage dépend seulement des identifiants, il est donc identique à chaque seed.

## Fichier `.env`

Les variables propres au projet, en plus de celles de Laravel :

| Variable | Rôle |
| --- | --- |
| `DB_CONNECTION=mysql`, `DB_*` | Base MySQL / MariaDB |
| `APP_LOCALE=fr` | Messages (validation…) en français |
| `SOSPHARMA_ADMIN_URL` | URL du back-office : liens de réinitialisation de mot de passe |
| `CORS_ALLOWED_ORIGINS` | Origines autorisées par CORS, séparées par des virgules (le domaine `admin.`) |
| `SANCTUM_EXPIRATION` | Durée de vie des jetons, en minutes (30 jours par défaut) |
| `SANCTUM_TOKEN_PREFIX` | Préfixe des jetons (`sp_`), utile pour les détecteurs de secrets |
| `EXPO_ACCESS_TOKEN` | Facultatif : jeton Expo si la « sécurité renforcée des notifications » est activée |
| `NOTIFICATION_HEURE_SAMEDI` | Heure locale de la notification du samedi (`08:00`) |
| `MYSQLDUMP_PATH`, `SAUVEGARDE_JOURS_CONSERVES` | Sauvegarde quotidienne |
| `SEED_ADMIN_EMAIL`, `SEED_MOT_DE_PASSE` | Comptes de **test** du seeder. Jamais en production : le seeder refuse de tourner en `production` |
| `CACHE_STORE=database` | Cache : contours des communes et configuration des pays |
| `SESSION_DRIVER=file` | L'API n'a pas de session ; seule la page `/docs/api` utilise le groupe `web` |

Les secrets (clé d'application, accès MySQL, clé Expo) restent dans le `.env` du serveur, jamais dans Git.

## Commandes utiles

| Commande | Rôle |
| --- | --- |
| `php artisan migrate` | Migrations : celles de `database/migrations` plus celles de chaque module |
| `php artisan db:seed` | Données de test |
| `php artisan db:seed --class=AssurancesReferentielSeeder --force` | Régimes publics de Côte d'Ivoire (CMU, MUGEF-CI), utilisable en production |
| `php artisan storage:link` | Lien public des photos de façade validées |
| `vendor/bin/pest` (ou `php artisan test`) | Tests : unitaires, fonctionnels, architecture |
| `vendor/bin/pest --testsuite=Architecture` | Seulement les règles de dépendances entre modules |
| `vendor/bin/pint` | Mise en forme du code |
| `php artisan route:list --path=api/v1` | Liste des routes |
| `php artisan notifications:garde-samedi [--maintenant]` | Envoie les notifications « nouveau tour de garde » arrivées à échéance (`--maintenant` : sans attendre l'heure prévue) |
| `php artisan pharmacies:importer-osm [fichier] [--pays=CI] [--simulation]` | Importe les pharmacies d'OpenStreetMap comme fiches « à vérifier » (fichier Overpass `out tags center`, sinon téléchargement) ; relançable sans doublon |
| `php artisan gardes:analyser-liste fichier.txt [--json]` | Lit le texte de la liste de garde officielle (copié du PDF, par ex. après PDF24) et retrouve chaque pharmacie dans l'annuaire : trouvée, à vérifier ou inconnue. N'écrit rien |
| `php artisan gardes:importer-liste fichier.txt [--simulation] [--accepter-a-verifier]` | Importe la liste : un brouillon de tour par ville, les fiches inconnues en « Position à confirmer », les numéros et adresses manquants complétés. Les fiches « à vérifier » sont demandées une par une |
| `php artisan pharmacies:reprendre-positions-confirmees [--simulation]` | Date les positions mesurées sur place par un relevé validé à moins de 30 m de la position actuelle (décision 65). Relançable sans effet ; ne touche jamais une position déjà confirmée |
| `php artisan pharmacies:rattacher-commune-unique [--simulation]` | Range les pharmacies sans commune dans la commune de leur ville quand elle n'en a qu'une (villes de l'intérieur, décision 69). Relançable sans effet |
| `php artisan notifications:purger-activite` | Supprime les jours d'utilisation des appareils de plus de 400 jours (planifiée chaque jour à 03:15) |
| `php artisan releves:effacer-donnees-usagers [--simulation]` | Efface la photo d'origine et la position des envois d'usagers traités il y a plus de 12 mois (planifiée chaque jour à 03:45, décision 78) |
| `php artisan photos:reduire [--simulation]` | Réduit les photos de façade déjà en ligne et crée leur vignette (décision 76) |
| `php artisan donnees:retirer-test --simulation` | Montre les données des seeders de test présentes dans la base (pharmacies `ph_test…`, assurances fictives, comptes de test, tour `tg_test_semaine`) ; sans `--simulation`, les retire après confirmation (décision 67) |
| `php artisan sauvegarde:base` | Exporte la base, compressée, dans `storage/app/private/sauvegardes` |
| `php artisan scramble:export` | Exporte le contrat OpenAPI dans `api.json` (voir `openapi-notes.md`) |
| `php artisan schedule:list` | Tâches planifiées |

## Architecture du code

C'est un monolithe modulaire, comme le prévoit le document : un module par domaine métier, et un dossier `Commun` partagé.

```
app/
├── Commun/                      # utilisé par tous, n'importe aucun module
│   ├── Contrats/                # AnnuaireTerritoire, RattachementsCompte (inversion de dépendances)
│   ├── Documentation/           # extension Scramble : enveloppe + codes d'erreur
│   ├── Erreurs/                 # CodeErreur (liste fermée), ExceptionMetier, RenduErreursApi (filet global)
│   ├── Fichiers/                # ImageSansMetadonnees : retire l'EXIF (position GPS comprise) par réencodage GD/Imagick
│   ├── Geo/                     # Distance (haversine, rectangle), Geometrie (point-dans-polygone), Rectangle
│   ├── Http/                    # ApiResponse, middleware RequestId et VerifierRole, ParametresListe, AppareilCourant
│   ├── Modeles/                 # AIdentifiantPublic (ph_…, tg_…)
│   ├── Securite/                # Role (dont agent_terrain), CompteAvecRole (villesAutorisees)
│   ├── Support/                 # Dates (ISO UTC « Z »), LecteurCsv
│   ├── Validation/              # GeoJsonValide
│   └── FournisseurModule.php    # base des ServiceProviders : charge routes.php et database/migrations
└── Modules/
    ├── Territoire/              # pays, villes, zones (communes), secteurs, détection de zone
    ├── Comptes/                 # connexion Sanctum, rôles, comptes
    ├── Pharmacies/              # fiches, horaires, assurances, règle de statut, recherche, espace pharmacien
    ├── Gardes/                  # tours, import CSV, contrôle, publication → TourGardePublie
    ├── Signalements/            # réception limitée, file de traitement
    ├── Support/                 # « Nous contacter », captures
    ├── Notifications/           # appareils, favoris, Expo Push, écoute de TourGardePublie
    └── Releves/                 # agents terrain : relevés, photos, doublons, validation
```

Chaque module contient `Http/{Controllers,Requests,Resources}`, `Models`, `Services`, `Policies`, `Exceptions`, `database/migrations`, `routes.php` et son `XxxServiceProvider.php`, déclaré dans `bootstrap/providers.php`.

**Sens des dépendances.** Il est vérifié par `tests/Architecture/ModulesTest.php` :

```
Territoire  ←  Pharmacies  ←  Gardes
     ↑              ↑   ↖
     └──────────────┴── Signalements, Notifications (Notifications ne voit que Gardes\Events)
     ↑              ↑
     └──────────────┴── Relevés (de Pharmacies, seulement Pharmacies\Contrats)
Comptes et Support : aucune dépendance. Commun : aucune dépendance vers les modules.
Aucun module ne dépend de Relevés.
```

Quand un module « en dessous » a besoin d'une donnée d'un module « au-dessus », il déclare une interface et c'est le module du dessus qui la fournit :

- `Pharmacies\Contrats\SourcePeriodesGarde` est implémentée par Gardes (`SourceGardesPubliees`). La règle de statut, qui vit dans Pharmacies, connaît ainsi les gardes publiées sans dépendre de Gardes.
- `Territoire\Contrats\CompteurZones` est implémentée par Pharmacies : ce sont les compteurs par commune.
- `Commun\Contrats\AnnuaireTerritoire` est implémentée par Territoire, et `Commun\Contrats\RattachementsCompte` par Pharmacies. Elles servent à Comptes, qui ne dépend d'aucun module.
- L'événement `Gardes\Events\TourGardePublie` est écouté par `Notifications\Listeners\ProgrammerNotificationGarde`.
- `Pharmacies\Contrats\EditionFichesPharmacies` (implémenté par `EditionFichesEloquent`) est la **seule** porte d'entrée de Relevés vers Pharmacies : lire des fiches (`FichePharmacie`, objet immuable), créer ou mettre à jour une fiche, publier la photo de façade, vérifier et proposer des assurances. Le test d'architecture interdit à Relevés les modèles, services, contrôleurs, enums et exceptions de Pharmacies.

**Règle de statut.** Elle est dans `Pharmacies\Services\StatutPharmacie` : fonction pure, priorité garde > ouverte > fermée, fuseau du pays, plages qui passent minuit, prochaine ouverture. Elle est testée sur `tests/Fixtures/cas-statut.json`, copie exacte de `specs/cas-statut.json` partagée avec l'app. Les 9 cas ont été vérifiés avec la vraie bibliothèque Carbon pendant le développement.

## Format des réponses

Toutes les réponses des routes `api/*` suivent la même enveloppe :

```json
{ "success": true,  "data": { … }, "meta": { "request_id": "req_8f3a2c1b9d0e", "generated_at": "2026-10-20T23:40:12Z" } }
{ "success": false, "error": { "code": "VALIDATION_FAILED", "message": "Certaines informations sont invalides.", "details": { "motif": ["Choisissez un motif de signalement."] } }, "meta": { … } }
```

- Le `request_id` figure aussi dans l'en-tête `X-Request-Id` et dans chaque ligne de journal (via `Context`). Si le client envoie un `X-Request-Id` valide, l'API le reprend.
- `meta` selon la pagination :

| Pagination | `meta` |
| --- | --- |
| par page | `pagination: {page, per_page, total, last_page}` |
| rayon et limite | `rayon`, `limite`, `nombre` |
| carte | `nombre`, `tronque` |
| curseur | `per_page`, `next_cursor`, `prev_cursor` |

- Codes d'erreur : enum `App\Commun\Erreurs\CodeErreur`, qui reprend la liste fermée du document. Les assurances et les relevés n'en ajoutent aucun (incohérence 18).
- Listes : filtres `filter[nom]=valeur`, tri `sort=-cree_le`, recherche `q`. Chaque route a sa liste blanche, et tout autre paramètre est refusé en `BAD_REQUEST` (400).

## Liste des routes

Toutes les routes sont préfixées par `/api/v1`. Légende des colonnes « Qui » : 🌐 public, 📱 appareil (`X-Device-Token`), 👥 équipe (admin + éditeur de ville, jeton Sanctum), 🔑 admin seulement, 💊 pharmacien, 🧭 agent terrain.

| Méthode | Route | Qui | Pagination |
| --- | --- | --- | --- |
| **Territoire** | | | |
| GET | `/pays` | 🌐 | aucune |
| GET | `/pays/{code}/villes` | 🌐 | aucune |
| GET | `/villes/{id}/zones` (`?q=`) | 🌐 | aucune (avec compteurs) |
| GET | `/zones/depuis-position?lat=&lng=` | 🌐 | — |
| GET | `/villes/{id}/compteurs` | 🌐 | aucune |
| GET / POST | `/admin/pays` | 🔑 | aucune |
| PATCH / DELETE | `/admin/pays/{code}` | 🔑 | — |
| GET / POST | `/admin/villes` (`filter[pays]`, `filter[statut]`, `filter[actif]`), avec `indicateurs` (décision 70) | 🔑 | par page |
| PATCH / DELETE | `/admin/villes/{id}` | 🔑 | — |
| GET / POST | `/admin/zones` (`filter[ville]`, `filter[type]`, `q`) | 👥 | par page |
| PATCH / DELETE | `/admin/zones/{id}` | 👥 | — |
| POST | `/admin/zones/import` (GeoJSON) | 🔑 | — |
| **Pharmacies** | | | |
| GET | `/pharmacies/proches?lat=&lng=&rayon=&limite=` (`filter[statut\|h24\|assurances]`) | 🌐 (📱 facultatif) | rayon et limite |
| GET | `/pharmacies/cadre?bbox=minLng,minLat,maxLng,maxLat` (mêmes filtres ; `lat`, `lng` facultatifs pour `distance_m`) | 🌐 (📱 facultatif) | carte (300 au plus) |
| GET | `/pharmacies/recherche?q=&ville=[&lat&lng&limite]` | 🌐 (📱 facultatif) | limite |
| GET | `/pharmacies/{id}` (`lat`, `lng` facultatifs pour `distance_m`) | 🌐 (📱 facultatif) | — |
| GET | `/pharmacies/{id}/trajet?lat=&lng=` (30/heure/appareil) | 🌐 | — |
| GET / POST | `/admin/pharmacies` (`filter[ville\|zone\|actif\|h24\|assurances\|position_confirmee]`, `q`, `sort=nom\|cree_le\|verifiee_le\|position_confirmee_le`) | 👥 (création 🔑) | par page |
| GET | `/admin/pharmacies/export` (mêmes filtres, `q` et `sort` ; CSV à réimporter) | 👥 | aucune (flux) |
| GET / PATCH / DELETE | `/admin/pharmacies/{id}` | 👥 (suppression 🔑) | — |
| PUT | `/admin/pharmacies/{id}/horaires` | 👥 | — |
| GET / POST | `/admin/pharmacies/{id}/telephones` (POST : `numero`, `whatsapp`?, `principal`?) | 👥 | aucune |
| PATCH / DELETE | `/admin/pharmacies/{id}/telephones/{tl}` (PATCH : `whatsapp` et / ou `principal: true`) | 👥 | — |
| POST | `/admin/pharmacies/import` (CSV) | 🔑 | — |
| POST / DELETE | `/admin/comptes/{id}/pharmacies` | 🔑 | — |
| GET / PATCH | `/pharmacien/pharmacie` (`?pharmacie=` s'il en gère plusieurs) | 💊 | — |
| PUT | `/pharmacien/pharmacie/horaires` | 💊 | — |
| **Assurances** (module Pharmacies) | | | |
| GET | `/pays/{code}/assurances` | 🌐 | aucune |
| GET / POST | `/admin/assurances` (`filter[pays\|type\|actif]`, `q`, `sort=nom\|cree_le`) | 🔑 | par page |
| PATCH / DELETE | `/admin/assurances/{id}` | 🔑 | — |
| PUT | `/admin/pharmacies/{id}/assurances` | 👥 | — |
| POST / DELETE | `/admin/pharmacies/{id}/photo` (POST multipart : `photo`, 5 Mo ; 500/jour/compte) | 👥 | — |
| PUT | `/pharmacien/pharmacie/assurances` (avec `propositions` facultatives) | 💊 | — |
| GET / PUT | `/appareils/moi/assurances` | 📱 | aucune |
| GET | `/admin/assurances/propositions` (`filter[statut\|pays\|source]`) | 🔑 | par page |
| POST | `/admin/assurances/propositions/{id}/accepter` · `/rejeter` | 🔑 | — |
| **Gardes** | | | |
| GET | `/gardes/en-cours?ville=[&lat&lng]` | 🌐 (📱 facultatif) | aucune |
| GET / POST | `/admin/tours-garde` (`filter[ville\|statut]`, `sort=-debut`) | 👥 | par page |
| GET / PATCH / DELETE | `/admin/tours-garde/{id}` | 👥 | — |
| POST | `/admin/tours-garde/import` (CSV) | 👥 | — |
| POST | `/admin/tours-garde/{id}/controler` | 👥 | — |
| POST | `/admin/tours-garde/{id}/publier` | 👥 | — |
| POST / DELETE | `/admin/tours-garde/{id}/gardes` | 👥 | — |
| POST | `/admin/listes-garde/analyse` (`texte`) : liste officielle lue et rapprochée de l'annuaire, pour la relecture | 🔑 | — |
| POST | `/admin/listes-garde/import` (`texte`, `decisions[]` `{rang, action, pharmacie?}`, `premier_jour`/`dernier_jour` facultatifs, `simulation`) | 🔑 | — |
| POST | `/admin/listes-garde/import` en multipart (`fichier` CSV au format de l'import des pharmacies, `ville`, `premier_jour`, `dernier_jour`, `simulation`, `exclure[]`) : décision 61 | 🔑 | — |
| GET | `/pharmacien/gardes` (`filter[periode]=a_venir\|passees`) | 💊 | par page |
| POST | `/pharmacien/gardes/{id}/confirmer` | 💊 | — |
| **Signalements** | | | |
| POST | `/pharmacies/{id}/signalements` (5/jour/appareil) | 🌐 📱 | — |
| GET | `/admin/signalements` (`filter[statut\|ville\|motif]`, `sort=-cree_le`) | 👥 | par page |
| GET | `/admin/signalements/historique` | 👥 | curseur |
| GET | `/admin/signalements/{id}` | 👥 | — |
| POST | `/admin/signalements/{id}/traiter` · `/rejeter` | 👥 | — |
| **Support** | | | |
| POST | `/support/messages` | 🌐 📱 | — |
| POST | `/support/messages/{id}/capture` (image ≤ 5 Mo) | 📱 même appareil | — |
| GET | `/admin/support/messages` (`filter[statut\|sujet]`) | 👥 | par page |
| GET | `/admin/support/messages/{id}` | 👥 | — |
| GET | `/admin/support/messages/{id}/capture` (fichier) | 👥 | — |
| POST | `/admin/support/messages/{id}/traiter` | 👥 | — |
| **Notifications et profil** | | | |
| POST | `/appareils` (renvoie le jeton d'appareil) | 🌐 | — |
| PATCH / DELETE | `/appareils/moi` | 📱 | — |
| GET / POST | `/appareils/moi/favoris` | 📱 | aucune |
| DELETE | `/appareils/moi/favoris/{pharmacie}` | 📱 | — |
| GET | `/admin/notifications/envois` | 👥 | curseur |
| POST | `/admin/notifications/test` | 🔑 | — |
| GET | `/admin/statistiques/utilisateurs` (`du`, `au` en `AAAA-MM-JJ`, `ville`, `regroupement=jour\|semaine\|mois`) : installations et téléphones actifs, décision 66 | 🔑 | — |
| **Comptes** | | | |
| POST | `/auth/connexion` (5 essais/min) | 🌐 | — |
| POST | `/auth/deconnexion` · GET `/auth/moi` | connecté | — |
| POST | `/auth/mot-de-passe/oubli` · `/auth/mot-de-passe/reinitialiser` | 🌐 | — |
| GET / POST | `/admin/comptes` (`filter[role\|ville\|actif]`, `q` ; `villes` pour un agent terrain) | 🔑 | par page |
| PATCH / DELETE | `/admin/comptes/{id}` | 🔑 | — |
| **Relevés** (agents terrain) — 🧭 agent terrain, dans ses villes | | | |
| GET | `/agent/pharmacies/proches?lat=&lng=[&rayon≤100&limite]` | 🧭 | rayon (100 m) et limite |
| POST | `/agent/releves` (200 par jour et par agent) | 🧭 | — |
| GET | `/agent/releves` (`filter[statut]`) | 🧭 | curseur |
| PATCH | `/agent/releves/{id}` (relevé « à corriger » seulement) | 🧭 | — |
| POST | `/agent/releves/{id}/photos` (`type`, `photo` image ≤ 5 Mo) | 🧭 | — |
| GET / POST | `/agent/pharmacies/{id}/telephones` (module Pharmacies ; POST : `numero`, `whatsapp`?, `principal`?) | 🧭 | aucune |
| PATCH / DELETE | `/agent/pharmacies/{id}/telephones/{tl}` (PATCH : `whatsapp` et / ou `principal: true`) | 🧭 | — |
| **Propositions des usagers** (sans compte) | | | |
| POST | `/propositions` (3 par jour et par appareil, 30 par IP ; `doublons_ecartes` facultatif ; avec `pharmacie` : mise à jour d'une fiche, `adresse` et `horaires` facultatifs, décision 77) | 📱 | — |
| POST | `/propositions/{id}/photo` (façade, image ≤ 5 Mo ; déjà reçue : 409) | 📱 (auteur) | — |
| GET | `/propositions` (« Mes propositions ») | 📱 | curseur |
| GET | `/admin/releves` (`filter[ville\|statut\|agent\|type\|origine]`, `sort=recu_le\|releve_le` ; par défaut agents d'abord, puis appareils les plus fiables) | 👥 | par page |
| GET | `/admin/releves/{id}` (photos, comparaison avant/après, doublons, `alertes`, `autres_en_attente`) | 👥 | — |
| GET | `/admin/releves/{id}/photos/{photo}` (fichier privé) | 👥 | — |
| POST | `/admin/releves/{id}/valider` (`corrections`, `fusionner_avec` et `ecarter` facultatifs) | 👥 | — |
| POST | `/admin/releves/{id}/a-corriger` · `/rejeter` | 👥 | — |

Toutes les routes de la section « Routes et CRUD » du document sont présentes, ainsi que celles des sections « Assurances » et « Agents terrain et relevés ». Routes en plus du document :

- `GET /admin/support/messages/{id}/capture` et `GET /admin/releves/{id}/photos/{photo}` : fichiers privés servis aux seuls comptes de l'équipe ;
- `GET /admin/assurances/propositions`, `POST …/{id}/accepter` et `…/{id}/rejeter` : traitement des assurances absentes proposées en nom libre (« l'équipe le valide avant de l'ajouter au référentiel »).

### Assurances : formats

- **Filtre** `filter[assurances]=cmu,mugef-ci` (slugs, 10 au plus) : pharmacies qui acceptent **au moins une** assurance active de la liste. L'ancien `filter[assurance]` (singulier, texte libre) est refusé en `BAD_REQUEST`.
- **Listes et fiche** : `assurances` = `[{id, nom, type, tiers_payant}]` (régimes publics d'abord, puis par nom) et `accepte_mes_assurances` = `true`/`false` si l'appareil (`X-Device-Token`) a enregistré ses assurances, sinon `null`. Même chose dans `/gardes/en-cours` et `/appareils/moi/favoris`.
- **PUT `…/assurances`** (admin, pharmacien) : `{"assurances": [{"id": "as_cmu", "tiers_payant": true, "remarque": "…"}]}` remplace toute la liste. Le pharmacien peut ajouter `"propositions": ["Nom libre"]`.
- **PUT `/appareils/moi/assurances`** : `{"assurances": ["as_cmu", "as_mugefci"]}` (20 au plus, liste vide pour tout retirer).
- Le champ `assurances` n'est plus accepté par `POST/PATCH /admin/pharmacies` ni `PATCH /pharmacien/pharmacie` (422 avec un message qui renvoie vers la route dédiée).

### Relevés : formats

`POST /agent/releves` :

```json
{
  "identifiant": "6f1c2d3e-…",            // UUID du téléphone : un renvoi rend le même relevé (200, meta.deja_recu)
  "pharmacie": "ph_…",                     // facultatif : mise à jour ; absent : nouvelle pharmacie
  "ville": "vi_abj",                       // seulement si la position n'est dans aucune commune connue
  "latitude": 5.36, "longitude": -3.96,
  "precision_m": 8,                         // 30 au plus, sinon 422
  "ajustement_m": 3,                        // écart du repère ajusté à la main
  "releve_le": "2026-10-20T09:55:00Z",
  "champs": {
    "nom": "…", "adresse": "Face au marché", "quartier": "…", "telephone": "+225…", "whatsapp": "+225…",
    "h24": false, "services": ["…"],
    "horaires": [{"jour": 2, "ouverture": "08:00", "fermeture": "20:00"}],
    "assurances": [{"id": "as_cmu", "tiers_payant": true}],
    "assurances_proposees": ["Nom libre"]
  }
}
```

`nom` et `adresse` sont obligatoires pour une nouvelle pharmacie. Photos : `POST /agent/releves/{id}/photos` en multipart (`type` = `facade|enseigne|horaires`, `photo`), une par type ; un nouvel envoi du même type remplace l'ancien. La façade est obligatoire pour valider.

### Formats d'import

**Tour de garde** (`POST /admin/tours-garde/import`, multipart) :

- champs : `ville`, `debut`, `fin` (ISO 8601, UTC par défaut), `secteur` (facultatif) et `fichier` ;
- CSV, séparateur `;` ou `,`, en-tête obligatoire ;
- dates des lignes en **heure locale de la ville** ; une case vide reprend la période du tour.

```
pharmacie;debut;fin
ph_test01;;
ph_test04;2026-10-24 20:00;2026-10-25 02:00
```

**Pharmacies** (`POST /admin/pharmacies/import`, champs `ville`, `fichier`, `simulation` facultatif) : **mise à jour si la pharmacie existe, sinon création**.

- la ville se choisit à l'envoi (champ `ville`), une ville par fichier ; seule la colonne `nom` est obligatoire ; facultatives : `id;pharmacien;adresse;quartier;commune;telephone;whatsapp;latitude;longitude;h24;services;assurances` ;
- `services` et `assurances` (slugs) séparés par `|` ; téléphones `+225…` ou à 10 chiffres (l'indicatif du pays est ajouté) ; `h24` : `oui`/`1` ;
- fiche existante cherchée dans la ville, dans cet ordre : colonne `id`, même téléphone ou WhatsApp (s'il n'est qu'à une fiche), même nom départagé par la commune ou une position à moins de 300 m. Plusieurs fiches possibles : ligne `ambigue`, non appliquée ;
- mise à jour : seules les cellules remplies et différentes sont écrites, une cellule vide n'efface rien ; un nom qui ne diffère que par « Pharmacie », les accents ou la ponctuation est gardé ; les assurances s'ajoutent ;
- création sans adresse : « Adresse à vérifier » ; sans position : « Position à confirmer » ;
- **ce n'est pas tout ou rien** : une ligne en erreur est écartée, les autres sont appliquées dans une transaction. `simulation=1` renvoie le même bilan sans rien écrire ;
- réponse : `creees`, `mises_a_jour`, `inchangees`, `ambigues`, `erreurs` et `lignes[]` `{ligne, nom, action, pharmacie, methode, changements, messages}`.

**Liste de garde en tableur** (`POST /admin/listes-garde/import`, multipart, décision 61) : le même fichier que l'import des pharmacies, qui devient le brouillon de la ville pour la semaine.

- champs : `fichier`, `ville` (`vi_…`), `premier_jour` et `dernier_jour` (`AAAA-MM-JJ`, le tour va du premier jour 08:00 au lendemain du dernier jour 08:00, heure locale), `simulation` (aperçu, rien n'est écrit), `exclure[]` (numéros de ligne retirés dans l'aperçu) ; `texte`, `decisions` et `annuaire_seulement` sont refusés avec un fichier ;
- lignes reconnues comme dans l'import des pharmacies (mêmes états et mêmes messages), mais une fiche reconnue n'est que **complétée** : numéros ajoutés (origine `liste_garde`, principal inchangé, WhatsApp seulement depuis la colonne `whatsapp`), pharmacien, adresse, quartier, commune et position seulement s'ils manquent ; colonne `h24` ignorée ;
- de garde : les lignes `creer`, `mettre_a_jour` et `inchangee` ; jamais `ambigue`, `erreur` ni `retiree` ;
- réponse (`200` en simulation, `201` sinon) : le bilan de l'import des pharmacies, plus `premier_jour`, `dernier_jour` et `tour` `{ville, tour, etat, gardes, debut, fin}` (`etat` : `cree`, `remplace` ou `deja_publie` ; `tour` vaut `null` en simulation s'il est à créer) ;
- back-office : le tableau d'aperçu de l'import des pharmacies tel quel (une ligne par `lignes[]`, case pour retirer → `exclure[]`), et au-dessus une phrase sur le tour : « Brouillon Abidjan du 31/10 08:00 au 07/11 08:00 : 117 pharmacies de garde » (`cree`), « … remplace le brouillon actuel » (`remplace`), ou, en ocre, « Le tour de cette semaine est déjà publié : il ne sera pas modifié » (`deja_publie`). Après l'import, un lien vers le brouillon (`tour.tour`) pour le contrôler puis le publier.

**Export de l'annuaire** (`GET /admin/pharmacies/export`, décision 60) : le fichier que l'import relit sans retouche, toutes les lignes « inchangées ».

- réponse `200`, `text/csv; charset=UTF-8`, `Content-Disposition: attachment; filename="pharmacies-abidjan-2026-11-14.csv"` (`toutes` sans ville ; l'éditeur reçoit toujours sa ville) ; filtres invalides : `400 BAD_REQUEST`, comme la liste ;
- UTF-8 avec BOM, séparateur `;`, guillemets doublés, colonnes dans cet ordre :

```
id;nom;pharmacien;adresse;quartier;commune;telephone;whatsapp;latitude;longitude;h24;services;assurances
ph_k3x9q2;Pharmacie de l'Étoile;"Face au marché; près du ""grand carrefour""";Riviera 2;Cocody;27 22 49 61 36 / 07 07 00 00 02;07 07 00 00 02;5.355000;-3.970000;oui;Parapharmacie | Orthopédie;cmu | mugef-ci
```

- `commune` : le nom, ou `zo_…` si un quartier de la ville porte le même nom ; `telephone` : tous les numéros, principal en premier, séparés par ` / ` ; `whatsapp` : les numéros marqués WhatsApp ; `h24` : `oui` / `non` ; position vide si elle est à confirmer ; `assurances` : slugs actifs seulement ;
- une cellule de texte qui commence par `=`, `+`, `-` ou `@` reçoit une apostrophe devant (`'=…`), que l'import retire ; un retour à la ligne devient une espace ;
- pour réimporter : une ville par fichier (l'import est par ville), enregistrer dans Excel en « CSV UTF-8 ».

**Zones** (`POST /admin/zones/import`) : une `FeatureCollection` GeoJSON. Chaque Feature porte `properties.nom` et `properties.type` (`commune` par défaut) et une géométrie Polygon ou MultiPolygon.

Pour les imports de tours et de zones, c'est **tout ou rien** : la moindre erreur annule l'import et renvoie un 422 dont `error.details` liste les erreurs ligne par ligne (`ligne_3`) ou Feature par Feature (`features.2`).

## Déploiement sur o2switch (pas à pas)

1. **Sous-domaine.** Dans cPanel › Domaines, créez `api.votre-domaine` et pointez sa racine sur le dossier `public/` du projet, par exemple `/home/<compte>/sospharma-api/public`. Activez le certificat SSL (AutoSSL / Let's Encrypt) et forcez le HTTPS.
2. **Version de PHP.** Dans cPanel › Sélecteur de version PHP, choisissez **PHP 8.3 ou plus** pour ce domaine et cochez `pdo_mysql`, `mbstring`, `intl`, `fileinfo`, `zip`. Vérifiez en SSH que `php -v` donne bien la même version : sinon, appelez le binaire complet, par exemple `/usr/local/bin/php83` ou `ea-php83`, selon ce qu'indique o2switch.
3. **Base MySQL.** Dans cPanel › Bases de données MySQL, créez une base et un utilisateur par environnement (test, production) et donnez tous les droits à l'utilisateur sur sa base.
4. **Code.** En SSH :
   ```bash
   cd ~ && git clone <dépôt> sospharma-api && cd sospharma-api
   composer install --no-dev --optimize-autoloader
   cp .env.example .env && nano .env      # APP_ENV=production, APP_DEBUG=false, APP_URL=https://api…, DB_*, SOSPHARMA_ADMIN_URL, CORS_ALLOWED_ORIGINS, MAIL_*
   php artisan key:generate
   php artisan migrate --force
   php artisan config:cache && php artisan route:cache && php artisan event:cache
   ```
   Ne lancez **pas** `db:seed` en production : il refuse de toute façon. Créez le premier compte admin avec `php artisan tinker`, puis invitez les autres comptes depuis le back-office.
5. **Droits.** `storage/` et `bootstrap/cache/` doivent être accessibles en écriture par PHP (`chmod -R 775 storage bootstrap/cache`).
6. **Tâche cron** (cPanel › Tâches cron), toutes les minutes :
   ```
   * * * * * cd /home/<compte>/sospharma-api && php artisan schedule:run >> /dev/null 2>&1
   ```
   Remplacez `php` par le binaire 8.3 si besoin. Le planificateur décide ensuite quoi lancer : notification du samedi, sauvegarde à 02:30, purge des jetons expirés, purge de l'activité des appareils à 03:15.
7. **Sauvegardes hors serveur.** `sauvegarde:base` écrit dans `storage/app/private/sauvegardes`, avec 14 jours de rétention. Copiez régulièrement ce dossier ailleurs : cPanel › Sauvegarde (JetBackup), `rsync` depuis une autre machine, ou stockage externe.
8. **Mises à jour.**
   ```bash
   php artisan down
   git pull
   composer install --no-dev --optimize-autoloader
   php artisan migrate --force
   php artisan optimize:clear && php artisan config:cache && php artisan route:cache && php artisan event:cache
   php artisan up
   ```
   Pendant `down`, l'API répond `503 MAINTENANCE` dans l'enveloppe standard. Une modification de `config/` (par exemple `config/cors.php`) ne compte qu'après `php artisan optimize` ou `config:cache` : sans cela, le serveur garde l'ancienne configuration en cache.
9. **Retirer des données de test chargées par erreur** (décision 67), après une sauvegarde :
   ```bash
   php artisan sauvegarde:base
   php artisan donnees:retirer-test --simulation   # lire les deux tableaux : ce qui part, et les liens retirés sur des données réelles
   php artisan donnees:retirer-test                # demande confirmation ; tout ou rien
   php artisan donnees:retirer-test --simulation   # doit répondre « Aucune donnée de test dans la base. »
   ```
   La commande ne touche ni CMU ni MUGEF-CI, ni les appareils, ni une pharmacie ou une assurance sans marque de test. Elle ne charge jamais de données : `migrate:fresh --seed` reste interdit sur le serveur.
10. **Contrôle.** `https://api…/up` doit répondre 200, et `https://api…/api/v1/pays` doit renvoyer l'enveloppe. `https://api…/docs/api` demande l'e-mail et le mot de passe d'un compte admin.

## Décisions

Les choix faits sans pouvoir demander, à valider :

1. **Laravel 13 / PHP 8.3**, d'après le squelette officiel (`laravel/laravel`, branche par défaut). Sanctum `^4.3`, Scramble `^0.13.49`, Pest `^4.7` avec `pest-plugin-laravel ^4.1`. Pest 5 exige PHP 8.4, d'où Pest 4.
2. **Identifiants publics** aléatoires et non devinables : préfixe et 10 caractères (`ph_k3x9m2q7ab`), plutôt qu'un numéro séquentiel comme `ph_0142`. Préfixes : `vi` ville, `zo` zone, `sg` secteur, `ph` pharmacie, `tg` tour, `ga` garde, `si` signalement, `ms` message, `ap` appareil, `en` envoi, `co` compte. Les pays sont identifiés par leur code ISO (`CI`). Les données de test ont des identifiants lisibles (`vi_abj`, `ph_test01`, `tg_test_semaine`).
3. **Table `users`** enrichie (`id_public`, `nom`, `role`, `ville_id`, `actif`, `derniere_connexion_le`), qui tient le rôle de la table `comptes`. Le modèle `User` est dans le module Comptes.
4. **Pas de clé étrangère entre modules indépendants** : `users.ville_id`, `signalements.appareil_id`, `messages_support.appareil_id` et `traite_par` sont de simples colonnes indexées. Les autres liens ont leur clé étrangère.
5. **`pharmacies.ville_id` dénormalisé** (déductible de la zone), pour filtrer vite par ville. Si aucune zone n'est donnée, elle est détectée depuis la position ; à défaut, la ville est obligatoire et la pharmacie n'a pas de zone.
6. **Contours.** On stocke une géométrie GeoJSON (Polygon/MultiPolygon, `[lng, lat]`), le rectangle englobant (4 colonnes indexées) et le centre, recalculés à chaque enregistrement. Le cache Laravel garde un contour par zone ; il est vidé quand la zone change, comme la configuration des pays.
7. **Téléphones au format E.164** (`+2250102030405`), pour les liens `tel:` et `wa.me` côté app.
8. **Statut et gardes.** Une garde couvre `[debut, fin[`. Seuls les tours `publie` et `actif` comptent. La prochaine ouverture est cherchée sur 8 jours.
9. **`/gardes/en-cours`** renvoie les pharmacies de garde d'abord, puis par distance (si `lat`/`lng`) et par nom. Il renvoie aussi la date de la dernière confirmation, et 404 `NOT_FOUND` s'il n'y a aucun tour en cours.
10. **Contrôle d'un tour.** Problèmes bloquants pour la publication : chevauchement (→ 409 `CONFLICT`), pharmacie désactivée ou d'une autre ville, garde hors période, tour vide (→ 422). Simple avertissement : nuit sans garde, testée à 02:00 heure locale. Un tour sans secteur chevauche tous les secteurs de la ville.
11. **Publication** : transaction avec verrou, puis `TourGardePublie` émis après validation de la transaction. Le listener est synchrone : pas de worker de file d'attente sur un mutualisé.
12. **Notification du samedi.** Le listener crée un `envoi_notification` programmé au samedi suivant à 08:00, heure locale de la ville. Si la publication a lieu un samedi après 08:00, l'envoi part tout de suite. La commande passe toutes les 15 minutes le samedi entre 05:00 et 13:00 UTC, ce qui couvre les fuseaux et les nouveaux essais. Une panne d'Expo est journalisée et l'envoi est reporté de 15 minutes, au plus 5 fois. La position atteinte (`curseur_appareil_id`) est gardée pour ne pas renvoyer deux fois le même message. Les jetons `DeviceNotRegistered` passent à `null`. Le texte est « 6 pharmacies de garde près de Cocody cette semaine », avec repli sur la ville.
13. **Appareils.** `POST /appareils` (avec `identifiant_anonyme`, un UUID de l'app) renvoie un jeton `dev_…` montré une seule fois, stocké haché en SHA-256 et envoyé ensuite dans `X-Device-Token`. Un réenregistrement avec le même identifiant remet un nouveau jeton. Un jeton absent ou inconnu sur une route d'appareil donne 401 `UNAUTHENTICATED` : l'app doit alors réenregistrer l'appareil. `DELETE /appareils/moi` coupe les notifications mais garde les favoris.
14. **Favoris** dans le module Notifications, propriétaire de la table `appareils`. Le document parle d'un « module Profil » sans module API correspondant.
15. **Rôles.** L'éditeur de ville lit et corrige les fiches de sa ville (le document dit « L'éditeur corrige la fiche ») ; la création, la désactivation et l'import des pharmacies restent réservés à l'admin. Les zones : l'admin partout, l'éditeur dans sa ville ; l'import GeoJSON est réservé à l'admin. Le support est visible par toute l'équipe.
16. **`verifiee_le`** : mise à jour quand le pharmacien modifie sa fiche ou ses horaires, et quand l'équipe envoie `verifiee: true` ou remplace les horaires.
17. **Limiteurs de débit.**
    - API générale : 120 par minute (par compte ou par IP).
    - Connexion et mot de passe : 5 par minute (e-mail + IP).
    - Signalements : 5 par jour et par appareil (ou par IP sans appareil), plus 20 par jour par IP.
    - Messages et captures : 10 par jour et par appareil, plus 40 par jour par IP.
    - Enregistrement d'appareil : 20 par heure par IP.
18. **Documentation `/docs/api`.** Libre en `local`. Ailleurs, authentification HTTP Basic d'un compte admin actif, puis gate `viewApiDocs`. L'API étant sans session, le middleware `RestrictedDocsAccess` de Scramble ne peut pas voir un jeton Sanctum.
19. **Sanctum** en jetons Bearer uniquement (`stateful` et `guard` vides), expiration à 30 jours, purge quotidienne.
20. **Brouillons de tour** supprimés pour de vrai, car jamais publiés. Un tour publié ne se supprime ni ne se modifie (409).
21. **Captures** dans `storage/app/private/support/captures` (disque `local`), servies par une route d'équipe.
22. **Tests** dans `tests/{Unit,Feature,Architecture}` plutôt que dans `app/Modules/*/tests` : configuration Pest et PHPUnit plus simple. Les fichiers sont nommés par module.
23. Fichiers front-end du squelette supprimés (Vite, `resources/`, `package.json`), ainsi que `AGENTS.md` et `CLAUDE.md` (instructions Laravel Boost) et les workflows GitHub de Laravel. Ils sont remplacés par `.github/workflows/tests.yml`.
24. **Messages de validation** en français : `lang/fr/validation.php` (règles utilisées) et `lang/fr/passwords.php`.

**Assurances multiples et relevés terrain** (deuxième lot) :

25. **Référentiel par pays** (`assurances`, préfixe `as`) ; `slug` unique par pays, déduit du nom s'il n'est pas donné, et stable (il ne change que sur demande explicite) car l'app l'utilise dans `filter[assurances]`. `DELETE` désactive : les liens restent en base mais l'assurance disparaît de l'app, des filtres et de `accepte_mes_assurances`.
26. **Lien pharmacie ↔ assurance** dans `pharmacie_assurances` (pivot `PharmacieAssurance` : `tiers_payant`, `remarque`, `verifiee_le`). Une pharmacie n'accepte que des assurances actives **de son pays** (contrôlé à chaque écriture, sinon 422). `verifiee_le` du lien passe à maintenant à chaque remplacement. Quand le pharmacien remplace ses assurances, sa fiche passe aussi « vérifiée » (comme pour ses horaires, décision 16).
27. **Ancien champ texte `pharmacies.assurances`** supprimé par une migration propre : chaque nom est rapproché du référentiel par son slug ; sans correspondance, il devient une **proposition** `source = migration` en attente. Le `down()` remet les noms des assurances liées dans le champ texte. L'import CSV attend désormais des **slugs** dans la colonne `assurances` (`cmu|mugef-ci`) ; un slug inconnu est une erreur de ligne.
28. **« Mes assurances » de l'appareil** dans `appareil_assurances`, table du module Pharmacies (propriétaire du référentiel), sans clé étrangère vers `appareils` (module Notifications, décision 4). Les routes `/appareils/moi/assurances` sont déclarées dans Pharmacies avec le middleware `appareil` de Notifications (alias de route, sans import PHP). Les routes publiques des pharmacies et `/gardes/en-cours` passent par `appareil.optionnel` : un jeton absent ou inconnu ne bloque rien, `accepte_mes_assurances` vaut alors `null`. Les assurances de l'appareil sont lues une seule fois par requête (attribut de requête).
29. **Assurances absentes** : table `propositions_assurance` (préfixe `pa`, statut `en_attente|acceptee|rejetee`, source `releve|pharmacien|migration`). Un nom qui a déjà le slug d'une assurance active du pays est relié directement à la pharmacie au lieu d'être proposé ; un nom déjà proposé et en attente pour la même pharmacie est ignoré. À l'acceptation, l'admin choisit une assurance existante (`assurance`) ou en crée une (`type`, `nom`, `slug`), et la pharmacie d'origine y est reliée. Les propositions d'un relevé ne sont créées qu'**à sa validation** (pas pour un relevé rejeté).
30. **Rôle `agent_terrain`** dans `Commun\Securite\Role` ; `users.role` devient une chaîne (valeurs contrôlées par l'enum PHP) pour ne pas avoir à modifier une énumération SQL à chaque rôle. Villes de l'agent dans `compte_villes` (module Comptes, `ville_id` sans clé étrangère, décision 4), exposées par `CompteAvecRole::villesAutorisees()` (éditeur : sa ville ; agent : ses villes ; autres : aucune). `POST/PATCH /admin/comptes` acceptent `villes: [vi_…]`, obligatoire pour un agent.
31. **Ville d'un relevé** : celle de la pharmacie pour une mise à jour ; sinon la ville de la commune qui contient la position ; sinon `ville` envoyée par l'app ; sinon 422. L'agent n'agit que dans ses villes (`RelevePolicy`, 403 sinon) ; retirer une ville à un agent lui ferme aussi ses relevés en cours dans cette ville.
32. **Idempotence** : clé unique `(agent, identifiant_client)`. Un renvoi renvoie le relevé existant **sans le modifier**, avec `200` et `meta.deja_recu = true` (`201` à la première réception) ; deux envois simultanés sont départagés par la contrainte unique. Pour corriger un relevé, l'agent passe par `PATCH`, seulement quand l'équipe l'a mis « à corriger » ; il repart alors en « envoyé ».
33. **Doublons à 100 m** (`DetectionDoublons`) : rectangle `Distance::rectangle` lu par le contrat de Pharmacies, puis `Distance::metres` (haversine) de Commun. Utilisés par `GET /agent/pharmacies/proches` (rayon 100 m au plus) et dans le détail d'un relevé côté équipe.
34. **Photos** : une par type, privées dans `storage/app/private/releves/{re_…}/` (disque `local`), servies à l'équipe par une route dédiée. Chaque image est **réencodée avec GD** (ou Imagick à défaut), ce qui retire EXIF, XMP et IPTC, dont la position ; l'orientation EXIF est d'abord appliquée aux pixels. Vérifié avec PHP 8.3 et GD sur un JPEG de test portant une orientation et une position GPS : plus aucune donnée EXIF après réencodage, et l'image est bien tournée. Sans GD ni Imagick, l'image est gardée telle quelle, l'événement est journalisé et `metadonnees_supprimees = false`. JPEG et WebP sont réencodés en qualité 85 ; pas de redimensionnement côté serveur (l'app réduit à 1 600 px).
35. **Validation** (`ValidationReleves`) dans une seule transaction avec verrou : création ou mise à jour de la fiche **par le contrat** `EditionFichesPharmacies` (champs, horaires et assurances remplacés s'ils sont fournis, `verifiee_le` à maintenant, commune recalculée depuis la position), propositions d'assurances, copie publique de la façade dans `storage/app/public/pharmacies/facades` (champ `pharmacies.photo_facade`, URL dans `photo_facade` des ressources), puis statut, `traite_par`, `traite_le` et, pour une mise à jour, l'instantané `fiche_avant`. En cas d'échec, la copie publique est supprimée ; l'ancienne photo publique n'est supprimée qu'après la validation de la transaction. L'équipe peut envoyer des `corrections` (même format que `champs`), gardées à part des champs de l'agent. Pour une mise à jour, la position relevée sur place remplace celle de la fiche.
36. **Statuts** : `envoye → valide | a_corriger | rejete`, `a_corriger → envoye` (correction de l'agent) `| rejete`. Toute autre transition donne `409 CONFLICT`. La file de l'équipe montre par défaut les relevés « envoyés », du plus ancien au plus récent.
37. **Limites** : 200 relevés par jour et par agent (limiteur `releves`, sur `POST /agent/releves`) et 1 000 photos par jour (`releves-photos`), lus dans `config/sospharma.php`. Le limiteur compte aussi les renvois idempotents : une file hors ligne de quelques dizaines de relevés reste loin de la limite.
38. **Relevés dépend aussi de Comptes** (nom de l'agent et de la personne qui a traité, `filter[agent]`), comme Signalements. Le document ne cite que Territoire et Pharmacies.
39. **Propositions des usagers = relevés d'origine « public »** : même table, même file, même validation. `agent_id` devient facultatif et `appareil_id` est ajouté sans clé étrangère (la table `appareils` appartient à Notifications). La migration du socle a été modifiée directement plutôt que par une migration d'altération, la base n'étant pas encore en production.
40. **Fiabilité calculée, pas stockée** : acceptées et refusées sont comptées dans `releves` (`ReceptionPropositions::fiabilite`), pour que Relevés n'écrive pas dans la table `appareils` du module Notifications. Le document d'architecture parle de colonnes sur `appareils` : à aligner.
41. **Push à la décision par événement** : `PropositionTraitee` (Relevés) est écouté par Notifications, comme `TourGardePublie`. La règle d'architecture « aucun module ne dépend de Relevés » admet désormais ses événements. Envoi synchrone et non bloquant (une panne d'Expo est journalisée).
42. **Une proposition ne passe jamais « à corriger »** (409) : l'usager n'a pas d'écran pour corriger. L'équipe complète l'adresse dans les `corrections` (obligatoire pour créer la fiche), fusionne avec une pharmacie existante (`fusionner_avec`), ou rejette avec un motif montré dans « Mes propositions ».
43. **Présence sur place** : le téléphone envoie le repère et sa position GPS ; plus de 100 m d'écart → 422. L'écart est gardé dans `ajustement_m`.
44. **Vérification avant envoi** : l'app interroge `GET /pharmacies/proches?rayon=100` (route publique existante) et montre les pharmacies connues avant d'envoyer. Si l'usager répond « Non, c'est une autre », leurs identifiants partent dans `doublons_ecartes` ; le détail admin marque chaque doublon possible `ecarte_par_usager`. Pas de nouvelle route : la recherche publique suffit.

**Alignement avec l'app** (24 oct.) :

45. **`slug` dans les assurances des pharmacies** (listes, fiche, gardes, favoris) : c'est la valeur des filtres de l'app (`filter[assurances]=cmu,mugef-ci`) et de « Mes assurances ».
46. **`garde.jusqua`** : heure locale de fin (« 02:00 ») quand la garde s'arrête avant le matin suivant (08:00 locale, `StatutPharmacie::HEURE_MATIN`), `null` quand elle couvre toute la nuit. Calculé par la règle de statut, qui connaît le fuseau du pays.
47. **Cache de la configuration des pays** : il ne garde que des tableaux de colonnes, les modèles sont reconstruits à la lecture. Laravel 13 refuse de désérialiser des objets (`cache.serializable_classes` à `false`) : avec des modèles en cache, `GET /pays` répondait 500 dès le deuxième appel. Les tests utilisaient un cache qui ne sérialise pas ; un test force désormais la sérialisation.
48. **Champs pour l'app hors connexion** : chaque pharmacie des listes, de la fiche, des gardes et des favoris renvoie `ville` (`{id, nom}`), `horaires`, `gardes` (la garde en cours, `[{debut, fin}]`) et `ferme_a` (heure locale de fermeture si ouverte selon ses horaires, sinon `null`). L'app recalcule le statut sans réseau avec la même règle (`cas-statut.json`).
49. **Pays et villes pour l'app** : `GET /pays` renvoie `resume` (« Abidjan ouvert, autres villes bientôt », calculé depuis les villes actives et gardé dans le cache de la configuration) et `support` (`{whatsapp, telephone, email}`, colonnes `support_*` de `pays`, saisies par `POST/PATCH /admin/pays` au format E.164 ; vides tant que l'équipe ne les a pas renseignées). `GET /pays/{code}/villes` renvoie `nombre_communes`.
50. **Langue des réponses** (28 oct.) : le middleware `DefinirLangue` choisit le français ou l'anglais d'après `Accept-Language` (français par défaut et pour toute autre langue, quelle que soit `APP_LOCALE`) et renvoie `Content-Language`. Les messages restent écrits en français dans le code ; `ApiResponse::error` les traduit avec `lang/en.json` (clé = phrase française), y compris les messages par champ. Une phrase absente de `en.json` reste en français. Les messages de validation du framework existent déjà en anglais ; `lang/en/validation.php` ne fait que nommer les champs. Le résumé du pays est construit à chaque requête : le cache ne garde que les villes. Les tests envoient `Accept-Language: fr`, comme l'app.


**Données réelles** (31 oct.) :

51. **Import OpenStreetMap** (`pharmacies:importer-osm`) : 1 000 pharmacies en Côte d'Ivoire dans OSM au 31 oct. 2026, dont 96 % avec un nom mais 3 % avec un téléphone et 3,5 % avec des horaires. L'import crée des fiches non vérifiées (`verifiee_le` nul, adresse « Adresse à vérifier » si OSM n'en a pas), rattachées à la commune qui contient le point ; un point hors des communes connues est ignoré. Colonne `osm_id` (« n123 », « w456 ») : une relance met à jour les fiches importées tant qu'elles ne sont pas vérifiées, et rattache une fiche existante à moins de 80 m dont le nom concorde au lieu de la dupliquer (ses valeurs saisies priment). Licence ODbL : mention « © les contributeurs d'OpenStreetMap » et base dérivée sous la même licence si elle est redistribuée.
52. **Statut `inconnue`** (31 oct.) : une pharmacie sans garde en cours, sans 24h/24 et sans aucune plage horaire n'est plus « fermée » mais `inconnue` ; l'app affiche « Horaires à confirmer » et conseille d'appeler. C'est le cas des fiches importées d'OpenStreetMap tant qu'un agent n'a pas relevé leurs horaires. Elle sort du filtre « Ouvertes » (`filter[statut]=ouverte,garde`) mais reste dans « Toutes » ; `filter[statut]=inconnue` la retrouve. Cas ajouté à `cas-statut.json`, partagé avec l'app.

53. **Temps de trajet en voiture** (31 oct.) : `GET /pharmacies/{id}/trajet` interroge l'API Routes de Google (`computeRoutes`, voiture, trafic compris si `GOOGLE_ROUTES_TRAFIC`) et renvoie `{voiture: {minutes, distance_m}, source: "google"}`. Sans `GOOGLE_ROUTES_API_KEY`, ou si Google ne répond pas, `voiture` vaut `null` et l'app garde son estimation par la distance. Le départ est arrondi à 3 décimales (environ 100 m) : la position exacte de l'usager ne part pas chez Google, et deux demandes voisines partagent la même réponse, gardée 10 minutes (cache temporaire permis par Google, aucun stockage durable). Limite de 30 appels par heure et par appareil. Clé à restreindre à l'API Routes et à l'adresse IP du serveur, avec un quota journalier dans la console Google Cloud.

54. **Position facultative** (31 oct.) : `latitude` et `longitude` peuvent être nulles, pour publier une pharmacie de la liste de garde absente d'OpenStreetMap (téléphone et repère connus, position pas encore relevée). Dans les réponses, `position` vaut alors `null`, et `distance_m` et `marche_min` aussi. Ces pharmacies n'apparaissent ni dans `proches` ni dans `cadre` (recherche par rectangle) ; dans le tour de garde, elles passent après celles qu'on sait situer. `GET /pharmacies/{id}/trajet` renvoie `voiture: null`. L'app affiche « Position à confirmer », sans point sur la carte ni itinéraire, avec le bouton Appeler. La position se complète par un relevé terrain (la validation la remplit) ou par l'espace pharmacien. La création par l'équipe (`POST /admin/pharmacies`) exige toujours une position.
55. **Liste de garde officielle** (31 oct.) : la liste de l'Ordre circule en images (chaîne WhatsApp « PHARMACIE DE GARDE CI ») ; on la passe dans PDF24 pour en tirer le texte, sans lecture automatique de WhatsApp ni de Facebook (leurs conditions l'interdisent). `LectureListeGarde` corrige les erreurs de lecture prévisibles : « / » lu « 1 » (un numéro ivoirien a 10 chiffres et commence par 01, 05, 07, 21, 25 ou 27, jamais par 1), lettres prises pour des chiffres (« og »), numéros abrégés (« 36 04/33 82 ») ou coupés en fin de ligne. Tout numéro corrigé est signalé. `RapprochementListeGarde` cherche par téléphone, puis par nom dans la ville ou la commune de la section ; il ne remplace jamais un numéro existant de lui-même (alerte « autre numéro sur la fiche »). `ImportListeGarde` applique ensuite les décisions (par défaut : rattacher les trouvées, créer les inconnues d'une ville connue, écarter les « à vérifier » non confirmées et les villes absentes) : un brouillon par ville, du premier jour 08:00 au lendemain du dernier jour 08:00, heure locale (comme le tour de démonstration ; à ajuster si la relève officielle diffère). Relancé, il remplace son brouillon ; un tour publié n'est pas touché. La publication reste un geste séparé, après contrôle.

56. **Import CSV des pharmacies : mise à jour ou création** (31 oct.) : l'ancien import ne faisait que créer, en tout ou rien. Il sert maintenant à remplir l'annuaire d'une ville à partir de n'importe quel tableur : la fiche existante est reconnue (identifiant, puis téléphone, puis nom départagé par la commune ou la position) et seules les cellules remplies la modifient ; sinon la fiche est créée, sans position si besoin (décision 54). Les homonymes non départagés ne sont jamais fusionnés au hasard : la ligne est signalée « ambiguë ». Le back-office montre la simulation ligne par ligne avant l'enregistrement. Les fiches vérifiées sont aussi mises à jour : le fichier de l'équipe fait foi, contrairement à OpenStreetMap (décision 51).

57. **Liste de l'Ordre sans dates : annuaire seulement** (31 oct.) : `POST /admin/listes-garde/import` accepte `annuaire_seulement` : pas de période ni de tour, les fiches inconnues d'une commune connue sont créées et les fiches trouvées reçoivent le téléphone ou l'adresse qui leur manquent (un numéro déjà présent n'est jamais remplacé, décision 55). La lecture reconnaît aussi « SECTION DE COCODY » (commune des pharmacies qui suivent), une pharmacie écrite sans « PHCIE » devant (« ST SYLVESTRE M. MPOUE - TEL. … »), le pharmacien sans point (« / M MOTTO », « / M, LOUIS ») et « TEL07 » collé au numéro. Exemple de l'équipe dans `tests/Fixtures/liste-garde-bingerville.txt`.

58. **Plusieurs numéros par pharmacie** (14 nov.) : la liste de l'Ordre donne jusqu'à quatre numéros par officine, et le fichier de l'équipe les met tous dans la cellule `telephone` (« 27 21 32 39 90 / 01 71 28 85 72 »). Avant, l'import collait leurs chiffres et écartait la ligne (82 lignes sur 117 du fichier du 31 octobre). Les numéros vivent maintenant dans `telephones_pharmacie`, une ligne par numéro : `rang` (1 = principal), `whatsapp` avec `whatsapp_confirme_le` / `whatsapp_confirme_par` (une réponse d'une personne, « oui » comme « non », qu'un import ne remet jamais en cause) et `origine` (import, liste_garde, osm, agent, admin, pharmacien, reprise). Le service `TelephonesPharmacie` est la seule écriture ; il recopie le principal dans `pharmacies.telephone` et le premier numéro WhatsApp dans `pharmacies.whatsapp`, que l'app et le back-office continuent de lire. Les fiches (`GET /pharmacies/{id}`, ressources admin et pharmacien) gagnent `telephones` : `[{numero, principal, whatsapp}]`. Les imports (CSV, liste de garde) ajoutent les numéros sans en retirer ni changer le principal, et reconnaissent une fiche par n'importe lequel de ses numéros ; plusieurs fiches pour les numéros d'une ligne CSV : ligne ambiguë. Les formulaires à un seul numéro (fiche admin, espace pharmacien, relevé terrain) gardent leur contrat : `telephone` devient le principal (vidé, l'ancien principal est retiré), `whatsapp` devient le seul numéro marqué. Découpe et correction des numéros communes aux deux imports dans `App\Commun\Support\NumerosTelephone` : numéro coupé (« 27 / 23 22 85 02 ») recollé avec un avertissement, numéro complet au début inhabituel (« 28 … ») gardé avec un avertissement, seul un morceau illisible met la ligne en erreur. Corrections seulement pour la Côte d'Ivoire (plan à 10 chiffres) ; ailleurs, chaque morceau est lu tel quel. Migration de reprise : chaque `telephone` devient le rang 1, chaque `whatsapp` un numéro marqué (fusionné s'il est identique), sans toucher aux colonnes. L'interrupteur WhatsApp et le choix du principal : décision 59.

59. **Numéros vérifiés sur place par l'agent** (14 nov.) : `GET / POST /agent/pharmacies/{id}/telephones` et `PATCH / DELETE …/telephones/{tl}`, mêmes routes sous `/admin` pour l'équipe (éditeur : sa ville). C'est **une exception** à « l'agent ne modifie jamais une fiche, il propose un relevé » (règle de `PharmaciePolicy`) : WhatsApp ne se déduit pas d'un import, il faut qu'une personne appelle ou voie l'autocollant sur la vitrine, et passer par un relevé validé par l'équipe ajouterait des jours pour un oui ou un non. L'agent n'agit que sur les pharmacies de ses villes (sinon 403, comme l'éditeur hors de sa ville), et seulement sur les numéros : ni nom, ni position, ni horaires. Les routes sont dans le module Pharmacies, propriétaire de la table, et non dans Relevés : le contrat `EditionFichesPharmacies` reste inchangé. Identifiant public `tl_…` (colonne `telephones_pharmacie.id_public`, remplie par migration pour les lignes existantes). Ressource : `{id, numero, rang, principal, whatsapp, whatsapp_confirme_le, origine}` ; `whatsapp_confirme_le` vaut aussi pour un « non », `null` = personne n'a vérifié. Règles : `PATCH {"whatsapp": bool}` date et signe la réponse (`whatsapp_confirme_par`), la rejouer ne fait qu'avancer la date ; retirer le seul WhatsApp est permis (la fiche n'a plus de WhatsApp) ; `{"principal": true}` passe le numéro au rang 1, les autres gardent leur ordre, et ne change rien s'il l'est déjà ; `principal: false` donne 422. `POST` lit le numéro tel qu'on le tape (« 07 07 12 34 56 », « +225 … ») avec l'indicatif du pays de la pharmacie, mais refuse ce qu'un import corrigerait (numéro incomplet, début inhabituel, deux numéros collés) : la personne est sur place et peut le retaper. Un numéro déjà sur la fiche n'est pas recréé : `200` avec `meta.deja_present`, le WhatsApp et le principal envoyés s'appliquent quand même (renvoi de l'app après une coupure). `DELETE` retire un numéro faux (`204`) : les rangs sont recompactés et `pharmacies.telephone` / `whatsapp` recopiés ; le principal ne se retire pas tant qu'il reste d'autres numéros (422, « choisissez d'abord un autre numéro principal »), pour que « Appeler » ne bascule pas sur un numéro que personne n'a choisi ; le dernier numéro peut partir (la fiche n'a plus ni téléphone ni WhatsApp). Écriture directe par l'agent validée par l'utilisateur le 14 nov. ; le pharmacien n'a pas ces routes (plus tard). Origine `agent` pour l'agent, `admin` pour l'équipe. Journal : « Numéro de pharmacie ajouté », « … confirmé » et « … retiré » (identifiants publics et compte, jamais le numéro). La fiche publique et `agent/pharmacies/proches` ne changent pas : l'app de l'agent ouvre la liste des numéros quand il choisit la pharmacie.

60. **Export de l'annuaire pour Excel** (14 nov.) : `GET /admin/pharmacies/export` donne un CSV que l'équipe corrige dans Excel puis renvoie à `POST /admin/pharmacies/import` ; sans retouche, toutes les lignes reviennent « inchangées » (test d'aller-retour dans `ExportPharmaciesTest`). Admin et éditeur (sa ville seulement, comme la liste) ; mêmes filtres, recherche et tri que `GET /admin/pharmacies`, par le même code (`AdminPharmacieController::liste`), sans pagination. Écrit en flux par paquets de 500 fiches (`lazy`), le tri complété par l'id pour que deux homonymes ne sautent pas d'un paquet à l'autre. Chaque ligne porte `id` (`ph_…`) : le réimport reconnaît la fiche sans passer par le téléphone ni le nom. **Numéros au format local par paires** (« 27 22 49 61 36 / 07 07 00 00 02 ») plutôt qu'en E.164 : un `+` en tête serait pris pour une formule par Excel, et l'apostrophe qui le neutralise empêcherait l'import d'y lire un numéro international ; les paires de chiffres ne sont pas prises pour un nombre (le zéro de tête resterait), et l'import rajoute l'indicatif du pays. Un numéro étranger, hors du plan du pays (comme les numéros de démonstration « +225 00 00 00 01 01 ») ou d'un pays au plan inconnu s'écrit avec `00` (« 00 33 61 23 45 67 8 », « 00 225 00 00 00 01 01 ») pour la même raison (`NumerosTelephone::pourTableur`). Les autres cellules qui commencent par `=`, `+`, `-` ou `@` reçoivent une apostrophe (sauf un nombre comme « -3.970000 ») ; `LecteurCsv` retire cette apostrophe à la lecture, pour tous les imports CSV. Les retours à la ligne deviennent des espaces : `LecteurCsv` lit une ligne de fichier par ligne de données, et les numéros de ligne de l'aperçu doivent rester ceux du tableur. Assurances retirées du référentiel non exportées (l'import mettrait la ligne en erreur) ; commune exportée par son nom, ou par `zo_…` si un quartier de la ville porte le même nom. `Content-Disposition` ajouté aux en-têtes exposés par le CORS : le back-office lit le nom du fichier. Journal : « Annuaire des pharmacies exporté » (nombre de lignes, filtres, compte), sans contenu. Un filtre invalide donne `400 BAD_REQUEST`, comme la liste, et non 422.

61. **Liste de garde en tableur** (14 nov.) : l'équipe reçoit la liste hebdomadaire de l'Ordre en tableur, au format de l'import des pharmacies (`tests/Fixtures/pharmacies-modele-31-octobre-06-novembre-2026.csv`). Elle passe par **la même route que le texte collé**, `POST /admin/listes-garde/import`, avec `fichier` à la place de `texte` : une liste de garde, deux sources, un seul brouillon à la fin (`BrouillonListeGarde`, extrait de l'import texte : même période, brouillon remplacé à la relance, tour publié jamais touché). Ce qui change avec la source : **la reconnaissance est celle de l'import des pharmacies** (`ImportPharmacies`, en mode `listeGarde`), et non le rapprochement du texte (noms approchants, « à vérifier », décisions par rang) : le même fichier doit désigner les mêmes fiches dans les deux écrans, et le back-office réutilise le tableau d'aperçu de l'import des pharmacies. L'aperçu est donc `simulation=1` sur la même route (pas d'appel à `analyse`), la correction d'une ligne ambiguë passe par la colonne `id`, et le retrait d'une ligne par `exclure[]`. Une ligne ambiguë, en erreur ou retirée n'est ni appliquée ni mise de garde. **Fiche reconnue seulement complétée** (comme l'import texte, décision 55) : numéros ajoutés avec l'origine `liste_garde`, adresse, quartier, commune et position seulement s'ils manquent ; le nom, les assurances, les services et une adresse saisie ne bougent pas, puisque ce fichier n'est pas l'annuaire de l'équipe. **Colonne `h24` ignorée** : la liste de l'Ordre met « oui » à chaque pharmacie de garde, ce qui rendrait 24h/24 toutes les officines de la semaine. Deux lignes à créer qui partagent un numéro, ou le même nom dans la même commune, sont un doublon : la seconde est en erreur (vaut aussi pour l'import des pharmacies, qui créait deux fiches). Après un import réel, `lignes[].pharmacie` donne aussi la fiche créée (les deux imports). Dates `premier_jour` / `dernier_jour`, comme pour le texte, et non `debut` / `fin` qui sont des instants ISO dans `tours-garde`. Admin seulement, comme le texte et l'import des pharmacies (le fichier crée des fiches). Tout dans une transaction ; journal « Liste de garde importée depuis un tableur » (ville, tour, compteurs, compte). `POST /admin/tours-garde/import` (CSV par `ph_…`, tout ou rien) reste tel quel.

62. **Un doublon désactivé ne rend plus une ligne ambiguë** (15 nov.) : l'import OSM a créé des paires de fiches au même nom à moins de 200 m (deux points OSM pour une officine, 14 paires dans la base en ligne). « Supprimer » une fiche dans le back-office la désactive seulement, et `ImportPharmacies` comparait aussi les fiches désactivées : la ligne restait « ambiguë ». Désormais, quand le téléphone ou le nom désigne plusieurs fiches, seules les actives comptent s'il y en a ; une fiche désactivée seule reste reconnue (message « Fiche désactivée »), pour ne pas la recréer. Vaut pour l'import des pharmacies et la liste de garde en tableur.

63. **Pharmacien titulaire** (15 nov.) : colonne `pharmacies.pharmacien` (120 caractères, facultative), tel que l'écrit la liste de l'Ordre (« M. KOFFI Alain »). **Back-office seulement** : dans `PharmacieAdminResource`, `POST / PATCH /admin/pharmacies`, l'export et l'import CSV (colonne `pharmacien`) ; ni dans l'app ni dans les ressources publiques, rien de plus à lire pour quelqu'un en urgence. L'annuaire de l'équipe (`POST /admin/pharmacies/import`) le remplace ; une liste de garde, en tableur ou en texte collé (le pharmacien qu'en extrait déjà `LectureListeGarde`), le remplit seulement s'il est vide. Un titre sans nom (« MME - ») est ignoré.

64. **Photo de façade depuis le back-office** (17 nov.) : `POST /admin/pharmacies/{id}/photo` (multipart, champ `photo` : JPEG, PNG ou WebP, 5 Mo) pose ou remplace la photo sans passer par un relevé terrain ; `DELETE` la retire. Admin ou éditeur de la ville (policy `update`). Même traitement que les relevés : métadonnées retirées (`ImageSansMetadonnees`, la position GPS de la photo disparaît), fichier dans `pharmacies/facades/` du disque public, ancien fichier supprimé. POST et non PUT : PHP ne lit pas les fichiers d'un PUT. Limite : 500 envois par jour et par compte (`sospharma.limites.photos_facades_par_jour`). Service `PhotosFacades` du module Pharmacies ; Releves garde le sien (sens des dépendances).

65. **Position confirmée sur place** (12 déc.) : colonne `pharmacies.position_confirmee_le` (date, nullable, indexée). Une position d'OSM, d'un import ou d'une saisie s'affichait comme un relevé sur place ; une distance à vol d'oiseau paraissait donc sûre alors qu'elle ne l'était pas. Trois états : **confirmée** (coordonnées et date), **approximative** (coordonnées sans date, l'app écrit « ≈ 1,2 km »), **absente** (décision 54). La date est posée à `now()` par `EditionFichesEloquent::creer` / `mettreAJour` avec coordonnées : un relevé d'agent ou une proposition d'usager validés, mesurés sur place (contrat `EditionFichesPharmacies`). **Toute autre écriture des coordonnées la remet à null** : la règle est dans `Pharmacie::booted` (`saving` : latitude ou longitude modifiées sans que la date le soit), pour couvrir l'import OSM, l'import CSV, la liste de garde et la saisie, y compris les chemins à venir. Une coordonnée renvoyée identique par le formulaire n'est pas une modification (comparaison décimale d'Eloquent). **Les imports ne déplacent jamais une position confirmée** : l'import OSM met à jour le reste de la fiche sans toucher coordonnées ni commune (compteur `positions_confirmees_gardees` du bilan) ; l'import CSV ignore les coordonnées de la ligne, avec le message « Position confirmée sur place : les coordonnées du fichier sont ignorées. ». L'import CSV est bien une saisie de l'équipe, mais un aller-retour par Excel peut arrondir les coordonnées (décision 60) et effacerait sans bruit une mesure faite sur place ; pour déplacer une position confirmée, l'équipe passe par la fiche, case comprise. Back-office : `position_confirmee` (booléen facultatif) dans `POST / PATCH /admin/pharmacies` ; `true` atteste une vérification sur place (`now()`), `false` remet à null, absent ne change rien sauf si les coordonnées changent ; `true` sur une fiche sans position : `422` (« Renseignez la position avant de la confirmer. »). Quand `position_confirmee` est envoyé, journal « Position de pharmacie attestée par l'équipe » (pharmacie, compte, valeur). Sorties : `position_confirmee` (booléen, vrai seulement avec coordonnées et date) dans `PharmacieListeResource`, donc liste, recherche, carte, garde en cours, favoris et fiche ; `position_confirmee_le` (ISO « Z » ou null) dans `PharmacieAdminResource`. Liste et export de l'équipe : `filter[position_confirmee]=1|0` (0 : approximative ou absente) et `sort=position_confirmee_le`, comme les autres filtres de `ParametresListe`. **Reprise de l'existant par une commande et non par une migration** : seuls les relevés savent où l'agent se tenait, et une migration du module Pharmacies ne doit pas lire la table d'un module du dessus. `pharmacies:reprendre-positions-confirmees` (module Relevés) prend, pour chaque pharmacie, le relevé validé le plus récent à moins de 30 m de la position actuelle (précision maximale d'un relevé) et écrit sa date de validation par le contrat (`confirmerPosition`, sans toucher `modifie_le` ni `verifiee_le`). Les deux origines comptent (agent et usager), comme pour la règle de remplissage. Une position déjà confirmée n'est jamais modifiée : la commande se relance sans effet et n'efface pas une confirmation faite au back-office. `--simulation` donne le bilan sans écrire.

66. **Statistiques d'utilisateurs anonymes** (12 déc.) : table `activite_appareils` (module Notifications, `appareil_id` en cascade, `jour` en date, unique par appareil et par jour, sans horodatage). Elle ne dit qu'une chose : « ce téléphone a ouvert l'app ce jour-là ». Aucune donnée nouvelle n'est collectée. L'écriture se fait dans le middleware `appareil` / `appareil.optionnel` (`ActiviteAppareils::noter`) et à l'enregistrement (`POST /appareils`, le jour de l'installation compte) : si `derniere_activite_le` n'est pas aujourd'hui, un `insertOrIgnore` de la ligne du jour puis la mise à jour de cette date (sans toucher `updated_at`), dans cet ordre pour qu'un échec d'insertion soit retenté à la requête suivante ; sinon aucune écriture. Index `(jour, appareil_id)` pour compter les appareils distincts d'une période sans relire la table. Au plus deux écritures par appareil et par jour. Un échec est journalisé en `warning` et ne fait jamais échouer la requête. Jour en UTC, qui est l'heure d'Abidjan ; pour un pays à un autre fuseau, le jour serait décalé de quelques heures, ce qui est accepté. Purge planifiée chaque jour à 03:15 (`notifications:purger-activite`) des lignes de plus de 400 jours. `GET /admin/statistiques/utilisateurs`, admin seulement : `du` et `au` (`AAAA-MM-JJ` ; par défaut les 30 jours qui finissent à `au`, lui-même aujourd'hui par défaut), `ville` (`vi_…`, la ville suivie par l'appareil aujourd'hui), `regroupement` `jour|semaine|mois`. Écart de 400 jours au plus, la durée de conservation (`422` sinon, comme `du` après `au`). Réponse : `periode`, `totaux` (`installations` : appareils créés jusqu'à `au` inclus, `actifs_jour` le jour `au`, `actifs_7_jours` et `actifs_30_jours` finissant à `au`, `par_plateforme` des installations, `inconnue` quand l'app n'a pas donné sa plateforme) et `series` (une entrée par période, zéros compris, ordre chronologique ; semaines du lundi au dimanche et mois civils, la première période commence à `du` et la dernière s'arrête à `au`). `actifs` compte les appareils distincts sur la période, donc un téléphone ouvert trois jours de la même semaine compte une fois. Rangement en période par un `CASE` construit en PHP, portable entre MySQL et SQLite. Une réinstallation est une nouvelle installation (nouvel identifiant anonyme).

67. **Retrait des données de test** (12 déc.) : l'app branchée sur l'API en ligne montrait des assurances fictives ; la base en ligne a sans doute reçu les seeders de test avant leur garde-fou « pas en production ». `donnees:retirer-test [--simulation] [--force]` les retire, reconnues à leurs **marques exactes**, celles des seeders et aucune autre : pharmacies `ph_test` suivi de deux chiffres (un identifiant tiré au hasard a 10 caractères, il ne peut pas les imiter), les cinq assurances `as_test_muta|mutb|priva|privb|privc` (et jamais `cmu` ni `mugef-ci`, même marquées), les comptes `@sospharma.test` et le compte `SEED_ADMIN_EMAIL` **seulement s'il s'appelle « Admin de test »** (sur le serveur, cette variable peut désigner l'adresse d'un vrai responsable), le tour `tg_test_semaine`. Partent avec elles : horaires, numéros, membres, liens d'assurances, favoris, signalements et gardes des pharmacies de test, leur photo de façade (disque public, après la transaction) ; liens des assurances fictives (pharmacies, appareils) ; villes et jetons Sanctum des comptes ; les tours qui ne contenaient que des pharmacies de test. **Une donnée réelle ne perd que son lien** : une vraie pharmacie garde ses autres assurances, un appareil ses autres favoris, un vrai tour ses autres gardes, un relevé ou une proposition d'assurance passe sans pharmacie (`pharmacie_id` à null), un tour saisi par l'admin de test perd son auteur. **Un compte de test auteur de relevés n'est pas supprimé** (la clé `releves.agent_id` l'interdit, et le relevé est l'historique d'une fiche) : il est désactivé et ses jetons révoqués. Les appareils ne sont jamais touchés. Hors des modules (`app/Console/Commands`, comme `sauvegarde:base`) parce qu'elle touche Pharmacies, Gardes, Signalements, Relevés, Notifications, Support et Comptes : aucun module ne peut tous les connaître ; requêtes de base sur les tables, sans événements de modèles. Tout dans une transaction ; confirmation demandée sauf `--force` (refusée en mode non interactif) ; bilan en `Log::warning`. Idempotente : une deuxième exécution répond « Aucune donnée de test dans la base. ». L'option `--desactiver-test` de `pharmacies:importer-osm` (qui masquait seulement les `ph_test…`) reste, mais cette commande la remplace.

68. **Liste de garde de l'intérieur en tableur** (14 déc.) : la liste de l'Ordre pour l'intérieur a le format de l'import des pharmacies, mais mêle une trentaine de villes, et sa colonne `commune` porte la ville (« Bouaké ») ou une commune d'Abidjan (« Songon »). `POST /admin/listes-garde/import` avec `fichier` **sans `ville`** : chaque ligne est rattachée à la ville ou à la commune nommée (même rapprochement de noms que le texte collé, sans accents ni ponctuation, la ville d'abord), puis passe dans l'import des pharmacies de cette ville en mode liste de garde ; chaque ville reçoit son brouillon pour la période. Colonne `commune` obligatoire dans ce mode ; une ligne sans ville ou avec une ville inconnue est en erreur (« Ville ou commune inconnue : … »), aucune ville n'est créée par l'import. Une ville sans pharmacie retenue n'a pas de brouillon. Le tout dans une transaction. Réponse : le bilan habituel, `tours` (un par ville, triés par nom) et `ville` sur chaque ligne ; `valeurs.commune` reprend le nom du fichier. Avec `ville`, rien ne change, sauf que la réponse donne aussi `tours: [tour]`. Les 30 villes de la liste du 12 au 18 décembre sont créées « bientôt » par `VillesInterieurSeeder` (position : centre approximatif ; Bayota, Diégonéfla et Hiré à vérifier), qui ne touche pas une ville déjà en base. En ligne : `php artisan db:seed --class=VillesInterieurSeeder --force`.

69. **Une commune par ville de l'intérieur** (14 déc.) : l'app ne travaille qu'avec des communes (position reconnue dans un contour, liste et compteurs par commune) ; une ville sans commune restait invisible, même ouverte. `VillesInterieurSeeder` donne donc à chaque ville **une commune à son nom**, dont le contour est **un cercle** (polygone de 24 sommets) autour du centre de la ville en base, de 10 km de rayon : la ville et ses faubourgs, pas les villages alentour. `contour_source` : « APPROXIMATIF – cercle autour du centre, à remplacer par le vrai contour » ; le centre et le rectangle englobant se calculent comme pour toute zone. **Rayons réduits là où deux contours se toucheraient** (`RAYONS_KM`) : Bonoua et Grand-Bassam 7 km (17 km entre elles), Adiaké 8 km (23 km d'Aboisso, qui garde 10 km), Dabou 5 km (6,3 km du contour de Songon). Un test vérifie au moins 1 km d'écart entre deux villes, et entre chaque ville et les 13 communes de `TerritoireSeeder` ; il ne vaut que pour ces rectangles fictifs : à l'import des vrais contours d'Abidjan, revoir Dabou et Grand-Bassam (une position dans deux communes prend la première trouvée). Idempotent : la commune n'est créée que si la ville n'en a aucune, donc un vrai contour importé ou un découpage saisi à la main ne sont jamais remplacés ; la ville reste « bientôt », c'est l'équipe qui l'ouvre. Ouverte, la ville fonctionne sans autre changement : `zones/depuis-position` la reconnaît (fermée, `ZONE_NOT_COVERED` avec la ville, « arrive bientôt »), `pays/{pays}/villes` compte 1 commune, compteurs et garde en cours par commune ; `libelle` vaut « Bouaké » et non « Bouaké, Bouaké » quand la commune porte le nom de sa ville. Une pharmacie sans position reste hors de `proches` et `cadre` (décision 54), passe en dernier et sans distance dans la garde en cours, et se trouve par la recherche. Hors du cercle, une position n'est dans aucune commune : « pas encore couverte ». **Listes de garde** : une ligne qui nomme la ville (« Bouaké ») range la pharmacie dans cette commune du même nom (`RapprochementListeGarde::communeDuMemeNom`), en tableur comme en texte collé ; une fiche reconnue sans commune la reçoit (seulement ce qui manque, décision 61), une fiche qui a déjà une commune la garde. **Reprise de l'existant** : `pharmacies:rattacher-commune-unique [--simulation]` range dans la commune de leur ville les pharmacies sans commune des villes qui n'en ont **qu'une** ; Abidjan (13 communes) n'est pas touchée, sa commune se déduit de la position. Relançable sans effet ; journal « Pharmacies rangées dans la commune unique de leur ville ». **Import OSM** : les fiches de la liste de garde n'ont pas de position, et l'import ne rattachait qu'une fiche à moins de 80 m ; l'import suivant aurait créé un doublon de chacune (jusqu'à 8 à Bouaké). Désormais, sans fiche proche, il rattache aussi une fiche **sans position ni `osm_id`, de la même commune, au nom normalisé identique** (pas seulement contenu : sans position, le nom est le seul indice) ; elle reçoit l'`osm_id`, la position d'OSM (approximative, jamais une position confirmée) et les compléments vides, et garde son nom. S'il y a plusieurs candidates (actives d'abord, décision 62), rien n'est rattaché **ni créé** : compteur `ambigues`, à trancher à la main. Effet du cercle sur l'import OSM : les pharmacies d'OSM à moins de 10 km du centre d'une ville de l'intérieur ne sont plus « hors zone » et seront créées au prochain import, au-delà elles le restent.
70. **Tableau et ouverture des villes** (15 déc.) : les 31 villes de l'intérieur restaient « bientôt » faute d'écran pour les ouvrir. `GET /admin/villes` donne, pour chaque ville, un objet `indicateurs` : `communes` (zones actives de type commune), `pharmacies` et `pharmacies_sans_position` (actives), `tour_en_cours` (`{id, debut, fin, pharmacies}`, le tour publié qui couvre maintenant ; s'il y en a deux, le dernier validé, comme `TourEnCours`) et `prochain_tour` (`{id, debut, fin}`, le premier publié qui commence après maintenant), ou `null`, `tours_non_publies` (brouillons actifs dont la fin est à venir) et `utilisateurs` (`installations`, `actifs_7_jours`, `actifs_30_jours` : appareils qui suivent la ville, mêmes fenêtres en jours UTC que `StatistiquesUtilisateurs`). Seulement dans cette liste admin (`VilleAdminResource`), jamais dans `pays/{pays}/villes`. Territoire ne connaît ni pharmacies, ni tours, ni appareils : trois contrats dans `Territoire/Contrats` (`CompteurPharmaciesVilles`, `ToursGardeVilles`, `UtilisateursVilles`), fournis par Pharmacies, Gardes et Notifications (`IndicateursVides` par défaut). Une requête groupée par indicateur pour toute la page : le nombre de requêtes ne dépend pas du nombre de villes (testé). `per_page=100` suffit pour toutes les villes. **Ouverture** : `PATCH /admin/villes/{id}` avec `statut` seul, admin uniquement (l'éditeur de ville n'ouvre pas sa ville). Passer à « ouverte » une ville sans pharmacie active est refusé (`VALIDATION_FAILED`, « Impossible d’ouvrir Korhogo : aucune pharmacie active. », détail sur `statut`) : l'app montrerait une liste vide. Sans tour en cours, c'est permis : l'app montre les pharmacies ouvertes, le back-office avertit. Chaque changement de statut est journalisé (« Ville ouverte dans l'app » ou « Ville repassée à « bientôt » », avec `compte_id`, statut avant et après). Une ville se crée toujours « bientôt » (`POST` refuse `statut=ouverte`) : l’ouverture passe par ce contrôle. Limite connue : une ville déjà ouverte dont on désactive ensuite toutes les pharmacies reste ouverte, avec une liste vide dans l’app.
71. **Deux correctifs de sécurité** (18 déc.) : **documentation** : `/docs/api` (HTTP Basic, compte admin) n'avait aucune limite d'essais et permettait d'essayer des mots de passe admin sans fin, en contournant la limite de la connexion. `AccesDocumentation` compte désormais les identifiants faux par adresse IP, avec la même limite (`sospharma.limites.connexions_par_minute`, 5 par minute) ; au-delà, 429 avec `Retry-After`, même avec le bon mot de passe. Le premier passage du navigateur, sans identifiants, ne compte pas. **Éditeur de ville** : la policy vérifiait la ville actuelle de la fiche, pas celle d'arrivée ; un `PATCH` avec `ville`, `zone` ou une position dans une commune d'une autre ville faisait sortir la fiche de sa ville. `GestionPharmacies::modifier` reçoit la ville imposée (celle de l'éditeur, `null` pour un admin et pour l'import) et refuse ce déplacement (`FORBIDDEN`, « Cette fiche ne peut pas quitter votre ville. Demandez à un administrateur de la déplacer. »). Tests dans `DocumentationTest` et `DroitsTest`.
72. **Pharmacies de garde à un instant** (19 déc.) : `GET /admin/gardes` (admin, éditeur de ville limité à la sienne quel que soit le filtre) liste les gardes des tours **publiés** qui couvrent `instant` (maintenant par défaut), fiches actives, triées par ville, commune (les fiches sans commune à la fin de leur ville) puis nom, paginées. Filtres `filter[ville]`, `filter[etat]` (`non_confirmees`, `position_a_confirmer` = position non relevée sur place, `un_numero` = un numéro au plus) et `q` (nom, adresse, quartier, ou chiffres d'un numéro, espaces ignorés car les numéros saisis à la main gardent les leurs). `meta.compteurs` donne, pour la ville et la recherche choisies, le total, le nombre de villes, le nombre par ville et celui de chaque état ; sous un filtre d'état, `par_ville_filtre` donne aussi le nombre par ville après ce filtre (en-tête « 2 sur 3 »), et `par_commune` le nombre par ville et commune de ce qui est listé ; `meta.precedent` donne la ville et la commune de la dernière garde de la page d'avant, pour écrire « (suite) ». Pour l'écran « De garde » du back-office, après la liste du 12 au 18 déc. publiée sur la semaine suivante sans que personne le voie. Tests dans `GardesAdminTest`.
73. **Conservation des envois** (19 déc.) : la page Confidentialité de l’app promet que signalements et messages au support sont effacés 12 mois après leur envoi. `donnees:effacer-envois-anciens` (planifiée à 03:30) efface, traités ou non, ceux dont `created_at` a plus de 12 mois, avec la capture d’écran du message (disque `MessagesSupport::DISQUE`), et journalise les nombres. Elle touche deux modules : elle vit dans `app/Console/Commands`, comme `donnees:retirer-test`. Si cette durée change, changer aussi le texte `confidentialite` de l’app (`fr.json`, `en.json`) et régénérer la page web (`npm run confidentialite:page`). Test dans `EffacerEnvoisAnciensTest`.
74. **Fiche désactivée reconnue par un import** (26 déc.) : chaque ligne qui reconnaît une fiche porte `desactivee`. L’import ne réactive jamais de lui-même (ce peut être un doublon retiré exprès) ; le back-office propose « Réactiver la fiche » sur la ligne, avant ou après l’enregistrement, par `PATCH /admin/pharmacies/{id}` `{actif: true}`. Pour une liste de garde, le brouillon contient déjà la pharmacie : une fois la fiche réactivée, le tour se publie sans refaire l’import. Imports en tableur seulement ; le texte collé ne compare que les fiches actives.
75. **Créer, corriger une ville et rattraper les noms inconnus d'un import** (26 déc.) : la liste du 26 déc. citait trois villes absentes (Azaguié, Bondoukou, Oumé), donc 5 lignes en erreur. `POST /admin/villes` crée désormais aussi la **commune approximative** de la ville (`CommuneApproximative`, partagée avec `VillesInterieurSeeder`) : 10 km, réduits pour ne chevaucher aucune voisine (le cercle voisin se réduit aussi, un vrai contour ne bouge jamais). Refus (422) d'un nom déjà pris à l'accent près, du nom d'une commune d'une autre ville, et d'un centre à moins de 3 km d'un autre ou dans un vrai contour. `PATCH` renomme et recentre la commune avec la ville. `GET /admin/villes/catalogue?pays=CI` propose les villes d'OpenStreetMap (ODbL) absentes de la base ; elles ne sont **pas** créées d'office, l'app annoncerait plus de cent villes « bientôt ». L'import « Plusieurs villes » renvoie `villes_inconnues` (nom, lignes, suggestion si une ou deux lettres diffèrent et que le nom n'est pas une autre vraie ville) et accepte `remplacer_villes[][de|par]`. Bayota et Diégonéfla étaient mal placées dans le seeder (55 et 17 km) : corrigées pour une base neuve, **à corriger en ligne** par l'écran Villes.
76. **Photos de façade réduites** (26 déc.) : une photo de 1600 × 1200 (300 Ko) partait entière, même pour une vignette de 44 dp, trop lourd sur un réseau faible. À la publication (back-office ou relevé validé), `PhotosFacadesPubliques` écrit un JPEG de 1000 px de large au plus et une vignette de 320 px, donnée par `photo_vignette` à côté de `photo_facade`. Pas de colonne ni de migration : le nom du fichier (`…-1000.jpg`, `…-320.jpg`) dit si la vignette existe. L'original privé d'un relevé n'est pas réduit, pour le contrôle de l'équipe. Les photos déjà en ligne se traitent avec `php artisan photos:reduire`, à relancer sans risque.
77. **Mise à jour d'une fiche par tout usager** (26 déc.) : `POST /propositions` avec `pharmacie` crée un relevé public de type `mise_a_jour`, dans la ville de la fiche : façade obligatoire, adresse et horaires facultatifs, **jamais le téléphone** (imports et agents). La position envoyée est celle de la prise de vue ; l'écart avec la fiche est figé dans `ecart_fiche_m`. Refus au-delà de 200 m d'une position confirmée, de 2 km d'une position approximative, ou depuis une autre ville si la fiche n'a pas de position ; alerte à l'équipe dès 100 m. `alertes` se calcule à la lecture (`hors_zone` disparaît donc si la commune est ajoutée ensuite). À la validation, `ecarter` laisse à la fiche sa position, sa façade ou un champ ; tout écarter est refusé, il faut rejeter. Une photo seule ne change pas `verifiee_le`. Des horaires proposés sur une fiche 24h/24 retirent aussi `h24`, sinon elle resterait « ouverte » jour et nuit ; l’équipe peut l’écarter. Seuls les envois enregistrés comptent dans les 3 par jour (et les 30 par IP) : un refus ou un renvoi n’enlève pas d’essai. Un éditeur ne peut fusionner (`fusionner_avec`) qu’avec une fiche de sa ville. Une façade reçue ne se remplace plus, et une seconde mise à jour de la même fiche attend la décision (409). 30 envois par IP au lieu de 10 : les abonnés mobiles partagent la même. Tests dans `MiseAJourUsagerTest`.
78. **Effacement des envois d’usagers** (27 déc.) : 12 mois après la décision de l’équipe (`traite_le`), `releves:effacer-donnees-usagers` (planifiée à 03:45, `--simulation` pour compter) efface la photo d’origine et la position d’un envoi d’usager validé ou rejeté : dossier privé, lignes `releves_photos`, coordonnées, précision et écarts ; `donnees_effacees_le` le note. La ligne du relevé reste (fiabilité de l’appareil, « Mes propositions »), l’heure de l’envoi aussi. Jamais la fiche ni sa photo publique, les relevés d’agents, ou un envoi pas encore traité. Si un fichier résiste, le relevé est repris le lendemain. Durée promise par la page Confidentialité : même règle de mise à jour que la décision 73. Test dans `EffacerDonneesUsagersTest`.


## Incohérences relevées dans le document d'architecture

1. **Version de PHP** : « PHP 8.2 ou plus », alors que la version stable récente de Laravel (13) exige PHP 8.3. Il faut donc PHP 8.3 ou plus chez o2switch.
2. **Codes d'erreur** : la liste fermée n'a pas de code pour les statuts 405 (méthode) et 413 (fichier trop gros). Ces réponses gardent leur statut HTTP, avec `error.code = BAD_REQUEST`. Il faudrait ajouter un code au document si l'app doit les distinguer.
3. **Suppression des tours** : « pas de suppression réelle des tours », mais la route `DELETE /admin/tours-garde/{id}` doit « supprimer un brouillon ». Choix retenu : suppression réelle du brouillon seulement.
4. **Comptes « ne dépend de rien »**, alors que ce module doit gérer le « lien pharmacien–pharmacie » (`/admin/comptes/{id}/pharmacies`, et la pharmacie rattachée dans `/auth/moi`). Le lien est géré par Pharmacies, et `/auth/moi` passe par un contrat de `Commun`.
5. **Règle de statut dans Pharmacies**, alors qu'elle a besoin des gardes et que Gardes dépend de Pharmacies. Résolu par inversion de dépendance (`SourcePeriodesGarde`).
6. **Compteurs par commune** (`/villes/{id}/zones` « avec compteurs », `/villes/{id}/compteurs`) : routes de Territoire qui demandent des données de Pharmacies et de Gardes. Résolu par `CompteurZones` ; la route `compteurs` est déclarée dans Pharmacies.
7. **Historique des envois** (`GET /admin/notifications/envois` : ville, destinataires, échecs) sans table correspondante dans le modèle de données. La table `envois_notification` a été ajoutée.
8. **`secteurs_garde`** : la table est décrite, mais aucune route ne la gère. Par ailleurs, `admin/zones` crée « une commune ou un secteur », alors que `zones.type` vaut « commune, quartier ». La table, le modèle et le lien depuis les tours (`secteur`) existent, mais il n'y a pas encore de CRUD des secteurs.
9. **Pagination par curseur** : le tableau donne `next_cursor` et `prev_cursor` sans dire s'ils sont dans `meta` ou dans `meta.pagination`. Choix retenu : directement dans `meta`, comme `rayon` et `limite`.
10. **`/pharmacies/recherche`** annoncée en « rayon et limite », alors que la recherche par nom n'a pas de position obligatoire. Seule la limite s'applique (`meta.rayon = null`) ; la distance est donnée si `lat` et `lng` sont fournis.
11. **Ordre de `bbox`** non précisé. Choix retenu : `minLng,minLat,maxLng,maxLat`, l'ordre GeoJSON et MapLibre.
12. **Accès à `/docs/api`** : le document dit « comptes de l'équipe », la commande dit « comptes admin ». Choix retenu : admin.
13. **Notification du samedi** : « envoyée le samedi matin, heure locale de chaque ville » alors qu'il n'y a qu'une tâche planifiée. C'est concilié par la programmation par envoi (décision 12).
14. **Sentry** : le filet global doit envoyer les erreurs à Sentry, mais le paquet ne figure pas dans la liste des dépendances demandées. Il n'est pas installé (voir « À faire »).
15. **Exemple d'identifiant `ph_0142`** : il suggère des numéros séquentiels, donc énumérables. Choix retenu : des identifiants aléatoires (décision 2).
16. **Rayon des doublons** : le parcours de l'app dit « à moins de 50 m », la table des routes « 100 m ». Choix retenu : 100 m au plus côté API (`rayon` réglable de 10 à 100 m) ; l'app peut afficher d'abord les plus proches.
17. **Adresse d'une nouvelle pharmacie** : la fiche d'un relevé (« nom, téléphone, WhatsApp, horaires, 24h/24, services, assurances ») ne cite pas l'adresse, obligatoire dans `pharmacies`. Choix retenu : `adresse` obligatoire pour un relevé de création (un repère suffit : « face au marché »).
18. **Codes d'erreur** : aucun nouveau code n'a été nécessaire. Un relevé déjà traité ou pas « à corriger » donne `CONFLICT` ; trop de relevés donne `TOO_MANY_REQUESTS`, dont la description du document (« Trop de signalements ou de messages ») est à élargir aux relevés ; une précision GPS au-delà de 30 m donne `VALIDATION_FAILED`.
19. **Rôles** : le tableau « Back-office et espace pharmacien » ne liste pas `agent_terrain`, et la table `users` du document (« villes autorisées ») suppose une liste ; elle est dans `compte_villes`.
20. **Assurances du profil** : la route `GET / PUT /appareils/moi/assurances` est dans le tableau « Assurances » (module Pharmacies) alors que l'appareil appartient à Notifications. Résolu par la décision 28.
21. **« Le même mode servira ensuite aux pharmaciens »** : pas encore fait ; les routes `agent/…` sont réservées au rôle `agent_terrain`.

## À faire / non vérifié

Fait depuis le premier jet (23 oct. 2026 et suivants) :

- [x] `composer install`, `php artisan migrate:fresh --seed` sur MySQL 8.4 (Laragon en local).
- [x] `vendor/bin/pest` (SQLite en mémoire) : la suite tourne. Lancer `php artisan optimize:clear` avant, sinon le garde-fou de `tests/TestCase.php` arrête tout (voir le `CLAUDE.md` du projet).
- [x] Déploiement sur o2switch : l'API répond sur `https://api.oculismanager.com/api/v1`.

Encore à vérifier :

- [ ] `vendor/bin/pint` pour harmoniser le style.
- [ ] `php artisan route:list --path=api/v1` : vérifier les 100 routes `api/v1` (76 du socle, 13 d'assurances, 11 de relevés) et leurs middlewares.
- [ ] `php artisan storage:link` sur o2switch (photos de façade), et vérifier que `APP_URL` donne la bonne URL publique.
- [ ] Migration `users.role` (énumération → chaîne) avec `->change()` : à vérifier sur MySQL/MariaDB **et** SQLite (tests).
- [ ] Ouvrir `/docs/api` et vérifier le rendu de l'extension `EnveloppeApi` : succès enveloppés, réponses d'erreur, schémas `Meta`, `ErreurApi`, `CodeErreur`. Ce que Scramble infère à partir de `ApiResponse::ok()` n'a pas pu être vu. Si `data` sort en `mixed`, ajouter des annotations de retour ou une extension par ressource.
- [ ] Vérifier `scramble:export` et l'option `security_strategy`, puis générer les clients mobile et Angular (voir `openapi-notes.md`).
- [ ] Tester l'envoi Expo Push réel avec un appareil (`POST /admin/notifications/test`), et vérifier l'heure locale du samedi.
- [ ] Tester `sauvegarde:base` sur o2switch : chemin de `mysqldump`, droits, option `--no-tablespaces`. Mettre en place la copie hors serveur.
- [ ] Vérifier sur o2switch le binaire PHP 8.3 en CLI (cron) et le comportement du cache `database` et des verrous `onOneServer`.
- [ ] **Positions confirmées** (décision 65) : après le déploiement, `php artisan migrate --force`, puis `php artisan pharmacies:reprendre-positions-confirmees --simulation`, lire le bilan, et relancer sans `--simulation`. Jusque-là, toutes les distances s'affichent « ≈ » dans l'app (sans risque, seulement moins précis). À faire aussi sur la base locale.
- [ ] **Mise à jour par les usagers** (décision 77) : déployer l'API avec `php artisan migrate --force` (trois colonnes facultatives sur `releves`), puis le back-office, puis l'app.
- [ ] **Communes de l'intérieur** (décision 69) : après le déploiement, `php artisan db:seed --class=VillesInterieurSeeder --force`, puis `php artisan pharmacies:rattacher-commune-unique --simulation` et sans l'option. Avant d'ouvrir une ville, vérifier sur la carte que son cercle couvre la ville (Bayota, Diégonéfla et Hiré : centre à vérifier) ; le remplacer par le vrai contour dès qu'on l'a (`POST /admin/zones/import`, même nom de commune).
- [ ] **Données de test en ligne** (décision 67) : sur o2switch, `sauvegarde:base`, puis `donnees:retirer-test --simulation`, lire le bilan, puis lancer sans l'option. Vérifier ensuite dans l'app que les assurances entre crochets ont disparu.
- [ ] **Statistiques d'utilisateurs** (décision 66) : vérifier sur o2switch que `notifications:purger-activite` apparaît dans `php artisan schedule:list` et tourne avec le cron existant ; les premiers chiffres d'actifs n'existent qu'à partir du déploiement (aucun historique avant). Vérifier sur MySQL réel les requêtes `CASE … GROUP BY debut` (les tests tournent sous SQLite).
- [ ] **Export de l'annuaire** (décision 60) : ouvrir le fichier dans un vrai Excel en français, le réenregistrer en « CSV UTF-8 » et le réimporter (seul l'aller-retour sans Excel est testé). Un enregistrement en « CSV (séparateur : point-virgule) » sort en Windows-1252, que `LecteurCsv` ne convertit pas (accents abîmés). Excel en français peut aussi reformater les coordonnées : ne pas toucher ces colonnes.

Fonctionnel restant :

- [ ] Brancher **Sentry** (`sentry/sentry-laravel`) dans `RenduErreursApi::configurer` (`reportable`), en ajoutant le `request_id` au contexte.
- [ ] CRUD des **secteurs de garde** (`/admin/secteurs-garde`) si le découpage diffère des communes à Abidjan.
- [ ] Remplacer les **contours fictifs** des 13 communes (rectangles approximatifs, marqués « FICTIF ») par les vrais contours, via `POST /admin/zones/import`.
- [ ] Gabarit d'e-mail en français pour l'invitation et la réinitialisation du mot de passe (aujourd'hui, la notification `ResetPassword` de Laravel, en anglais par défaut).
- [ ] Test de bout en bout de la file de notifications (lots de 100, reprise sur panne) avec `Http::fake()`.
- [ ] Faire valider par un juriste la conformité à la loi ivoirienne n° 2013-450 (ARTCI). C'est déjà noté dans le document.
- [ ] **Relevés** : purge des photos privées des relevés rejetés ou anciens (commande planifiée), et suppression de la copie publique quand une pharmacie est désactivée.
- [ ] **Relevés** : vérifier la mémoire PHP d'o2switch pour le réencodage GD d'une photo de 5 Mo (une image de 4 000 × 3 000 px occupe environ 48 Mo décodée) ; ajouter un redimensionnement côté serveur si besoin.
- [ ] **Relevés** : notifier l'agent (push) quand un relevé passe « à corriger » ; aujourd'hui, il le voit dans son suivi.
- [ ] **Relevés** : ouvrir le même mode aux pharmaciens pour leur propre fiche (document, « Règles »).
- [ ] **Assurances** : logos (aujourd'hui un chemin ou une URL saisis à la main, sans route d'envoi de fichier), et réglage du nombre de puces affichées (3, côté app).
- [ ] **Numéros** (décision 59) : pas de journal d'audit en table (le projet n'en a pas), seulement le journal applicatif et `whatsapp_confirme_par` ; le pharmacien garde son formulaire à un seul numéro (routes à lui ouvrir plus tard) ; `principal` choisi par l'agent n'est pas daté ni signé. `php artisan migrate` (colonne `id_public`) à lancer en local et sur o2switch.
- [ ] **Contrat OpenAPI** : vérifier le rendu Scramble des nouvelles ressources (`FichePharmacie` n'est pas exposé ; `DoublonResource` et `ReleveAdminResource::avecDetail` utilisent des tableaux).
