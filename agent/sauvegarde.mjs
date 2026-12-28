/* Copie de sauvegarde du potager : plan, graines, journal et photos, dans un dossier.
 *
 *   copie-potager-AAAA-MM-JJ.json   le potager du jour (30 derniers jours, puis une copie par mois)
 *   photos/<clé>.jpg                chaque photo du journal, une seule fois ; jamais effacée
 *
 * Pour restaurer, sur le site : Réglages → « Importer une sauvegarde », choisir la copie et les photos ensemble.
 * Ces fichiers contiennent les données du foyer : ne jamais les mettre dans le dépôt public de l'app. */
import { existsSync, mkdirSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { U } from './noyau.mjs';

const COPIE = /^copie-potager-(\d{4}-\d{2})-\d{2}\.json$/;
const JOURS_GARDES = 30;
const EXT = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp' };

// Écrit à côté puis renomme : une coupure ne laisse jamais une copie à moitié écrite.
function ecrire(fichier, donnees) { writeFileSync(fichier + '.tmp', donnees); renameSync(fichier + '.tmp', fichier); }

export async function sauvegarder(pg, dossier) {
  const racine = resolve(dossier), photos = join(racine, 'photos');
  const etat = await pg.lire();
  mkdirSync(photos, { recursive: true });
  const deja = new Set(readdirSync(photos).filter((f) => !f.endsWith('.tmp')).map((f) => f.replace(/\.\w+$/, '')));
  const cles = [...new Set(etat.journal.flatMap((e) => e.photos || []))].filter((c) => /^\w+$/.test(c));
  let nouvelles = 0;
  const manquantes = [];
  for (const cle of cles) {
    if (deja.has(cle)) continue;
    const p = await pg.photo(cle);
    if (!p) { manquantes.push(cle); continue; }
    ecrire(join(photos, cle + (EXT[p.type] || '.jpg')), p.donnees);
    nouvelles++;
  }
  const maintenant = new Date(), fichier = `copie-potager-${U.isoDate(maintenant)}.json`;
  ecrire(join(racine, fichier), JSON.stringify({ app: 'mon-potager', version: 1, exporte: maintenant.toISOString(), jardin: pg.jardin.nom, etat }));

  // Ménage : les copies des 30 derniers jours de sauvegarde, puis la première de chaque mois.
  const copies = readdirSync(racine).filter((f) => COPIE.test(f)).sort(), mois = new Set();
  copies.forEach((f, i) => {
    const m = f.match(COPIE)[1], premiere = !mois.has(m);
    mois.add(m);
    if (!premiere && i < copies.length - JOURS_GARDES) rmSync(join(racine, f));
  });
  return { fichier: join(racine, fichier), photos: cles.length - manquantes.length, nouvelles, manquantes, journal: etat.journal.length, graines: etat.graines.length };
}

// Note le passage dans le potager : Réglages l'affiche, et l'app prévient si les copies s'arrêtent.
export async function marquer(pg, nom, dossier) {
  const f = join(resolve(dossier), 'photos'), photos = existsSync(f) ? readdirSync(f).filter((x) => /^\w+\.\w+$/.test(x)).length : 0;
  await pg.modifier((etat) => { (etat.sauvegardes ||= {})[nom] = { date: new Date().toISOString(), photos }; });
}
