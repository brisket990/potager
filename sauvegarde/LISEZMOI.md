# Copie du potager chaque nuit

Une copie du plan, des graines, du journal et des photos, chaque nuit, dans un dépôt GitHub **privé** : elle reste disponible même si le serveur de la maison tombe en panne. GitHub fait le travail tout seul, rien n'est à installer et aucun ordinateur n'a besoin de rester allumé.

## Ce que contient le dépôt privé

- `copie-potager-AAAA-MM-JJ.json` : le potager de ce jour-là. Les copies des 30 derniers jours sont gardées, puis une par mois.
- `photos/` : chaque photo du journal, une seule fois. Une photo supprimée du journal y reste.

Les copies contiennent les données du foyer (lieu, prénoms, photos) : jamais dans ce dépôt-ci, qui est public. La recette s'arrête d'elle-même si le dépôt n'est pas privé.

## Mise en place (une fois)

1. Créer un dépôt privé `potager-sauvegarde` et y mettre [copie-potager.yml](copie-potager.yml) sous `.github/workflows/copie-potager.yml`.
2. Créer un compte réservé aux copies : sur le site, Compte → « Créer un code d'invitation », puis ouvrir le lien dans une fenêtre de navigation privée et créer le compte « Sauvegarde ». Annuler ensuite le code.
3. Dans le dépôt privé, Settings → Secrets and variables → Actions → « New repository secret » : créer `POTAGER_EMAIL` puis `POTAGER_MOT_DE_PASSE` avec les identifiants de ce compte. C'est l'utilisateur qui les saisit : GitHub ne les affiche plus ensuite, et il ne faut jamais les écrire ailleurs.
4. Onglet Actions → « Copie du potager » → « Run workflow » pour faire la première copie, et vérifier qu'elle arrive.

Sur le site, Réglages → Sauvegarde affiche la date de la dernière copie. Si plus aucune copie ne passe pendant une semaine, un avertissement apparaît dans Maintenant (site) et Aujourd'hui (appli).

## Revenir en arrière

Sur le site, connecté : Réglages → Sauvegarde → « Revenir en arrière ». On choisit une date, on voit ce qui change, puis on reprend tout ou seulement le plan, les graines, le journal ou les réglages. Une copie de l'état actuel est gardée juste avant, pour pouvoir changer d'avis.

Ces dates sont rangées sur le serveur (collection `copies`, voir [pocketbase/LISEZMOI.md](../pocketbase/LISEZMOI.md)) par la copie de nuit : si une date du dépôt privé y manque, elle est ajoutée au passage suivant. Les photos supprimées du serveur entre-temps y sont remises par la copie de nuit suivante.

## Restaurer si le serveur est perdu

1. Dans le dépôt privé, « Code » → « Download ZIP », puis décompresser.
2. Sur le site, Réglages → « Importer une sauvegarde » : choisir la copie voulue **et** les photos en même temps (mettre la copie dans le dossier `photos`, puis tout sélectionner avec Ctrl+A).

Connecté, l'import remplace le potager partagé pour tous ses membres.

## Copie dans un dossier

La même commande marche sur n'importe quel ordinateur avec Node.js 20 ou plus (disque externe, dossier synchronisé…) :

```bash
node agent/potager-mcp.mjs sauvegarde /chemin/du/dossier --nom "PC du bureau"
```

Elle utilise le compte de `~/.config/potager-agent/config.json`, ou `POTAGER_EMAIL` et `POTAGER_MOT_DE_PASSE`.
