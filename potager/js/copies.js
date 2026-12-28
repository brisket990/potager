/* « Revenir en arrière » (Réglages → Sauvegarde) : les copies datées rangées sur le serveur.
 * Elles sont faites chaque nuit (agent/sauvegarde.mjs), plus une juste avant chaque retour en arrière, pour pouvoir l'annuler.
 * On choisit une date, on voit ce qui change, puis on reprend tout ou seulement le plan, les graines, le journal ou les réglages. */
(function () {
  const { h } = U;
  const clone = (x) => (x === undefined ? undefined : JSON.parse(JSON.stringify(x)));

  // Clés de App.etat par partie. « reglages » prend toutes les autres, pour ne rien oublier si l'état s'enrichit.
  const PARTIES = [
    ['plan', 'Plan', ['plans', 'jardin', 'orientation', 'geo', 'fond']],
    ['graines', 'Graines et achats', ['graines', 'plantesPerso', 'achats']],
    ['journal', 'Journal', ['journal']],
    ['reglages', 'Lieu et réglages', null],
  ];
  const HORS_COPIE = ['annee', 'version', 'sauvegardes']; // jamais remplacés
  const connues = PARTIES.flatMap((p) => p[2] || []);
  const clesDe = (id, ...etats) => PARTIES.find((p) => p[0] === id)[2]
    || [...new Set(etats.flatMap(Object.keys))].filter((k) => !connues.includes(k) && !HORS_COPIE.includes(k));

  // Comparaison qui ignore l'ordre des clés et les valeurs absentes (la synchronisation peut les réordonner).
  const canon = (x) => (Array.isArray(x) ? x.map(canon) : x && typeof x === 'object'
    ? Object.fromEntries(Object.keys(x).filter((k) => x[k] !== undefined).sort().map((k) => [k, canon(x[k])])) : x);
  const texte = (x) => JSON.stringify(canon(x)) || '';

  const listes = {
    plan: (e) => Object.entries(e.plans || {}).flatMap(([an, p]) => (p.objets || []).map((o) => [an + ':' + o.id, o])),
    graines: (e) => [...(e.graines || []), ...(e.plantesPerso || [])].map((x) => [x.id, x]),
    journal: (e) => (e.journal || []).map((x) => [x.id, x]),
    reglages: () => [],
  };
  const HORS_LISTE = { plan: ['jardin', 'orientation', 'geo', 'fond'], graines: ['achats'], journal: [] };

  // Ce que ferait le retour pour une partie : éléments qui reviennent, qui disparaissent, qui changent.
  function differences(id, actuel, copie) {
    const A = new Map(listes[id](actuel)), C = new Map(listes[id](copie));
    const d = { reviennent: 0, partent: 0, changent: 0, autre: false };
    for (const [k, x] of C) if (!A.has(k)) d.reviennent++; else if (texte(x) !== texte(A.get(k))) d.changent++;
    for (const k of A.keys()) if (!C.has(k)) d.partent++;
    d.autre = (HORS_LISTE[id] || clesDe(id, actuel, copie)).some((k) => texte(actuel[k]) !== texte(copie[k]));
    d.rien = !d.reviennent && !d.partent && !d.changent && !d.autre;
    return d;
  }
  const pl = (n, un, des) => `${n} ${n > 1 ? des : un}`;
  function phrase(id, d) {
    if (d.rien) return 'Rien n\'a changé depuis.';
    const l = [];
    if (d.reviennent) l.push(pl(d.reviennent, 'élément revient', 'éléments reviennent'));
    if (d.changent) l.push(pl(d.changent, 'reprend son ancien état', 'reprennent leur ancien état'));
    if (d.partent) l.push(pl(d.partent, 'ajouté depuis disparaît', 'ajoutés depuis disparaissent'));
    if (d.autre) l.push({ plan: 'les dimensions ou l\'affichage du terrain changent', graines: 'la liste d\'achats change' }[id] || 'les réglages changent');
    const t = l.join(', ') + '.';
    return t[0].toUpperCase() + t.slice(1);
  }

  // Nouvel état : l'actuel, avec les parties choisies reprises de la copie.
  function reprendre(actuel, copie, choisies) {
    const res = clone(actuel);
    for (const id of choisies) for (const k of clesDe(id, actuel, copie)) {
      if (copie[k] === undefined) delete res[k]; else res[k] = clone(copie[k]);
    }
    // Une plante perso peut servir au plan ou au journal sans que les graines soient reprises (et inversement) : on n'en perd aucune.
    if (choisies.length < PARTIES.length) {
      const ids = new Set((res.plantesPerso ||= []).map((p) => p.id));
      for (const p of [...(actuel.plantesPerso || []), ...(copie.plantesPerso || [])]) if (!ids.has(p.id)) { ids.add(p.id); res.plantesPerso.push(clone(p)); }
    }
    return res;
  }

  const quand = (c) => new Date(c.moment.replace(' ', 'T'));
  const jourDe = (d) => { const t = d.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: d.getFullYear() === new Date().getFullYear() ? undefined : 'numeric' }); return t[0].toUpperCase() + t.slice(1); };
  const heureDe = (d) => d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
  const contenu = (r) => (r ? [pl(r.plan, 'élément au plan', 'éléments au plan'), pl(r.graines, 'sachet', 'sachets'), pl(r.journal, 'note', 'notes')].join(', ') : '');

  async function ouvrir() {
    const corps = h('div', { class: 'copies' }, h('p', { class: 'note' }, 'Recherche des copies…'));
    const fermer = App.modal('Revenir en arrière', corps);
    const erreur = (e) => corps.replaceChildren(h('p', { class: 'avertissement' }, e.status === 404
      ? "Le serveur n'est pas encore prêt à garder les copies : il reste à y importer la nouvelle structure (notice pocketbase/LISEZMOI.md)." : e.message));
    let liste;
    try { liste = await Synchro.copies(); } catch (e) { erreur(e); return; }

    function choisirDate() {
      if (!liste.length) { corps.replaceChildren(h('p', {}, 'Aucune copie pour l\'instant. La première arrive cette nuit.')); return; }
      corps.replaceChildren(
        h('p', { class: 'note' }, 'Choisis une date. Tu verras ce qui change avant de confirmer.'),
        h('ul', { class: 'liste-copies' }, liste.map((c) => {
          const d = quand(c);
          const b = h('button', { onclick: async () => {
            b.disabled = true;
            try { montrer(c, Object.assign(App.etatDefaut(), await Synchro.copie(c.id))); } catch (e) { b.disabled = false; App.toast(e.message, true); }
          } },
            h('span', {}, h('strong', {}, jourDe(d)), h('span', { class: 'sous' }, `${heureDe(d)}${c.origine === 'avant' ? ', juste avant un retour en arrière' : ''}`), h('span', { class: 'sous' }, contenu(c.resume))),
            Icone('suite', 18));
          return h('li', {}, b);
        })));
      corps.querySelector('button').focus();
    }

    function montrer(c, copie) {
      const diffs = PARTIES.map(([id, nom]) => [id, nom, differences(id, App.etat, copie)]);
      const choix = new Set(diffs.filter(([, , d]) => !d.rien).map(([id]) => id));
      const photos = new Set(App.etat.journal.flatMap((e) => e.photos || []));
      const photosPerdues = copie.journal.some((e) => (e.photos || []).some((p) => !photos.has(p)));
      const confirmer = h('button', { class: 'bouton primaire plein', disabled: !choix.size, onclick: async () => {
        confirmer.disabled = true;
        try { await Synchro.garderCopie(); } catch (e) {
          confirmer.disabled = false;
          App.toast(`Rien n'a été changé : la copie de sécurité d'avant le retour n'a pas pu être faite (${e.message})`, true);
          return;
        }
        const avant = clone(App.etat), choisies = [...choix];
        fermer();
        Synchro.remplacer(reprendre(App.etat, copie, choisies));
        // Annuler ne touche qu'aux parties reprises : le reste a pu bouger entre-temps.
        App.toast(`Potager du ${U.fmtDateLongue(quand(c))} repris.`, false, { label: 'Annuler', fn: () => { Synchro.remplacer(reprendre(App.etat, avant, choisies)); App.toast('Retour annulé.'); } });
      } }, 'Reprendre cette version');
      corps.replaceChildren(...[
        h('button', { class: 'bouton petit', onclick: choisirDate }, Icone('retour', 16), 'Autres dates'),
        h('h3', {}, `${jourDe(quand(c))}, ${heureDe(quand(c))}`),
        choix.size ? h('p', { class: 'note' }, 'Coche ce que tu veux reprendre. Le reste ne bouge pas.') : h('p', {}, 'Ton potager est identique à cette copie.'),
        h('ul', { class: 'choix-copie' }, diffs.map(([id, nom, d]) => h('li', {}, h('label', {},
          h('input', { type: 'checkbox', checked: !d.rien, disabled: d.rien, onchange: (e) => { if (e.target.checked) choix.add(id); else choix.delete(id); confirmer.disabled = !choix.size; } }),
          h('span', {}, h('strong', {}, nom), h('span', { class: 'sous' }, phrase(id, d))))))),
        photosPerdues ? h('p', { class: 'note' }, 'Les photos supprimées depuis reviennent avec la prochaine copie de nuit.') : null,
        choix.size ? h('p', { class: 'note' }, `Le potager « ${Synchro.nomJardin()} » change pour tous ses membres. Une copie de maintenant est gardée 2 mois dans la liste, pour pouvoir revenir.`) : null,
        choix.size ? confirmer : null].filter(Boolean));
    }
    choisirDate();
  }

  window.Copies = { ouvrir, differences, reprendre };
})();
