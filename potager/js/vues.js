/* Sections : Maintenant, Mes graines, Calendrier, Plantes, Achats, Journal, Réglages, Compte. */
(function () {
  const { h, fmtDate, fmtDateLongue, periode, ajouterJours, aujourdhui, isoDate, lireIso, normaliser, uid, MOIS, MOIS_LONGS } = U;
  const PP = () => PLANTES_PAR_ID;
  const nombre = Jardin.nombre;

  // ---------- Outils communs ----------
  // En-tête d'une section : titre, phrase d'explication, boutons à droite.
  const tete = (titre, sous, ...actions) => h('header', { class: 'page-tete' },
    h('div', {}, h('h1', {}, titre), sous ? h('p', { class: 'note' }, sous) : null),
    actions.length ? h('div', { class: 'boutons' }, actions) : null);
  // Zone vide : ce qui manque, et le bouton pour commencer.
  const vide = (icone, texte, bouton) => h('div', { class: 'zone-vide' }, Icone(icone, 30), h('p', {}, texte), bouton || null);
  const boutonVers = (vue, texte) => h('button', { class: 'bouton', onclick: () => App.aller(vue) }, texte);

  function meteoProche() {
    if (!App.prev) return null;
    const jours = App.prev.jours.filter((j) => j.date >= isoDate(aujourdhui()));
    const sols = jours.slice(0, 3).map((j) => j.sol).filter((v) => v != null);
    return { sol: sols.length ? +(sols.reduce((a, b) => a + b, 0) / sols.length).toFixed(1) : null, gels: jours.slice(0, 7).filter((j) => j.tmin <= 0.5) };
  }

  // Ce qu'il faut faire pour une plante entre deux dates, avec les ajustements météo du moment.
  function conseilsMeteo(p, type, m) {
    if (!m) return null;
    if (type === 'sd' && m.sol != null && m.sol < p.sol) return `Sol encore à ${nombre(m.sol)} °C, il faut ${p.sol} °C : attends quelques jours`;
    if (type === 'sd' && m.sol != null && m.sol >= p.sol) return `Sol à ${nombre(m.sol)} °C : c'est bon`;
    if (type === 'pl' && p.gel === 'tendre' && m.gels.length) return `Gel annoncé le ${fmtDate(lireIso(m.gels[0].date))} : attends ou protège`;
    return null;
  }

  function ligneTache(t, m) {
    const { p, s } = t, faite = Jardin.tacheFaite(t), conseil = faite ? null : conseilsMeteo(p, s.type, m);
    const libelle = Calendrier.libelle(s.type, p), verbe = s.type === 'rec' ? (p.cat === 'fleur' ? 'À cueillir' : 'À récolter') : libelle;
    const valider = () => {
      if (s.type === 'rec') Vues.noter({ type: 'recolte', pid: p.id, lieu: t.lieu });
      else Jardin.noter({ type: Jardin.typeJournal(s.type, p), pid: p.id, note: libelle, lieu: t.lieu }, `${libelle} de ${p.n.toLowerCase()} noté au journal.`);
    };
    return h('li', { class: 'tache' + (faite ? ' faite' : '') },
      h('span', { class: 'vignette v-' + s.type }, App.icone(p)),
      h('div', { class: 'tache-texte' },
        h('div', {}, h('button', { class: 'nom-lien', onclick: () => Vues.fichePlante(p.id) }, p.n), t.abri ? h('span', { class: 'etiquette' }, 'sous abri') : null),
        h('div', { class: 'sous' }, faite ? `${libelle} : noté au journal` : `${verbe} ${Jardin.quand(s)}`, t.plants ? `, ${t.plants} plant${t.plants > 1 ? 's' : ''}` : ''),
        conseil ? h('div', { class: 'conseil-meteo' }, Icone('thermometre', 15), conseil) : null),
      h('button', { class: 'bouton petit' + (faite ? ' discret' : ''), onclick: valider }, faite && s.type !== 'rec' ? 'Noter encore' : s.type === 'rec' ? 'Peser' : "C'est fait"));
  }

  Vues.ligneTache = (t) => ligneTache(t, meteoProche());

  function barreAnnee(segs, annee, p, avecMois = false) {
    const total = (new Date(annee, 11, 31) - new Date(annee, 0, 1)) / U.JOUR + 1;
    const pos = (d) => ((d - new Date(annee, 0, 1)) / U.JOUR / total) * 100;
    const ajd = aujourdhui();
    return h('div', { class: 'barre-annee' },
      avecMois ? MOIS.map((m, i) => h('span', { class: 'repere-mois', style: { left: pos(new Date(annee, i, 1)) + '%' } }, m)) : null,
      segs.map((s) => h('span', {
        class: 'seg', title: `${Calendrier.libelle(s.type, p)} : ${fmtDate(s.debut)} → ${fmtDate(s.fin)}`,
        style: { left: pos(s.debut) + '%', width: Math.max(0.6, pos(s.fin) - pos(s.debut) + 100 / total) + '%', background: Calendrier.couleur(s.type, p), top: s.type === 'rec' ? '55%' : '8%' },
      })),
      ajd.getFullYear() === annee ? h('span', { class: 'ligne-ajd', style: { left: pos(ajd) + '%' }, title: "Aujourd'hui" }) : null);
  }

  function legende(fleurs = true) {
    const items = [['si', "Semis à l'abri"], ['sd', 'Semis en place'], ['sa', 'Semis de fin de saison'], ['pl', 'Plantation'], ['rec', 'Récolte']];
    return h('ul', { class: 'legende ligne' },
      items.map(([t, n]) => h('li', {}, h('span', { class: 'pastille', style: { background: Calendrier.TYPES[t].c } }), n)),
      fleurs ? h('li', {}, h('span', { class: 'pastille', style: { background: '#d45a9a' } }), 'Floraison') : null);
  }

  function choixLieu(apres) {
    const resultats = h('ul', { class: 'resultats-lieu' });
    const champ = h('input', { type: 'search', placeholder: 'Nom de ta commune…', 'aria-label': 'Commune' });
    const chercher = async () => {
      if (!champ.value.trim()) return;
      resultats.replaceChildren(h('li', { class: 'note' }, 'Recherche…'));
      try {
        const r = await Climat.chercherCommune(champ.value.trim());
        resultats.replaceChildren(...(r.length ? r.map((x) => h('li', {},
          h('button', { class: 'lien', onclick: async () => { await App.definirLieu({ nom: x.nom, detail: x.detail, lat: x.lat, lon: x.lon }); apres && apres(); } },
            h('strong', {}, x.nom), `, ${x.detail}`, x.elev != null ? ` (${Math.round(x.elev)} m)` : ''))) : [h('li', { class: 'note' }, 'Aucune commune trouvée.')]));
      } catch (e) { resultats.replaceChildren(h('li', { class: 'alerte' }, e.message)); }
    };
    champ.addEventListener('keydown', (e) => { if (e.key === 'Enter') chercher(); });
    return h('div', { class: 'choix-lieu' },
      h('button', { class: 'bouton primaire', onclick: async (e) => {
        e.target.disabled = true; e.target.textContent = 'Localisation…';
        try {
          const pos = await Climat.geolocaliser();
          await App.definirLieu({ nom: 'Ma position', detail: `${pos.lat}, ${pos.lon}`, ...pos });
          apres && apres();
        } catch (err) { App.toast(err.message + ' Cherche plutôt ta commune.', true); e.target.disabled = false; e.target.textContent = 'Utiliser ma position GPS'; }
      } }, 'Utiliser ma position GPS'),
      h('div', { class: 'ou' }, 'ou'),
      h('div', { class: 'ligne-champ' }, champ, h('button', { class: 'bouton', onclick: chercher }, 'Chercher')),
      resultats);
  }

  // ---------- Maintenant ----------
  Vues.maintenant = function () {
    const ajd = aujourdhui(), m = meteoProche(), ciel = Jardin.ciel(), prenom = Synchro.prenom();
    const alertes = Jardin.alertes(), taches = Jardin.taches();
    const reste = taches.filter((t) => !Jardin.tacheFaite(t)).length;
    const date = ajd.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' }).replace(/^./, (c) => c.toUpperCase());

    const hero = h('section', { class: 'ciel hero ' + (ciel ? ciel.classe : 'nuages') },
      h('div', { class: 'hero-gauche' },
        h('h1', {}, prenom ? `Bonjour ${prenom}` : 'Bonjour'),
        h('p', {}, date),
        ciel ? ciel.temps : h('p', {}, App.erreurMeteo || (App.etat.lieu ? 'Chargement de la météo…' : 'Indique où est ton potager pour voir la météo.'))),
      ciel ? h('div', { class: 'hero-droite' }, ciel.jours, m && m.sol != null ? h('p', { class: 'hero-sol' }, Icone('thermometre', 16), `Sol à ${nombre(m.sol)} °C, en moyenne sur 3 jours`) : null) : null);

    const semer = [], bientot = [];
    for (const g of Jardin.grainesParPlante()) {
      const p = App.planteGraine(g), st = Jardin.statutSemis(p, g);
      for (const x of st.maintenant) semer.push({ p, s: x, plants: 0 });
      if (!st.maintenant.length && st.prochain) bientot.push({ p, s: st.prochain });
    }
    semer.sort((a, b) => a.s.fin - b.s.fin);
    bientot.sort((a, b) => a.s.debut - b.s.debut);
    const planVide = !Object.values(App.etat.plans).some((p) => p.objets.some((o) => o.t === 'plante'));

    return h('div', { class: 'page accueil' },
      hero,
      alertes.map((a) => h('div', { class: 'bandeau ' + a.classe }, Icone(a.icone, 22), h('div', {}, h('strong', {}, a.titre), h('p', {}, a.texte)))),
      !App.etat.lieu ? h('section', { class: 'carte' },
        h('h2', {}, 'Où est ton potager ?'),
        h('p', { class: 'note' }, "Ta position sert à calculer tes vraies dates de gelée et la température du sol à partir de 20 ans de météo, puis à te prévenir des gelées annoncées. En attendant, l'app utilise un climat type du centre-nord de la France."),
        choixLieu()) : null,
      h('div', { class: 'accueil-grille' },
        h('section', { class: 'carte' },
          h('div', { class: 'tete-bloc' }, h('h2', {}, 'À faire au jardin'), taches.length ? h('span', { class: 'note' }, reste ? `${reste} à faire` : 'Tout est noté') : null),
          taches.length ? h('ul', { class: 'taches' }, taches.map((t) => ligneTache(t, m)))
            : planVide ? vide('plan', 'Dessine tes bacs et place tes cultures : la liste des choses à faire se remplira toute seule.', boutonVers('plan', 'Dessiner mon potager'))
              : vide('ok', 'Rien à faire dans ton plan pour les deux prochaines semaines.')),
        h('section', { class: 'carte' },
          h('div', { class: 'tete-bloc' }, h('h2', {}, 'Mes graines'), App.etat.graines.length ? h('a', { href: '#graines' }, 'Voir mon stock') : null),
          !App.etat.graines.length ? vide('sachet', 'Ajoute tes sachets pour savoir quoi semer, et quand.', boutonVers('graines', 'Ajouter mes graines')) : [
            semer.length ? [h('h3', {}, 'À semer maintenant'), h('ul', { class: 'taches' }, semer.map((t) => ligneTache(t, m)))] : h('p', { class: 'note' }, 'Rien à semer en ce moment.'),
            bientot.length ? [h('h3', {}, 'Prochains semis'), h('ul', { class: 'bientot' }, bientot.slice(0, 6).map(({ p, s: x }) => h('li', {},
              App.icone(p), h('span', {}, p.n, h('span', { class: 'sous' }, Calendrier.libelle(x.type, p))), h('time', { datetime: isoDate(x.debut) }, fmtDate(x.debut)))))] : null,
          ])),
      h('section', { class: 'carte' },
        h('div', { class: 'tete-bloc' }, h('h2', {}, "L'année au jardin"),
          h('span', { class: 'note' }, App.climat.defaut ? 'Climat type, lieu non défini' : `${App.etat.lieu.nom}, moyennes ${App.climat.periode[0]} à ${App.climat.periode[1]}`)),
        Jardin.frise(),
        h('p', { class: 'note' }, `En bleu, la période où il peut geler ; la courbe montre la chaleur du sol. Dates sûres ${Math.round(App.etat.risque * 100)} % des années. `,
          h('a', { href: '#reglages' }, 'Changer la prudence'))));
  };

  // ---------- Mes graines ----------
  const gr = { recherche: '', filtre: 'tout', apercu: null };

  Vues.graines = function () {
    const ajd = aujourdhui();
    const toutes = App.etat.graines
      .filter((g) => !gr.recherche || normaliser(`${(PP()[g.pid] || {}).n || ''} ${g.variete || ''} ${g.texte || ''}`).includes(normaliser(gr.recherche)))
      .map((g) => {
        const p = PP()[g.pid];
        const st = p || (g.periodes && g.periodes.length) ? Jardin.statutSemis(App.planteGraine(g), g) : null;
        const rang = !st ? 9 : st.maintenant.length ? 0 : st.prochain ? 1 + (st.prochain.debut - ajd) / U.JOUR / 1000 : 5;
        return { g, p, st, rang };
      })
      .sort((a, b) => a.rang - b.rang || (a.p ? a.p.n : 'zzz').localeCompare(b.p ? b.p.n : 'zzz'));

    const dans = {
      tout: () => true,
      maintenant: ({ st }) => st && st.maintenant.length > 0,
      bientot: ({ st }) => st && !st.maintenant.length && st.prochain && st.prochain.debut <= ajouterJours(ajd, 45),
      verifier: ({ g }) => (App.etatGraine(g) || { niveau: 'ok' }).niveau !== 'ok' || (!g.pid && !g.horsCatalogue),
    };
    const lignes = toutes.filter(dans[gr.filtre]);

    return h('div', { class: 'page' },
      tete('Mes graines', "Note tes sachets : l'app te dit quand les semer chez toi et signale ceux qui sont trop vieux.",
        h('button', { class: 'bouton', onclick: importerListe }, Icone('liste', 18), 'Importer une liste'),
        h('button', { class: 'bouton primaire', onclick: () => formulaireGraine() }, Icone('plus', 18), 'Ajouter un sachet')),
      gr.apercu ? apercuImport() : null,
      h('section', { class: 'carte' },
        h('div', { class: 'tete-tableau' },
          h('div', { class: 'chips', role: 'group', 'aria-label': 'Filtrer le stock' }, [['tout', 'Toutes'], ['maintenant', 'À semer maintenant'], ['bientot', 'Bientôt'], ['verifier', 'À vérifier']].map(([k, n]) =>
            h('button', { class: 'chip' + (gr.filtre === k ? ' actif' : ''), 'aria-pressed': String(gr.filtre === k), onclick: () => { gr.filtre = k; App.rendre(); } }, n, h('span', { class: 'compte' }, toutes.filter(dans[k]).length)))),
          h('input', { type: 'search', placeholder: 'Chercher…', value: gr.recherche, 'aria-label': 'Chercher dans mes graines', oninput: (e) => { gr.recherche = e.target.value; const pos = e.target.selectionStart; App.rendre(); const c = document.querySelector('.tete-tableau input'); c.focus(); c.setSelectionRange(pos, pos); } }),
          h('button', { class: 'bouton', onclick: exporterCsv, disabled: !App.etat.graines.length }, Icone('telecharger', 18), 'Tableur (CSV)')),
        lignes.length ? h('ul', { class: 'sachets' }, lignes.map(ligneSachet))
          : App.etat.graines.length ? vide('chercher', 'Aucune graine ne correspond.')
            : vide('sachet', 'Ton stock est vide. Ajoute un sachet, ou colle une liste que tu as déjà.', h('button', { class: 'bouton primaire', onclick: () => formulaireGraine() }, 'Ajouter un sachet'))));
  };

  // Un sachet : plante et variété, quand le semer, germination. Un clic ouvre la fenêtre pour le modifier.
  function ligneSachet({ g, p, st }) {
    const plante = App.planteGraine(g), eg = App.etatGraine(g), retenues = g.periodes && g.periodes.length;
    const semer = !st ? 'À reconnaître' : st.maintenant.length ? st.maintenant.map((x) => `${Calendrier.libelle(x.type, plante)} jusqu'au ${fmtDate(x.fin)}`).join(', ')
      : st.prochain ? `${Calendrier.libelle(st.prochain.type, plante)} à partir du ${fmtDate(st.prochain.debut)}` : 'Pas de période chez toi';
    const inconnue = !p && !g.horsCatalogue;
    return h('li', {}, h('button', { class: 'sachet' + (inconnue ? ' inconnu' : ''), onclick: () => formulaireGraine(g) },
      h('span', { class: 'vignette' + (st && st.maintenant.length ? ' v-sd' : '') }, App.icone(plante)),
      h('span', { class: 'sachet-nom' }, h('strong', {}, inconnue ? g.texte || 'Graine inconnue' : plante.n),
        h('span', { class: 'sous' }, inconnue ? 'Plante non reconnue : clique pour la choisir' : g.variete || (p && p.perso ? 'Plante perso' : g.horsCatalogue ? 'Hors catalogue' : 'Sans variété'))),
      h('span', { class: 'sachet-semer' + (st && st.maintenant.length ? ' maintenant' : ''), title: retenues ? "Dates retenues pour ce sachet, à la place du calcul de l'app" : null },
        Icone(retenues ? 'sachet' : 'calendrier', 16), h('span', {}, semer)),
      h('span', { class: 'sachet-germ' }, eg ? h('span', { class: 'germ germ-' + eg.niveau }, Icone(eg.niveau === 'ok' ? 'ok' : 'alerte', 16), h('span', {}, eg.texte)) : null),
      h('span', { class: 'sachet-qte sous' }, g.quantite || ''),
      Icone('suite', 18)));
  }

  // Ajouter un sachet, ou modifier `g`.
  function formulaireGraine(g = null) {
    const v = g || {}, an = new Date().getFullYear();
    const champ = (libelle, attrs) => { const input = h('input', attrs); return [h('label', { class: 'champ' }, libelle, input), input]; };
    const connue = g && (PP()[g.pid] || g.horsCatalogue);
    const [lPlante, fPlante] = champ('Plante', { list: 'dl-plantes', placeholder: 'Tomate', required: true, autocomplete: 'off', value: connue ? App.planteGraine(g).n : '' });
    const [lVariete, fVariete] = champ('Variété', { placeholder: 'Cœur de bœuf', autocomplete: 'off', value: v.variete || '' });
    const [lAnnee, fAnnee] = champ('Année du sachet', { type: 'number', min: 1990, max: 2100, placeholder: an, value: v.annee || '', title: 'Année de récolte ou de conditionnement imprimée sur le sachet' });
    const [lLimite, fLimite] = champ("Valable jusqu'en", { type: 'number', min: 1990, max: 2100, placeholder: an + 3, value: v.limite || '', title: '« À semer avant » ou « validité » imprimée sur le sachet' });
    const [lQte, fQte] = champ('Quantité', { placeholder: '1 sachet', autocomplete: 'off', value: v.quantite || '' });
    const fNotes = h('textarea', { rows: 2 }, v.notes || '');
    const enregistrer = (e) => {
      e.preventDefault();
      const nom = fPlante.value.trim(), inchangee = connue && nom === App.planteGraine(g).n;
      const p = inchangee ? null : PLANTES.find((x) => normaliser(x.n) === normaliser(nom)) || PP()[(App.reconnaitre(nom) || {}).pid];
      if (!inchangee && !p && !confirm(`« ${nom} » n'est pas dans le catalogue de l'app. L'ajouter comme plante perso ? Elle n'aura pas encore de dates ni de vraie fiche : le Jardinier peut les compléter.`)) return;
      const infos = { variete: fVariete.value.trim(), annee: +fAnnee.value || null, limite: +fLimite.value || null, quantite: fQte.value.trim(), notes: fNotes.value.trim() };
      if (!inchangee) infos.pid = p ? p.id : 'perso-' + uid();
      App.changer((s) => {
        if (!inchangee && !p) (s.plantesPerso = s.plantesPerso || []).push({ id: infos.pid, n: nom });
        // On retrouve le sachet par son id : une synchronisation a pu remplacer la liste entre-temps.
        const cible = g && s.graines.find((x) => x.id === g.id);
        if (cible) Object.assign(cible, infos); else s.graines.push({ id: uid(), ...infos });
      });
      App.toast(g ? 'Sachet enregistré.' : `${p ? p.n : nom} ajouté.`);
      if (g) fermer(); else { e.target.reset(); fPlante.focus(); } // prêt pour le sachet suivant
    };
    const supprimer = () => {
      const rang = App.etat.graines.findIndex((x) => x.id === g.id);
      fermer();
      if (rang < 0) return;
      const [retiree] = App.etat.graines.splice(rang, 1);
      App.sauver(); App.rendre();
      App.toast(`${App.planteGraine(retiree).n} retiré du stock.`, false, { label: 'Annuler', fn: () => App.changer((s) => s.graines.splice(rang, 0, retiree)) });
    };
    const fermer = App.modal(g ? 'Mon sachet' : 'Ajouter un sachet', h('form', { class: 'formulaire', onsubmit: enregistrer },
      h('datalist', { id: 'dl-plantes' }, PLANTES.map((p) => h('option', { value: p.n }))),
      g && !connue ? h('p', { class: 'avertissement' }, 'Ligne importée : ', h('strong', {}, g.texte || 'sans nom'), '. Choisis la plante.') : null,
      lPlante, lVariete, h('div', { class: 'deux-colonnes' }, lAnnee, lLimite), lQte,
      h('label', { class: 'champ' }, 'Notes du sachet', fNotes),
      h('button', { class: 'bouton primaire plein', type: 'submit' }, g ? 'Enregistrer' : 'Ajouter'),
      g ? h('div', { class: 'boutons' },
        PP()[g.pid] ? h('button', { class: 'bouton', type: 'button', onclick: () => { fermer(); Vues.fichePlante(g.pid); } }, Icone('plantes', 18), 'Fiche de culture') : null,
        h('button', { class: 'bouton danger', type: 'button', onclick: supprimer }, Icone('supprimer', 18), 'Retirer du stock')) : null));
    if (!connue) fPlante.focus();
  }

  function importerListe() {
    const zone = h('textarea', { rows: 8, placeholder: 'Tomate Cœur de bœuf 2024\nCarottes Nantaise 2023\nCapucine naine\nHaricot vert Contender 2022' });
    const fermer = App.modal('Importer une liste', h('div', { class: 'formulaire' },
      h('label', { class: 'champ' }, "Une graine par ligne (depuis un tableur, une note…). L'app reconnaît la plante, la variété et l'année.", zone),
      h('button', { class: 'bouton primaire plein', onclick: () => {
        gr.apercu = zone.value.split(/\r?\n/).map(App.reconnaitre).filter(Boolean).map((r) => ({ ...r, garder: true }));
        if (!gr.apercu.length) { gr.apercu = null; App.toast('Colle au moins une ligne.', true); return; }
        fermer(); App.rendre();
      } }, 'Analyser la liste')));
    zone.focus();
  }

  function apercuImport() {
    const reconnues = gr.apercu.filter((r) => r.pid).length;
    return h('section', { class: 'carte accent' },
      h('h2', {}, `Aperçu de l'import : ${reconnues} / ${gr.apercu.length} reconnues`),
      h('div', { class: 'tableau-defile' }, h('table', { class: 'tableau' },
        h('thead', {}, h('tr', {}, h('th', {}, ''), h('th', {}, 'Ligne'), h('th', {}, 'Plante'), h('th', {}, 'Variété'), h('th', {}, 'Année'))),
        h('tbody', {}, gr.apercu.map((r) => h('tr', { class: r.pid ? '' : 'inconnue' },
          h('td', {}, h('input', { type: 'checkbox', checked: r.garder, 'aria-label': 'Importer cette ligne', onchange: (e) => { r.garder = e.target.checked; } })),
          h('td', { class: 'sous' }, r.texte),
          h('td', {}, h('select', { 'aria-label': 'Plante', onchange: (e) => { r.pid = e.target.value || null; } },
            h('option', { value: '' }, 'À choisir'), PLANTES.map((p) => h('option', { value: p.id, selected: p.id === r.pid }, p.n)))),
          h('td', {}, h('input', { class: 'cellule', value: r.variete, 'aria-label': 'Variété', onchange: (e) => { r.variete = e.target.value; } })),
          h('td', {}, h('input', { class: 'cellule num', type: 'number', value: r.annee || '', 'aria-label': 'Année', onchange: (e) => { r.annee = +e.target.value || null; } }))))))),
      h('div', { class: 'boutons' },
        h('button', { class: 'bouton primaire', onclick: () => {
          const a = gr.apercu.filter((r) => r.garder);
          App.changer((s) => a.forEach((r) => s.graines.push({ id: uid(), pid: r.pid, variete: r.variete, annee: r.annee, texte: r.texte })));
          App.toast(`${a.length} graine${a.length > 1 ? 's' : ''} importée${a.length > 1 ? 's' : ''}.`);
          gr.apercu = null; App.rendre();
        } }, 'Importer la sélection'),
        h('button', { class: 'bouton', onclick: () => { gr.apercu = null; App.rendre(); } }, 'Annuler')));
  }

  function exporterCsv() {
    const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const lignes = [['Plante', 'Variété', 'Année du sachet', "Valable jusqu'en", 'Quantité', 'Notes'].join(';'),
      ...App.etat.graines.map((g) => [(PP()[g.pid] || {}).n || g.texte, g.variete, g.annee, g.limite, g.quantite, g.notes].map(esc).join(';'))];
    U.telecharger('mes-graines.csv', '﻿' + lignes.join('\n'), 'text/csv');
  }

  // ---------- Calendrier ----------
  const cal = { source: 'plan', cat: 'tous' };

  Vues.calendrier = function () {
    const annee = App.etat.annee;
    let lignes = [];
    if (cal.source === 'plan') {
      const plan = App.plan();
      const vus = new Map();
      for (const o of plan.objets) {
        if (o.t !== 'plante' || !PP()[o.pid]) continue;
        const decal = App.decalage(o, plan.objets);
        const cle = `${o.pid}|${decal}`;
        if (!vus.has(cle)) vus.set(cle, { p: PP()[o.pid], decal });
      }
      lignes = [...vus.values()];
    } else if (cal.source === 'graines') {
      lignes = [...new Set(App.etat.graines.map((g) => g.pid))].filter((id) => PP()[id]).map((id) => ({ p: PP()[id], decal: 0 }));
    } else {
      lignes = PLANTES.map((p) => ({ p, decal: 0 }));
    }
    if (cal.cat !== 'tous') lignes = lignes.filter((l) => l.p.cat === cal.cat);
    lignes.sort((a, b) => a.p.n.localeCompare(b.p.n));

    return h('div', { class: 'page' },
      tete(`Calendrier ${annee}`, App.climat.defaut ? 'Calculé pour un climat type : définis ton lieu pour des dates précises.' : `Calculé pour ${App.etat.lieu.nom} : dernière gelée ${periode(U.dateDuJour(annee, App.ctx.dg))}, première gelée ${periode(U.dateDuJour(annee, App.ctx.pg))}.`),
      h('div', { class: 'filtres' },
        h('div', { class: 'segmente', role: 'group', 'aria-label': 'Plantes affichées' },
          [['plan', `Mon plan ${annee}`], ['graines', 'Mes graines'], ['toutes', 'Toutes']].map(([k, n]) =>
            h('button', { class: cal.source === k ? 'actif' : '', 'aria-pressed': cal.source === k, onclick: () => { cal.source = k; App.rendre(); } }, n))),
        h('select', { 'aria-label': 'Catégorie', onchange: (e) => { cal.cat = e.target.value; App.rendre(); } },
          h('option', { value: 'tous' }, 'Toutes catégories'), Object.entries(CATEGORIES).map(([k, n]) => h('option', { value: k, selected: cal.cat === k }, n))),
        h('label', { class: 'champ-ligne' }, 'Saison ', h('select', { onchange: (e) => { App.etat.annee = +e.target.value; App.sauver(); App.rendre(); } },
          [annee - 1, annee, annee + 1].map((a) => h('option', { value: a, selected: a === annee }, a))))),
      legende(),
      lignes.length ? h('div', { class: 'gantt' },
        h('div', { class: 'gantt-ligne entete-gantt' }, h('div', { class: 'gantt-nom' }), barreAnnee([], annee, null, true)),
        lignes.map(({ p, decal }) => h('div', { class: 'gantt-ligne', onclick: () => Vues.fichePlante(p.id), role: 'button', tabindex: 0, onkeydown: (e) => { if (e.key === 'Enter') Vues.fichePlante(p.id); } },
          h('div', { class: 'gantt-nom' }, App.icone(p), ' ', p.n, decal ? h('span', { class: 'badge-abri' }, `abri +${decal} sem.`) : null),
          barreAnnee(Calendrier.segmentsAnnee(p, App.ctx, annee, decal), annee, p))))
        : vide('calendrier', cal.source === 'plan' ? 'Ton plan est vide pour cette saison.' : cal.source === 'graines' ? "Tu n'as pas encore ajouté de graines." : 'Aucune plante.'));
  };

  // ---------- Plantes ----------
  const pl = { recherche: '', cat: 'tous', fam: 'toutes' };

  Vues.plantes = function () {
    const q = normaliser(pl.recherche);
    const liste = PLANTES.filter((p) => (pl.cat === 'tous' || p.cat === pl.cat) && (pl.fam === 'toutes' || p.fam === pl.fam) &&
      (!q || normaliser(`${p.n} ${p.l} ${(p.al || []).join(' ')}`).includes(q)));
    const grille = h('div', { class: 'grille-plantes' });
    const remplir = (l) => grille.replaceChildren(...l.map((p) => h('button', { class: 'carte-plante', onclick: () => Vues.fichePlante(p.id) },
      h('div', { class: 'carte-plante-ic' }, p.ic || '🌱'),
      h('div', {}, h('div', { class: 'carte-plante-nom' }, p.n), h('div', { class: 'latin' }, p.l),
        h('div', { class: 'etiquettes' }, h('span', { class: 'etiquette' }, CATEGORIES[p.cat]), h('span', { class: 'etiquette gel-' + p.gel }, { tendre: 'gélive', demi: 'semi-rustique', rustique: 'rustique' }[p.gel]), p.per ? h('span', { class: 'etiquette' }, 'vivace') : null, p.perso ? h('span', { class: 'etiquette' }, 'perso') : null)))));
    remplir(liste);
    return h('div', { class: 'page' },
      tete('Plantes', `${PLANTES.length} fiches de culture, avec un calendrier calculé pour ton lieu.`),
      h('div', { class: 'filtres' },
        h('input', { type: 'search', placeholder: 'Chercher…', value: pl.recherche, 'aria-label': 'Chercher une plante', oninput: (e) => { pl.recherche = e.target.value; const qq = normaliser(e.target.value);
          remplir(PLANTES.filter((p) => (pl.cat === 'tous' || p.cat === pl.cat) && (pl.fam === 'toutes' || p.fam === pl.fam) && (!qq || normaliser(`${p.n} ${p.l} ${(p.al || []).join(' ')}`).includes(qq)))); } }),
        h('select', { 'aria-label': 'Catégorie', onchange: (e) => { pl.cat = e.target.value; App.rendre(); } },
          h('option', { value: 'tous' }, 'Toutes catégories'), Object.entries(CATEGORIES).map(([k, n]) => h('option', { value: k, selected: pl.cat === k }, n))),
        h('select', { 'aria-label': 'Famille', onchange: (e) => { pl.fam = e.target.value; App.rendre(); } },
          h('option', { value: 'toutes' }, 'Toutes familles'), Object.entries(FAMILLES).map(([k, f]) => h('option', { value: k, selected: pl.fam === k }, f.n)))),
      grille);
  };

  const fait = (nom, valeur) => h('div', { class: 'fait' }, h('dt', {}, nom), h('dd', {}, valeur));

  Vues.fichePlante = function (id) {
    const p = PP()[id];
    const annee = App.etat.annee;
    const assoc = App.associationsDe(id);
    const bons = assoc.filter((a) => a.sens === '+'), mauvais = assoc.filter((a) => a.sens === '-');
    const segs = Calendrier.segmentsAnnee(p, App.ctx, annee, 0);
    const segsSerre = Calendrier.segmentsAnnee(p, App.ctx, annee, Calendrier.ABRIS.serre);
    const js = !p.per && p.sd ? Calendrier.jourSol(App.ctx, p.sol) : null;
    const graines = App.grainesDe(id);
    const gel = { tendre: 'Gélive : tuée par le gel', demi: 'Semi-rustique : supporte de petites gelées', rustique: 'Rustique : résiste au froid' }[p.gel];
    const listeAssoc = (l) => h('ul', { class: 'liste-voisins' }, l.map((a) => h('li', { class: a.sens === '+' ? 'bon' : 'mauvais' },
      h('strong', {}, (PP()[a.autre] || { n: a.autre }).n), ` – ${a.note} `, h('span', { class: 'niveau niveau-' + a.niveau }, NIVEAUX[a.niveau]))));

    const contenu = h('div', { class: 'fiche' },
      h('div', { class: 'titre-plante' }, App.icone(p, '2.4em'), h('div', {}, h('div', { class: 'latin' }, p.l), h('div', {}, `${CATEGORIES[p.cat]} · ${FAMILLES[p.fam].n}`))),
      h('p', { class: 'conseil' }, p.c),
      p.perso ? h('p', { class: 'note' }, "Plante ajoutée à ton potager (absente du catalogue de l'app) : ses dates sont fixes, choisies pour ton lieu", p.source ? ` d'après ${p.source}` : '', ', et ne se décalent pas sous serre.') : null,
      h('h3', {}, `Calendrier ${annee} chez toi`),
      legende(p.cat === 'fleur' || p.cat === 'engrais'),
      h('div', { class: 'gantt compact' },
        h('div', { class: 'gantt-ligne entete-gantt' }, h('div', { class: 'gantt-nom' }), barreAnnee([], annee, null, true)),
        h('div', { class: 'gantt-ligne' }, h('div', { class: 'gantt-nom' }, 'Plein air'), barreAnnee(segs, annee, p)),
        h('div', { class: 'gantt-ligne' }, h('div', { class: 'gantt-nom' }, 'Sous serre'), barreAnnee(segsSerre, annee, p))),
      h('ul', { class: 'liste-dates' }, Calendrier.fenetres(p, App.ctx, annee, 0).map((s) => h('li', {},
        h('span', { class: 'pastille', style: { background: Calendrier.couleur(s.type, p) } }),
        `${Calendrier.libelle(s.type, p)} : ${fmtDate(s.debut)}${s.debut.getFullYear() !== annee ? ' ' + s.debut.getFullYear() : ''} → ${fmtDate(s.fin)}${s.fin.getFullYear() !== s.debut.getFullYear() || s.debut.getFullYear() !== annee ? ' ' + s.fin.getFullYear() : ''}`))),
      App.texteAppris(p, annee) ? h('p', { class: 'note' }, App.texteAppris(p, annee)) : null,
      js ? h('p', { class: 'note' }, `Chez toi, le sol atteint ${p.sol} °C (seuil pour semer en place) ${periode(U.dateDuJour(annee, js))} en moyenne.`) : null,
      p.sd && !p.per && Calendrier.jourSol(App.ctx, p.sol) == null ? h('p', { class: 'alerte' }, `Le sol n'atteint jamais ${p.sol} °C en moyenne chez toi : sème à l'abri ou sous serre.`) : null,
      h('h3', {}, 'Culture'),
      h('dl', { class: 'faits' },
        fait('Résistance au froid', gel),
        fait('Exposition', `${p.exp || 'soleil'}, environ ${p.soleil} h de soleil direct par jour`),
        fait('Espacement', `${p.esp[0]} cm entre plants, ${p.esp[1]} cm entre rangs`),
        fait('Hauteur', `≈ ${p.h} cm`),
        p.per || !p.dtm ? null : [fait(p.cat === 'fleur' || p.cat === 'engrais' ? 'Jusqu\'à la floraison' : 'Jusqu\'à la récolte', `${p.dtm[0]} à ${p.dtm[1]} jours ${p.dp ? 'après plantation' : 'après semis'}`)],
        p.sol ? fait('Sol mini pour semer', `${p.sol} °C`) : null,
        p.succ ? fait('Semis échelonnés', `toutes les ${p.succ} semaines`) : null,
        fait('Durée germinative', p.germ ? `${p.germ} an${p.germ > 1 ? 's' : ''}` : `se cultive à partir de ${{ plant: 'plants', bulbe: 'bulbes', tubercule: 'tubercules' }[p.achat] || 'plants'}`)),
      Terrain.blocOuPlanter(p, annee),
      bons.length ? [h('h3', {}, 'Bons voisins'), listeAssoc(bons)] : null,
      mauvais.length ? [h('h3', {}, 'À éloigner'), listeAssoc(mauvais)] : null,
      graines.length ? [h('h3', {}, 'Mes graines'), h('ul', { class: 'liste-simple' }, graines.map((g) => {
        const eg = App.etatGraine(g);
        return h('li', {}, `${g.variete || p.n}${g.annee ? ` (${g.annee})` : ''}`, eg ? h('span', { class: 'sous' }, ` – ${eg.texte}`) : null);
      }))] : null,
      h('h3', {}, 'Pour vérifier'),
      h('p', { class: 'note' }, h('a', { href: `https://fr.wikipedia.org/w/index.php?search=${encodeURIComponent((p.l || p.n).split(' var.')[0].split(' /')[0])}`, target: '_blank', rel: 'noopener' }, 'Wikipédia'), ' · ',
        h('a', { href: `https://www.rhs.org.uk/search?query=${encodeURIComponent((p.l || p.n).split(' var.')[0])}`, target: '_blank', rel: 'noopener' }, 'RHS'), ' · ',
        h('button', { class: 'lien', onclick: () => { fermer(); App.aller('reglages'); } }, 'Sources et méthode')));
    const fermer = App.modal(p.n, contenu, true);
  };

  // ---------- Achats ----------
  Vues.achats = function () {
    const annee = App.etat.annee, lignes = Jardin.achats(annee);
    const acheter = lignes.filter((l) => !l.enStock), stock = lignes.filter((l) => l.enStock);
    const reste = acheter.filter((l) => !l.achete).length;
    const ligne = (l) => h('li', { class: 'achat' + (l.achete ? ' fait' : '') },
      h('label', {}, l.enStock ? null : h('input', { type: 'checkbox', checked: l.achete, onchange: (e) => Jardin.cocherAchat(annee, l.p.id, e.target.checked) }),
        h('span', { class: 'vignette' }, App.icone(l.p)),
        h('span', { class: 'achat-texte' }, h('strong', {}, l.p.n), h('span', { class: 'sous' }, l.besoin, `, pour ${l.nb} plant${l.nb > 1 ? 's' : ''}`),
          l.stock.length ? h('span', { class: 'sous' }, 'En stock : ', l.stock.map((g) => `${g.variete || 'sans variété'}${g.annee ? ' ' + g.annee : ''}`).join(', ')) : null,
          l.vieilles ? h('span', { class: 'germ germ-vieille' }, 'Graines anciennes : teste la germination') : null)));
    return h('div', { class: 'page' },
      tete(`Achats ${annee}`, 'Calculés à partir de ton plan et comparés à ton stock de graines.',
        lignes.length ? h('button', { class: 'bouton', onclick: () => window.print() }, Icone('imprimer', 18), 'Imprimer') : null),
      lignes.length ? h('div', { class: 'deux-blocs' },
        h('section', { class: 'carte' }, h('div', { class: 'tete-bloc' }, h('h2', {}, 'À acheter'), h('span', { class: 'note' }, acheter.length ? (reste ? `${reste} sur ${acheter.length}` : 'Tout est acheté') : '')),
          acheter.length ? h('ul', { class: 'achats' }, acheter.map(ligne)) : vide('ok', 'Tu as déjà tout ce qu\'il faut.')),
        h('section', { class: 'carte' }, h('div', { class: 'tete-bloc' }, h('h2', {}, 'Déjà dans mon stock'), h('span', { class: 'note' }, stock.length || '')),
          stock.length ? h('ul', { class: 'achats' }, stock.map(ligne)) : vide('sachet', 'Aucune graine du plan dans ton stock.')))
        : vide('achats', `Ton plan ${annee} est vide : place des cultures et la liste se fera toute seule.`, boutonVers('plan', 'Dessiner mon potager')));
  };

  // ---------- Journal ----------
  const jo = { annee: new Date().getFullYear(), type: 'tous', pid: '' };
  const TYPES_JOURNAL = Object.fromEntries(Object.entries(Jardin.JOURNAL).map(([k, [ic, n]]) => [k, `${ic} ${n}`]));
  const urlsPhotos = new Map();

  Vues.journal = function () {
    const entrees = App.etat.journal
      .filter((e) => e.date.startsWith(String(jo.annee)) && (jo.type === 'tous' || e.type === jo.type) && (!jo.pid || e.pid === jo.pid))
      .sort((a, b) => b.date.localeCompare(a.date));

    const annees = [...new Set([new Date().getFullYear(), ...App.etat.journal.map((e) => +e.date.slice(0, 4))])].sort((a, b) => b - a);
    return h('div', { class: 'page' },
      tete('Journal', 'Semis, récoltes, observations et photos : le bilan sert à préparer la saison suivante.',
        h('button', { class: 'bouton primaire', onclick: () => Vues.noter() }, Icone('plus', 18), 'Noter')),
      h('div', { class: 'journal-grille' },
      h('section', { class: 'carte' },
        h('div', { class: 'tete-tableau' },
          h('select', { 'aria-label': 'Année', onchange: (e) => { jo.annee = +e.target.value; App.rendre(); } }, annees.map((a) => h('option', { value: a, selected: a === jo.annee }, a))),
          h('select', { 'aria-label': 'Type', onchange: (e) => { jo.type = e.target.value; App.rendre(); } }, h('option', { value: 'tous' }, 'Tous types'), Object.entries(TYPES_JOURNAL).map(([k, n]) => h('option', { value: k, selected: jo.type === k }, n))),
          h('select', { 'aria-label': 'Plante', onchange: (e) => { jo.pid = e.target.value; App.rendre(); } }, h('option', { value: '' }, 'Toutes plantes'),
            [...new Set(App.etat.journal.map((e) => e.pid).filter(Boolean))].map((id) => h('option', { value: id, selected: jo.pid === id }, PP()[id].n)))),
        entrees.length ? h('ul', { class: 'entrees' }, entrees.map(entreeJournal)) : vide('journal', 'Rien de noté ici pour le moment.')),
      h('div', {}, bilan(jo.annee), prevuReel(jo.annee))));
  };

  // Dates calculées et dates vécues : ce que le journal apprend pour les saisons suivantes.
  function prevuReel(annee) {
    const l = Jardin.comparaisons(annee), actif = App.etat.adapter !== false, date = (d) => fmtDate(d) + (d.getFullYear() !== annee ? ' ' + d.getFullYear() : '');
    const ecart = (n) => (!n ? h('span', { class: 'etiquette' }, 'comme prévu') : h('span', { class: 'etiquette' + (Math.abs(n) >= 10 ? ' poids' : '') }, `${Math.abs(n)} j plus ${n > 0 ? 'tard' : 'tôt'}`));
    return h('section', { class: 'carte prevu-reel' }, h('h2', {}, 'Prévu et réel'),
      l.length ? h('ul', { class: 'taches' }, l.map((c) => h('li', { class: 'tache' }, h('span', { class: 'vignette' }, App.icone(c.p)),
        h('div', { class: 'tache-texte' }, h('div', {}, h('strong', {}, c.p.n), ' ', ecart(c.ecart)),
          h('div', { class: 'sous' }, c.pose ? `mis en terre ou semé le ${date(c.pose)}, ` : '', `première récolte le ${date(c.recolte)} (prévue entre le ${date(c.prevu[0])} et le ${date(c.prevu[1])})`)))))
        : h('p', { class: 'note' }, "Note le semis ou la plantation, puis la première récolte de chaque culture : l'app comparera avec ses prévisions."),
      h('p', { class: 'note' }, actif ? "L'année d'après, les dates de ces plantes se décalent d'une partie de l'écart : la moitié après une saison notée, davantage quand plusieurs saisons vont dans le même sens. La protection contre le gel ne change pas."
        : "L'adaptation des dates est désactivée dans les Réglages."));
  }

  // Fenêtre « Noter au journal » : depuis le journal, une tâche de l'accueil ou la page d'un bac (type, plante et lieu déjà choisis).
  Vues.noter = function ({ type = 'observation', pid = '', lieu = '' } = {}) {
    const fDate = h('input', { type: 'date', value: isoDate(aujourdhui()), required: true });
    const fType = h('select', { onchange: () => { zoneQte.hidden = fType.value !== 'recolte'; } }, Object.entries(TYPES_JOURNAL).map(([k, n]) => h('option', { value: k, selected: k === type }, n)));
    const fPlante = h('select', {}, h('option', { value: '' }, 'Aucune en particulier'), [...PLANTES].sort((a, b) => a.n.localeCompare(b.n)).map((p) => h('option', { value: p.id, selected: p.id === pid }, p.n)));
    const fLieu = Jardin.choixLieu(lieu);
    const fQte = h('input', { type: 'number', inputmode: 'decimal', min: 0, step: 0.01, placeholder: '0', 'aria-label': 'Quantité récoltée' });
    const fUnite = h('select', { 'aria-label': 'Unité' }, Jardin.UNITES.map((u) => h('option', {}, u)));
    const zoneQte = h('div', { class: 'champ', hidden: type !== 'recolte' }, 'Quantité', h('div', { class: 'ligne-champ' }, fQte, fUnite));
    const fNote = h('textarea', { rows: 3, placeholder: 'Ce que tu as fait ou observé' });
    const fPhotos = h('input', { type: 'file', accept: 'image/*', multiple: true });
    const enregistrer = async (ev) => {
      ev.preventDefault();
      const bouton = ev.target.querySelector('button[type=submit]');
      bouton.disabled = true;
      try {
        const photos = [];
        for (const f of fPhotos.files) { const id = uid(); await U.photos.ecrire(id, await U.reduirePhoto(f)); photos.push(id); }
        const e = { date: fDate.value, type: fType.value, pid: fPlante.value || null, note: fNote.value.trim(), photos, lieu: fLieu && fLieu.value };
        if (e.type === 'recolte' && fQte.value) { e.qte = +fQte.value; e.unite = fUnite.value; }
        jo.annee = +fDate.value.slice(0, 4);
        fermer();
        Jardin.noter(e, e.qte ? `Récolte notée : ${nombre(e.qte, 2)} ${e.unite}.` : 'Noté au journal.');
      } catch (err) {
        App.toast("Impossible d'enregistrer : " + err.message, true);
        bouton.disabled = false;
      }
    };
    const fermer = App.modal('Noter au journal', h('form', { class: 'formulaire', onsubmit: enregistrer },
      h('div', { class: 'deux-colonnes' }, h('label', { class: 'champ' }, 'Quoi', fType), h('label', { class: 'champ' }, 'Date', fDate)),
      h('label', { class: 'champ' }, 'Plante', fPlante), fLieu ? h('label', { class: 'champ' }, 'Où', fLieu) : null, zoneQte,
      h('label', { class: 'champ' }, 'Note', fNote), h('label', { class: 'champ' }, 'Photos', fPhotos),
      h('button', { class: 'bouton primaire plein', type: 'submit' }, 'Enregistrer')));
    (type === 'recolte' ? fQte : fNote).focus();
  };

  Vues.entreeJournal = entreeJournal;
  function entreeJournal(e) {
    const p = e.pid && PP()[e.pid], lieu = Jardin.nomLieuNote(e);
    const vignettes = h('div', { class: 'vignettes' });
    for (const id of e.photos || []) {
      const img = h('img', { alt: 'Photo du jardin', loading: 'lazy', onclick: () => App.modal(fmtDateLongue(lireIso(e.date)), h('img', { src: img.src, class: 'photo-grande', alt: 'Photo du jardin' }), true) });
      vignettes.append(img);
      if (urlsPhotos.has(id)) img.src = urlsPhotos.get(id);
      else Synchro.photo(id).then((b) => { if (b) { const u = URL.createObjectURL(b); urlsPhotos.set(id, u); img.src = u; } });
    }
    const [ic, nom] = Jardin.JOURNAL[e.type] || ['📝', e.type];
    return h('li', { class: 'entree' },
      h('span', { class: 'vignette', 'aria-hidden': 'true' }, h('span', { class: 'ic' }, p ? p.ic || ic : ic)),
      h('div', { class: 'entree-corps' },
        h('div', { class: 'entree-tete' }, h('strong', {}, nom, p ? ` : ${p.n}` : ''), e.qte ? h('span', { class: 'etiquette poids' }, `${nombre(e.qte, 2)} ${e.unite}`) : null),
        h('div', { class: 'sous' }, fmtDate(lireIso(e.date)), e.par ? `, par ${e.par}` : '', lieu ? [', ', h('a', { href: '#bac=' + e.lieu }, lieu)] : null),
        e.note ? h('p', {}, e.note) : null,
        (e.photos || []).length ? vignettes : null),
      h('button', { class: 'bouton-icone', 'aria-label': 'Supprimer', title: 'Supprimer', onclick: async () => {
        if (!confirm('Supprimer cette entrée ?')) return;
        for (const id of e.photos || []) { await U.photos.supprimer(id); Synchro.supprimerPhoto(id); }
        App.changer((s) => s.journal.splice(s.journal.indexOf(e), 1));
      } }, Icone('supprimer', 18)));
  }

  function bilan(annee) {
    const ent = App.etat.journal.filter((e) => e.date.startsWith(String(annee)));
    const recoltes = {};
    for (const e of ent) if (e.type === 'recolte' && e.pid && e.qte) {
      const r = (recoltes[e.pid] ||= { kg: 0, pieces: 0, bottes: 0 });
      if (e.unite === 'kg') r.kg += e.qte; else if (e.unite === 'g') r.kg += e.qte / 1000; else if (e.unite === 'pièces') r.pieces += e.qte; else r.bottes += e.qte;
    }
    const tri = Object.entries(recoltes).sort((a, b) => b[1].kg - a[1].kg || b[1].pieces - a[1].pieces);
    const totalKg = tri.reduce((s, [, r]) => s + r.kg, 0);
    const problemes = ent.filter((e) => e.type === 'probleme');
    const max = tri.length ? tri[0][1].kg : 0;
    const quantite = (r) => [r.kg ? `${nombre(r.kg, r.kg < 10 ? 2 : 1)} kg` : null, r.pieces ? `${r.pieces} pièces` : null, r.bottes ? `${r.bottes} bottes` : null].filter(Boolean).join(' + ');
    return h('section', { class: 'carte bilan' },
      h('h2', {}, `Bilan ${annee}`),
      tri.length ? [
        h('p', { class: 'grand-chiffre' }, `${nombre(totalKg)} kg`, h('span', { class: 'sous' }, ' récoltés')),
        h('ul', { class: 'recoltes' }, tri.map(([id, r]) => h('li', {}, App.icone(PP()[id] || {}), h('span', {}, (PP()[id] || { n: 'Plante retirée' }).n), h('b', {}, quantite(r)),
          max && r.kg ? h('i', { style: { width: Math.max(3, (r.kg / max) * 100) + '%' } }) : null))),
      ] : h('p', { class: 'note' }, 'Aucune récolte pesée cette année.'),
      problemes.length ? [h('h3', {}, 'Problèmes notés'), h('ul', { class: 'liste-simple' }, problemes.slice(0, 6).map((e) =>
        h('li', {}, `${fmtDate(lireIso(e.date))}, ${e.pid && PP()[e.pid] ? PP()[e.pid].n + ' : ' : ''}${e.note || ''}`)))] : null);
  }

  // ---------- Réglages ----------
  Vues.reglages = function () {
    const lieu = App.etat.lieu;
    return h('div', { class: 'page' },
      tete('Réglages'),
      h('div', { class: 'deux-blocs' },
        h('section', { class: 'carte' }, h('h2', {}, 'Lieu du potager'),
          lieu ? h('p', {}, h('strong', {}, lieu.nom), lieu.detail ? `, ${lieu.detail}` : '', h('br'), h('span', { class: 'sous' }, `${lieu.lat.toFixed(3)}, ${lieu.lon.toFixed(3)}${App.climat.elev != null ? ` · altitude du point météo ${Math.round(App.climat.elev)} m` : ''}`)) : h('p', { class: 'note' }, 'Aucun lieu défini.'),
          choixLieu(() => App.aller('maintenant')),
          lieu ? h('button', { class: 'bouton petit', onclick: async () => { App.toast('Mise à jour…'); await App.chargerMeteo(true); App.rendre(); App.toast(App.erreurMeteo || 'Météo mise à jour.', !!App.erreurMeteo); } }, [Icone('actualiser', 16), 'Recharger la météo']) : null),
        h('section', { class: 'carte' }, h('h2', {}, 'Prudence face au gel'),
          h('p', { class: 'note' }, "Les dates de gelée varient d'une année à l'autre. Choisis le niveau de risque accepté pour la dernière gelée de printemps (et la première d'automne)."),
          [[0.5, '50 % : date moyenne (une année sur deux, il gèlera encore après)'], [0.8, '80 % : conseillé'], [0.9, '90 % : très prudent']].map(([v, n]) =>
            h('label', { class: 'radio' }, h('input', { type: 'radio', name: 'risque', checked: App.etat.risque === v, onchange: () => { App.etat.risque = v; App.majContexte(); App.sauver(); App.rendre(); } }), ' ', n)),
          h('h2', { class: 'suite' }, 'Dates adaptées à ton jardin'),
          h('label', { class: 'radio' }, h('input', { type: 'checkbox', checked: App.etat.adapter !== false, onchange: (e) => { App.etat.adapter = e.target.checked; App.majAppris(); App.sauver(); App.rendre(); } }),
            " Tenir compte du journal des saisons passées pour les récoltes et les mises en place"),
          !App.climat.defaut ? h('p', { class: 'note' }, `Sur ${App.climat.dgAnnees.length} ans : dernière gelée la plus précoce ${fmtDate(U.dateDuJour(2001, Math.max(1, Math.min(...App.climat.dgAnnees))))}, la plus tardive ${fmtDate(U.dateDuJour(2001, Math.max(...App.climat.dgAnnees)))}.`) : null)),
      h('div', { class: 'deux-blocs' },
        h('section', { class: 'carte' }, h('h2', {}, 'Sauvegarde'),
          h('p', { class: 'note' }, Synchro.connecte()
            ? `Ton potager est enregistré sur le serveur et dans ce navigateur. Une sauvegarde de temps en temps reste une bonne précaution.`
            : "Tes données restent dans ce navigateur, sur cet ordinateur. Exporte-les régulièrement pour ne rien perdre, ou pour les transférer sur un autre appareil."),
          copiesAuto(),
          h('div', { class: 'boutons' },
            Synchro.connecte() ? h('button', { class: 'bouton', onclick: Copies.ouvrir }, Icone('retour', 18), 'Revenir en arrière') : null,
            h('button', { class: 'bouton primaire', onclick: () => exporter(true) }, [Icone('telecharger', 18), 'Tout exporter (avec photos)']),
            h('button', { class: 'bouton', onclick: () => exporter(false) }, [Icone('telecharger', 18), 'Exporter sans photos']),
            h('label', { class: 'bouton' }, Icone('importer', 18), 'Importer une sauvegarde', h('input', { type: 'file', accept: '.json,application/json,image/*', multiple: true, hidden: true, onchange: importer }))),
          h('hr'),
          h('button', { class: 'bouton danger petit', onclick: () => {
            if (!confirm(Synchro.connecte()
              ? 'Effacer les données de ce navigateur et te déconnecter ? Le potager en ligne n\'est pas touché : tu le retrouveras en te reconnectant.'
              : 'Effacer toutes les données (plans, graines, journal) ? Exporte une sauvegarde avant si besoin.')) return;
            Synchro.oublier();
            localStorage.removeItem('potager'); localStorage.removeItem('climat'); localStorage.removeItem('previsions');
            indexedDB.deleteDatabase('potager');
            location.reload();
          } }, 'Tout effacer')),
        h('section', { class: 'carte' }, h('h2', {}, 'Apparence'),
          h('p', { class: 'note' }, 'Sur cet appareil seulement.'),
          h('div', { class: 'segmente', role: 'group', 'aria-label': 'Apparence' }, [[null, 'ecran', "Comme l'appareil"], ['light', 'soleil', 'Clair'], ['dark', 'lune', 'Sombre']].map(([v, ic, n]) =>
            h('button', { class: App.theme() === v ? 'actif' : '', 'aria-pressed': String(App.theme() === v), onclick: () => { App.changerTheme(v); App.rendre(); } }, Icone(ic, 17), n))),
          h('h2', { class: 'suite' }, 'Compte et partage'),
          h('p', { class: 'note' }, Synchro.connecte() ? `Potager « ${Synchro.nomJardin()} » en ligne.` : 'Ton potager est seulement dans ce navigateur.'),
          boutonVers('compte', Synchro.connecte() ? 'Gérer mon compte' : 'Se connecter'))),
      h('section', { class: 'carte prose' }, h('h2', {}, 'Sources et méthode'),
          h('p', {}, "Les données des plantes (espacements, températures de germination, durées de culture, durée de vie des graines) sont des valeurs courantes, compilées à partir des références ci-dessous et de la pratique jardinière. Elles restent indicatives : en cas de doute, suis les indications de ton sachet."),
          h('p', {}, "Calendrier : chaque plante a ses fenêtres en semaines autour des dates de gelée. Ces dates viennent des 20 dernières années de météo à ta position (températures minimales journalières à 2 m), au niveau de prudence choisi. Les semis en place attendent en plus que le sol atteigne la température de germination (moyenne sur 20 ans), et l'écran Maintenant vérifie la température prévue."),
          h('p', {}, "Associations : « prouvé par des essais » = effet mesuré dans des publications ; « raison pratique » = logique sanitaire (maladies ou ravageurs communs) ; « tradition » = conseil courant non démontré."),
          h('ul', { class: 'sources' }, SOURCES.map((s) => h('li', {}, h('a', { href: s.u, target: '_blank', rel: 'noopener' }, s.n))))));
  };

  Vues.compte = () => Synchro.vue();

  // Copies faites chaque nuit par un ordinateur (agent/potager-mcp.mjs sauvegarde), qui notent leur passage dans le potager.
  function copiesAuto() {
    const l = Object.entries(App.etat.sauvegardes || {}).sort((a, b) => b[1].date.localeCompare(a[1].date));
    return l.map(([nom, s]) => {
      const d = new Date(s.date), jours = Math.floor((Date.now() - d) / U.JOUR);
      return h('div', { class: 'bandeau ' + (jours > 3 ? 'ambre' : 'info') }, Icone(jours > 3 ? 'alerte' : 'ok', 20), h('div', {},
        h('strong', {}, jours > 3 ? `Pas de copie automatique depuis ${jours} jours` : 'Copie automatique en service'),
        h('p', {}, `Sur « ${nom} », le ${fmtDateLongue(d)} à ${d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}, avec ${s.photos} photo${s.photos > 1 ? 's' : ''}.`)));
    });
  }

  async function exporter(avecPhotos) {
    const donnees = { app: 'mon-potager', version: 1, exporte: new Date().toISOString(), etat: App.etat };
    if (avecPhotos) {
      App.toast('Préparation des photos…');
      donnees.photos = {};
      // Les photos du journal, y compris celles ajoutées sur un autre appareil (téléchargées au besoin).
      for (const k of new Set(App.etat.journal.flatMap((e) => e.photos || []))) {
        const b = await Synchro.photo(k);
        if (b instanceof Blob) donnees.photos[k] = await U.blobVersDataUrl(b);
      }
    }
    U.telecharger(`potager-${isoDate(new Date())}.json`, JSON.stringify(donnees));
  }

  async function importer(e) {
    // Un fichier exporté, ou une copie automatique avec ses photos (nommées d'après leur clé) choisies en même temps.
    const fichiers = [...e.target.files], f = fichiers.find((x) => /\.json$/i.test(x.name)) || fichiers[0];
    if (!f) return;
    e.target.value = '';
    try {
      const d = JSON.parse(await f.text());
      if (d.app !== 'mon-potager' || !d.etat) throw new Error("ce fichier n'est pas une sauvegarde de Mon potager");
      if (!confirm(Synchro.connecte()
        ? `Remplacer les données actuelles par celles de la sauvegarde ? Le potager partagé « ${Synchro.nomJardin()} » sera aussi remplacé pour tous ses membres.`
        : 'Remplacer les données actuelles par celles de la sauvegarde ?')) return;
      for (const [k, u] of Object.entries(d.photos || {})) await U.photos.ecrire(k, await U.dataUrlVersBlob(u));
      const cles = new Set((d.etat.journal || []).flatMap((x) => x.photos || []));
      for (const x of fichiers) { const k = x.name.replace(/\.\w+$/, ''); if (x !== f && cles.has(k)) await U.photos.ecrire(k, new Blob([await x.arrayBuffer()], { type: x.type || 'image/jpeg' })); }
      const { sauvegardes } = App.etat; // passages de la copie automatique : ceux d'aujourd'hui, pas ceux du fichier
      App.etat = Object.assign(App.etatDefaut(), d.etat);
      if (sauvegardes) App.etat.sauvegardes = sauvegardes;
      App.sauver();
      await App.chargerMeteo();
      App.rendre();
      App.toast('Sauvegarde importée.');
    } catch (err) { App.toast('Import impossible : ' + err.message, true); }
  }
})();
