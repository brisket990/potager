/* Terrain : import de la parcelle cadastrale, calcul et affichage de l'ensoleillement. */
(function () {
  const { h, fmtDate, MOIS } = U;
  const RAD = Math.PI / 180;
  const KY = 110574;

  // ---------- Parcelle ----------
  function contoursLocaux(geo) {
    if (!geo) return [];
    return geo.parcelles.flatMap((p) => p.anneaux.map((a) => a.map(([lon, lat]) => Soleil.versLocal(geo, lat, lon))));
  }

  function appliquerParcelles(parcelles, adresse) {
    const pts = parcelles.flatMap((p) => p.anneaux.flat());
    const lons = pts.map((p) => p[0]), lats = pts.map((p) => p[1]);
    const latMax = Math.max(...lats), latMin = Math.min(...lats), lonMin = Math.min(...lons), lonMax = Math.max(...lons);
    const kx = 111320 * Math.cos(latMax * RAD);
    const marge = 2;
    const geo = { origine: { lat: latMax + marge / KY, lon: lonMin - marge / kx }, parcelles, adresse };
    const ancien = App.etat.geo;
    App.etat.geo = geo;
    App.etat.jardin = {
      largeur: Math.ceil(((lonMax - lonMin) * kx + 2 * marge) * 2) / 2,
      hauteur: Math.ceil(((latMax - latMin) * KY + 2 * marge) * 2) / 2,
    };
    if (!App.etat.lieu) {
      App.etat.lieu = { nom: parcelles[0].commune || 'Ma parcelle', detail: adresse || '', lat: (latMax + latMin) / 2, lon: (lonMin + lonMax) / 2 };
      App.chargerMeteo().then(() => App.rendre());
    }
    App.soleil = null;
    App.sauver();
    const objets = Object.values(App.etat.plans).some((p) => p.objets.length);
    App.rendre();
    App.toast(ancien && objets ? 'Parcelle mise à jour. Vérifie la position de tes bacs par rapport au nouveau contour.' : 'Parcelle importée. Dessine maintenant bâtiments, clôtures et arbres (section Ombre) avec leur hauteur : la photo aérienne (Fond) aide à les placer.');
    App.etat.fond = { type: 'photo', opacite: (App.etat.fond || {}).opacite ?? 0.85 };
    App.sauver();
    App.rendre();
  }

  function modalParcelle() {
    const trouvees = (App.etat.geo && App.etat.geo.parcelles.slice()) || [];
    let adresse = App.etat.geo && App.etat.geo.adresse;
    const liste = h('ul', { class: 'liste-parcelles' });
    const majListe = () => {
      liste.replaceChildren(...(trouvees.length ? trouvees.map((p, i) => h('li', {},
        h('strong', {}, `${p.commune} – section ${p.section.replace(/^0+/, '')} n° ${Number(p.numero)}`), ` · ${p.surface} m²`,
        h('button', { class: 'bouton-icone', 'aria-label': 'Retirer', onclick: () => { trouvees.splice(i, 1); majListe(); } }, '✕')))
        : [h('li', { class: 'vide' }, 'Aucune parcelle choisie.')]));
      valider.disabled = !trouvees.length;
    };
    const ajouter = (p) => {
      if (!p) { App.toast('Aucune parcelle trouvée ici.', true); return; }
      if (!trouvees.some((x) => x.idu === p.idu)) trouvees.push(p);
      majListe();
    };

    // Par adresse
    const champAdr = h('input', { type: 'search', placeholder: 'ex. 12 rue des Lilas, 69100 Villeurbanne', 'aria-label': 'Adresse' });
    const resAdr = h('ul', { class: 'resultats-lieu' });
    const chercherAdr = async () => {
      if (!champAdr.value.trim()) return;
      resAdr.replaceChildren(h('li', { class: 'note' }, 'Recherche…'));
      try {
        const r = await Soleil.chercherAdresse(champAdr.value.trim());
        resAdr.replaceChildren(...(r.length ? r.map((a) => h('li', {}, h('button', { class: 'lien', onclick: async () => {
          resAdr.replaceChildren(h('li', { class: 'note' }, 'Recherche de la parcelle…'));
          try { adresse = a.label; ajouter(await Soleil.parcelleAuPoint(a.lat, a.lon)); resAdr.replaceChildren(); } catch (e) { resAdr.replaceChildren(h('li', { class: 'alerte' }, e.message)); }
        } }, a.label))) : [h('li', { class: 'note' }, 'Adresse introuvable.')]));
      } catch (e) { resAdr.replaceChildren(h('li', { class: 'alerte' }, e.message)); }
    };
    champAdr.addEventListener('keydown', (e) => { if (e.key === 'Enter') chercherAdr(); });

    // Par référence cadastrale
    const champCommune = h('input', { type: 'search', placeholder: 'Commune', 'aria-label': 'Commune' });
    const resCommune = h('ul', { class: 'resultats-lieu' });
    let codeInsee = null;
    const champSection = h('input', { placeholder: 'Section (ex. AB)', maxlength: 2, class: 'court', 'aria-label': 'Section' });
    const champNumero = h('input', { placeholder: 'N° (ex. 123)', type: 'number', min: 1, class: 'court', 'aria-label': 'Numéro de parcelle' });
    champCommune.addEventListener('keydown', async (e) => {
      if (e.key !== 'Enter' || !champCommune.value.trim()) return;
      try {
        const r = await Soleil.chercherCommune(champCommune.value.trim());
        resCommune.replaceChildren(...r.map((c) => h('li', {}, h('button', { class: 'lien', onclick: () => { codeInsee = c.citycode; champCommune.value = c.label; resCommune.replaceChildren(); } }, c.label))));
      } catch (err) { resCommune.replaceChildren(h('li', { class: 'alerte' }, err.message)); }
    });
    const chercherRef = async () => {
      if (!codeInsee) { App.toast('Choisis d\'abord la commune (Entrée pour chercher).', true); return; }
      if (!champSection.value || !champNumero.value) { App.toast('Indique la section et le numéro.', true); return; }
      try { ajouter(await Soleil.parcelleParReference(codeInsee, champSection.value, champNumero.value)); } catch (e) { App.toast(e.message, true); }
    };

    const valider = h('button', { class: 'bouton primaire', disabled: true, onclick: () => { fermer(); appliquerParcelles(trouvees, adresse); } }, 'Utiliser ces parcelles');
    const contenu = h('div', { class: 'modal-parcelle' },
      h('p', { class: 'note' }, "Le contour officiel de ton terrain sert à donner au plan sa vraie forme et son orientation (nord en haut), indispensable pour calculer les ombres, et à afficher la photo aérienne pour placer tes bâtiments et arbres. Tu peux ajouter plusieurs parcelles si ton jardin en couvre plusieurs."),
      h('h3', {}, 'Par adresse'),
      h('div', { class: 'ligne-champ' }, champAdr, h('button', { class: 'bouton', onclick: chercherAdr }, 'Chercher')), resAdr,
      h('h3', {}, 'Ou par référence cadastrale'),
      h('p', { class: 'note' }, 'Elle figure sur ton avis de taxe foncière ou sur cadastre.gouv.fr.'),
      champCommune, resCommune,
      h('div', { class: 'ligne-champ' }, champSection, champNumero, h('button', { class: 'bouton', onclick: chercherRef }, 'Ajouter')),
      h('h3', {}, 'Parcelles choisies'), liste,
      h('div', { class: 'boutons' }, valider));
    majListe();
    const fermer = App.modal('Ma parcelle cadastrale', contenu, true);
  }

  // ---------- Calcul ----------
  let calculEnCours = false;
  const origineCalcul = () => App.etat.geo || (App.etat.lieu ? { origine: { lat: App.etat.lieu.lat, lon: App.etat.lieu.lon }, parcelles: [] } : null);
  const cleActuelle = () => Soleil.cleCalcul(origineCalcul(), App.plan().objets, App.etat.jardin);
  const aJour = () => !!(App.soleil && App.soleil.cle === cleActuelle());

  // discret : sans message ni reconstruction de la page (calcul lancé tout seul quand on choisit une plante).
  // Renvoie vrai si la carte vient d'être calculée.
  async function calculerSoleil({ discret = false } = {}) {
    if (calculEnCours) return false;
    const geo = origineCalcul();
    if (!geo) { App.toast('Définis ton lieu ou ta parcelle avant de calculer l\'ensoleillement.', true); return false; }
    calculEnCours = true;
    const barre = h('div', { class: 'progression' }, h('div', { class: 'progression-texte' }, 'Calcul de la course du soleil et des ombres…'), h('div', { class: 'progression-barre' }, h('span')));
    document.body.append(barre);
    try {
      const res = await Soleil.calculer({
        geo, objets: App.plan().objets, jardin: App.etat.jardin,
        progression: (f) => { barre.querySelector('span').style.width = Math.round(f * 100) + '%'; },
      });
      res.cle = cleActuelle();
      res.nbObstacles = App.plan().objets.filter((o) => Soleil.OBSTACLES[o.t]).length;
      App.soleil = res;
      imagesCache.clear();
      aptitudes.clear();
      emplacements.clear();
      await U.photos.ecrire('grille:soleil', res);
      if (discret) return true;
      App.rendre();
      App.toast(res.nbObstacles ? `Ensoleillement calculé avec ${res.nbObstacles} obstacle${res.nbObstacles > 1 ? 's' : ''}.` : "Ensoleillement calculé, mais sans aucun obstacle dessiné : tout le jardin est au plein soleil. Ajoute bâtiments, clôtures et arbres (section Ombre).");
      return true;
    } catch (e) {
      App.toast('Calcul impossible : ' + e.message, true);
      return false;
    } finally {
      barre.remove();
      calculEnCours = false;
    }
  }

  // Au choix d'une plante : carte calculée si elle manque, ou recalculée si des obstacles ont changé.
  const preparerSoleil = async () => (aJour() || !origineCalcul() ? false : calculerSoleil({ discret: true }));

  async function chargerCache() {
    try {
      U.photos.supprimer('grille:hauteurs').catch(() => {}); // ancienne version (LiDAR)
      const sol = await U.photos.lire('grille:soleil');
      App.soleil = sol && sol.cle && sol.cle.startsWith('v2#') ? sol : null;
    } catch { /* pas de cache */ }
  }

  // ---------- Affichage ----------
  const ECHELLE = [[0, [59, 74, 107]], [2, [94, 111, 163]], [4, [140, 170, 190]], [6, [246, 216, 96]], [8, [244, 166, 42]], [10, [232, 89, 12]]];
  function couleur(hres) {
    for (let i = 1; i < ECHELLE.length; i++) {
      if (hres <= ECHELLE[i][0]) {
        const [a, ca] = ECHELLE[i - 1], [b, cb] = ECHELLE[i];
        const f = (hres - a) / (b - a);
        return ca.map((c, k) => Math.round(c + (cb[k] - c) * f));
      }
    }
    return ECHELLE[ECHELLE.length - 1][1];
  }
  const imagesCache = new Map();
  // mois = 0..11, ou null pour la moyenne d'avril à septembre.
  function image(mois) {
    const sol = App.soleil;
    if (!sol) return null;
    const cle = sol.calcule + ':' + mois;
    if (imagesCache.has(cle)) return imagesCache.get(cle);
    const c = document.createElement('canvas');
    c.width = sol.nx; c.height = sol.ny;
    const ctx = c.getContext('2d');
    const img = ctx.createImageData(sol.nx, sol.ny);
    const liste = mois == null ? [3, 4, 5, 6, 7, 8] : [mois];
    for (let k = 0; k < sol.nx * sol.ny; k++) {
      let v = 0;
      for (const m of liste) v += sol.mois[m][k];
      const [r, g, b] = couleur(v / liste.length);
      img.data.set([r, g, b, 255], k * 4);
    }
    ctx.putImageData(img, 0, 0);
    const url = c.toDataURL();
    imagesCache.set(cle, url);
    return url;
  }

  function legende() {
    return h('div', { class: 'legende-soleil' }, h('span', {}, 'Soleil direct / jour : '),
      [0, 2, 4, 6, 8, 10].map((v) => h('span', { class: 'case' }, h('span', { class: 'pastille', style: { background: `rgb(${couleur(v).join(',')})` } }), v === 10 ? '10 h+' : `${v} h`)));
  }

  // Petite courbe des heures de soleil semaine par semaine sur la durée de la culture.
  function courbeCulture(p, men, occ, v) {
    const S = (t, a, ...e) => h('svg:' + t, a, ...e);
    const pts = Soleil.courbe(men, occ.debut, occ.fin);
    if (pts.length < 2) return null;
    const W = 270, H = 96, mg = { g: 26, d: 6, h: 8, b: 18 };
    const hMax = Math.max(12, ...pts.map((x) => x.h));
    const X = (d) => mg.g + ((d - occ.debut) / (occ.fin - occ.debut)) * (W - mg.g - mg.d);
    const Y = (v2) => H - mg.b - (v2 / hMax) * (H - mg.h - mg.b);
    const svg = S('svg', { viewBox: `0 0 ${W} ${H}`, class: 'courbe-soleil', role: 'img', 'aria-label': `Heures de soleil par jour de ${fmtDate(occ.debut)} à ${fmtDate(occ.fin)}` });
    if (v) svg.append(S('rect', { x: X(v.crit.debut), y: mg.h, width: Math.max(1, X(v.crit.fin) - X(v.crit.debut)), height: H - mg.h - mg.b, fill: 'rgba(246,216,96,0.18)' }));
    for (const t of [0, 4, 8, 12]) {
      if (t > hMax) continue;
      svg.append(S('line', { x1: mg.g, x2: W - mg.d, y1: Y(t), y2: Y(t), stroke: '#e3e6dc', 'stroke-width': 1 }));
      svg.append(S('text', { x: mg.g - 4, y: Y(t) + 3, 'text-anchor': 'end', class: 'axe' }, `${t}h`));
    }
    svg.append(S('line', { x1: mg.g, x2: W - mg.d, y1: Y(p.soleil), y2: Y(p.soleil), stroke: '#c62828', 'stroke-width': 1.2, 'stroke-dasharray': '4 3' }));
    svg.append(S('text', { x: W - mg.d, y: Y(p.soleil) - 3, 'text-anchor': 'end', class: 'axe rouge' }, `besoin ${p.soleil} h`));
    svg.append(S('polyline', { points: pts.map((x) => `${X(x.date)},${Y(x.h)}`).join(' '), fill: 'none', stroke: '#e08a00', 'stroke-width': 2, 'stroke-linejoin': 'round' }));
    for (const x of pts) if (x.h < p.soleil - 1) svg.append(S('circle', { cx: X(x.date), cy: Y(x.h), r: 2.5, fill: '#c62828' }));
    // Repères de mois
    for (let d = new Date(occ.debut.getFullYear(), occ.debut.getMonth() + 1, 1); d < occ.fin; d = new Date(d.getFullYear(), d.getMonth() + 1, 1)) {
      svg.append(S('text', { x: X(d), y: H - 5, 'text-anchor': 'middle', class: 'axe' }, MOIS[d.getMonth()].replace('.', '')));
    }
    return svg;
  }

  const heuresTxt = (v) => v.toFixed(1).replace('.', ',') + ' h';

  // Verdict de soleil d'une plante posée dans un rectangle du plan (rect.pid = la plante), abri compris.
  function verdictDe(p, rect, objets, annee) {
    if (!App.soleil) return null;
    const occ = App.occupation(rect, objets, annee);
    if (!occ) return null;
    const men = Soleil.mensuel(App.soleil, rect);
    const v = Soleil.verdict(p, men, occ, Calendrier.fenetres(p, App.ctx, annee, App.decalage(rect, objets)));
    return v && { ...v, men, occ };
  }

  function blocVerdict(p, rect, objets, annee) {
    const v = verdictDe(p, rect, objets, annee);
    if (!v) return null;
    const { men, occ } = v;
    const txt = {
      ok: [Icone('ok', 16), ` Assez de soleil : ${v.moyenne.toFixed(1).replace('.', ',')} h/jour en moyenne pendant ${v.crit.texte} (besoin ${v.besoin} h).`],
      juste: `🟠 Juste : ${v.moyenne.toFixed(1).replace('.', ',')} h/jour pendant ${v.crit.texte} pour un besoin de ${v.besoin} h. Ça poussera, avec une récolte plus faible.`,
      insuffisant: [Icone('alerte', 16), ` Pas assez de soleil : ${v.moyenne.toFixed(1).replace('.', ',')} h/jour pendant ${v.crit.texte} pour un besoin de ${v.besoin} h.`],
    }[v.niveau];
    const faibles = v.faibles.length && v.niveau !== 'ok' ? ` Semaines trop sombres : ${fmtDate(v.faibles[0].date)} → ${fmtDate(v.faibles[v.faibles.length - 1].date).replace(/\.$/, '')}.` : '';
    return h('div', { class: 'bloc-soleil' },
      h('h4', {}, [Icone('soleil', 16), ' Ensoleillement']),
      courbeCulture(p, men, occ, v),
      h('p', { class: 'verdict verdict-' + v.niveau }, txt, faibles),
      v.trop ? h('p', { class: 'note' }, 'Un peu d\'ombre l\'après-midi en plein été lui éviterait de monter en graines.') : null,
      !aJour() ? h('p', { class: 'note' }, 'Carte à recalculer (obstacles modifiés).') : null);
  }

  // ---------- Où mettre une plante : avis donné dès qu'on la choisit ----------
  const CONTENANTS = { bac: 'Bac', pot: 'Pot', serre: 'Serre', tunnel: 'Tunnel', chassis: 'Châssis' };
  // Verdict dans chaque bac, pot et abri du plan, du plus au moins ensoleillé.
  function lieuxPour(p, annee) {
    const objs = App.plan().objets, tous = objs.filter((o) => CONTENANTS[o.t]);
    const nomDe = (o) => o.nom || CONTENANTS[o.t];
    return tous.map((o) => {
      const memes = tous.filter((x) => nomDe(x) === nomDe(o));
      const v = verdictDe(p, { x: o.x, y: o.y, w: o.w, h: o.h, rot: o.rot, t: 'plante', pid: p.id }, objs, annee);
      return v && { o, nom: nomDe(o) + (memes.length > 1 ? ` ${memes.indexOf(o) + 1}` : ''), niveau: v.niveau, heures: v.moyenne };
    }).filter(Boolean).sort((a, b) => ORDRE_NIVEAU[a.niveau] - ORDRE_NIVEAU[b.niveau] || b.heures - a.heures);
  }
  const ORDRE_NIVEAU = { ok: 0, juste: 1, insuffisant: 2 };

  // Part du terrain (hors obstacles et hors parcelle) où la plante a assez de soleil, de 0 à 1.
  function partTerrain(p, annee) {
    const a = aptitude(p, annee);
    const obstacles = App.plan().objets.filter((o) => Soleil.OBSTACLES[o.t]), anneaux = contoursLocaux(App.etat.geo);
    let libres = 0, bons = 0;
    for (let k = 0; k < a.heures.length; k++) {
      const x = ((k % a.nx) + 0.5) * a.pas, y = (Math.floor(k / a.nx) + 0.5) * a.pas;
      if (obstacles.some((o) => G.dedans([x, y], o)) || (anneaux.length && !anneaux.some((r) => Soleil.dansPolygone(x, y, r)))) continue;
      libres++;
      if (a.heures[k] >= a.besoin) bons++;
    }
    return libres ? bons / libres : 0;
  }
  const pourcent = (part) => (part >= 0.995 ? 'tout le terrain' : part < 0.01 ? 'moins de 1 % du terrain' : `environ ${Math.round(part * 100)} % du terrain`);

  // La réponse en une phrase : { niveau, texte, lieux, part }, ou null sans carte de soleil.
  function avisSoleil(p, annee) {
    if (!App.soleil) return null;
    const lieux = lieuxPour(p, annee), part = partTerrain(p, annee);
    const noms = (n) => lieux.filter((l) => l.niveau === n).map((l) => l.nom);
    const liste = (l) => l.slice(0, 4).join(', ') + (l.length > 4 ? ` et ${l.length - 4} autre${l.length > 5 ? 's' : ''}` : '');
    if (!lieux.length) {
      return part > 0 ? { niveau: 'ok', texte: `assez de soleil sur ${pourcent(part)}.`, lieux, part }
        : { niveau: 'insuffisant', texte: `aucun endroit du terrain ne lui donne ses ${p.soleil} h de soleil.`, lieux, part };
    }
    const ok = noms('ok'), juste = noms('juste'), non = noms('insuffisant'), mieux = lieux[0];
    if (ok.length === lieux.length) return { niveau: 'ok', texte: ok.length > 1 ? `assez de soleil dans tes ${ok.length} emplacements.` : `assez de soleil dans ton emplacement (${ok[0]}).`, lieux, part };
    if (ok.length) {
      return { niveau: 'ok', lieux, part, court: `assez de soleil dans ${ok.length} emplacement${ok.length > 1 ? 's' : ''} sur ${lieux.length}.`, texte: `assez de soleil dans : ${liste(ok)}.` + (juste.length ? ` Un peu juste : ${liste(juste)}.` : '') + (non.length ? ` Pas assez : ${liste(non)}.` : '') };
    }
    const auMieux = `au mieux ${mieux.nom}, ${heuresTxt(mieux.heures)} par jour pour ${p.soleil} h conseillées.`;
    return { niveau: mieux.niveau, lieux, part, texte: (mieux.niveau === 'juste' ? 'soleil un peu juste, ' : 'pas assez de soleil dans tes emplacements, ') + auMieux };
  }

  // Meilleur niveau parmi les bacs, pots et abris, pour signaler dans la liste les plantes qui manqueraient de soleil.
  const niveauxPlantes = new Map();
  function niveauxListe(plantes, annee) {
    const objs = App.plan().objets;
    if (!App.soleil || !objs.some((o) => CONTENANTS[o.t])) return () => null;
    const base = `${App.soleil.calcule}:${annee}:${App.etat.risque}:` + JSON.stringify(objs.filter((o) => CONTENANTS[o.t]).map((o) => [o.t, o.x, o.y, o.w, o.h, o.rot || 0]));
    if (niveauxPlantes.base !== base) { niveauxPlantes.clear(); niveauxPlantes.base = base; }
    return (p) => {
      const cle = p.perso ? p.id + JSON.stringify(p.dates) : p.id;
      if (!niveauxPlantes.has(cle)) niveauxPlantes.set(cle, (lieuxPour(p, annee)[0] || {}).niveau || null);
      return niveauxPlantes.get(cle);
    };
  }

  const sansObstacle = () => !App.plan().objets.some((o) => Soleil.OBSTACLES[o.t]);
  const NIVEAU_TXT = { ok: 'assez', juste: 'un peu juste', insuffisant: 'pas assez' };
  // Bloc « Aura-t-elle assez de soleil ? » (panneau du plan et fiche de culture).
  function blocOuPlanter(p, annee) {
    const avis = avisSoleil(p, annee);
    if (!avis) return null;
    const MAX = 12, phrase = avis.court || avis.texte;
    return h('div', { class: 'bloc-soleil' },
      h('h4', {}, [Icone('soleil', 16), ' Aura-t-elle assez de soleil ?']),
      h('p', { class: 'verdict verdict-' + avis.niveau }, avis.niveau === 'ok' ? Icone('ok', 16) : Icone('alerte', 16), ' ' + phrase[0].toUpperCase() + phrase.slice(1)),
      avis.lieux.length ? h('ul', { class: 'liste-soleil' }, avis.lieux.slice(0, MAX).map((l) => h('li', {},
        h('span', {}, l.nom), h('span', { class: 'heures' }, heuresTxt(l.heures)), h('span', { class: 'niveau soleil-' + l.niveau }, l.niveau !== 'ok' && l.heures >= p.soleil ? 'juste par moments' : NIVEAU_TXT[l.niveau])))) : null,
      avis.lieux.length > MAX ? h('p', { class: 'note' }, `Et ${avis.lieux.length - MAX} autres, moins ensoleillés.`) : null,
      h('p', { class: 'note' }, `Il lui faut environ ${p.soleil} h de soleil direct par jour, par temps clair.`, avis.lieux.length ? ` En pleine terre : assez sur ${pourcent(avis.part)}.` : ''),
      sansObstacle() ? h('p', { class: 'verdict verdict-juste' }, "Aucun bâtiment, mur, haie ou arbre n'est dessiné : l'app croit que tout est en plein soleil. Dessine-les (section Ombre) pour une vraie réponse.") : null);
  }

  // ---------- Aptitude d'un endroit pour une plante, ou pour un abri à semis ----------
  // Même calcul que blocVerdict, case par case : heures de soleil moyennes pendant la période critique de la plante,
  // comparées à son besoin. Sous une serre, un tunnel ou un châssis, la culture est avancée (Calendrier.ABRIS) :
  // sa période critique, donc les mois qui comptent, changent. La moyenne étant linéaire dans les 12 valeurs mensuelles,
  // on calcule une fois le poids de chaque mois pour chaque décalage, puis chaque case est une simple somme pondérée.
  // Cible 'semis' : où placer un abri pour les semis de printemps (lumière de mi-février à fin avril, contre l'étiolement).
  const SEMIS = { soleil: 6, ic: '🌱', n: 'des semis sous abri' };
  const critSemis = (annee) => ({ debut: new Date(annee, 1, 15), fin: new Date(annee, 3, 30), texte: 'les semis' });
  const aptitudes = new Map();
  function aptitude(cible, annee) {
    const sol = App.soleil;
    if (!sol) return null;
    const semis = cible === 'semis', p = semis ? SEMIS : cible;
    const abris = semis ? [] : App.plan().objets.filter((o) => Calendrier.ABRIS[o.t]);
    const cle = semis ? `${sol.calcule}:semis:${annee}` : `${sol.calcule}:${p.id}:${annee}:${App.etat.risque}:${p.perso ? JSON.stringify(p.dates) : ''}:` +
      JSON.stringify(abris.map((o) => [o.t, o.x, o.y, o.w, o.h, o.rot || 0]));
    if (aptitudes.has(cle)) return aptitudes.get(cle);
    const parDecalage = new Map();
    const periode = (decal) => {
      if (!parDecalage.has(decal)) {
        const occ = semis ? null : Calendrier.occupation(p, App.ctx, annee, decal);
        const crit = semis ? critSemis(annee) : (occ && Soleil.periodeCritique(p, occ, Calendrier.fenetres(p, App.ctx, annee, decal)))
          || { debut: new Date(annee, 3, 1), fin: new Date(annee, 8, 30), texte: 'la belle saison' };
        const poids = Array.from({ length: 12 }, (_, m) => Soleil.moyennePeriode(Array.from({ length: 12 }, (__, k) => (k === m ? 1 : 0)), crit.debut, crit.fin));
        parDecalage.set(decal, { crit, poids });
      }
      return parDecalage.get(decal);
    };
    const n = sol.nx * sol.ny;
    const heures = new Float32Array(n), abriCase = new Array(n).fill(null), critCase = new Array(n);
    for (let k = 0; k < n; k++) {
      const cx = ((k % sol.nx) + 0.5) * sol.pas, cy = (Math.floor(k / sol.nx) + 0.5) * sol.pas;
      const abri = abris.length ? App.abriDe({ x: cx, y: cy, w: 0, h: 0 }, abris) : null;
      const { crit, poids } = periode(abri ? Calendrier.ABRIS[abri.t] : 0);
      let v = 0;
      for (let m = 0; m < 12; m++) if (poids[m]) v += poids[m] * sol.mois[m][k];
      heures[k] = v; abriCase[k] = abri && abri.t; critCase[k] = crit;
    }
    const c = document.createElement('canvas');
    c.width = sol.nx; c.height = sol.ny;
    const ctx = c.getContext('2d'), img = ctx.createImageData(sol.nx, sol.ny);
    for (let k = 0; k < n; k++) img.data.set(couleurAptitude(heures[k] - p.soleil), k * 4);
    ctx.putImageData(img, 0, 0);
    const res = { url: c.toDataURL(), heures, abriCase, critCase, besoin: p.soleil, nx: sol.nx, ny: sol.ny, pas: sol.pas };
    aptitudes.set(cle, res);
    return res;
  }
  // Écart au besoin (heures) → couleur : rien quand le soleil suffit, rouge pâle quand c'est juste (seuils du verdict),
  // puis rouge de plus en plus foncé et opaque à mesure qu'il manque du soleil.
  const ROUGES = { juste: [229, 57, 53], manque: [198, 40, 40], sombre: [120, 16, 16] };
  function couleurAptitude(ecart) {
    if (ecart >= 0) return [0, 0, 0, 0];
    if (ecart >= -1.5) return [...ROUGES.juste, 70];
    const f = Math.min(1, (-ecart - 1.5) / 3);
    return [...ROUGES.manque.map((c, i) => Math.round(c + (ROUGES.sombre[i] - c) * f)), Math.round(140 + 70 * f)];
  }
  // Ce qu'on affiche sous la souris : heures, besoin et niveau, comme le verdict d'une zone.
  function aptitudeAuPoint(p, annee, x, y) {
    const a = aptitude(p, annee);
    if (!a) return null;
    const i = Math.floor(x / a.pas), j = Math.floor(y / a.pas);
    if (i < 0 || j < 0 || i >= a.nx || j >= a.ny) return null;
    const k = j * a.nx + i, v = a.heures[k], ecart = v - a.besoin;
    const niveau = ecart >= 0 ? 'ok' : ecart >= -1.5 ? 'juste' : 'insuffisant';
    const crit = a.critCase[k];
    return { heures: v, besoin: a.besoin, niveau, periode: `${crit.texte} (${fmtDate(crit.debut)} → ${fmtDate(crit.fin)})`, abri: a.abriCase[k] };
  }
  function legendeAptitude(cible) {
    const p = cible === 'semis' ? SEMIS : cible;
    const cases = [[null, `pas de couleur : assez (${p.soleil} h et +)`], [ROUGES.juste, 'un peu juste', 0.35], [ROUGES.manque, 'pas assez'], [ROUGES.sombre, 'bien trop sombre']];
    return h('div', { class: 'legende-soleil' }, h('span', {}, `${p.ic || ''} Soleil pour ${p.n} : `),
      cases.map(([c, t, a = 1]) => h('span', { class: 'case' },
        h('span', { class: 'pastille', style: c ? { background: `rgba(${c.join(',')},${a})` } : { background: 'transparent', border: '1px solid #9aa58f' } }), t)));
  }

  // Meilleur emplacement d'un abri à semis de taille w × haut (m), dans un sens ou dans l'autre : le plus de soleil
  // au printemps, sans empiéter sur un obstacle, un autre abri, le compost ou l'eau, et dans la parcelle si elle est connue.
  const emplacements = new Map();
  function meilleurEmplacement(w, haut, annee) {
    const a = aptitude('semis', annee);
    if (!a) return null;
    const { nx, ny, pas, heures } = a;
    const genants = App.plan().objets.filter((o) => Soleil.OBSTACLES[o.t] || Calendrier.ABRIS[o.t] || o.t === 'compost' || o.t === 'eau');
    const cle = `${App.soleil.calcule}:${w}:${haut}:${annee}:${!!App.etat.geo}:` + JSON.stringify(genants.map((o) => [o.t, o.x, o.y, o.w, o.h, o.rot || 0]));
    if (emplacements.has(cle)) return emplacements.get(cle);
    const anneaux = contoursLocaux(App.etat.geo);
    // Sommes cumulées (heures, cases interdites) pour évaluer chaque position en temps constant.
    const S = new Float64Array((nx + 1) * (ny + 1)), I = new Int32Array((nx + 1) * (ny + 1));
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const cx = (i + 0.5) * pas, cy = (j + 0.5) * pas;
      const interdit = genants.some((o) => G.dedans([cx, cy], o)) || (anneaux.length && !anneaux.some((r) => Soleil.dansPolygone(cx, cy, r)));
      const k = (j + 1) * (nx + 1) + i + 1;
      S[k] = heures[j * nx + i] + S[k - 1] + S[k - nx - 1] - S[k - nx - 2];
      I[k] = (interdit ? 1 : 0) + I[k - 1] + I[k - nx - 1] - I[k - nx - 2];
    }
    const somme = (T, i, j, cw, ch) => T[(j + ch) * (nx + 1) + i + cw] - T[j * (nx + 1) + i + cw] - T[(j + ch) * (nx + 1) + i] + T[j * (nx + 1) + i];
    let meilleur = null;
    for (const [lw, lh] of w === haut ? [[w, haut]] : [[w, haut], [haut, w]]) {
      const cw = Math.max(1, Math.ceil(lw / pas - 1e-6)), ch = Math.max(1, Math.ceil(lh / pas - 1e-6)); // cases couvertes, sans dépasser du terrain
      for (let j = 0; j + ch <= ny; j++) for (let i = 0; i + cw <= nx; i++) {
        if (somme(I, i, j, cw, ch)) continue;
        const moy = somme(S, i, j, cw, ch) / (cw * ch);
        if (!meilleur || moy > meilleur.moy + 0.01) meilleur = { x: i * pas, y: j * pas, w: lw, h: lh, moy };
      }
    }
    if (emplacements.size > 20) emplacements.clear();
    emplacements.set(cle, meilleur);
    return meilleur;
  }
  // Heures de soleil moyennes d'un rectangle pendant la saison des semis (pour le tracé d'un abri).
  function soleilSemis(r, annee) {
    if (!App.soleil) return null;
    const c = critSemis(annee);
    return Soleil.moyennePeriode(Soleil.mensuel(App.soleil, r), c.debut, c.fin);
  }

  // Ombres à un instant précis : voile bleu-nuit sur ce qui est à l'ombre, léger voile doré au soleil.
  function instant(date) {
    const geo = origineCalcul();
    if (!geo) return null;
    const r = Soleil.lumiereInstant({ geo, objets: App.plan().objets, jardin: App.etat.jardin, date });
    const c = document.createElement('canvas');
    c.width = r.nx; c.height = r.ny;
    const ctx = c.getContext('2d'), img = ctx.createImageData(r.nx, r.ny);
    for (let k = 0; k < r.nx * r.ny; k++) {
      const v = r.lum[k];
      img.data.set([Math.round(25 + 230 * v), Math.round(35 + 185 * v), Math.round(70 + 10 * v), Math.round((1 - v) * 150 + v * 35)], k * 4);
    }
    ctx.putImageData(img, 0, 0);
    return { url: c.toDataURL(), pos: r.pos, nx: r.nx, ny: r.ny, pas: r.pas };
  }

  window.Terrain = {
    origineCalcul, instant, contoursLocaux, modalParcelle, calculerSoleil, preparerSoleil, chargerCache, aJour, image, legende, couleur, verdictDe, blocVerdict, courbeCulture,
    avisSoleil, niveauxListe, blocOuPlanter,
    aptitude, aptitudeAuPoint, legendeAptitude, meilleurEmplacement, soleilSemis, SEMIS };
})();
