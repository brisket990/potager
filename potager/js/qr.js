/* QR code fabriqué sur place (aucun service extérieur), pour les étiquettes des bacs.
 * Norme ISO/IEC 18004, réduite à ce qu'il faut ici : texte en octets, correction « M » (15 % d'abîmé toléré),
 * versions 1 à 6, soit 106 caractères au plus. */
(function () {
  // Par version : octets de correction par bloc, nombre de blocs, octets de données par bloc.
  const VERSIONS = [null, [10, 1, 16], [16, 1, 28], [26, 1, 44], [18, 2, 32], [24, 2, 43], [16, 4, 27]];

  // Multiplication dans GF(256), polynôme 0x11D.
  function mult(x, y) {
    let z = 0;
    for (let i = 7; i >= 0; i--) { z = (z << 1) ^ ((z >>> 7) * 0x11d); z ^= ((y >>> i) & 1) * x; }
    return z;
  }
  function correction(donnees, n) {
    const div = Array(n).fill(0);
    div[n - 1] = 1;
    for (let i = 0, racine = 1; i < n; i++, racine = mult(racine, 2)) {
      for (let j = 0; j < n; j++) { div[j] = mult(div[j], racine); if (j + 1 < n) div[j] ^= div[j + 1]; }
    }
    const reste = Array(n).fill(0);
    for (const b of donnees) {
      const f = b ^ reste.shift();
      reste.push(0);
      div.forEach((c, i) => { reste[i] ^= mult(c, f); });
    }
    return reste;
  }

  // Données + correction, blocs entrelacés.
  function octets(texte) {
    const t = [...new TextEncoder().encode(texte)];
    const v = VERSIONS.findIndex((x) => x && t.length + 2 <= x[1] * x[2]);
    if (v < 0) throw new Error('Texte trop long pour une étiquette.');
    const [nCorr, nBlocs, nDonnees] = VERSIONS[v], capacite = nBlocs * nDonnees;
    const bits = [];
    const ajoute = (val, n) => { for (let i = n - 1; i >= 0; i--) bits.push((val >>> i) & 1); };
    ajoute(4, 4); ajoute(t.length, 8);
    for (const b of t) ajoute(b, 8);
    ajoute(0, Math.min(4, capacite * 8 - bits.length));
    while (bits.length % 8) bits.push(0);
    const d = [];
    for (let i = 0; i < bits.length; i += 8) d.push(parseInt(bits.slice(i, i + 8).join(''), 2));
    for (let i = 0; d.length < capacite; i++) d.push(i % 2 ? 0x11 : 0xec);
    const blocs = Array.from({ length: nBlocs }, (_, i) => d.slice(i * nDonnees, (i + 1) * nDonnees));
    const corr = blocs.map((b) => correction(b, nCorr)), res = [];
    for (let i = 0; i < nDonnees; i++) for (const b of blocs) res.push(b[i]);
    for (let i = 0; i < nCorr; i++) for (const c of corr) res.push(c[i]);
    return { v, res };
  }

  const MASQUES = [
    (x, y) => (x + y) % 2 === 0, (x, y) => y % 2 === 0, (x) => x % 3 === 0, (x, y) => (x + y) % 3 === 0,
    (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0, (x, y) => ((x * y) % 2) + ((x * y) % 3) === 0,
    (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0, (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0,
  ];

  // Note de lisibilité (plus c'est bas, mieux un téléphone lit).
  function penalite(m) {
    const n = m.length, col = (x) => m.map((l) => l[x]);
    let p = 0, noirs = 0;
    const ligne = (l) => {
      let suite = 1;
      for (let i = 1; i <= n; i++) {
        if (i < n && l[i] === l[i - 1]) suite++;
        else { if (suite >= 5) p += suite - 2; suite = 1; }
      }
      const s = l.map((b) => (b ? 1 : 0)).join('');
      for (const motif of ['10111010000', '00001011101']) for (let i = s.indexOf(motif); i >= 0; i = s.indexOf(motif, i + 1)) p += 40;
    };
    for (let i = 0; i < n; i++) { ligne(m[i]); ligne(col(i)); }
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      if (m[y][x]) noirs++;
      if (x && y && m[y][x] === m[y][x - 1] && m[y][x] === m[y - 1][x] && m[y][x] === m[y - 1][x - 1]) p += 3;
    }
    return p + Math.floor(Math.abs((noirs * 100) / (n * n) - 50) / 5) * 10;
  }

  // Grille de cases (true = noir).
  function grille(texte) {
    const { v, res } = octets(texte), n = 17 + 4 * v;
    const m = Array.from({ length: n }, () => Array(n).fill(false)), fixe = Array.from({ length: n }, () => Array(n).fill(false));
    const pose = (x, y, noir) => { if (x >= 0 && y >= 0 && x < n && y < n) { m[y][x] = !!noir; fixe[y][x] = true; } };
    for (let i = 0; i < n; i++) { pose(6, i, i % 2 === 0); pose(i, 6, i % 2 === 0); }
    for (const [cx, cy] of [[3, 3], [n - 4, 3], [3, n - 4]]) {
      for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) { const r = Math.max(Math.abs(dx), Math.abs(dy)); pose(cx + dx, cy + dy, r !== 2 && r !== 4); }
    }
    if (v > 1) for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) pose(n - 7 + dx, n - 7 + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
    const format = (masque) => {
      let reste = masque; // niveau M = 00
      for (let i = 0; i < 10; i++) reste = (reste << 1) ^ ((reste >>> 9) * 0x537);
      const bits = ((masque << 10) | reste) ^ 0x5412, b = (i) => (bits >>> i) & 1;
      for (let i = 0; i <= 5; i++) pose(8, i, b(i));
      pose(8, 7, b(6)); pose(8, 8, b(7)); pose(7, 8, b(8));
      for (let i = 9; i < 15; i++) pose(14 - i, 8, b(i));
      for (let i = 0; i < 8; i++) pose(n - 1 - i, 8, b(i));
      for (let i = 8; i < 15; i++) pose(8, n - 15 + i, b(i));
      pose(8, n - 8, true);
    };
    format(0);
    let i = 0;
    for (let droite = n - 1; droite >= 1; droite -= 2) {
      if (droite === 6) droite = 5;
      for (let k = 0; k < n; k++) for (let j = 0; j < 2; j++) {
        const x = droite - j, y = ((droite + 1) & 2) === 0 ? n - 1 - k : k;
        if (!fixe[y][x] && i < res.length * 8) { m[y][x] = !!((res[i >>> 3] >>> (7 - (i & 7))) & 1); i++; }
      }
    }
    const masquer = (f) => { for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (!fixe[y][x] && f(x, y)) m[y][x] = !m[y][x]; };
    let meilleur = 0, note = Infinity;
    MASQUES.forEach((f, k) => { masquer(f); format(k); const p = penalite(m); if (p < note) { note = p; meilleur = k; } masquer(f); });
    masquer(MASQUES[meilleur]); format(meilleur);
    return m;
  }

  // Dessin SVG, toujours noir sur blanc, avec la marge blanche de 4 cases que demande la norme.
  function dessin(texte) {
    const m = grille(texte), t = m.length + 8;
    const d = m.flatMap((l, y) => l.map((noir, x) => (noir ? `M${x + 4} ${y + 4}h1v1h-1z` : ''))).join('');
    return U.h('svg:svg', { viewBox: `0 0 ${t} ${t}`, class: 'qr', 'shape-rendering': 'crispEdges', 'aria-hidden': 'true' },
      U.h('svg:path', { d: `M0 0h${t}v${t}h-${t}z`, fill: '#fff' }), U.h('svg:path', { d, fill: '#000' }));
  }

  window.QR = { grille, dessin };
})();
