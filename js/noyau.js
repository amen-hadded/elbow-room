// Petit noyau de calcul en WebAssembly, assemblé ici même : quatre nombres à la fois, pour qu'un téléphone reconnaisse la pièce en quelques
// centièmes de seconde sans charger de bibliothèque.
const u = (n) => { const o = []; do { let b = n & 127; n >>>= 7; if (n) b |= 128; o.push(b); } while (n); return o; };
const s = (n) => { const o = []; for (;;) { const b = n & 127; n >>= 7; if ((n === 0 && !(b & 64)) || (n === -1 && b & 64)) return o.push(b), o; o.push(b | 128); } };
const I = 0x7f, F = 0x7d, V = 0x7b, g = (i) => [0x20, ...u(i)], met = (i) => [0x21, ...u(i)], k = (n) => [0x41, ...s(n)], plus = [0x6a], moins = [0x6b], fois = [0x6c];
const v = (op) => [0xfd, ...u(op)], lire = (dec = 0) => [...v(0x00), 2, ...u(dec)], repandre = (dec = 0) => [...v(0x09), 2, ...u(dec)], ecrire = (dec = 0) => [...v(0x0b), 2, ...u(dec)], etale = v(0x13), vplus = v(0xe4), vfois = v(0xe6), vmin = v(0xe8), vmax = v(0xe9);
const tourne = (corps) => [0x03, 0x40, ...corps, 0x0b], encore = (test) => [...test, 0x0d, 0], avance = (i, n) => [...g(i), ...(Array.isArray(n) ? n : k(n)), ...plus, ...met(i)];

/** Assemble le module. fma : la machine sait multiplier et ajouter en une fois. */
function assembler(fma) {
  // a + b × c, a déjà sur la pile
  const ajoute = (acc, b, c) => (fma ? [...b, ...c, ...g(acc), ...v(0x105), ...met(acc)] : [...g(acc), ...b, ...c, ...vfois, ...vplus, ...met(acc)]), fonctions = [];
  // melange(entrée, sortie, poids, biais, points, ci, co, bas, haut) : chaque point mélange ses ci couleurs en co nouvelles ; 4 points et 8 couleurs à la fois
  { const [en, so, po, bi, n, ci, co, bas, haut, j, p, a, o, q, c, ci4, co4] = Array.from({ length: 17 }, (_, i) => i), x = [17, 18, 19, 20], A = [21, 22, 23, 24, 25, 26, 27, 28], w0 = 29, w1 = 30, e = 31, B = 32, H = 33;
    const coeur = []; for (let r = 0; r < 4; r++) { coeur.push(...g(q), ...lire(32 * r), ...met(w0), ...g(q), ...lire(32 * r + 16), ...met(w1)); for (let t = 0; t < 4; t++) coeur.push(...g(x[t]), ...repandre(4 * r), ...met(e), ...ajoute(A[2 * t], g(e), g(w0)), ...ajoute(A[2 * t + 1], g(e), g(w1))); }
    const finir = []; for (let t = 0; t < 4; t++) { for (let r = 0; r < 2; r++) finir.push(...g(o), ...g(A[2 * t + r]), ...g(B), ...vmax, ...g(H), ...vmin, ...ecrire(16 * r)); finir.push(...avance(o, g(co4))); }
    fonctions.push({ nom: "melange", par: [I, I, I, I, I, I, I, F, F], loc: [[12, I], [13, V]], code: [
      ...g(ci), ...k(4), ...fois, ...met(ci4), ...g(co), ...k(4), ...fois, ...met(co4), ...g(bas), ...etale, ...met(B), ...g(haut), ...etale, ...met(H), ...g(co), ...met(j),
      ...tourne([...g(en), ...met(a), ...g(so), ...met(o), ...g(n), ...met(p),
        ...tourne([...g(a), ...met(x[0]), ...[1, 2, 3].flatMap((t) => [...g(x[t - 1]), ...g(ci4), ...plus, ...met(x[t])]), ...[0, 1, 2, 3].flatMap((t) => [...g(bi), ...lire(0), ...met(A[2 * t]), ...g(bi), ...lire(16), ...met(A[2 * t + 1])]), ...g(po), ...met(q), ...g(ci), ...met(c),
          ...tourne([...coeur, ...x.flatMap((t) => avance(t, 16)), ...avance(q, 128), ...avance(c, -4), ...encore([...g(c), ...k(0), 0x4a])]),
          ...finir, ...avance(a, [...g(ci4), ...k(4), ...fois]), ...avance(p, -4), ...encore([...g(p), ...k(0), 0x4a])]),
        ...avance(so, 32), ...avance(bi, 32), ...avance(po, [...g(ci4), ...k(8), ...fois]), ...avance(j, -8), ...encore([...g(j), ...k(0), 0x4a])])] }); }
  // voisins3 / voisins5(entrée, sortie, poids, biais, h, l, C en octets, rangée, pas, pas de rangée, bas, haut) : chaque couleur regarde ses propres voisins
  for (const K of [3, 5]) { const [en, so, po, bi, h, l, C, rang, pas, pasR, bas, haut, y, x, r, c, q, b] = Array.from({ length: 18 }, (_, i) => i), O = Array.from({ length: K * K }, (_, i) => 18 + i), acc = 18 + K * K, B = acc + 1, H = acc + 2;
    fonctions.push({ nom: "voisins" + K, par: [I, I, I, I, I, I, I, I, I, I, F, F], loc: [[6 + K * K, I], [3, V]], code: [
      ...g(bas), ...etale, ...met(B), ...g(haut), ...etale, ...met(H), ...O.flatMap((t, i) => [...g(rang), ...k(Math.floor(i / K)), ...fois, ...g(C), ...k(i % K), ...fois, ...plus, ...met(t)]), ...g(h), ...met(y),
      ...tourne([...g(en), ...met(r), ...g(l), ...met(x),
        ...tourne([...k(0), ...met(c), ...g(po), ...met(q),
          ...tourne([...g(r), ...g(c), ...plus, ...met(b), ...g(bi), ...g(c), ...plus, ...lire(0), ...met(acc), ...O.flatMap((t, i) => ajoute(acc, [...g(b), ...g(t), ...plus, ...lire(0)], [...g(q), ...lire(16 * i)])),
            ...g(so), ...g(c), ...plus, ...g(acc), ...g(B), ...vmax, ...g(H), ...vmin, ...ecrire(0), ...avance(q, 16 * K * K), ...avance(c, 16), ...encore([...g(c), ...g(C), 0x48])]),
          ...avance(r, g(pas)), ...avance(so, g(C)), ...avance(x, -1), ...encore([...g(x), ...k(0), 0x4a])]),
        ...avance(en, g(pasR)), ...avance(y, -1), ...encore([...g(y), ...k(0), 0x4a])])] }); }
  // a += b, a *= b, a = a × borne(a + 3) / 6, a = borne(a, bas, haut) ; n nombres
  const simple = (nom, deux, f, extra = [], loc = 1) => { const n = deux ? 2 : 1, par = [I, ...(deux ? [I] : []), I, ...extra]; fonctions.push({ nom, par, loc: [[loc, V]], code: [...f.avant(par.length, n), ...tourne([...g(0), ...f.coeur(par.length, n), ...ecrire(0), ...avance(0, 16), ...(deux ? avance(1, 16) : []), ...avance(n, -4), ...encore([...g(n), ...k(0), 0x4a])])] }); };
  const cst = (x) => { const b = new Uint8Array(new Float32Array([x, x, x, x]).buffer); return [...v(0x0c), ...b]; };
  simple("additionne", true, { avant: () => [], coeur: () => [...g(0), ...lire(0), ...g(1), ...lire(0), ...vplus] }); simple("multiplie", true, { avant: () => [], coeur: () => [...g(0), ...lire(0), ...g(1), ...lire(0), ...vfois] });
  simple("hswish", false, { avant: () => [], coeur: (L) => [...g(0), ...lire(0), 0x22, ...u(L), ...g(L), ...cst(3), ...vplus, ...cst(0), ...vmax, ...cst(6), ...vmin, ...cst(1 / 6), ...vfois, ...vfois] });
  simple("borne", false, { avant: (L) => [...g(2), ...etale, ...met(L), ...g(3), ...etale, ...met(L + 1)], coeur: (L) => [...g(0), ...lire(0), ...g(L), ...vmax, ...g(L + 1), ...vmin] }, [F, F], 2);

  const texte = (t) => [...u(t.length), ...[...t].map((c) => c.charCodeAt(0))], liste = (l) => [...u(l.length), ...l.flat()], partie = (id, o) => [id, ...u(o.length), ...o];
  return new Uint8Array([0, 0x61, 0x73, 0x6d, 1, 0, 0, 0, ...partie(1, liste(fonctions.map((f) => [0x60, ...liste(f.par.map((t) => [t])), 0]))), ...partie(2, liste([[...texte("e"), ...texte("m"), 2, 0, 1]])), ...partie(3, liste(fonctions.map((_, i) => u(i)))), ...partie(7, liste(fonctions.map((f, i) => [...texte(f.nom), 0, ...u(i)]))),
    ...partie(10, liste(fonctions.map((f) => { const c = [...liste(f.loc.map(([n, t]) => [...u(n), t])), ...f.code, 0x0b]; return [...u(c.length), ...c]; })))]);
}

/** Le noyau prêt à servir, ou null si le navigateur ne sait pas faire. */
export async function noyau(memoire) {
  for (const fma of [true, false]) { const o = assembler(fma); if (!WebAssembly.validate(o)) continue; const { instance } = await WebAssembly.instantiate(o, { e: { m: memoire } }); return Object.assign({ fma }, instance.exports); } return null;
}
