/* Ce que le site et l'appli Android affichent tous les deux : tâches du moment, alertes météo, liste d'achats,
 * carte du ciel, frise de l'année, champ de mot de passe. Chacun garde sa mise en page. */
(function () {
  const { h, fmtDate, ajouterJours, aujourdhui, isoDate, lireIso, uid, MOIS, periode } = U;
  const PP = () => PLANTES_PAR_ID;
  const SEMIS = new Set(['si', 'sd', 'sa']);
  const nombre = (v, d = 1) => (+(+v).toFixed(d)).toString().replace('.', ',');

  // ---------- Journal ----------
  const JOURNAL = {
    recolte: ['🧺', 'Récolte'], semis: ['🌱', 'Semis'], plantation: ['🪴', 'Plantation'], arrosage: ['💧', 'Arrosage'],
    observation: ['👀', 'Observation'], probleme: ['🐛', 'Problème'], traitement: ['🧴', 'Traitement'], tache: ['✔️', 'Tâche faite'],
  };
  const UNITES = ['kg', 'g', 'pièces', 'bottes'];
  const TYPE_JOURNAL = { si: 'semis', sd: 'semis', sa: 'semis', pl: 'plantation', rec: 'recolte' };
  // Les bulbes et plants « de fin de saison » se plantent, ils ne se sèment pas.
  const typeJournal = (type, p) => (type === 'sa' && p.achat && p.achat !== 'graine' ? 'plantation' : TYPE_JOURNAL[type]);

  // Ajoute une entrée datée d'aujourd'hui (sauf date donnée), avec un bouton Annuler.
  function noter(e, message, par = Synchro.prenom()) {
    const entree = { id: uid(), date: isoDate(aujourdhui()), photos: [], ...e };
    const lieu = entree.lieu && App.lieuParCode(entree.lieu);
    if (lieu) entree.lieu = App.codeLieu(lieu.obj); else delete entree.lieu;
    if (par) entree.par = par; // le Jardinier dit qui a noté quand il transmet au groupe
    App.changer((s) => s.journal.push(entree));
    App.toast(message || 'Noté au journal.', false, {
      label: 'Annuler',
      fn: () => {
        for (const cle of entree.photos) { U.photos.supprimer(cle); Synchro.supprimerPhoto(cle); }
        App.changer((s) => { const i = s.journal.findIndex((x) => x.id === entree.id); if (i >= 0) s.journal.splice(i, 1); });
      },
    });
  }

  // ---------- Tâches ----------
  // Cultures du plan à semer, planter ou récolter dans les deux semaines (récoltes : seulement celles qui ont commencé).
  // `l` (App.lieuParCode) : seulement celles de cet emplacement. Le plan de l'an dernier compte pour ce qui passe l'hiver.
  function taches(l = null) {
    const ajd = aujourdhui(), fin = ajouterJours(ajd, 14), res = new Map();
    for (const annee of [ajd.getFullYear() - 1, ajd.getFullYear(), ajd.getFullYear() + 1]) {
      const plan = App.etat.plans[annee];
      if (!plan) continue;
      for (const o of l ? culturesDe(l, annee) : plan.objets) {
        const p = o.t === 'plante' && PP()[o.pid];
        if (!p || (p.per && annee < ajd.getFullYear())) continue;
        const decal = App.decalage(o, plan.objets);
        for (const s of App.fenetresDe(o, plan.objets, annee)) {
          if (s.fin < ajd || s.debut > fin || (s.type === 'rec' && s.debut > ajd)) continue;
          const cle = `${p.id}|${s.type}`;
          const t = res.get(cle) || { p, s, plants: 0, abri: false, lieu: l && l.obj.code };
          t.plants += App.nbPlants(o); t.abri ||= decal > 0;
          if (s.debut < t.s.debut) t.s = s;
          res.set(cle, t);
        }
      }
    }
    const ordre = { rec: 0, pl: 1, sd: 2, sa: 2, si: 3 };
    return [...res.values()].sort((a, b) => ordre[a.s.type] - ordre[b.s.type] || a.s.fin - b.s.fin);
  }
  // Faite : une entrée du journal de ce type pour cette plante depuis l'ouverture de la fenêtre (aujourd'hui pour une récolte).
  function tacheFaite(t) {
    const type = typeJournal(t.s.type, t.p);
    const depuis = isoDate(t.s.type === 'rec' || t.s.debut > aujourdhui() ? aujourdhui() : t.s.debut);
    return App.etat.journal.some((e) => e.pid === t.p.id && e.type === type && e.date >= depuis && (!t.lieu || !e.lieu || e.lieu === t.lieu));
  }
  const quand = (s) => (s.debut <= aujourdhui() ? `jusqu'au ${fmtDate(s.fin)}` : `à partir du ${fmtDate(s.debut)}`);

  // Fenêtre de semis ouverte (ou dans les `marge` jours) et prochaine fenêtre d'une graine :
  // ses dates retenues si elle en a, sinon le calcul de l'app.
  function statutSemis(p, g, marge = 14) {
    const ajd = aujourdhui(), fin = ajouterJours(ajd, 365), bientot = ajouterJours(ajd, marge);
    const segs = (g && g.periodes && g.periodes.length
      ? App.periodesGraine(g, ajd, fin).filter((s) => s.type !== 'rec')
      : Calendrier.actions(p, App.ctx, ajd, fin).filter((s) => SEMIS.has(s.type) || (s.type === 'pl' && (p.achat || 'graine') !== 'graine')))
      .sort((a, b) => a.debut - b.debut);
    return { maintenant: segs.filter((s) => s.debut <= bientot && s.fin >= ajd), prochain: segs.find((s) => s.debut > bientot) };
  }
  // Une ligne par plante du catalogue, et une par graine qui a ses propres dates.
  function grainesParPlante(sauf = new Set()) {
    const res = new Map();
    for (const g of App.etat.graines) {
      const cle = g.periodes && g.periodes.length ? 'g' + g.id : PP()[g.pid] ? g.pid : null;
      if (cle && !res.has(cle) && !sauf.has(g.pid)) res.set(cle, g);
    }
    return [...res.values()];
  }

  // ---------- Un emplacement (page ouverte par son étiquette) ----------
  // Cultures d'un emplacement (App.lieuParCode) dans le plan d'une année : celles dont le centre est dedans.
  function culturesDe(l, annee) {
    const objets = (App.etat.plans[annee] || { objets: [] }).objets, c = App.memeLieu(l.obj, objets);
    return c ? objets.filter((o) => o.t === 'plante' && PP()[o.pid] && G.dedans(G.centre(o), c)) : [];
  }
  // Ce qui y pousse aujourd'hui, ce qui viendra ensuite, et ce qu'on y a noté.
  function emplacement(l) {
    const ajd = aujourdhui(), an = ajd.getFullYear(), ici = [], ensuite = [];
    for (const annee of [an - 1, an, an + 1]) {
      for (const o of culturesDe(l, annee)) {
        if (annee < an && PP()[o.pid].per) continue;
        const objets = App.etat.plans[annee].objets;
        let occ = App.occupation(o, objets, annee);
        // Semée au printemps ou à l'automne sans que le plan le dise : elle est là si c'est la saison de la récolter.
        if (occ && occ.fin < ajd) occ = App.fenetresDe(o, objets, annee).find((s) => s.type === 'rec' && s.debut <= ajd && s.fin >= ajd);
        if (!occ) continue;
        const x = { o, p: PP()[o.pid], occ, annee, plants: App.nbPlants(o) };
        if (occ.debut <= ajd) ici.push(x);
        else if (!(occ.vivace && ici.some((y) => y.p === x.p))) ensuite.push(x);
      }
    }
    const parDate = (a, b) => a.occ.debut - b.occ.debut;
    return { ici: ici.sort(parDate), ensuite: ensuite.sort(parDate),
      journal: l.obj.code ? App.etat.journal.filter((e) => e.lieu === l.obj.code).sort((a, b) => b.date.localeCompare(a.date)) : [] };
  }
  // Emplacements proposés dans « Où ? » au moment de noter : ceux du plan de l'année, sinon du dernier plan.
  function emplacements() {
    const an = new Date().getFullYear(), avec = (a) => ((App.etat.plans[a] || { objets: [] }).objets.some((o) => App.LIEUX[o.t]) ? a : null);
    const annee = avec(an) || avec(an + 1) || Object.keys(App.etat.plans).map(Number).sort((a, b) => b - a).find(avec);
    const objets = annee ? App.etat.plans[annee].objets : [];
    return objets.filter((o) => App.LIEUX[o.t]).map((o) => ({ ref: o.code || o.id, nom: App.nomLieu(o, objets), obj: o, annee }));
  }
  // Liste « Où ? » : `ref` déjà choisi (code ou id). Null si le plan n'a pas d'emplacement.
  function choixLieu(ref) {
    const liste = emplacements(), l = ref && App.lieuParCode(ref);
    const choisi = l && (liste.find((x) => x.obj === App.memeLieu(l.obj, liste.map((y) => y.obj))) || { ref, nom: l.nom });
    if (choisi && !liste.includes(choisi)) liste.unshift(choisi);
    return liste.length ? h('select', {}, h('option', { value: '' }, 'Sans préciser'), liste.map((x) => h('option', { value: x.ref, selected: x === choisi }, x.nom))) : null;
  }
  const nomLieuNote = (e) => { const l = e.lieu && App.lieuParCode(e.lieu); return l ? l.nom : null; };

  // Prévu et réel, plante par plante, pour les récoltes d'une année (le plus grand écart d'abord).
  const comparaisons = (annee) => [...new Set(App.etat.journal.map((e) => e.pid).filter((id) => PP()[id]))]
    .map((id) => App.comparer(id, annee)).filter(Boolean).sort((a, b) => Math.abs(b.ecart) - Math.abs(a.ecart) || a.p.n.localeCompare(b.p.n));

  // ---------- Alertes météo ----------
  // Des 3 prochains jours, pour ce qui est en terre (même logique que celles du Jardinier, en plus court).
  function alertes() {
    const res = [];
    // Copies automatiques arrêtées (elles notent leur passage dans App.etat.sauvegardes).
    const derniere = Object.values(App.etat.sauvegardes || {}).map((s) => s.date).sort().pop(), retard = derniere ? Math.floor((Date.now() - new Date(derniere)) / U.JOUR) : 0;
    if (retard > 7) res.push({ classe: 'ambre', icone: 'nuage', titre: `Pas de copie de sauvegarde depuis ${retard} jours`, texte: 'La copie automatique de la nuit ne passe plus.' });
    if (!App.prev) return res;
    const ajd = isoDate(aujourdhui()), an = new Date().getFullYear();
    const jours = App.prev.jours.filter((j) => j.date >= ajd).slice(0, 3);
    const plan = App.etat.plans[an] || { objets: [] };
    const enTerre = plan.objets.filter((o) => {
      if (o.t !== 'plante' || !PP()[o.pid]) return false;
      const occ = App.occupation(o, plan.objets, an);
      return occ && occ.debut <= aujourdhui() && occ.fin >= aujourdhui();
    });
    const PROTEGE = { serre: 3, tunnel: 2, chassis: 1 };
    const gel = jours.filter((j) => j.tmin <= 1);
    if (gel.length) {
      const j = gel.reduce((a, b) => (b.tmin < a.tmin ? b : a));
      const touchees = [...new Set(enTerre.filter((o) => {
        const p = PP()[o.pid], abri = App.abriDe(o, plan.objets);
        const ressenti = j.tmin + (abri ? PROTEGE[abri.t] || 0 : 0);
        return (p.gel === 'tendre' && ressenti <= 1) || (p.gel === 'demi' && ressenti <= -3);
      }).map((o) => PP()[o.pid].n))];
      res.push({ classe: 'info', icone: 'gel', titre: `Gel ${j.date === ajd ? 'cette nuit' : `la nuit du ${fmtDate(lireIso(j.date))}`} : ${nombre(j.tmin)} °C`,
        texte: touchees.length ? `À protéger (voile, paillage) : ${touchees.join(', ')}.` : 'Rien de fragile en terre, mais pense aux semis et aux pots.' });
    }
    const chaud = jours.filter((j) => j.tmax >= 30);
    if (chaud.length) res.push({ classe: 'ambre', icone: 'chaleur', titre: `Forte chaleur : ${nombre(Math.max(...chaud.map((j) => j.tmax)))} °C`, texte: 'Arroser tôt le matin ou le soir, pailler, ombrer les semis.' });
    return res;
  }

  // ---------- Liste d'achats ----------
  // Besoins du plan d'une saison (d'après l'espacement), comparés au stock de graines.
  function achats(annee = App.etat.annee) {
    const parPlante = new Map();
    for (const o of (App.etat.plans[annee] || { objets: [] }).objets) {
      if (o.t !== 'plante' || !PP()[o.pid]) continue;
      const l = parPlante.get(o.pid) || { p: PP()[o.pid], nb: 0, zones: 0 };
      l.nb += App.nbPlants(o); l.zones++;
      parPlante.set(o.pid, l);
    }
    const pluriel = (n, mot) => `${n} ${mot}${n > 1 ? 's' : ''}`;
    const coches = (App.etat.achats || {})[annee] || {};
    return [...parPlante.values()].map((l) => {
      const { p, nb } = l, quoi = p.achat || 'graine';
      // Semis en place : on sème plus serré puis on éclaircit.
      const besoin = quoi === 'graine' ? `environ ${pluriel(Math.ceil(nb * (p.sd || p.sa ? 2 : 1.5)), 'graine')}`
        : p.id === 'pomme-de-terre' ? `${pluriel(nb, 'tubercule')} (environ ${Math.ceil(nb / 13)} kg)`
          : p.id === 'ail' ? `${pluriel(nb, 'gousse')} (environ ${pluriel(Math.ceil(nb / 10), 'tête')})`
            : pluriel(nb, quoi);
      const stock = App.grainesDe(p.id);
      return { ...l, besoin, stock, enStock: quoi === 'graine' && stock.length > 0, achete: !!coches[p.id],
        vieilles: stock.some((g) => (App.etatGraine(g) || {}).niveau === 'vieille') };
    }).sort((a, b) => a.p.n.localeCompare(b.p.n));
  }
  const cocherAchat = (annee, pid, oui) => App.changer((s) => { ((s.achats ||= {})[annee] ||= {})[pid] = oui; });

  // ---------- Ciel ----------
  const classeCiel = (code) => (code <= 2 ? '' : code <= 48 ? 'nuages' : code <= 67 || (code >= 80 && code <= 82) ? 'pluie' : code <= 86 ? 'neige' : 'orage');
  const joursMeteo = (n = 7) => (App.prev ? App.prev.jours.filter((j) => j.date >= isoDate(aujourdhui())).slice(0, n) : []);
  // Morceaux de la carte météo : { classe, temps, jours } ou null si la météo manque.
  function ciel() {
    const jours = joursMeteo();
    if (!jours.length) return null;
    const j0 = jours[0], [ic, txt] = Climat.meteo(j0.code);
    return {
      classe: classeCiel(j0.code),
      temps: h('div', { class: 'ciel-temp' }, h('span', { class: 'ciel-ic', 'aria-hidden': 'true' }, ic),
        h('div', {}, h('div', { class: 'ciel-degres' }, `${Math.round(j0.tmax)}°`, h('small', {}, ` / ${Math.round(j0.tmin)}°`)),
          h('div', {}, `${txt} à ${App.etat.lieu.nom}`))),
      jours: h('div', { class: 'ciel-jours' }, jours.map((j, i) => {
        const [icj, lib] = Climat.meteo(j.code);
        return h('div', { class: 'ciel-jour' + (j.tmin <= 0.5 ? ' gel' : ''), title: lib + (j.tmin <= 0.5 ? ', gel' : '') },
          h('span', { class: 'j' }, i === 0 ? 'Auj.' : lireIso(j.date).toLocaleDateString('fr-FR', { weekday: 'short' }).replace('.', '')),
          h('span', { class: 'ic', role: 'img', 'aria-label': lib }, icj),
          h('span', { class: 'max' }, `${Math.round(j.tmax)}°`), h('span', { class: 'min' }, `${Math.round(j.tmin)}°`),
          h('span', { class: 'eau' }, j.pluie >= 0.5 ? `${nombre(j.pluie, j.pluie < 10 ? 1 : 0)} mm` : ''));
      })),
    };
  }

  // ---------- Frise de l'année ----------
  function frise() {
    const { dg, pg, sol } = App.ctx, ajd = aujourdhui(), an = ajd.getFullYear();
    const pc = (jour) => (jour / 366) * 100;
    const pts = [];
    for (let j = 1; j <= 366; j += 5) if (sol[j] != null) pts.push([pc(j), sol[j]]);
    if (pts.length) pts.unshift([0, pts[0][1]]), pts.push([100, pts[0][1]]);
    const max = Math.max(24, ...pts.map((p) => p[1])), Y = (t) => 100 - (Math.max(0, t) / max) * 86;
    const ligne = pts.map(([x, t]) => `${x.toFixed(2)},${Y(t).toFixed(2)}`).join(' L');
    const jAjd = U.jourDeLAnnee(ajd), sol10 = Calendrier.jourSol(App.ctx, 10), sol16 = Calendrier.jourSol(App.ctx, 16);
    const date = (j) => U.dateDuJour(an, j);
    return h('div', {},
      h('div', { class: 'frise', role: 'img', 'aria-label': `Année au jardin : dernière gelée ${periode(date(dg))}, première gelée ${periode(date(pg))}` },
        h('div', { class: 'frise-cadre' },
          h('div', { class: 'frise-sansgel', style: { left: pc(dg) + '%', width: pc(pg - dg) + '%' } }),
          pts.length ? h('svg:svg', { class: 'frise-courbe', viewBox: '0 0 100 100', preserveAspectRatio: 'none', 'aria-hidden': 'true' },
            h('svg:path', { class: 'aire', d: `M0,100 L${ligne} L100,100 Z` }), h('svg:path', { class: 'trait', d: `M${ligne}` })) : null,
          h('div', { class: 'frise-limite', style: { left: pc(dg) + '%' } }), h('div', { class: 'frise-limite', style: { left: pc(pg) + '%' } })),
        h('div', { class: 'frise-ajd' + (jAjd < 40 ? ' debut' : jAjd > 326 ? ' fin' : ''), style: { left: pc(jAjd) + '%' } }, h('span', {}, `Aujourd'hui, ${fmtDate(ajd)}`)),
        h('div', { class: 'frise-mois' }, MOIS.map((m, i) => h('span', { class: i === ajd.getMonth() ? 'courant' : '' }, m.replace('.', '').slice(0, 4))))),
      h('p', { class: 'frise-legende' },
        h('span', {}, 'Dernière gelée ', h('b', {}, fmtDate(date(dg)))),
        h('span', {}, 'Première gelée ', h('b', {}, fmtDate(date(pg)))),
        h('span', {}, h('b', {}, `${Math.round(pg - dg)} jours`), ' sans gel'),
        sol10 ? h('span', {}, 'Sol à 10 °C ', h('b', {}, periode(date(sol10)))) : null,
        sol16 ? h('span', {}, 'Sol à 16 °C ', h('b', {}, periode(date(sol16)))) : null));
  }

  // ---------- Mot de passe ----------
  // Champ avec un bouton pour voir ce qu'on tape. Renvoie [élément à afficher, input].
  function champMdp(attrs) {
    const input = h('input', { type: 'password', autocapitalize: 'none', autocorrect: 'off', spellcheck: 'false', ...attrs });
    const oeil = h('button', { type: 'button', 'aria-label': 'Afficher le mot de passe', 'aria-pressed': 'false', onclick: () => {
      const voir = input.type === 'password';
      input.type = voir ? 'text' : 'password';
      oeil.setAttribute('aria-pressed', String(voir));
      oeil.replaceChildren(Icone(voir ? 'cacher' : 'voir', 20));
    } }, Icone('voir', 20));
    return [h('span', { class: 'mdp' }, input, oeil), input];
  }

  window.Jardin = { JOURNAL, UNITES, nombre, typeJournal, noter, taches, tacheFaite, emplacement, choixLieu, nomLieuNote, comparaisons, quand, statutSemis, grainesParPlante, alertes, achats, cocherAchat, joursMeteo, ciel, frise, champMdp };
})();
