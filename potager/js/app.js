/* État de l'application, logique commune et navigation. */
(function () {
  const { h, stock, normaliser } = U;

  const VERSION = 1;
  const auj = new Date();
  const ETAT_DEFAUT = () => ({
    version: VERSION,
    lieu: null,
    risque: 0.8,
    jardin: { largeur: 10, hauteur: 8 },
    // À partir d'octobre on prépare plutôt la saison suivante.
    annee: auj.getFullYear() + (auj.getMonth() >= 9 ? 1 : 0),
    plans: {},
    graines: [],
    journal: [],
    plantesPerso: [], // plantes ajoutées à ce potager (hors catalogue), voir App.majPlantesPerso
  });

  const App = {
    etat: Object.assign(ETAT_DEFAUT(), stock.lire('potager', {})),
    climat: null,
    ctx: null,
    soleil: null,   // heures de soleil calculées (voir terrain.js)
    prev: null,
    erreurMeteo: null,
    vue: 'maintenant',
  };

  App.etatDefaut = ETAT_DEFAUT;
  App.sauver = () => {
    if (!stock.ecrire('potager', App.etat)) App.toast("Impossible d'enregistrer (stockage plein ?)", true);
    Synchro.modifie();
  };
  App.changer = (fn, rerendre = true) => { fn(App.etat); App.sauver(); if (rerendre) App.rendre(); };

  App.plan = (annee = App.etat.annee) => (App.etat.plans[annee] ||= { objets: [] });

  // ---------- Climat ----------
  App.majContexte = () => { App.ctx = Calendrier.contexte(App.climat, App.etat.risque); App.majAppris(); };
  App.chargerMeteo = async (forcer = false) => {
    if (!App.etat.lieu) { App.climat = Climat.climatParDefaut(); App.prev = null; App.majContexte(); return; }
    try {
      App.climat = await Climat.chargerClimat(App.etat.lieu, forcer);
      App.majContexte();
      App.prev = await Climat.chargerPrevisions(App.etat.lieu, forcer);
      App.erreurMeteo = null;
    } catch (e) {
      App.erreurMeteo = e.message + ' – vérifie ta connexion internet.';
    }
  };
  App.definirLieu = async (lieu) => {
    App.etat.lieu = lieu;
    App.sauver();
    App.toast('Chargement de 20 ans de météo pour ton lieu…');
    await App.chargerMeteo(true);
    App.rendre();
    if (!App.erreurMeteo) App.toast('Climat local calculé.');
  };

  // ---------- Plan : abris, voisins, rotation ----------
  const { centre, dedans, chevauche } = G;

  App.abriDe = (obj, objets) => {
    let meilleur = null;
    for (const o of objets) {
      if (Calendrier.ABRIS[o.t] && dedans(centre(obj), o) && (!meilleur || Calendrier.ABRIS[o.t] > Calendrier.ABRIS[meilleur.t])) meilleur = o;
    }
    return meilleur;
  };
  App.decalage = (obj, objets) => { const a = App.abriDe(obj, objets); return a ? Calendrier.ABRIS[a.t] : 0; };

  App.associations = (idA, idB) => ASSOCIATIONS.filter(([a, b]) => (a === idA && b === idB) || (a === idB && b === idA));
  App.associationsDe = (id) => ASSOCIATIONS.filter(([a, b]) => a === id || b === id)
    .map(([a, b, sens, niveau, note]) => ({ autre: a === id ? b : a, sens, niveau, note }));

  App.voisins = (obj, objets, marge = 0.3) => {
    const res = [];
    for (const o of objets) {
      if (o === obj || o.t !== 'plante' || o.pid === obj.pid || !chevauche(obj, o, marge)) continue;
      for (const [, , sens, niveau, note] of App.associations(obj.pid, o.pid)) res.push({ obj: o, sens, niveau, note });
    }
    return res;
  };

  // Semis, plantation et récolte d'une culture du plan. Avec une date de début choisie (succession), ses propres dates
  // remplacent toutes les périodes possibles de la plante.
  App.fenetresDe = (o, objets, annee) => {
    const p = PLANTES_PAR_ID[o.pid], segs = Calendrier.fenetres(p, App.ctx, annee, App.decalage(o, objets));
    if (!o.debut || p.per || p.perso) return segs;
    const debut = U.lireIso(o.debut), fin = App.occupation(o, objets, annee).fin, j = U.ajouterJours;
    const pose = segs.find((s) => ['pl', 'sd', 'sa'].includes(s.type) && debut >= j(s.debut, -3) && debut <= j(s.fin, 3));
    const type = pose ? pose.type : p.pl ? 'pl' : 'sd', res = [];
    const si = type === 'pl' && segs.find((s) => s.type === 'si'), pl = si && segs.find((s) => s.type === 'pl');
    if (pl) { const d = j(si.debut, Math.round((debut - pl.debut) / U.JOUR)); res.push({ type: 'si', debut: d, fin: j(d, 21) }); }
    res.push({ type, debut, fin: j(debut, 21) });
    const d0 = p.dtm[0] + Calendrier.ajustement(App.ctx, p, annee).recolte;
    const rec = type === 'sa' && p.hvSa ? segs.filter((s) => s.type === 'rec').pop().debut
      : j(debut, type === 'pl' && !p.dp ? Math.round(d0 / 2) : type === 'sa' && p.dp && !p.hvSa ? d0 + 35 : d0);
    res.push({ type: 'rec', debut: rec < fin ? rec : fin, fin });
    return res;
  };

  // ---------- Emplacements (bacs, pots, abris) ----------
  App.LIEUX = { bac: 'Bac', pot: 'Pot', serre: 'Serre', tunnel: 'Tunnel', chassis: 'Châssis' };
  // Nom affiché ; un numéro s'ajoute quand plusieurs emplacements portent le même.
  App.nomLieu = (o, objets) => {
    const nom = (x) => x.nom || App.LIEUX[x.t], memes = objets.filter((x) => App.LIEUX[x.t] && nom(x) === nom(o));
    return nom(o) + (memes.length > 1 ? ` ${memes.indexOf(o) + 1}` : '');
  };
  // Retrouve un emplacement par son code d'étiquette (ou l'id de l'objet), d'abord dans le plan de l'année en cours.
  App.lieuParCode = (ref) => {
    const an = new Date().getFullYear(), rang = (a) => (a === an ? 0 : a === an + 1 ? 1 : 2 + Math.abs(an - a));
    for (const annee of Object.keys(App.etat.plans).map(Number).sort((a, b) => rang(a) - rang(b))) {
      const objets = App.etat.plans[annee].objets, obj = ref && objets.find((o) => App.LIEUX[o.t] && (o.code === ref || o.id === ref));
      if (obj) return { obj, objets, annee, nom: App.nomLieu(obj, objets) };
    }
    return null;
  };
  // Le même emplacement dans un autre plan (objets) : même code d'étiquette, sinon même type à la même place.
  App.memeLieu = (o, objets) => objets.find((q) => q === o) || (o.code && objets.find((q) => q.code === o.code))
    || objets.find((q) => q.t === o.t && !(q.code && o.code) && Math.hypot(centre(q)[0] - centre(o)[0], centre(q)[1] - centre(o)[1]) < 0.3) || null;
  // Code imprimé sur l'étiquette d'un emplacement. L'id de l'objet change d'une saison à l'autre, pas ce code : il est
  // aussi donné au même emplacement (même type, même place) dans les plans des autres années.
  App.codeLieu = (o) => {
    if (!o.code) {
      o.code = U.uid().slice(-8);
      for (const plan of Object.values(App.etat.plans)) { const q = App.memeLieu(o, plan.objets); if (q) q.code = o.code; }
      App.sauver();
    }
    return o.code;
  };

  // Même famille au même endroit dans les 3 années précédentes.
  App.rotation = (obj, annee = App.etat.annee) => {
    const p = PLANTES_PAR_ID[obj.pid];
    if (!p || p.per || p.cat === 'engrais') return [];
    const res = [];
    for (let a = annee - 3; a < annee; a++) {
      const plan = App.etat.plans[a];
      if (!plan) continue;
      for (const o of plan.objets) {
        if (o.t !== 'plante') continue;
        const q = PLANTES_PAR_ID[o.pid];
        if (q && !q.per && q.fam === p.fam && chevauche(obj, o)) res.push({ annee: a, plante: q, obj: o });
      }
    }
    return res;
  };

  // Nombre de plants dans une zone, selon l'espacement de la plante.
  App.nbPlants = (obj) => {
    const p = PLANTES_PAR_ID[obj.pid];
    if (!p) return 0;
    const [ecart, rang] = p.esp.map((x) => x / 100);
    if (obj.mode === 'rangs') {
      const rangs = Math.max(1, Math.floor(obj.h / rang + 0.0001));
      return rangs * Math.max(1, Math.floor(obj.w / ecart + 0.0001));
    }
    return Math.max(1, Math.floor(obj.w / ecart + 0.0001)) * Math.max(1, Math.floor(obj.h / ecart + 0.0001));
  };

  App.occupation = (obj, objets, annee = App.etat.annee) => {
    const p = PLANTES_PAR_ID[obj.pid];
    if (!p) return null;
    return Calendrier.occupation(p, App.ctx, annee, App.decalage(obj, objets), obj.debut ? U.lireIso(obj.debut) : null);
  };

  // ---------- Graines ----------
  App.grainesDe = (pid) => App.etat.graines.filter((g) => g.pid === pid);
  // `annee` = année du sachet (récolte ou conditionnement) ; `limite` = « à semer avant » / « validité » imprimée sur le sachet.
  App.etatGraine = (g) => {
    if (g.limite) {
      const reste = g.limite - new Date().getFullYear();
      if (reste < 0) return { niveau: 'vieille', texte: `Date du sachet dépassée (${g.limite}) : faire un test de germination` };
      if (reste === 0) return { niveau: 'limite', texte: `Dernière année d'après le sachet (${g.limite})` };
      return { niveau: 'ok', texte: `Valable jusqu'en ${g.limite} d'après le sachet` };
    }
    const p = PLANTES_PAR_ID[g.pid];
    if (!p || !p.germ || !g.annee) return null;
    const age = new Date().getFullYear() - g.annee;
    if (age > p.germ) return { niveau: 'vieille', texte: `${age} ans : faire un test de germination (durée habituelle ${p.germ} ans)` };
    if (age === p.germ) return { niveau: 'limite', texte: `Dernière année de bonne germination (${p.germ} ans)` };
    return { niveau: 'ok', texte: `Bonne germination jusqu'en ${g.annee + p.germ}` };
  };
  // Plante d'une graine ; pour une graine hors catalogue (`texte` sans `pid` connu), une plante minimale à son nom,
  // avec l'icône (`ic`) et la catégorie (`cat`) données à l'ajout.
  App.planteGraine = (g) => PLANTES_PAR_ID[g.pid] || { id: 'graine-' + g.id, n: g.texte || 'Graine', ic: g.ic || '🌱', cat: g.cat };
  // Dates retenues pour une graine (sachet comparé à d'autres sources pour ce lieu) : `periodes` = [{ type, du: 'MM-JJ', au: 'MM-JJ' }],
  // qui remplacent le calcul de l'app pour cette graine. Renvoie les périodes qui touchent [debut, fin], comme Calendrier.actions.
  App.periodesGraine = (g, debut, fin) => {
    const res = [];
    for (const per of g.periodes || []) {
      for (let an = debut.getFullYear() - 1; an <= fin.getFullYear(); an++) {
        const [d, f] = Calendrier.periodeFixe(per, an);
        if (f >= debut && d <= fin) res.push({ type: per.type, debut: d, fin: f });
      }
    }
    return res.sort((a, b) => a.debut - b.debut);
  };

  // ---------- Plantes perso ----------
  // Plantes absentes du catalogue, décrites pour ce potager (`App.etat.plantesPerso`, partagées comme le reste) :
  // { id: 'perso-…', n, l?, cat, fam?, famille?, ic, gel, exp, h, esp: [cm, cm], germ?, dates: [{ type, du, au, suivante? }], c?, source? }.
  // Elles sont ajoutées à PLANTES / PLANTES_PAR_ID : plan, calendrier, graines et alertes les traitent comme les autres,
  // avec des dates fixes (Calendrier.fenetres) au lieu d'un calcul autour des gelées.
  App.majPlantesPerso = () => {
    for (let i = PLANTES.length - 1; i >= 0; i--) if (PLANTES[i].perso) { delete PLANTES_PAR_ID[PLANTES[i].id]; PLANTES.splice(i, 1); }
    for (const d of App.etat.plantesPerso || []) {
      const p = { l: '', cat: 'fleur', ic: '🌱', gel: 'demi', exp: 'soleil', h: 50, esp: [30, 30], achat: 'graine', dates: [], ...d, perso: true };
      // Famille inconnue du catalogue : ajoutée à la liste ; sans famille, une famille à elle seule (pas de faux conflit de rotation).
      if (!p.fam) p.fam = 'famille-' + p.id;
      if (!FAMILLES[p.fam]) FAMILLES[p.fam] = { n: p.famille || 'Famille non précisée', c: '#8a9a7b' };
      p.soleil = { ombre: 3, 'mi-ombre': 4 }[p.exp] || 6;
      p.ombreEte = false;
      p.critique = p.cat === 'fleur' || p.cat === 'fruit' ? 'fruit' : 'tout';
      PLANTES.push(p);
      PLANTES_PAR_ID[p.id] = p;
    }
    App.majAppris();
  };

  // ---------- Dates adaptées au jardin ----------
  // Le journal dit quand une culture a vraiment été semée ou plantée, et quand la première récolte est arrivée.
  // L'écart avec les dates calculées sert aux saisons suivantes (Calendrier.ajustement), jamais à la saison en cours.
  const datesJournal = (pid, type, annee) => App.etat.journal.filter((e) => e.pid === pid && e.type === type && e.date.startsWith(annee + '-')).map((e) => U.lireIso(e.date)).sort((a, b) => a - b);
  const jours = (a, b) => Math.round((a - b) / U.JOUR);

  // Prévu et réel d'une plante pour une année de récolte : { p, annee, pose, recolte, prevu: [du, au], ecart (jours) }, ou null.
  App.comparer = (pid, annee) => {
    const p = PLANTES_PAR_ID[pid];
    if (!p || p.perso || !App.ctx) return null;
    const ctx = { ...App.ctx, appris: null }; // les dates de départ, sans ce qui a déjà été appris
    const recoltes = datesJournal(pid, 'recolte', annee);
    if (!recoltes.length) return null;
    const resultat = (pose, recolte, prevu) => ({ p, annee, pose, recolte, prevu, ecart: recolte < prevu[0] ? jours(recolte, prevu[0]) : recolte > prevu[1] ? jours(recolte, prevu[1]) : 0 });
    if (p.per) {
      // Vivaces : seulement les fruits, dont l'arrivée se voit ; une aromatique se cueille quand on veut.
      const s = p.cat === 'fruit' && Calendrier.fenetres(p, ctx, annee, 0).find((x) => x.type === 'rec');
      return s ? resultat(null, recoltes[0], [U.ajouterJours(s.debut, -7), U.ajouterJours(s.debut, 14)]) : null;
    }
    const type = p.dp ? 'plantation' : 'semis';
    if (p.hvSa) {
      // Mis en terre à l'automne, récolté l'année d'après.
      const pose = datesJournal(pid, type, annee - 1).filter((d) => d.getMonth() >= 7).pop();
      const s = pose && Calendrier.fenetres(p, ctx, annee - 1, 0).filter((x) => x.type === 'rec' && x.debut.getFullYear() === annee).pop();
      if (s) return resultat(pose, recoltes[0], [s.debut, s.fin]);
    }
    // Mis en terre puis récolté la même année : la durée ne se compare bien qu'avant la mi-août (la pousse ralentit ensuite).
    const pose = datesJournal(pid, type, annee).find((d) => d < new Date(annee, 7, 15));
    const recolte = pose && recoltes.find((d) => jours(d, pose) >= 10);
    return recolte && jours(recolte, pose) <= p.dtm[1] + 120 ? resultat(pose, recolte, [U.ajouterJours(pose, p.dtm[0]), U.ajouterJours(pose, p.dtm[1])]) : null;
  };

  // Jours entre l'ouverture de la période de mise en place et la date notée (0 si c'était avant, sans dépasser la fin).
  const habitudePose = (p, annee) => {
    const type = p.pl ? 'pl' : p.sd && !p.si ? 'sd' : null;
    const entree = type && App.etat.journal.filter((e) => e.pid === p.id && e.type === (type === 'pl' ? 'plantation' : 'semis') && e.date.startsWith(annee + '-')).sort((a, b) => a.date.localeCompare(b.date))[0];
    if (!entree) return null;
    const objets = (App.etat.plans[annee] || { objets: [] }).objets, o = objets.find((x) => x.t === 'plante' && x.pid === p.id);
    const s = Calendrier.fenetres(p, { ...App.ctx, appris: null }, annee, o ? App.decalage(o, objets) : 0).find((x) => x.type === type);
    const d = U.lireIso(entree.date);
    return s && d <= U.ajouterJours(s.fin, 45) ? Math.max(0, Math.min(jours(d, s.debut), jours(s.fin, s.debut))) : null;
  };

  // Recalcule ce que le journal apprend : App.ctx.appris = { pid: { recoltes: [{ annee, ecart }], poses: [{ annee, ecart }] } }.
  App.majAppris = () => {
    if (!App.ctx) return;
    App.ctx.appris = null;
    if (App.etat.adapter === false) return;
    const vus = new Map(); // plante → années notées
    for (const e of App.etat.journal) if (e.pid && e.date && ['semis', 'plantation', 'recolte'].includes(e.type)) vus.set(e.pid, (vus.get(e.pid) || new Set()).add(+e.date.slice(0, 4)));
    const appris = {};
    for (const [pid, annees] of vus) {
      const p = PLANTES_PAR_ID[pid];
      if (!p || p.perso) continue;
      const r = { recoltes: [], poses: [] };
      for (const annee of annees) {
        const c = App.comparer(pid, annee), pose = p.per ? null : habitudePose(p, annee);
        if (c) r.recoltes.push({ annee, ecart: c.ecart });
        if (pose != null) r.poses.push({ annee, ecart: pose });
      }
      if (r.recoltes.length || r.poses.length) appris[pid] = r;
    }
    App.ctx.appris = appris;
  };
  // Phrase affichée à côté des dates d'une plante (null si rien n'a changé pour cette saison).
  App.texteAppris = (p, annee = App.etat.annee) => {
    const a = Calendrier.ajustement(App.ctx, p, annee), n = Math.abs(a.recolte);
    const parts = [n ? `récolte ${n} jours plus ${a.recolte > 0 ? 'tard' : 'tôt'}` : null, a.pose ? `mise en place ${a.pose} jours après le début de la période, comme d'habitude` : null].filter(Boolean);
    return parts.length ? `Dates adaptées à ton jardin : ${parts.join(', ')} (${a.saisons} saison${a.saisons > 1 ? 's' : ''} au journal).` : null;
  };

  // Reconnaît une plante dans une ligne de texte libre (« Tomate cœur de bœuf 2023 »).
  const INDEX_NOMS = [];
  for (const p of PLANTES) {
    const noms = new Set([p.n, p.n.replace(/\s*\(.*\)/, ''), ...(p.al || [])]);
    for (const n of noms) {
      const k = normaliser(n);
      if (k) INDEX_NOMS.push({ k, p, principal: n === p.n || n === p.n.replace(/\s*\(.*\)/, '') });
    }
  }
  INDEX_NOMS.sort((a, b) => b.k.length - a.k.length);
  // Version minuscule sans accents, avec pour chaque caractère sa position dans le texte d'origine.
  function aplatir(s) {
    let txt = '';
    const idx = [];
    for (let i = 0; i < s.length; i++) {
      const c = s[i].toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace('œ', 'oe').replace('æ', 'ae');
      for (const x of c) { txt += x; idx.push(i); }
    }
    return { txt, idx };
  }
  App.reconnaitre = (ligne) => {
    const brut = ligne.trim();
    if (!brut) return null;
    const anneeM = brut.match(/\b(19|20)\d{2}\b/);
    const sansAnnee = brut.replace(/\b(19|20)\d{2}\b/, ' ');
    const t = ` ${normaliser(sansAnnee)} `;
    const tSing = ` ${t.trim().split(' ').map((m) => m.replace(/(?<=..)[sx]$/, '')).join(' ')} `;
    let trouve = null;
    for (const e of INDEX_NOMS) {
      const kSing = e.k.split(' ').map((m) => m.replace(/(?<=..)[sx]$/, '')).join(' ');
      if (t.includes(` ${e.k} `) || tSing.includes(` ${kSing} `)) { trouve = e; break; }
    }
    let variete = sansAnnee;
    if (trouve) {
      // Retire le nom de la plante (ou un synonyme en début de ligne) pour ne garder que la variété.
      const p = trouve.p;
      // Le nom principal d'abord (« Basilic grand vert » → « grand vert »), puis les synonymes.
      const parLongueur = (a, b) => b.length - a.length;
      const noms = [
        ...[p.n, p.n.replace(/\s*\(.*\)/, '')].map(normaliser).sort(parLongueur),
        ...(p.al || []).map(normaliser).sort(parLongueur),
      ].filter(Boolean);
      const { txt, idx } = aplatir(sansAnnee);
      const motif = (k) => new RegExp(k.split(' ').map((m) => `${m}s?`).join('[^a-z0-9]+'));
      let m = null;
      for (const k of noms) { const r = txt.match(motif(k)); if (r && !txt.slice(0, r.index).trim()) { m = r; break; } }
      if (!m) m = txt.match(motif(normaliser(p.n.replace(/\s*\(.*\)/, ''))));
      if (m) variete = sansAnnee.slice(0, idx[m.index]) + sansAnnee.slice(idx[m.index + m[0].length - 1] + 1);
    }
    variete = variete.replace(/^[\s\-–:,;.]+|[\s\-–:,;.]+$/g, '').replace(/\s{2,}/g, ' ');
    return { pid: trouve ? trouve.p.id : null, variete, annee: anneeM ? +anneeM[0] : null, texte: brut };
  };

  // ---------- Interface commune ----------
  // action = { label, fn } pour un bouton dans le message (ex. « Annuler »).
  App.toast = (msg, erreur = false, action = null) => {
    const fermer = () => { t.classList.remove('visible'); setTimeout(() => t.remove(), 300); };
    const t = h('div', { class: 'toast' + (erreur ? ' erreur' : ''), role: 'status' }, msg,
      action ? h('button', { class: 'toast-action', onclick: () => { action.fn(); fermer(); } }, action.label) : null);
    document.body.append(t);
    setTimeout(() => t.classList.add('visible'), 10);
    setTimeout(fermer, action ? 9000 : 3500);
  };

  // Fenêtre : le reste de la page est inactif tant qu'elle est ouverte, et le focus revient d'où il venait.
  App.modal = (titre, contenu, large = false) => {
    const avant = document.activeElement, racine = document.getElementById('app');
    const fermer = () => {
      fond.remove(); document.removeEventListener('keydown', echap);
      if (!document.querySelector('.modal-fond')) racine.inert = false;
      if (avant && avant.isConnected) avant.focus({ preventScroll: true });
    };
    const echap = (e) => { if (e.key === 'Escape' && fond === [...document.querySelectorAll('.modal-fond')].pop()) fermer(); };
    const croix = h('button', { class: 'bouton-icone', onclick: fermer, 'aria-label': 'Fermer' }, Icone('fermer', 20));
    let debut = null; // un glissé qui commence dans la fenêtre (sélection de texte) ne la ferme pas
    const fond = h('div', { class: 'modal-fond', onpointerdown: (e) => { debut = e.target; }, onclick: (e) => { if (e.target === fond && debut === fond) fermer(); } },
      h('div', { class: 'modal' + (large ? ' large' : ''), role: 'dialog', 'aria-modal': 'true', 'aria-label': titre },
        h('div', { class: 'modal-tete' }, h('h2', {}, titre), croix),
        h('div', { class: 'modal-corps' }, contenu)));
    document.addEventListener('keydown', echap);
    document.body.append(fond);
    racine.inert = true;
    croix.focus({ preventScroll: true });
    return fermer;
  };

  App.icone = (p, taille) => h('span', { class: 'ic', style: taille ? { fontSize: taille } : null, 'aria-hidden': 'true' }, p.ic || '🌱');

  // Sections : adresse, icône, nom, nom court (barre du bas sur téléphone, null = dans « Plus »).
  const SECTIONS = [
    ['maintenant', 'aujourdhui', 'Maintenant', 'Maintenant'],
    ['plan', 'plan', 'Plan', 'Plan'],
    ['graines', 'graines', 'Mes graines', 'Graines'],
    ['journal', 'journal', 'Journal', 'Journal'],
    ['calendrier', 'calendrier', 'Calendrier', null],
    ['plantes', 'plantes', 'Plantes', null],
    ['achats', 'achats', 'Achats', null],
    ['reglages', 'reglages', 'Réglages', null],
  ];

  App.aller = (vue) => { location.hash = vue; };

  function menuPlus() {
    const fermer = App.modal('Plus', h('nav', { class: 'menu-plus', 'aria-label': 'Autres sections', onclick: () => fermer() },
      [...SECTIONS.filter((x) => !x[3]), ['compte', 'compte', 'Compte']].map(([id, ic, nom]) => h('a', { href: '#' + id }, Icone(ic, 24), nom))));
  }

  let vueAffichee = null;
  App.rendre = () => {
    App.majPlantesPerso();
    const racine = document.getElementById('app');
    const vue = Vues[App.vue] ? App.vue : 'maintenant';
    const lien = ([id, ic, nom], court) => h('a', { href: '#' + id, class: id === vue ? 'actif' : '', 'aria-current': id === vue ? 'page' : null, title: nom }, Icone(ic, 21), h('span', {}, court || nom));
    const colonne = h('aside', { class: 'colonne' },
      h('a', { class: 'marque', href: '#maintenant' }, h('span', { class: 'marque-ic', 'aria-hidden': 'true' }, '🥕'), h('span', {}, 'Mon potager')),
      h('nav', { class: 'sections', 'aria-label': 'Sections' }, SECTIONS.map((x) => lien(x))),
      h('div', { class: 'colonne-pied' },
        h('a', { class: 'lieu', href: '#reglages', title: 'Lieu du potager' }, Icone('lieu', 18), h('span', {}, App.etat.lieu ? App.etat.lieu.nom : 'Définir mon lieu')),
        Synchro.indicateur()));
    const barre = h('nav', { class: 'barre-bas', 'aria-label': 'Sections' },
      SECTIONS.filter((x) => x[3]).map((x) => lien(x, x[3])),
      h('button', { class: SECTIONS.some((x) => x[0] === vue && x[3]) ? '' : 'actif', onclick: menuPlus }, Icone('menu', 21), h('span', {}, 'Plus')));
    // L'arrivée en douceur ne se joue qu'en changeant de section, pas à chaque mise à jour.
    const contenu = h('main', { class: 'contenu vue-' + vue + (vue !== vueAffichee ? ' arrive' : '') }, Vues[vue]());
    vueAffichee = vue;
    racine.className = 'coque coque-' + vue;
    racine.replaceChildren(colonne, contenu, barre);
  };

  // Adresse « #vue » ou « #vue=précision » (ex. #bac=code, lu sur une étiquette) → App.vue et App.precision.
  App.lireAdresse = (defaut = 'maintenant') => {
    const [vue, precision] = location.hash.slice(1).split('=');
    App.vue = vue || defaut;
    App.precision = /^[\w-]{1,40}$/.test(precision || '') ? precision : null;
  };
  window.addEventListener('hashchange', () => { Synchro.lireLien(); App.lireAdresse(); App.rendre(); window.scrollTo(0, 0); });

  // Apparence : null = comme l'appareil, sinon 'light' ou 'dark' (préférence de cet appareil).
  App.theme = () => localStorage.getItem('color-scheme');
  App.changerTheme = (t) => {
    if (t) localStorage.setItem('color-scheme', t); else localStorage.removeItem('color-scheme');
    document.querySelector('meta[name="color-scheme"]').content = t || 'light dark';
  };

  App.demarrer = async () => {
    // Les « zones dégagées » ne servaient qu'à corriger le LiDAR, abandonné depuis.
    for (const plan of Object.values(App.etat.plans)) plan.objets = plan.objets.filter((o) => o.t !== 'degage');
    App.lireAdresse();
    App.climat = (App.etat.lieu && stock.lire('climat', null)) || Climat.climatParDefaut();
    App.prev = App.etat.lieu ? stock.lire('previsions', null) : null;
    App.majContexte();
    await Terrain.chargerCache();
    App.rendre();
    Synchro.demarrer();
    if (App.etat.lieu) { await App.chargerMeteo(); App.rendre(); }
  };

  window.App = App;
  window.Vues = window.Vues || {};
})();
