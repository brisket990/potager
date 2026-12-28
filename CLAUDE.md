# Mon potager – notes pour Claude Code

Application web de planification de potager, développée avec Claude Code. Ce fichier sert à reprendre le travail sur un autre poste : il résume le projet, les choix déjà faits et la prochaine étape.

## L'utilisateur

- Jardinier amateur, francophone : répondre en français, expliquer simplement, sans jargon.
- Cultive avec sa compagne : ils veulent partager le même potager (prochaine étape).
- Infra perso : Proxmox + Coolify à la maison, domaine DuckDNS `xothiques.duckdns.org` (les sous-domaines pointent tous vers la box, ports 80/443 arrivent bien au proxy Traefik de Coolify).

## L'app aujourd'hui

HTML/CSS/JavaScript **sans framework ni étape de build** : scripts classiques (pas de modules ES), pour que `potager/index.html` s'ouvre aussi par double-clic. Interface et noms de code en français.

| Fichier | Rôle |
|---|---|
| `js/util.js` | `h()` (création d'éléments DOM/SVG), dates, stockage (`localStorage` + IndexedDB pour les photos), géométrie `G` des rectangles pivotés |
| `js/plantes.js` | ~110 plantes, associations (niveau de preuve : `etude` / `pratique` / `tradition`), familles, besoins en soleil, quantités par personne, sources |
| `js/climat.js` | Open-Meteo : 20 ans d'historique → dates de gelée, température du sol ; prévisions 16 jours |
| `js/calendrier.js` | Fenêtres de semis / plantation / récolte : semaines relatives à la dernière gelée (DG) ou première gelée (PG), décalées pour serre/tunnel/châssis |
| `js/soleil.js` | Position du soleil, cadastre IGN (API Carto), grille d'obstacles, lancer de rayon, essences d'arbres (feuillage selon le mois) |
| `js/terrain.js` | Import de parcelle, calcul et cache de l'ensoleillement, ombres à un instant donné, courbe et verdict par culture, carte d'aptitude case par case pour la plante choisie (`aptitude`, `aptitudeAuPoint`), avis « assez de soleil ou non » par bac, pot et abri dès qu'une plante est choisie (`avisSoleil`, `blocOuPlanter` ; la carte se calcule alors toute seule, `preparerSoleil`) |
| `css/theme.css` | Style commun au site et à l'appli : couleurs clair / sombre (`light-dark()`), polices (`polices/`, embarquées), carte météo `.ciel`, frise de l'année, champ mot de passe. Une couleur ou une police se change ici, nulle part ailleurs |
| `css/style.css` | Mise en page du site : colonne à gauche, barre en bas sous 860 px, éditeur de plan, fenêtres, impression |
| `js/icones.js` | `Icone(nom, taille)` : icônes Lucide (licence ISC) utilisées par le site et l'appli ; les emojis restent réservés aux plantes et à la météo |
| `js/jardin.js` | `Jardin` : ce que le site et l'appli ont en commun (tâches à faire, note au journal, alertes, achats, météo, frise de l'année, champ mot de passe) |
| `js/app.js` | État global `App.etat`, abris, voisins, rotation des cultures, reconnaissance des noms de graines, navigation |
| `agent/` | Agent jardinier : serveur MCP (`potager-mcp.mjs`) qui charge les fichiers de l'app dans Node (`noyau.mjs`) et expose des outils (`outils.mjs`) |
| `js/synchro.js` | Compte PocketBase (connexion, inscription par code), potager partagé, invitations, synchronisation (fusion à trois, version, temps réel), photos du journal sur le serveur ; page Compte (`#compte`), mot de passe oublié (lien `#mdp=…` reçu par e-mail) et changement de mot de passe |
| `js/plan.js` | Éditeur SVG : structures, obstacles (bâtiment, mur, clôture ajourée, haie, arbre), cultures, rotation des objets, fond photo aérienne, curseur d'heure du soleil ; plante choisie → terrain coloré selon son besoin de soleil (rien si assez, rouge sinon, en tenant compte des abris) et étiquette au survol ; serre / tunnel / châssis choisi → soleil des semis (mi-février → fin avril, 6 h) et meilleur emplacement proposé (`Terrain.meilleurEmplacement`) ; panneau de droite repliable (bouton « Infos », mémorisé par appareil) |
| `js/lieux.js` | Emplacements (bacs, pots, abris) : « Que planter ici ? » (`Lieux.idees`, par moment où la place se libère), page d'un emplacement (`#bac=code`), étiquettes à imprimer (`#etiquettes`) ; géométrie des zones, partagée avec `auto.js` |
| `js/qr.js` | QR code fabriqué sur place (`QR.dessin`), sans service extérieur |
| `js/copies.js` | « Revenir en arrière » (Réglages) : dates rangées sur le serveur (collection `copies`), comparaison, reprise par partie (`PARTIES` : plan, graines, journal, et « réglages » = toutes les autres clés de l'état) ; site seulement |
| `js/auto.js` | Arrangement automatique (placement glouton puis améliorations) |
| `js/vues.js` | Pages Maintenant (météo, tâches, graines, année), Mes graines (liste ; un clic ouvre le sachet pour le modifier), Calendrier, Plantes, Achats (à acheter / en stock), Journal, Réglages (dont l'apparence claire / sombre) |

Conventions utiles :
- Coordonnées du plan en **mètres**, x vers l'est, y vers le sud (nord en haut). Objets `{id, t, x, y, w, h, rot?}`, `rot` en degrés autour du centre.
- Seul l'affichage peut pivoter : `App.etat.orientation` (degrés, sens horaire, absent = nord en haut), réglé par la boussole de l'éditeur (clic = quart de tour, glisser = libre). Les données restent en coordonnées nord-sud ; dans `plan.js`, passer par `point()` pour convertir un clic, et les textes sont contre-tournés pour rester lisibles.
- Modifier l'état puis `App.sauver()` ; `App.rendre()` reconstruit la vue (l'éditeur de plan redessine localement avec `dessiner()` pendant les gestes).
- Données : `localStorage['potager']` (état JSON), IndexedDB `potager` (photos du journal + `grille:soleil`). Connecté : `localStorage['pb_auth']` (jeton), `['synchro']` (potager lié, version, dernier état commun, modifications en attente), `['serveur']` (adresse PocketBase si différente).
- `App.sauver()` prévient `Synchro.modifie()`, qui envoie quelques instants après la dernière modification. Tout ce qui est dans `App.etat` est partagé, sauf les clés de `LOCAL` dans `synchro.js` (la saison affichée). Les listes d'objets avec un `id` se fusionnent élément par élément : garder un `id` sur tout nouvel élément de liste.
- Graines (`App.etat.graines`) : `annee` = année du sachet (récolte, conditionnement), `limite` = « valable jusqu'en » (prioritaire pour l'état de germination) ; `pid` (plante du catalogue ou plante perso) ou `pid: null` + `texte` : ligne d'import non reconnue (menu ❓ pour choisir la plante ; l'ancien format `horsCatalogue` + `ic` + `cat` est rattaché à une plante perso par l'outil `fiche_plante_perso`) ; `periodes` facultatif = dates retenues pour ce sachet (`[{ type: si|sd|pl|rec, du: 'MM-JJ', au: 'MM-JJ' }]`, choisies par le Jardinier avec l'utilisateur), qui remplacent le calcul de l'app pour ce sachet (`App.periodesGraine`, `App.planteGraine`) dans Mes graines, Maintenant et l'agent, pas dans le Calendrier.
- Plantes perso (`App.etat.plantesPerso`) : plantes absentes du catalogue, décrites pour ce potager (fiche + dates fixes `dates`, `suivante` = année d'après). `App.majPlantesPerso()` (appelée par `App.rendre()` et par `lire()` de l'agent) les ajoute à `PLANTES` / `PLANTES_PAR_ID` (`perso: true`) : plan, calendrier, graines et alertes les traitent comme les autres ; `Calendrier.fenetres` prend leurs dates fixes au lieu du calcul autour des gelées.
- Emplacements : `code` = identifiant imprimé sur l'étiquette, créé par `App.codeLieu` et repris au même endroit dans les plans des autres années (l'`id`, lui, change d'une saison à l'autre) ; une copie de bac n'en hérite pas. `App.lieuParCode(code ou id)`, `App.memeLieu(o, objets)`. Une entrée du journal peut avoir `lieu` (ce code).
- Dates d'une culture du plan : `App.fenetresDe(o, objets, annee)` (tient compte de `o.debut`, la date choisie pour une succession), et non `Calendrier.fenetres`, réservé à la plante en général.
- Dates adaptées : `App.majAppris()` tire du journal l'écart entre prévu et réel (première récolte, mise en place) → `App.ctx.appris`, lu par `Calendrier.ajustement` (saisons passées seulement, la moitié de l'écart après une saison, 30 jours au plus) ; partagé avec le Jardinier. Désactivable : `App.etat.adapter = false`. Vue « Prévu et réel » dans le Journal.
- `App.etat.sauvegardes` = `{ nom: { date, photos } }`, écrit par la copie automatique ([sauvegarde/LISEZMOI.md](sauvegarde/LISEZMOI.md)). Ces copies ne vont jamais dans ce dépôt public : elles sont dans le dépôt privé `potager-sauvegarde` (en service depuis le 2026-12-28, chaque nuit vers 3 h 23) et, pour le retour en arrière, dans la collection `copies` du serveur.
- Nom affiché (« par … » au journal, membres, Jardinier) : `users.name`, sinon le début de l'e-mail (le premier compte, créé dans le tableau de bord, n'a pas de nom). Il se change dans Compte (site) ou Plus → Compte (appli) avec `Synchro.changerNom`, qui met aussi à jour les fiches `membres` et les entrées du journal notées sous l'ancien nom.
- `U.ajouter(el, enfants)` attend un **tableau** ; `U.h()` accepte des enfants séparés ou des tableaux.
- Après une modification dans `potager/js`, `css/theme.css` ou `polices/`, relancer `node appli/preparer.mjs` pour que l'appli la reçoive.
- Afficher une photo du journal avec `Synchro.photo(cle)` (la télécharge si elle a été ajoutée sur un autre appareil).

## Choix déjà faits

- **Pas de LiDAR** : l'utilisateur l'a abandonné (arbres disparus encore détectés). Les ombres viennent uniquement des obstacles dessinés avec leur hauteur ; la photo aérienne IGN sert à les placer.
- Valeurs des plantes compilées à partir de références courantes, à vérifier sur les sachets ; le dire honnêtement, ne pas inventer de sources.
- Les associations « tradition » sont présentées comme non démontrées.

## Tester

```bash
npx -y http-server potager -p 8643 -c-1 -s
```

Puis ouvrir http://localhost:8643. Les données dépendent de l'adresse (origine) : ne pas effacer le stockage d'une origine où l'utilisateur a de vraies données.

Synchronisation : ne jamais tester sur le vrai serveur. Lancer un PocketBase jetable (binaire officiel GitHub, version du serveur) sur `127.0.0.1:8099`, l'installer comme dans `pocketbase/LISEZMOI.md`, servir l'app sur un autre port (ex. 8650) et utiliser deux origines (`127.0.0.1:8650` et `localhost:8650`) pour simuler deux personnes ; l'adresse du serveur se change dans Compte → « Adresse du serveur » (ou `localStorage.setItem('serveur', JSON.stringify('http://127.0.0.1:8099'))` puis recharger : **sans `JSON.stringify`, l'adresse est ignorée et l'app parle au vrai serveur**).

## Comptes et potager partagé

Objectif : se connecter avec un compte, retrouver le potager de n'importe où, le partager avec sa compagne.

Solution retenue : **PocketBase auto-hébergé sur Coolify** (service en un clic), plutôt que Supabase (trop lourd en auto-hébergé) ou un service en ligne.

1. ✅ PocketBase déployé sur Coolify (projet « Potager », service « pocketbase ») : `https://pb.xothiques.duckdns.org`. Claude pilote Coolify par son API avec le jeton de la variable d'environnement `COOLIFY_TOKEN` (ne jamais l'afficher ni le commiter). L'utilisateur crée lui-même le compte administrateur (ne jamais lui demander ce mot de passe).
2. Fichier de collections prêt : [pocketbase/collections.json](pocketbase/collections.json), mise en place et parcours décrits dans [pocketbase/LISEZMOI.md](pocketbase/LISEZMOI.md). Testé le 2026-11-02 sur un PocketBase 0.40.6 local jetable (import, inscription par code, accès membres / inconnu, photos protégées : tout passe). L'utilisateur l'a importé sur le serveur et a ajouté le champ `invitation` et la règle d'inscription (le 2026-11-02, d'après ses messages) ; la règle de `version` des jardins, ajoutée ensuite, demande un réimport.
3. ✅ Dans l'app (`js/synchro.js`) : connexion, **création de compte uniquement avec un code d'invitation** (choix de l'utilisateur ; le tout premier compte est créé dans le tableau de bord), mise en ligne des données locales, invitation par code ou lien `#code=…`, synchronisation en direct avec copie locale hors ligne, fusion des modifications simultanées, photos. Testé le 2026-11-02 sur PocketBase local avec deux navigateurs. Les vraies données sont dans le navigateur du premier poste : c'est là qu'il faut faire « Mettre mon potager en ligne ».
4. Servir l'app en site statique (Coolify depuis ce dépôt, ou GitHub Pages) : `https://potager.xothiques.duckdns.org`.

5. Mot de passe oublié (décembre 2026) : l'app est prête (site et appli), essayée de bout en bout sur un PocketBase local avec une fausse boîte mail. Sur le vrai serveur, réglés le 2026-12-28 : nom et adresse de l'application, modèle d'e-mail en français, boîte d'envoi Gmail (port 587). Mot de passe d'application saisi par l'utilisateur, e-mail d'essai accepté par Gmail. Détails : [pocketbase/LISEZMOI.md](pocketbase/LISEZMOI.md).

Crochet serveur `pocketbase/pb_hooks/versions.pb.js` : rend atomique la vérification de version (sans lui, des enregistrements simultanés s'effacent). Installé le 2026-11-02 sur Coolify : fichier monté `/app/pb_hooks/versions.pb.js` (contenu copié du dépôt : le remettre à jour s'il change) **et cité dans le Docker Compose du service** (sans cette ligne, Coolify ne le monte pas). Contrôle : `https://pb.xothiques.duckdns.org/api/potager/crochet` → `{"versions":true}`. Vérifié sur le vrai serveur avec le compte du jardinier : sur 5 envois simultanés, 1 accepté, 4 refusés (400). La règle de version de `collections.json` n'a pas encore été réimportée sur le serveur (le crochet suffit, la règle est une sécurité en plus).

## Agent jardinier (Hermes Agent, Telegram)

But : un agent « jardinier » à qui l'utilisateur et Angélique (sa compagne) écrivent sur Telegram (texte, photos de sachets, messages vocaux) ; il lit et tient le potager, conseille (livres de jardinage en EPUB), et prévient de lui-même quand il faut (gel, chaleur, arrosage), plus un point chaque lundi à 8 h.

- Machine : VM `hermes` (SSH `hermes`, Debian 13), Hermes Agent v0.22.5, modèle Gemini 3.7 Flash (lit les images), transcription audio active, Node embarqué dans `~/.hermes/tools/node-*/bin`. Le profil existant « proxmox » ne doit pas être touché : créer un **profil séparé `jardinier`** (sa personnalité, sa mémoire, ses outils, **son propre bot Telegram** que l'utilisateur crée lui-même avec @BotFather et dont il saisit lui-même le jeton).
- Choix : groupe Telegram « Potager » (l'utilisateur, Angélique, le bot) ; alertes par tâche planifiée en mode surveillance (`hermes cron create --monitor-script`, l'agent n'est réveillé que si une alerte apparaît), pas de message entre 22 h et 7 h ; livres EPUB **uniquement sur la machine hermes**, jamais dans ce dépôt public.
- Étapes : 1. ✅ boîte à outils MCP `agent/` (voir [agent/LISEZMOI.md](agent/LISEZMOI.md)), testée sur PocketBase local ; 2. ✅ alertes (`agent/alertes.mjs`, commande `surveiller`) et point du lundi (outil `point_de_la_semaine`), consignes Hermes dans `agent/hermes/` ; 3. ✅ bibliothèque (`agent/bibliotheque.mjs`, commande `bibliotheque`, outils `chercher_dans_les_livres` et `livres`), testée avec un livre libre de droits (Courtois-Gérard, Gutenberg n° 39889) ; 4. mise en place sur hermes (`agent/hermes/installer.sh`) : ✅ profil `jardinier` (fuseau Europe/Paris, la machine est en UTC), compétence « potager », compte du jardinier dans le potager « Drancy », outils MCP, bot @jardinierxothiques_bot (répond en privé), tâches planifiées « Alertes du potager » (toutes les heures, surveillance) et « Point du lundi » (lundi 8 h), crochet PocketBase ; « Journal du potager » (toutes les 5 min, surveillance, commande `journal`) : chaque entrée écrite sur le site ou l'appli est postée dans le groupe avec ses photos (outil `photos_journal`) et un avis, installé sur hermes le 2026-11-03 et essayé avec une vraie entrée (photo de tomate : message, photo et avis). Le groupe « Potager » est devenu un supergroupe (nouvel identifiant `-1004455955360`, mis dans `TELEGRAM_HOME_CHANNEL` du `.env` du profil) : si les envois échouent avec « Group migrated to supergroup », reporter le nouvel identifiant et relancer `hermes -p jardinier gateway restart`. Reste : livres EPUB dans `hermes:~/potager-livres` puis `potager-node ~/potager/agent/potager-mcp.mjs bibliotheque`, essai complet (photo de sachet, journal, question).
- Pièges Hermes : `hermes gateway setup` sans `-p jardinier` écrit dans le profil actif ; après un changement de jeton, `hermes -p jardinier gateway restart` ; le profil par défaut de la machine est devenu « jardinier » (`hermes profile use proxmox` pour revenir) ; Hermes retouche lui-même la compétence (« Self-improvement review: Skill 'potager' patched ») et l'installateur l'écrase : comparer avec `diff` avant de la recopier et reprendre dans le dépôt ce qui est utile.
- Comptes de test : noms neutres (« Test A »), jamais un prénom.

## Appli Android (prochaine étape)

Appli Android privée (APK installé à la main, pas de Play Store) pour les téléphones d'Hugo et d'Angélique et une tablette laissée au jardin : lecture du potager (à faire, plan zoomable comme guide, graines, journal, fiches) et gestes rapides (tâche faite, récolte, photo). Pas d'ensoleillement dans l'appli ; le plan reste modifié sur le site, les rappels restent au Jardinier Telegram. Capacitor autour d'une page web qui réutilise `potager/js`. Conception et étapes : [appli/CONCEPTION.md](appli/CONCEPTION.md). Étape 1 (maquette `appli/www`) faite : les fichiers communs (dont `css/theme.css` et les polices) sont copiés par `node appli/preparer.mjs` (non suivis par git), `ecrans.js` remplace `App.rendre` par ses propres écrans ; `Synchro` expose `connexion`, `mesJardins`, `lier`, `statut`… pour elle, et émet l'évènement `synchro-statut`. Étape 2 (coquille Capacitor 8.6, `appli/android`) faite : l'APK se fabrique avec `powershell -ExecutionPolicy Bypass -File appli/construire.ps1` et arrive dans `appli/apk/mon-potager.apk` (non suivi). Le script construit hors de Documents, car l'accès contrôlé aux dossiers de Windows bloque Java 25 dans Documents : ne pas modifier ce réglage de sécurité. Les commandes Gradle se lancent hors bac à sable.

Sécurité : déconseiller d'exposer le tableau de bord Coolify sur Internet (à gérer en local, `http://IP-locale:8000`) ; seuls PocketBase et l'app doivent être publics.

## Dépôt

- GitHub : https://github.com/brisket990/potager (public, branche `main`).
- `gh` est installé et connecté sur le premier poste ; sur un autre poste, il faudra peut-être `gh auth login`.
