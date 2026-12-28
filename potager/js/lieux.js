/* Emplacements (bacs, pots, abris) : « Que planter ici ? », page d'un emplacement et étiquettes à scanner. */
(function () {
  const { h, fmtDate, isoDate, lireIso, ajouterJours, aujourdhui, uid, periode } = U;
  const PP = () => PLANTES_PAR_ID;
  const JOUR = U.JOUR, ECART_TEMPS = 7 * JOUR;
  const nombre = Jardin.nombre;

  // ---------- Géométrie d'un emplacement (servie aussi à l'arrangement automatique) ----------
  // Une zone se remplit le long de son grand côté (axe), sur toute sa largeur W, avec une petite marge m.
  function zone(o, objets) {
    const m = o.t === 'bac' ? 0.05 : 0.02;
    return {
      obj: o, rond: o.t === 'pot', axe: o.w >= o.h ? 'x' : 'y', m,
      L: Math.max(o.w, o.h) - 2 * m, W: Math.min(o.w, o.h) - 2 * m,
      decal: Calendrier.ABRIS[o.t] || App.decalage(o, objets),
      nom: o.nom || (o.t === 'pot' ? 'pot' : o.t === 'bac' ? 'bac' : o.t),
    };
  }
  // Rectangle d'un bloc placé à la position s (le long de la zone), dans le repère de la zone, pivoté comme elle.
  function rectDe(z, s, len) {
    const o = z.obj;
    if (z.rond) return { x: o.x, y: o.y, w: o.w, h: o.h };
    const r2 = (v) => Math.round(v * 100) / 100;
    const [lx, ly, w, haut] = z.axe === 'x' ? [z.m + s, z.m, len, z.W] : [z.m, z.m + s, z.W, len];
    const [cx, cy] = G.versMonde(o, lx + w / 2, ly + haut / 2);
    const r = { x: r2(cx - w / 2), y: r2(cy - haut / 2), w: r2(w), h: r2(haut) };
    if (o.rot) r.rot = o.rot;
    return r;
  }

  // ---------- Que planter ici ? ----------
  const POIDS = { etude: 6, pratique: 4, tradition: 1 };

  // Cultures qui touchent l'emplacement pendant une saison, y compris celles de la saison d'avant encore en place (ail d'automne).
  function presentes(o, annee) {
    const res = [];
    for (const a of [annee - 1, annee]) {
      const objets = (App.etat.plans[a] || { objets: [] }).objets;
      for (const q of objets) {
        const p = q.t === 'plante' && PP()[q.pid];
        if (!p || (a < annee && p.per) || G.distance(q, o) > 0.6) continue;
        const occ = App.occupation(q, objets, a);
        if (occ && occ.fin >= new Date(annee, 0, 1)) res.push({ o: q, p, debut: occ.debut, fin: occ.fin, dedans: G.chevauche(q, o), vivace: !!p.per });
      }
    }
    return res;
  }

  // Plus longs espaces libres le long de la zone pendant [debut, fin] : [[début, fin], …] en mètres.
  function espaces(z, cultures, debut, fin) {
    const pris = cultures.filter((c) => c.dedans && c.debut < ajouterJours(fin, 0) && c.fin > debut).map((c) => {
      if (z.rond) return [0, z.L];
      const l = G.coins(c.o).map(([x, y]) => G.versLocal(z.obj, x, y)[z.axe === 'x' ? 0 : 1] - z.m);
      return [Math.min(...l), Math.max(...l)];
    }).sort((a, b) => a[0] - b[0]);
    const libres = [];
    let c = 0;
    for (const [a, b] of pris) { if (a > c + 1e-6) libres.push([c, a]); c = Math.max(c, b); }
    if (z.L > c + 1e-6) libres.push([c, z.L]);
    return libres;
  }

  // Moments où de la place se libère : dès que possible, puis après chaque culture qui finit avant la mi-novembre.
  function moments(o, annee) {
    const ajd = aujourdhui(), depart = new Date(annee, 0, 1) > ajd ? new Date(annee, 0, 1) : ajd;
    const res = [{ nom: 'Dès que possible', du: depart, au: null }];
    for (const c of presentes(o, annee).filter((x) => x.dedans && !x.vivace).sort((a, b) => a.fin - b.fin)) {
      const du = ajouterJours(c.fin, 1);
      if (du <= depart || du > new Date(annee, 10, 15)) continue;
      const deja = res.find((x) => x.au && Math.abs(x.du - du) <= 5 * JOUR);
      if (deja) { if (!deja.noms.includes(c.p.n)) deja.noms.push(c.p.n); if (du > deja.du) { deja.du = du; deja.au = ajouterJours(du, 75); } } else res.push({ noms: [c.p.n], du, au: ajouterJours(du, 75) });
    }
    // Chaque moment va jusqu'au suivant : une plante n'est proposée que dans un seul.
    res.forEach((x, i) => {
      const suivant = res[i + 1];
      if (suivant) x.au = ajouterJours(suivant.du, -1);
      x.nom ||= `Après : ${x.noms.join(', ').toLowerCase()}`;
    });
    return res;
  }

  // Plantes proposées pour un emplacement à partir d'un moment, de la meilleure à la moins bonne.
  // Écartées d'office : pas assez de soleil, même famille au même endroit depuis moins de 3 ans, mauvais voisinage sérieux, pas la place.
  function idees(o, annee, moment) {
    const plan = App.etat.plans[annee] || { objets: [] }, objets = plan.objets, z = zone(o, objets);
    const cultures = presentes(o, annee), auPlan = new Set(objets.filter((q) => q.t === 'plante').map((q) => q.pid));
    const personnes = (App.etat.auto || {}).personnes || 2, res = [], ecartees = { soleil: 0, rotation: 0, voisin: 0 };
    for (const p of PLANTES) {
      if (p.per && p.esp[0] >= 150) continue; // les arbres fruitiers ne vont pas dans un bac
      const sp = p.esp[0] / 100;
      if (sp > z.W * (z.rond ? 1.25 : 1.5) || (z.rond && p.h > 220)) continue;
      const defaut = Calendrier.occupation(p, App.ctx, annee, z.decal);
      if (!defaut) continue;
      const fenetres = Calendrier.fenetres(p, App.ctx, annee, z.decal);
      let choix = null;
      for (const f of fenetres.filter((x) => ['pl', 'sd', 'sa'].includes(x.type)).sort((a, b) => a.debut - b.debut)) {
        const du = f.debut > moment.du ? f.debut : moment.du;
        const debuts = [!p.per && defaut.debut >= du && defaut.debut <= f.fin ? defaut.debut : du, ...cultures.map((c) => ajouterJours(c.fin, 1)).filter((d) => d > du)]
          .filter((d) => d <= f.fin && (!moment.au || d <= moment.au)).sort((a, b) => a - b);
        for (const debut of debuts) {
          const force = Math.abs(debut - defaut.debut) > JOUR / 2 ? debut : null; // date écrite dans le plan si ce n'est pas celle par défaut
          const fin = p.per ? new Date(annee, 11, 31) : Calendrier.occupation(p, App.ctx, annee, z.decal, force).fin;
          const place = espaces(z, cultures, debut, fin).filter(([a, b]) => z.rond || b - a >= Math.min(Math.max(sp, 0.25), z.L) - 0.011); // pas de bande de quelques centimètres
          if (place.length) { choix = { f, debut, fin, place, force }; break; }
        }
        if (choix) break;
      }
      if (!choix) continue;

      // Longueur : de quoi nourrir le foyer, sans dépasser la place ; essai à chaque bout de chaque espace libre.
      const parRang = Math.max(1, Math.floor(z.W / sp + 1e-4)), voulus = Math.ceil((quantiteConseillee(p, personnes) || 4) / parRang);
      let mieux = null, refus = null;
      for (const [a, b] of choix.place) {
        const len = z.rond ? z.L : Math.min(b - a, Math.max(0.25, Math.max(1, Math.min(voulus, Math.floor((b - a) / sp + 1e-4))) * sp));
        for (const s of new Set([a, b - len])) {
          const rect = { t: 'plante', pid: p.id, ...rectDe(z, s, len), mode: 'bloc', ...(choix.force ? { debut: isoDate(choix.force) } : {}) };
          if (App.rotation(rect, annee).length) { refus ||= 'rotation'; continue; }
          const soleil = Terrain.verdictDe(p, rect, objets, annee);
          if (soleil && soleil.niveau === 'insuffisant') { refus = 'soleil'; continue; }
          let score = soleil ? (soleil.niveau === 'ok' ? 8 : 1) - (soleil.trop ? 2 : 0) : 0;
          const amis = new Map(), genes = new Map();
          let serieux = false;
          for (const c of cultures) {
            if (c.debut.getTime() >= choix.fin.getTime() + ECART_TEMPS || c.fin.getTime() + ECART_TEMPS <= choix.debut.getTime() || G.distance(rect, c.o) > 0.6) continue;
            for (const [, , sens, niveau] of App.associations(p.id, c.p.id)) {
              score += (sens === '+' ? 1 : -1) * POIDS[niveau];
              (sens === '+' ? amis : genes).set(c.p.n, niveau);
              if (sens === '-' && niveau !== 'tradition') serieux = true;
            }
          }
          if (serieux) { refus ||= 'voisin'; continue; }
          // Même famille juste avant ou juste après au même endroit : à éviter aussi dans la saison.
          const avant = !p.per && p.cat !== 'engrais' && cultures.some((c) => c.dedans && !c.vivace && c.p.fam === p.fam && (c.fin <= choix.debut || c.debut >= choix.fin) && G.distance(rect, c.o) < 0.3);
          if (avant) { refus ||= 'rotation'; continue; }
          if (!mieux || score > mieux.score) mieux = { score, rect, soleil, amis, genes };
        }
      }
      if (!mieux) { if (refus) ecartees[refus]++; continue; }

      const graines = App.grainesDe(p.id), bonnes = graines.filter((g) => (App.etatGraine(g) || {}).niveau !== 'vieille');
      let score = mieux.score + (bonnes.length ? 6 : graines.length ? 2 : 0) + (quantiteConseillee(p, personnes) ? 1.5 : 0);
      if (auPlan.has(p.id)) score -= 4;                                    // varier plutôt que répéter
      if (p.cat === 'engrais') score -= choix.debut.getMonth() >= 7 ? 1 : 7; // engrais verts : surtout pour couvrir le sol en fin de saison
      if (p.per) score -= 3;                                               // occupe la place plusieurs années
      const pousse = p.dtm ? p.dtm[0] + Calendrier.ajustement(App.ctx, p, annee).recolte : 0;
      const recoltes = fenetres.filter((x) => x.type === 'rec' && x.fin > choix.debut), rec = choix.f.type === 'sa' ? recoltes[recoltes.length - 1] : recoltes[0];
      const auPlusTot = p.per ? choix.debut : ajouterJours(choix.debut, choix.f.type === 'pl' && !p.dp ? Math.round(pousse / 2) : pousse);
      res.push({ p, ...choix, ...mieux, score, graines, bonnes, plants: App.nbPlants(mieux.rect), dejaAuPlan: auPlan.has(p.id),
        recolte: p.per ? null : rec && rec.debut > auPlusTot ? rec.debut : auPlusTot });
    }
    return { liste: res.sort((a, b) => b.score - a.score || a.debut - b.debut || a.p.n.localeCompare(b.p.n)), ecartees };
  }

  // Ajoute au plan une plante proposée, avec un bouton Annuler.
  function placer(i, annee, apres) {
    const graine = [...(i.bonnes.length ? i.bonnes : i.graines)].sort((a, b) => (a.annee || 9999) - (b.annee || 9999))[0];
    const objets = App.plan(annee).objets;
    const o = { id: uid(), ...i.rect, raison: raisons(i).join(' · ') };
    if (graine) o.graineId = graine.id;
    objets.push(o);
    App.sauver();
    apres(o);
    App.toast(`${i.p.n} : ${i.plants} plant${i.plants > 1 ? 's' : ''} ajouté${i.plants > 1 ? 's' : ''} au plan ${annee}.`, false, {
      label: 'Annuler', fn: () => { const l = App.plan(annee).objets, k = l.findIndex((x) => x.id === o.id); if (k >= 0) l.splice(k, 1); App.sauver(); apres(null); },
    });
  }

  const quoiFaire = (i) => {
    const seme = i.f.type !== 'pl' && !(i.p.achat && i.p.achat !== 'graine');
    return `${seme ? 'Semer' : 'Planter'} ${i.debut <= aujourdhui() ? 'maintenant' : `dès le ${fmtDate(i.debut)}`}`;
  };
  function raisons(i) {
    const fleur = i.p.cat === 'fleur' || i.p.cat === 'engrais', noms = (m) => [...m.keys()].map((n) => n.toLowerCase()).join(', ');
    return [
      i.p.per ? 'reste en place plusieurs années' : `${fleur ? 'fleurs' : 'récolte'} vers ${periode(i.recolte)}`,
      i.soleil ? `${nombre(i.soleil.moyenne)} h de soleil pour ${i.p.soleil} h conseillées${i.soleil.niveau === 'juste' ? ' (un peu juste)' : ''}` : null,
      i.bonnes.length ? 'tu as les graines' : i.graines.length ? 'tu as des graines anciennes, à tester' : null,
      i.amis.size ? `bon voisinage avec ${noms(i.amis)}` : null,
      i.genes.size ? `voisinage déconseillé par la tradition avec ${noms(i.genes)}` : null,
      i.dejaAuPlan ? 'déjà ailleurs dans le plan' : null,
    ].filter(Boolean);
  }

  // Bloc « Que planter ici ? » (panneau du plan et page d'un emplacement). `apres(objet ajouté ou null)` redessine.
  const reglages = new Map(); // emplacement → { moment, tout, miennes } : gardé quand le panneau se redessine
  function blocIdees(o, annee, apres) {
    const r = reglages.get(o.id) || reglages.set(o.id, { moment: 0, tout: false, miennes: false }).get(o.id);
    const bloc = h('section', { class: 'idees' });
    const dessiner = () => {
      const tous = moments(o, annee).map((m) => ({ m, c: idees(o, annee, m) })), utiles = tous.filter((x) => x.c.liste.length), retenus = utiles.length ? utiles : tous.slice(0, 1);
      const ms = retenus.map((x) => x.m), calculs = retenus.map((x) => x.c);
      if (r.moment >= ms.length) r.moment = 0;
      const { liste, ecartees } = calculs[r.moment], retenues = r.miennes ? liste.filter((i) => i.graines.length) : liste;
      const montrees = retenues.slice(0, r.tout ? 25 : 5);
      const n = ecartees, motifs = [n.soleil ? `${n.soleil} par manque de soleil` : null, n.rotation ? `${n.rotation} pour la rotation (même famille ici cette saison ou depuis moins de 3 ans)` : null, n.voisin ? `${n.voisin} à cause des plantes voisines` : null].filter(Boolean);
      bloc.replaceChildren(...[
        h('h4', {}, [Icone('pousse', 16), ` Que planter ici ? (${annee})`]),
        ms.length > 1 ? h('div', { class: 'segmente petit', role: 'group', 'aria-label': 'À partir de quand' }, ms.map((m, k) =>
          h('button', { class: k === r.moment ? 'actif' : '', 'aria-pressed': String(k === r.moment), onclick: () => { r.moment = k; r.tout = false; dessiner(); } }, m.noms ? `${m.nom} (${fmtDate(m.du)})` : m.nom))) : null,
        App.etat.graines.length && liste.length ? h('label', { class: 'radio' }, h('input', { type: 'checkbox', checked: r.miennes, onchange: (e) => { r.miennes = e.target.checked; dessiner(); } }), ' Seulement mes graines') : null,
        montrees.length ? h('ul', { class: 'liste-idees' }, montrees.map((i) => h('li', {},
          App.icone(i.p, '1.5em'),
          h('div', {},
            h('button', { class: 'nom-lien', onclick: () => Vues.fichePlante(i.p.id) }, i.p.n), h('span', { class: 'sous' }, ` ${i.plants} plant${i.plants > 1 ? 's' : ''}`),
            h('div', {}, quoiFaire(i))),
          h('button', { class: 'bouton petit', 'aria-label': `Placer ici : ${i.p.n}`, onclick: () => placer(i, annee, apres) }, 'Placer'),
          h('div', { class: 'sous' }, raisons(i).join(', ')))))
          : h('p', { class: 'note' }, r.miennes && liste.length ? 'Aucune de tes graines ne convient ici à ce moment-là.' : 'Aucune plante ne convient : plus de place libre, ou la saison est trop avancée.'),
        retenues.length > 5 ? h('button', { class: 'lien', onclick: () => { r.tout = !r.tout; dessiner(); } }, r.tout ? 'Voir moins' : `Voir plus d'idées (${Math.min(25, retenues.length) - 5})`) : null,
        motifs.length ? h('p', { class: 'note' }, `Plantes écartées : ${motifs.join(', ')}.`) : null,
        !App.soleil ? h('p', { class: 'note' }, Terrain.origineCalcul() ? 'Le soleil de cet endroit n\'est pas encore calculé.' : 'Indique ton lieu dans les Réglages pour tenir compte du soleil.') : null,
      ].filter(Boolean));
    };
    dessiner();
    // La carte de soleil se calcule toute seule si elle manque ou si les obstacles ont changé.
    if (!Terrain.aJour()) Terrain.preparerSoleil().then((fait) => { if (fait && bloc.isConnected) dessiner(); });
    return bloc;
  }

  // ---------- Page d'un emplacement : #bac=code (étiquette scannée) ou #bac=id ----------
  const ANDROID = /Android/i.test(navigator.userAgent || '');
  const versAppli = (code) => h('a', { class: 'bouton', href: `intent://bac/${code}#Intent;scheme=monpotager;package=fr.xothiques.potager;S.browser_fallback_url=${encodeURIComponent(location.href)};end` }, Icone('tablette', 18), "Ouvrir dans l'appli");

  Vues.bac = function () {
    const code = App.precision, l = App.lieuParCode(code);
    if (!l) {
      return h('div', { class: 'page' }, h('section', { class: 'carte carte-connexion' },
        h('h1', {}, 'Étiquette du potager'),
        h('p', {}, Synchro.connecte() ? "Cet emplacement n'est plus dans le plan. Réimprime son étiquette si tu l'as recréé." : 'Connecte-toi pour voir ce qui pousse ici, puis scanne à nouveau.'),
        h('div', { class: 'boutons' }, Synchro.connecte() ? h('a', { class: 'bouton primaire', href: '#plan' }, 'Voir le plan') : h('a', { class: 'bouton primaire', href: '#compte' }, 'Se connecter'), ANDROID && code ? versAppli(code) : null)));
    }
    const { obj, objets, annee, nom } = l, e = Jardin.emplacement(l), taches = Jardin.taches(l), ref = obj.code || obj.id;
    const noter = (x) => Vues.noter({ ...x, lieu: ref });
    const culture = (x) => h('li', { class: 'tache' }, h('span', { class: 'vignette' }, App.icone(x.p)),
      h('div', { class: 'tache-texte' }, h('div', {}, h('button', { class: 'nom-lien', onclick: () => Vues.fichePlante(x.p.id) }, x.p.n)),
        h('div', { class: 'sous' }, `${x.plants} plant${x.plants > 1 ? 's' : ''}, `, x.occ.vivace ? 'vivace, reste en place' : x.occ.debut > aujourdhui() ? `du ${dateAn(x.occ.debut)} au ${dateAn(x.occ.fin)}` : `jusqu'au ${dateAn(x.occ.fin)}`)),
      x.occ.debut <= aujourdhui() ? h('button', { class: 'bouton petit', onclick: () => noter({ type: 'recolte', pid: x.p.id }) }, 'Récolte') : null);
    const anIdees = saisonIdees(l), oIdees = anIdees && App.memeLieu(obj, App.etat.plans[anIdees].objets);
    return h('div', { class: 'page' },
      h('header', { class: 'page-tete' },
        h('div', {}, h('h1', {}, nom), h('p', { class: 'note' }, `${obj.nom ? App.LIEUX[obj.t] + ', ' : ''}${nombre(obj.w, 2)} × ${nombre(obj.h, 2)} m, plan ${annee}`)),
        h('div', { class: 'boutons' }, h('button', { class: 'bouton primaire', onclick: () => noter({ type: 'observation', pid: e.ici.length === 1 ? e.ici[0].p.id : '' }) }, Icone('plus', 18), 'Noter ici'),
          h('a', { class: 'bouton', href: '#etiquettes=' + ref }, Icone('imprimer', 18), 'Étiquette'), ANDROID && obj.code ? versAppli(obj.code) : null)),
      h('div', { class: 'deux-blocs' },
        h('section', { class: 'carte' }, h('h2', {}, 'En ce moment'),
          e.ici.length ? h('ul', { class: 'taches' }, e.ici.map(culture)) : h('p', { class: 'note' }, 'Rien en place en ce moment.'),
          e.ensuite.length ? [h('h3', {}, 'Ensuite'), h('ul', { class: 'taches' }, e.ensuite.slice(0, 6).map(culture))] : null),
        h('section', { class: 'carte' }, h('h2', {}, 'À faire ici'),
          taches.length ? h('ul', { class: 'taches' }, taches.map((t) => Vues.ligneTache(t))) : h('p', { class: 'note' }, 'Rien à faire ici dans les deux prochaines semaines.'))),
      h('div', { class: 'deux-blocs' },
        oIdees ? h('section', { class: 'carte' }, blocIdees(oIdees, anIdees, () => App.rendre())) : null,
        h('section', { class: 'carte' }, h('h2', {}, 'Noté ici'),
          e.journal.length ? h('ul', { class: 'entrees' }, e.journal.slice(0, 12).map(Vues.entreeJournal)) : h('p', { class: 'note' }, 'Rien pour le moment. Ce que tu notes depuis cette page, ou en choisissant « Où », apparaîtra ici.'))));
  };
  const dateAn = (d) => fmtDate(d) + (Math.abs(d - aujourdhui()) > 300 * U.JOUR ? ' ' + d.getFullYear() : ''); // l'année seulement si on peut s'y tromper
  // Saison des idées : l'année en cours tant qu'on peut encore y planter quelque chose, sinon la suivante si son plan existe.
  function saisonIdees(l) {
    const an = new Date().getFullYear(), a = (annee) => App.memeLieu(l.obj, (App.etat.plans[annee] || { objets: [] }).objets);
    const cette = a(an), suivante = a(an + 1);
    return cette && (!suivante || moments(cette, an).some((m) => idees(cette, an, m).liste.length)) ? an : suivante ? an + 1 : null;
  }

  // ---------- Étiquettes à imprimer ----------
  // Adresse ouverte par l'étiquette : celle du site en ligne, même si on imprime depuis une copie locale.
  const SITE = 'https://brisket990.github.io/potager/potager/';
  const adresse = (code) => (location.protocol === 'https:' ? location.origin + location.pathname.replace(/index\.html$/, '') : SITE) + '#bac=' + code;
  const et = { grande: true, sans: new Set() };

  // #etiquettes : tous les emplacements ; #etiquettes=code : un seul.
  Vues.etiquettes = function () {
    const tous = [], annee = App.etat.annee, objets = App.plan().objets, seul = App.precision && App.lieuParCode(App.precision);
    for (const o of seul ? [seul.obj] : objets) if (App.LIEUX[o.t]) tous.push({ o, nom: seul ? seul.nom : App.nomLieu(o, objets), code: App.codeLieu(o) });
    const choisis = tous.filter((x) => seul || !et.sans.has(x.code));
    return h('div', { class: 'page' },
      h('header', { class: 'page-tete' },
        h('div', {}, h('h1', {}, 'Étiquettes'), h('p', { class: 'note' }, "Une étiquette par bac, pot ou abri. En la visant avec l'appareil photo du téléphone, tu ouvres sa page : ce qui y pousse, ce qu'il y a à faire, et de quoi noter une récolte.")),
        tous.length ? h('div', { class: 'boutons' }, h('button', { class: 'bouton primaire', disabled: !choisis.length, onclick: () => window.print() }, Icone('imprimer', 18), `Imprimer (${choisis.length})`)) : null),
      !tous.length ? h('section', { class: 'carte' }, h('p', {}, `Le plan ${annee} n'a pas encore de bac, de pot ni d'abri.`), h('div', { class: 'boutons' }, h('a', { class: 'bouton', href: '#plan' }, 'Ouvrir le plan'))) : [
        h('section', { class: 'carte sans-impression' },
          h('div', { class: 'segmente', role: 'group', 'aria-label': 'Taille' }, [[true, 'Grandes (9 × 5 cm)'], [false, 'Petites (6 × 3 cm)']].map(([v, n]) => h('button', { class: et.grande === v ? 'actif' : '', 'aria-pressed': String(et.grande === v), onclick: () => { et.grande = v; App.rendre(); } }, n))),
          seul ? h('p', {}, h('a', { href: '#etiquettes' }, 'Voir toutes les étiquettes')) : h('div', { class: 'choix-etiquettes' }, tous.map((x) => h('label', { class: 'champ-ligne' },
            h('input', { type: 'checkbox', checked: !et.sans.has(x.code), onchange: (ev) => { if (ev.target.checked) et.sans.delete(x.code); else et.sans.add(x.code); App.rendre(); } }), x.nom))),
          h('p', { class: 'note' }, "Imprime à 100 % (sans « ajuster à la page »), puis plastifie ou glisse dans une pochette : la pluie efface l'encre. L'étiquette reste valable d'une saison à l'autre, même si tu déplaces ou renommes le bac. Sans ton compte, elle ne montre rien à personne.")),
        h('div', { class: 'etiquettes' + (et.grande ? '' : ' petites') }, choisis.map((x) => h('div', { class: 'etiquette-bac' }, QR.dessin(adresse(x.code)),
          h('div', {}, h('strong', {}, x.nom), h('span', {}, 'Scanne-moi')))))]);
  };

  window.Lieux = { zone, rectDe, moments, idees, blocIdees, adresse };
})();
