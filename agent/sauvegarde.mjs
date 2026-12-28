/* Copie de sauvegarde du potager : plan, graines, journal et photos, dans un dossier.
 *
 *   copie-potager-AAAA-MM-JJ.json   le potager du jour (30 derniers jours, puis une copie par mois)
 *   photos/<clé>.jpg                chaque photo du journal, une seule fois ; jamais effacée
 *
 * Les copies sont aussi rangées sur le serveur (collection « copies »), d'où le site les propose dans
 * Réglages → « Revenir en arrière ». Si le serveur est perdu : Réglages → « Importer une sauvegarde »,
 * en choisissant la copie et les photos ensemble.
 * Ces fichiers contiennent les données du foyer : ne jamais les mettre dans le dépôt public de l'app. */
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { U } from './noyau.mjs';

const COPIE = /^copie-potager-(\d{4}-\d{2}-\d{2})\.json$/;
const JOURS_GARDES = 30, JOURS_AVANT = 60; // JOURS_AVANT : copies faites par le site juste avant un retour en arrière
const EXT = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp' };

// Écrit à côté puis renomme : une coupure ne laisse jamais une copie à moitié écrite.
function ecrire(fichier, donnees) { writeFileSync(fichier + '.tmp', donnees); renameSync(fichier + '.tmp', fichier); }

// Jours à garder : les 30 dernières copies, puis la première de chaque mois.
function aGarder(jours) {
  const l = [...new Set(jours)].sort(), mois = new Set();
  return new Set(l.filter((j, i) => {
    const m = j.slice(0, 7), premiere = !mois.has(m);
    mois.add(m);
    return premiere || i >= l.length - JOURS_GARDES;
  }));
}

export async function sauvegarder(pg, dossier) {
  const racine = resolve(dossier), photos = join(racine, 'photos');
  const etat = await pg.lire();
  mkdirSync(photos, { recursive: true });
  const deja = new Map(readdirSync(photos).filter((f) => /^\w+\.\w+$/.test(f) && !f.endsWith('.tmp')).map((f) => [f.replace(/\.\w+$/, ''), f]));
  const surServeur = new Set((await pg.tout('photos', 'cle')).map((p) => p.cle));
  const cles = [...new Set(etat.journal.flatMap((e) => e.photos || []))].filter((c) => /^\w+$/.test(c));
  let nouvelles = 0, remises = 0;
  const manquantes = [];
  for (const cle of cles) {
    if (deja.has(cle)) {
      // Entrée du journal revenue après un retour en arrière, alors que sa photo avait été supprimée du serveur.
      if (!surServeur.has(cle)) { await pg.envoyerPhoto(join(photos, deja.get(cle)), cle); remises++; }
      continue;
    }
    const p = surServeur.has(cle) ? await pg.photo(cle) : null;
    if (!p) { manquantes.push(cle); continue; }
    ecrire(join(photos, cle + (EXT[p.type] || '.jpg')), p.donnees);
    nouvelles++;
  }
  const maintenant = new Date(), fichier = `copie-potager-${U.isoDate(maintenant)}.json`;
  ecrire(join(racine, fichier), JSON.stringify({ app: 'mon-potager', version: 1, exporte: maintenant.toISOString(), jardin: pg.jardin.nom, etat }));

  const copies = readdirSync(racine).filter((f) => COPIE.test(f)), garder = aGarder(copies.map((f) => f.match(COPIE)[1]));
  for (const f of copies) if (!garder.has(f.match(COPIE)[1])) rmSync(join(racine, f));

  // Sur le serveur, pour « Revenir en arrière ». Un échec ici n'enlève rien à la copie du dossier.
  let ranger;
  try { ranger = await rangerSurServeur(pg, racine); } catch (e) { ranger = { erreur: e.status === 404 ? 'collection « copies » absente' : e.message }; }
  return { ranger, remises, fichier: join(racine, fichier), photos: cles.length - manquantes.length, nouvelles, manquantes, journal: etat.journal.length, graines: etat.graines.length };
}

// Recopie sur le serveur les jours du dossier qui y manquent (et celui d'aujourd'hui, à jour), puis fait le ménage.
async function rangerSurServeur(pg, racine) {
  const fiches = await pg.tout('copies', 'id,cle,origine,moment'), nuits = new Map(fiches.filter((c) => c.origine === 'nuit').map((c) => [c.cle, c]));
  const jours = readdirSync(racine).filter((f) => COPIE.test(f)).map((f) => f.match(COPIE)[1]), garder = aGarder([...jours, ...nuits.keys()]);
  const ajd = U.isoDate(new Date());
  let ajoutees = 0;
  for (const jour of jours) {
    if (!garder.has(jour) || (nuits.has(jour) && jour !== ajd)) continue;
    const c = JSON.parse(readFileSync(join(racine, `copie-potager-${jour}.json`), 'utf8'));
    if (c.app !== 'mon-potager' || !c.etat) continue;
    const { annee, ...donnees } = c.etat; // la saison affichée est propre à chaque appareil
    const corps = { moment: c.exporte, donnees, resume: resumer(donnees) };
    if (nuits.has(jour)) await pg.api('PATCH', '/api/collections/copies/records/' + nuits.get(jour).id, corps);
    else { await pg.api('POST', '/api/collections/copies/records', { ...corps, jardin: pg.jardin.id, cle: jour, origine: 'nuit', cree_par: pg.moi() }); ajoutees++; }
  }
  const limite = Date.now() - JOURS_AVANT * U.JOUR;
  for (const c of fiches) {
    const vieille = c.origine === 'nuit' ? !garder.has(c.cle) : new Date(c.moment.replace(' ', 'T')) < limite;
    if (vieille) await pg.api('DELETE', '/api/collections/copies/records/' + c.id);
  }
  return { ajoutees, dates: garder.size };
}
// Même résumé que Synchro.garderCopie (site).
const resumer = (d) => ({ plan: Object.values(d.plans || {}).reduce((n, p) => n + (p.objets || []).length, 0), graines: (d.graines || []).length, journal: (d.journal || []).length });

// Note le passage dans le potager : Réglages l'affiche, et l'app prévient si les copies s'arrêtent.
export async function marquer(pg, nom, dossier) {
  const f = join(resolve(dossier), 'photos'), photos = existsSync(f) ? readdirSync(f).filter((x) => /^\w+\.\w+$/.test(x)).length : 0;
  await pg.modifier((etat) => { (etat.sauvegardes ||= {})[nom] = { date: new Date().toISOString(), photos }; });
}
