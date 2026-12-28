# Serveur PocketBase du potager

Adresse : https://pb.xothiques.duckdns.org (service « pocketbase » du projet « Potager » sur Coolify).

## Ce que contient `collections.json`

| Collection | Rôle |
|---|---|
| `jardins` | Un potager : nom, propriétaire, données de l'app (`donnees`, l'état JSON), `version` et `modifie_par` pour la synchronisation |
| `membres` | Qui a accès à quel jardin (`proprietaire` ou `membre`), avec le prénom affiché |
| `invitations` | Codes d'invitation : le code est l'identifiant de l'invitation (15 caractères), valable jusqu'à `expire` |
| `photos` | Photos du journal (`cle` = identifiant de la photo dans l'état), fichiers protégés |
| `copies` | Copies datées du potager, pour « Revenir en arrière » : `cle` = le jour (`2026-12-28`), `origine` = `nuit` (copie automatique) ou `avant` (faite par le site juste avant un retour en arrière), `moment`, `donnees` (l'état), `resume` (nombres affichés dans la liste) |

Règles d'accès :
- un jardin n'est visible et modifiable que par son propriétaire et ses membres ; personne ne peut en changer le propriétaire ;
- toute modification d'un jardin doit porter une `version` plus grande que celle du serveur : un envoi basé sur une version dépassée est refusé, et l'app refusionne avant de renvoyer ;
- seul le propriétaire crée ou supprime les invitations ;
- on rejoint un jardin en créant sa fiche `membres` avec une invitation valide (non expirée) de ce jardin ;
- chacun peut quitter un jardin, le propriétaire peut retirer un membre ;
- les copies datées ne sont visibles que par le propriétaire et les membres du jardin ;
- la carte d'ensoleillement n'est pas envoyée : chaque appareil la recalcule.

## Mise en place (une seule fois)

1. **Compte administrateur** : dans Coolify, ouvrir Potager → production → pocketbase → Logs, copier le lien contenant `/_/#/pbinstal/`, remplacer `http://0.0.0.0:8080` par `https://pb.xothiques.duckdns.org`, l'ouvrir et créer le compte. Lien expiré : redémarrer le service, un nouveau lien apparaît.
2. **Importer les collections** : Settings → Import collections → « Load from JSON file » → choisir `collections.json` → **activer « Merge with the existing collections »** → Review → Confirm. Sans cette option, PocketBase supprimerait `users` et ses collections internes (erreur « The relation collection doesn't exist ») : dans « Detected changes », il ne doit y avoir aucune ligne « Deleted », seulement les 5 ajouts.
3. **Inscription seulement avec un code** : collection `users` → ⚙️ :
   - onglet Fields : « New field » → Relation, nom `invitation`, collection `invitations`, une seule valeur, non obligatoire → Save ;
   - onglet API Rules : **Create rule** = `invitation.expire > @now` → Save.

   Sans code valide, le serveur refuse donc la création d'un compte. Le compte administrateur, lui, peut toujours créer des comptes.
4. **Ton propre compte** (le premier, puisque personne ne peut encore t'inviter) : `users` → New record → e-mail, mot de passe, cocher « Verified » → Create.

Ensuite tout se fait dans l'app : créer le potager, générer un code d'invitation, et ta compagne crée son compte avec ce code.

## Mot de passe oublié

PocketBase ne garde pas les mots de passe en clair : personne ne peut « renvoyer » l'ancien, on en choisit un nouveau.

### Tout de suite, sans e-mail

- **Un compte du potager** : tableau de bord (`https://pb.xothiques.duckdns.org/_/`) → collection `users` → ouvrir la ligne du compte → cocher « Change password » → nouveau mot de passe → Save.
- **Le compte administrateur du tableau de bord** : dans Coolify → service pocketbase → Terminal, taper soi-même (à la maison : Coolify n'est pas ouvert sur Internet). Garder les apostrophes, 8 caractères minimum ; pas besoin de redémarrer, et les données ne bougent pas :

  ```bash
  /app/pocketbase superuser upsert 'ton@email.fr' 'nouveau mot de passe' --dir=/app/pb_data
  ```

### Par e-mail, depuis l'app (à régler une seule fois)

L'app propose « Mot de passe oublié ? » sur l'écran de connexion (site et appli). Pour que l'e-mail parte, le serveur doit connaître une boîte d'envoi :

1. **Boîte d'envoi** : avec Gmail, activer la validation en deux étapes puis créer un « mot de passe d'application » (https://myaccount.google.com/apppasswords). Un compte Brevo gratuit convient aussi.
2. **Tableau de bord → Settings → Mail settings** : nom et adresse de l'expéditeur, activer « Use SMTP mail server », puis serveur `smtp.gmail.com`, port `587`, identifiant = l'adresse Gmail, mot de passe = le mot de passe d'application (les autres options restent telles quelles). Save, puis « Send test email » pour vérifier.
3. **Modèle de l'e-mail** : collection `users` → ⚙️ → Options → « Default Password reset email template ». Sujet : `Mon potager : nouveau mot de passe`. Contenu :

```html
<p>Bonjour,</p>
<p>Voici le lien pour choisir un nouveau mot de passe pour ton potager :</p>
<p><a href="https://brisket990.github.io/potager/potager/#mdp={TOKEN}">Choisir un nouveau mot de passe</a></p>
<p>Il ne fonctionne qu'une fois et pendant un temps limité. Si tu n'as rien demandé, ignore cet e-mail : ton mot de passe ne change pas.</p>
```

Si l'app change d'adresse, corriger le lien ; la fin `#mdp={TOKEN}` doit rester telle quelle. Sans cette étape, l'e-mail contient le lien d'origine de PocketBase, vers sa propre page en anglais.

Le serveur répond toujours « d'accord », même si l'adresse n'a pas de compte ou si l'envoi échoue (pour ne pas révéler qui a un compte) : en cas de doute, regarder Logs dans le tableau de bord. Deux demandes à moins de deux minutes d'intervalle n'envoient qu'un seul e-mail.

## Crochet `pb_hooks/versions.pb.js`

La règle d'accès vérifie la version, mais pas de façon atomique : deux enregistrements envoyés au même instant avec la même version passeraient tous les deux, et le second effacerait le premier (testé : 21 ajouts perdus sur 48 avec 8 écritures en parallèle ; aucun avec le crochet). Le crochet refait la vérification dans la transaction d'écriture et répond 400 (`data.version = "version_depassee"`) ; l'app et l'agent relisent alors et refusionnent.

Sur Coolify : ajouter le fichier (Persistent Storage → Files, ou API `POST /services/{uuid}/storages` avec `type: file`, `mount_path: /app/pb_hooks/versions.pb.js`, `content`), **puis le citer dans le Docker Compose du service**, sinon il n'est pas monté (« Service volume mounts are read-only here ») :

```yaml
    volumes:
      - 'pocketbase-data:/app/pb_data'
      - 'pocketbase-hooks:/app/pb_hooks'
      - './app/pb_hooks/versions.pb.js:/app/pb_hooks/versions.pb.js'
```

Puis arrêter et redémarrer le service. Vérification : https://pb.xothiques.duckdns.org/api/potager/crochet doit répondre `{"versions":true}`.

## Mettre à jour un serveur déjà installé

Quand `collections.json` change, le réimporter comme à l'étape 2 (avec « Merge with the existing collections » activé) : « Detected changes » doit montrer seulement des collections modifiées (« Changed »), aucune « Deleted ». Les données ne sont pas touchées.

Décembre 2026 : ajout de `copies` (« Added »), et règle de `jardins` sur la version (« Changed ») si elle n'avait pas encore été réimportée. Tant que `copies` manque, le reste de l'app marche normalement et « Revenir en arrière » l'explique.

## Parcours dans l'app (`potager/js/synchro.js`)

- Synchronisation : `jardins.donnees` contient tout l'état de l'app sauf la saison affichée (propre à chaque appareil). Chaque envoi fait `version + 1` ; en cas de modifications des deux côtés, fusion à trois (dernier état commun, cet appareil, serveur), élément par élément pour les listes avec `id`. Les changements des autres arrivent en direct (abonnement temps réel à `jardins/<id>`).
- Retour en arrière (`copies.js`) : liste de `copies`, comparaison avec l'état actuel, copie `avant` obligatoire, puis remplacement des parties choisies (plan, graines et achats, journal, lieu et réglages) et envoi comme une modification ordinaire. Les copies de nuit viennent de `agent/sauvegarde.mjs` : 30 dernières, puis une par mois ; les copies `avant` sont effacées après 60 jours.
- Photos : envoyées dans `photos` (`cle` = identifiant de la photo dans le journal), téléchargées à l'affichage sur les autres appareils.
- Lien d'invitation : `…/#code=<code>` ouvre directement le formulaire d'inscription avec le code.
- Inscription : `users` créé avec `email`, `password`, `passwordConfirm`, `invitation` = code ; puis connexion ; puis création de la fiche `membres` (`role: "membre"`, `invitation` = code, `jardin` = le jardin de l'invitation).
- Création d'un potager : `jardins` (`proprietaire` = soi), puis `membres` (`role: "proprietaire"`).
- Invitation : `invitations` (`jardin`, `nom_jardin`, `cree_par` = soi, `expire` = dans 7 jours) ; le code à transmettre est l'`id` de l'invitation.
