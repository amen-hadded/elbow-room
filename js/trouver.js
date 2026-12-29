// Trouve la pièce toute seule pendant que le téléphone balaie : son orientation, le sol, les côtés, le plafond, et l'endroit où couper.
// Les distances mesurées par un téléphone sont douces et penchées : elles disent à peu près où sont les choses, jamais comment elles sont
// tournées. L'orientation vient donc des lignes droites de l'image, bien plus justes ; les distances ne donnent que les positions.
import { segments } from "./lignes.js";
import { aretes, ajuster, pieds } from "./aretes.js";

const L = 45, H = 80, PAS = 0.05, N = 240, O = -6, TOURS = 360, CARTES = 90, AMPLE = 0.2;
const borne = (x, a, b) => Math.max(a, Math.min(b, x)), mediane = (l) => (l.length ? [...l].sort((a, b) => a - b)[l.length >> 1] : NaN);

export class Trouver {
  constructor() { this.vider(); }
  vider() { Object.assign(this, { votes: new Float64Array(TOURS), traits: [], cartes: [], vues: [], piece: null, suite: 0, n: 0, V: null, W: null, refaire: false, justeSol: null, recents: new Map(), bords: [], pieds: [], noms: [], nommeA: -9, attend: 0, tour: null, ample: 0, bonnes: false, bati: null, fin: null }); }

  /**
   * Une image, à sa place dans la pièce : A : caméra → pièce, P : projection, gris : première ligne en haut, D : carte de distance brute (ou null),
   * neuve : ses lignes valent la peine d'être notées,
   * cle : l'image gardée par le suivi la plus proche ; ce qu'on note ici suivra ses corrections. id : son numéro, pour nommer() plus tard.
   */
  voir({ A, P, gris, l, h, D, t, neuve, cle = 0, id }) {
    const o = [A[12], A[13], A[14]], c = (this.tour ||= [...o, ...o]); for (let q = 0; q < 3; q++) { c[q] = Math.min(c[q], o[q]); c[3 + q] = Math.max(c[3 + q], o[q]); } this.ample = Math.hypot(c[3] - c[0], c[4] - c[1], c[5] - c[2]); this.vues.push({ t, x: -A[8], z: -A[10], haut: -A[9], o: [A[12], A[13], A[14]] }); while (this.vues.length > 2 && t - this.vues[0].t > 1.6) this.vues.shift();
    const S = neuve ? segments(Float32Array.from(gris), l, h, { min: 0.03 }) : null; if (S) this.lignes(S, A, P, l, h, cle); this.retenir({ S, A, P, gris, l, h, t, cle, id }); if (D) this.distances(D, A, P, cle); return this.chercher(t);
  }
  /** Garde l'image de côté : on saura bientôt ce qu'il y a dedans. */
  retenir({ S = null, A, P, gris, l, h, t, cle, id }) { if (id === undefined) return; this.recents.set(id, { S, A: Array.from(A), P: Array.from(P), gris, l, h, t, cle }); if (this.recents.size > 16) this.recents.delete(this.recents.keys().next().value); }
  /** On vient de reconnaître ce qu'il y a dans l'image id : ses traits qui séparent un mur du sol ou du plafond sont de vraies arêtes. */
  nommer(id, N) {
    const r = this.recents.get(id); if (!r) return; this.recents.delete(id); if (!r.S) { if (Math.abs(r.t - this.nommeA) < 0.3) return; r.S = segments(Float32Array.from(r.gris), r.l, r.h, { min: 0.03 }); } this.nommeA = r.t; const vue = { N, A: r.A, P: r.P, cle: r.cle }; this.noms.push(vue); if (this.noms.length > 70) { const [v] = this.noms.splice(1 + ((Math.random() * 55) | 0), 1); this.pieds = this.pieds.filter((b) => b.vue !== v); }
    for (const b of aretes(r.S, N, r.A, r.P, r.l, r.h)) this[b.pied ? "pieds" : "bords"].push({ ...b, vue, cle: r.cle }); while (this.bords.length > 600) this.bords.splice((Math.random() * 400) | 0, 1);
  }
  /** Le suivi s'est précisé : ce qu'on a noté suit. de(cle) rend [cle, mouvement dans la pièce (ou null)]. */
  deplacer(de) {
    for (const t of this.traits) { const [id, M] = de(t.cle); t.cle = id; if (!M) continue; const v = ([x, y, z]) => [M[0] * x + M[8] * z, y, M[2] * x + M[10] * z]; t.m = v(t.m); t.c = v(t.c); t.o = v(t.o).map((q, i) => q + M[12 + i]); t.az = (t.az + (Math.atan2(M[8], M[10]) * 180) / Math.PI + 90) % 90; } this.votes.fill(0); for (const t of this.traits) this.votes[Math.floor(t.az * 4) % TOURS] += t.v;
    const tour = (M, [x, y, z]) => [M[0] * x + M[8] * z, y, M[2] * x + M[10] * z], suit = (M, A) => [0, 4, 8, 12].flatMap((k) => [0, 1, 2, 3].map((q) => M[q] * A[k] + M[4 + q] * A[k + 1] + M[8 + q] * A[k + 2] + M[12 + q] * A[k + 3])); for (const b of [...this.bords, ...this.pieds]) { const [id, M] = de(b.cle); b.cle = id; if (M) { for (const k of ["a", "b", "m"]) b[k] = tour(M, b[k]); b.o = tour(M, b.o).map((q, i) => q + M[12 + i]); } } for (const l of [this.noms, this.recents.values()]) for (const c of l) { const [id, M] = de(c.cle); c.cle = id; if (M) c.A = suit(M, c.A); }
    let n = 0; for (const c of this.cartes) { const [id, M] = de(c.cle); c.cle = id; if (!M) continue; const A = c.A, B = c.A = [0, 4, 8, 12].flatMap((k) => [0, 1, 2, 3].map((q) => M[q] * A[k] + M[4 + q] * A[k + 1] + M[8 + q] * A[k + 2] + M[12 + q] * A[k + 3])), p = c.pose; if (Math.hypot(B[12] - p[12], B[13] - p[13], B[14] - p[14]) + 2.5 * Math.hypot(B[8] - p[8], B[9] - p[9], B[10] - p[10]) > 0.015) { this.etaler(c); n++; } } if (n > 0.1 * this.cartes.length) this.refaire = true;
  }

  /* ----- Les lignes ----- */

  lignes(S, A, P, l, h, cle) {
    for (const s of S) {
      const r = (x, y) => { const u = ((2 * x) / l - 1 + P[8]) / P[0], v = (1 - (2 * y) / h + P[9]) / P[5]; return [A[0] * u + A[4] * v - A[8], A[1] * u + A[5] * v - A[9], A[2] * u + A[6] * v - A[10]]; }, a = r(s.x0, s.y0), b = r(s.x1, s.y1);
      const m = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], n = Math.hypot(...m); if (Math.abs(m[1]) < 0.06 * n) continue;      // une verticale ne dit rien de l'orientation
      const dx = -m[2], dz = m[0], w = Math.hypot(dx, dz) / n; if (w < 0.2) continue;                                      // à hauteur des yeux, toutes les horizontales se ressemblent
      const az = ((Math.atan2(dx, dz) * 180) / Math.PI + 360) % 90; this.votes[Math.floor(az * 4) % TOURS] += s.l * w; this.traits.push({ cle, v: s.l * w, m: m.map((v) => v / n), o: [A[12], A[13], A[14]], az, p: Math.min(1, s.l / 60), c: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2], n: this.n }); }
    if (this.traits.length > 4000) this.traits.splice(0, 1000); this.n++;
  }
  /** Orientation de la pièce, de 0 à 90°, et combien elle l'emporte sur la suivante. */
  orienter() {
    const K = new Float64Array(TOURS), f = []; for (let k = -8; k <= 8; k++) f.push(Math.exp(-0.5 * (k / 2.2) ** 2)); for (let i = 0; i < TOURS; i++) for (let k = -8; k <= 8; k++) K[i] += this.votes[(i + k + TOURS) % TOURS] * f[k + 8]; let b = 0; for (let i = 0; i < TOURS; i++) if (K[i] > K[b]) b = i; let a = 0; for (let i = 0; i < TOURS; i++) if (Math.abs(((i - b + 1.5 * TOURS) % TOURS) - TOURS / 2) > 24) a = Math.max(a, K[i]);
    let s = 0, w = 0; for (let k = -8; k <= 8; k++) { const v = this.votes[(b + k + TOURS) % TOURS] * f[k + 8]; s += v * k; w += v; } return { az: ((b + 0.5 + s / (w || 1)) / 4 + 90) % 90, net: K[b] / (a + 1), fort: K[b] };
  }

  /* ----- Les distances ----- */

  distances(D, A, P, cle) {
    const m = D.uv, z = new Float32Array(L * H); let n = 0; for (let j = 0; j < H; j++) for (let i = 0; i < L; i++) { const u = (i + 0.5) / L, v = (j + 0.5) / H, x = Math.floor((m[0] * u + m[4] * v + m[12]) * D.l), y = Math.floor((m[1] * u + m[5] * v + m[13]) * D.h); if (x < 0 || y < 0 || x >= D.l || y >= D.h) continue; const k = 2 * (y * D.l + x), d = (D.octets[k] + 256 * D.octets[k + 1]) * D.echelle; if (d > 0.3 && d < 4.8) { z[j * L + i] = d; n++; } }
    if (n < 0.15 * L * H) return; const c = { z, A: Array.from(A), P: Array.from(P), cle, faible: this.ample < AMPLE }; this.etaler(c); this.cartes.push(c);
    // mesuré : avant d'avoir bougé de vingt centimètres, le téléphone place les deux tiers des meubles beaucoup trop près ; ensuite, presque plus rien.
    // Dès qu'il y a de bonnes cartes, les premières ne servent plus qu'à dire à peu près où sont les murs de côté.
    if (!this.bonnes && this.cartes.filter((c) => !c.faible).length >= 4) { this.bonnes = true; this.V = this.W = null; } if (this.cartes.length > CARTES) this.cartes.splice(1 + ((this.cartes.length * Math.random()) | 0) % (CARTES - 20), 1);
  }
  /** Place les points d'une carte dans la pièce. */
  etaler(c) {
    const { z, A, P } = c, Q = new Float32Array(3 * L * H); for (let j = 0; j < H; j++) for (let i = 0; i < L; i++) { const d = z[j * L + i]; if (!d) continue; const x = (((2 * (i + 0.5)) / L - 1 + P[8]) / P[0]) * d, y = ((1 - (2 * (j + 0.5)) / H + P[9]) / P[5]) * d; for (let q = 0; q < 3; q++) Q[3 * (j * L + i) + q] = A[q] * x + A[4 + q] * y - A[8 + q] * d + A[12 + q]; }
    // hauteur des surfaces tournées vers le haut : le sol, mais aussi les lits et les tables
    const haut = [], murs = []; for (let j = 1; j < H - 1; j += 1) for (let i = 1; i < L - 1; i += 1) { const c = j * L + i, a = c - 1, b = c + 1, e = c - L, f = c + L; if (!z[c] || !z[a] || !z[b] || !z[e] || !z[f] || Math.max(Math.abs(z[a] - z[c]), Math.abs(z[b] - z[c]), Math.abs(z[e] - z[c]), Math.abs(z[f] - z[c])) > 0.08 * z[c]) continue; const ux = Q[3 * b] - Q[3 * a], uy = Q[3 * b + 1] - Q[3 * a + 1], uz = Q[3 * b + 2] - Q[3 * a + 2], vx = Q[3 * e] - Q[3 * f], vy = Q[3 * e + 1] - Q[3 * f + 1], vz = Q[3 * e + 2] - Q[3 * f + 2], nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx; const nn = Math.hypot(nx, ny, nz); if (ny > 0.82 * nn) haut.push(Q[3 * c + 1]); else if (Math.abs(ny) < 0.4 * nn) murs.push(Q[3 * c], Q[3 * c + 1], Q[3 * c + 2], nx / nn, nz / nn); }
    Object.assign(c, { Q, o: [A[12], A[13], A[14]], haut, murs: Float32Array.from(murs), pose: A.slice() });
  }
  /** Le sol : la plus basse des grandes surfaces horizontales. */
  sol() {
    const h = new Float64Array(200), yo = mediane(this.cartes.map((c) => c.o[1])); let n = 0; for (const c of this.cartes) if (!this.bonnes || !c.faible) for (const y of c.haut) { const k = Math.floor((y - yo + 2.6) / 0.02); if (k >= 0 && k < 200) { h[k]++; n++; } } const K = h.map((_, i) => { let s = 0; for (let k = -3; k <= 3; k++) s += (h[i + k] || 0) * [0.2, 0.6, 0.9, 1, 0.9, 0.6, 0.2][k + 3]; return s; }), top = Math.max(...K);
    for (let i = 3; i < 95; i++) if (K[i] > 0.14 * top && K[i] > 250 && K[i] >= K[i - 1] && K[i] >= K[i + 1] && K[i] >= K[i - 2] && K[i] >= K[i + 2]) { let s = 0, w = 0; for (let k = -3; k <= 3; k++) { s += h[i + k] * k; w += h[i + k]; } return { y: yo - 2.6 + (i + 0.5 + s / w) * 0.02, n: K[i], part: K[i] / n }; } return null;
  }

  /* ----- Le tout ----- */

  /** Range une carte de distance dans la vue de dessus : où passent les rayons (vide), où ils s'arrêtent (plein). */
  ranger(c, V) {
    const { X, Z, sol, plein, vide, pleinH, videH } = V, ox = c.o[0] * X[0] + c.o[2] * X[2], oz = c.o[0] * Z[0] + c.o[2] * Z[2], oy = c.o[1] - sol, HMAX = 1.95;
    if (!this.bonnes || !c.faible) for (let k = 0; k < L * H; k++) { if (!c.z[k]) continue; const x = c.Q[3 * k] * X[0] + c.Q[3 * k + 2] * X[2], z = c.Q[3 * k] * Z[0] + c.Q[3 * k + 2] * Z[2], y = c.Q[3 * k + 1] - sol, dx = x - ox, dz = z - oz, dy = y - oy, n = Math.hypot(dx, dz) / PAS; if (n < 4) continue;
      if (y > 0.2 && y < HMAX) { const i = Math.floor((x - O) / PAS), j = Math.floor((z - O) / PAS); if (i >= 0 && j >= 0 && i < N && j < N) { plein[j * N + i]++; if (y > 0.95) pleinH[j * N + i]++; } }
      for (let e = 4; e < n - 2; e++) { const f = e / n, hy = oy + f * dy; if (hy < 0.2 || hy > HMAX) continue; const i = Math.floor((ox + f * dx - O) / PAS), j = Math.floor((oz + f * dz - O) / PAS); if (i < 0 || j < 0 || i >= N || j >= N) continue; vide[j * N + i]++; if (hy > 0.95) videH[j * N + i]++; } }
    // les surfaces tournées vers la droite ou vers la gauche : les murs de côté, vus de la personne
    for (let k = 0; k < c.murs.length; k += 5) { const m = c.murs, n = m[k + 3] * X[0] + m[k + 4] * X[2]; if (Math.abs(n) < 0.72) continue; const y = m[k + 1] - sol; if (y < 0.45 || y > 2.4) continue; const x = m[k] * X[0] + m[k + 2] * X[2], i = Math.floor((x - O) / (PAS / 2)); if (i >= 0 && i < 2 * N && (x - ox) * n < 0) (n > 0 ? V.gauche : V.droite)[i]++; }
    V.faits.add(c);
  }

  chercher() {
    const o = this.orienter(); this.net = o.net; if (this.cartes.length < 4 || o.fort < 150) return this.dire(null, 0.1 * Math.min(1, o.fort / 150) + 0.1 * Math.min(1, this.cartes.length / 4)); const s = this.sol(); if (!s || mediane(this.vues.map((v) => v.o[1])) - s.y < 0.95) return this.dire(null, 0.25);      // plus près que ça, c'est un lit ou une table
    // de quel mur s'agit-il ? celui qu'on regarde
    let vx = 0, vz = 0; for (const v of this.vues) { vx += v.x; vz += v.z; } const vise = (Math.atan2(-vx, -vz) * 180) / Math.PI; let az = o.az; az += 90 * Math.round((vise - az) / 90); const e = Math.abs(vise - az), a = (az * Math.PI) / 180, Z = [Math.sin(a), 0, Math.cos(a)], X = [Z[2], 0, -Z[0]];
    const y = this.justeSol?.(s.y) ?? s.y, neuf = () => ({ az, X, Z, sol: y, faits: new Set(), plein: new Float32Array(N * N), vide: new Float32Array(N * N), pleinH: new Float32Array(N * N), videH: new Float32Array(N * N), gauche: new Float32Array(N * 2), droite: new Float32Array(N * 2) }), tourne = this.V ? Math.abs(((az - this.V.az + 540) % 360) - 180) : 999;
    if (tourne > 20) { this.V = neuf(); this.W = null; this.suite = 0; } else if (!this.W && (tourne > 0.4 || Math.abs(y - this.V.sol) > 0.012 || this.refaire)) { this.W = neuf(); this.refaire = false; }
    // on range quelques cartes à la fois, pour ne jamais faire attendre le suivi ; en attendant, l'ancienne vue de dessus sert encore
    const ranger = (V, max) => { let reste = 0; for (const c of this.cartes) if (!V.faits.has(c)) { if (max-- > 0) this.ranger(c, V); else reste++; } return reste; }; const V0 = this.V, reste = ranger(V0, 10); if (this.W && !ranger(this.W, 8)) { this.V = this.W; this.W = null; } if (reste > 0.3 * this.cartes.length) return this.dire(null, 0.35); const V = this.V;
    return this.placer(V, o, s, e);
  }

  placer(V, o, s, travers) {
    const v = this.vues.at(-1), ox = v.o[0] * V.X[0] + v.o[2] * V.X[2], oz = v.o[0] * V.Z[0] + v.o[2] * V.Z[2], ci = Math.floor((ox - O) / PAS), cj = Math.floor((oz - O) / PAS), etat = (p, q, i, j) => { if (i < 0 || j < 0 || i >= N || j >= N) return -1; const k = j * N + i, a = p[k], b = q[k]; return a + b < 5 ? -1 : a / (a + b); };      // -1 : jamais vu
    // les côtés : là où s'accumulent les surfaces tournées vers l'intérieur ; de deux grandes, la plus éloignée
    const mur = (h, sens) => { const K = new Float32Array(2 * N); let top = 0; for (let i = 3; i < 2 * N - 3; i++) { for (let k = -3; k <= 3; k++) K[i] += h[i + k] * [0.3, 0.6, 0.9, 1, 0.9, 0.6, 0.3][k + 3]; top = Math.max(top, K[i]); } if (top < 350) return null; for (let i = sens < 0 ? 3 : 2 * N - 4; i > 2 && i < 2 * N - 3; i -= sens) if (K[i] > 0.4 * top && K[i] >= K[i - 1] && K[i] >= K[i + 1]) { let s = 0, n = 0; for (let k = -3; k <= 3; k++) { s += h[i + k] * k; n += h[i + k]; } return { x: O + (i + 0.5 + s / n) * PAS / 2, n: K[i] }; } return null; }, g = mur(V.gauche, -1), d = mur(V.droite, 1);
    const xg = g ? g.x - 0.04 : ox - 3, xd = d ? d.x + 0.04 : ox + 3; if (xd - xg < 0.9) return this.dire(null, 0.35);
    // la coupe : en s'éloignant de la personne, la première rangée où quelque chose barre la largeur ; ce qui longe un côté depuis plus près (un lit) ne compte pas
    const i0 = Math.round((xg + 0.14 - O) / PAS), i1 = Math.round((xd - 0.14 - O) / PAS), long = new Uint8Array(N); let coupe = null, fond = null, connus = 0; for (let j = cj - 8; j > Math.max(3, cj - 100); j--) {
      let barre = 0, vu = 0; for (let i = i0; i < i1; i++) { const e = etat(V.plein, V.vide, i, j); if (e < 0) continue; vu++; if (e > 0.22) { if (long[i] < 6 && etat(V.plein, V.vide, i, j - 1) !== 0) barre++; if (coupe === null) long[i] = Math.min(200, long[i] + 1); } else if (e < 0.1) long[i] = 0; } const largeur = i1 - i0;
      if (coupe === null && vu > 0.3 * largeur && barre > Math.max(2, 0.12 * vu)) { let suivi = 0; for (let k = 1; k <= 4; k++) { let b = 0, w = 0; for (let i = i0; i < i1; i++) { const e = etat(V.plein, V.vide, i, j - k); if (e < 0) continue; w++; if (e > 0.22) b++; } if (b > 0.12 * w) suivi++; } if (suivi >= 3) { coupe = j; connus = vu / largeur; } }
      if (coupe !== null && fond === null) { let p = 0, w = 0; for (let i = i0; i < i1; i++) { const e = etat(V.pleinH, V.videH, i, j); if (e < 0) { p++; continue; } w++; if (e > 0.5) p++; } if (p > 0.85 * (i1 - i0)) fond = j; } }
    if (coupe === null) return this.dire(null, 0.4); const z = O + (coupe + 1) * PAS + 0.07, zf = fond === null ? z - 0.6 : O + fond * PAS;
    const P = this.batir({ X: V.X, Z: V.Z, az: V.az, sol: V.sol, xg, xd, z, zf, H: this.plafond(V, { xg, xd, zf, g, d }), g: g?.n || 0, d: d?.n || 0, connus });
    const net = borne((o.net - 1.2) / 0.8, 0, 1), sur = 0.35 + 0.15 * net + 0.15 * borne(s.n / 1200, 0, 1) + 0.2 * borne(connus / 0.75, 0, 1) + 0.075 * !!g + 0.075 * !!d; return this.dire(P, travers > 38 ? 0.5 : sur, net > 0.35 && s.n > 500 && connus > 0.6);
  }

  /** Les distances ont dit à peu près où sont les murs ; les arêtes reconnues disent où exactement. */
  batir(P) {
    const p = pieds(this.pieds, this.noms, P); if (p && p.appui > 6 && P.z - p.z < 0.6) P = { ...P, z: p.z + 0.04, zf: Math.min(P.zf, p.z - 0.3), pied: p.appui }; if (this.bords.length < 5) return { ...P, haut: 0 }; const b = this.bati, meme = b && this.bords.length === b.nb && Math.max(Math.abs(b.P.xg - P.xg), Math.abs(b.P.xd - P.xd), Math.abs(b.P.sol - P.sol), Math.abs(b.P.z - P.z), 0.2 * Math.abs(b.P.zf - P.zf), Math.abs(b.P.az - P.az) / 30) < 0.008; if (!meme) this.bati = { nb: this.bords.length, P, r: ajuster(this.bords, { ...P, xg: P.xg + 0.04 * !!P.g, xd: P.xd - 0.04 * !!P.d }) };
    const { r } = this.bati, { appui: a } = r, sur = (v) => v > 3, H = a.haut > 5 && r.H > 1.95 && r.H < 4.5; return { ...P, xg: sur(a.g) ? r.xg - 0.022 : P.xg, xd: sur(a.d) ? r.xd + 0.022 : P.xd, H: H ? r.H + 0.01 : P.H, zf: a.fond > 6 && r.zf < P.z - 0.05 ? r.zf : P.zf, haut: H ? a.haut : 0, appui: a, g: P.g || a.g * 40, d: P.d || a.d * 40 };
  }

  /** Le mur est poussé, la coupe ne bouge plus ; mais chaque nouvelle arête dit encore un peu mieux où sont les côtés et le plafond. */
  affiner(P) {
    if (this.bords.length < 12) return P; if (this.fin && Math.abs(this.bords.length - this.fin.nb) < 6 && this.fin.vues === this.noms.length) return this.fin.P; const r = ajuster(this.bords, { ...P, xg: P.xg + 0.022, xd: P.xd - 0.022 }), a = r.appui, sur = (v) => v > 5;
    const Q = { ...P, xg: sur(a.g) ? r.xg - 0.022 : P.xg, xd: sur(a.d) ? r.xd + 0.022 : P.xd, H: a.haut > 8 && r.H > 1.95 && r.H < 4.5 ? r.H + 0.01 : P.H, appui: a }; this.fin = { nb: this.bords.length, vues: this.noms.length, P: Q }; return Q;
  }

  /** Hauteur du plafond : là où se croisent les lignes du haut, celles du mur du fond et celles des côtés. */
  plafond(V, { xg, xd, zf, g, d }) {
    const h = new Float64Array(140); for (const t of this.traits) { const m = [t.m[0] * V.X[0] + t.m[2] * V.X[2], t.m[1], t.m[0] * V.Z[0] + t.m[2] * V.Z[2]], c = [t.c[0] * V.X[0] + t.c[2] * V.X[2], t.c[1], t.c[0] * V.Z[0] + t.c[2] * V.Z[2]], o = [t.o[0] * V.X[0] + t.o[2] * V.X[2], t.o[1] - V.sol, t.o[0] * V.Z[0] + t.o[2] * V.Z[2]]; if (c[1] < 0.05) continue; const met = (y, p) => { const k = Math.floor((y - 1.9) / 0.03); if (k >= 0 && k < 140) h[k] += p; };
      if (Math.abs(m[0]) < 0.035) { if (c[2] < -0.1 && Math.abs(m[1]) > 0.1) met(o[1] - (m[2] * (zf - o[2])) / m[1], t.p); }                             // le long du mur du fond
      else if (Math.abs(m[2]) < 0.035 && Math.abs(m[1]) > 0.1) { const x = c[0] > 0 ? xd : xg; if (c[0] > 0 ? d : g) met(o[1] - (m[0] * (x - o[0])) / m[1], 1.5 * t.p); } }      // le long d'un côté
    // tout en haut, rien ne dépasse le plafond : on prend la plus haute des lignes bien vues, pas la plus vue (qui peut être le haut d'une armoire)
    const K = h.map((_, i) => { let s = 0; for (let k = -3; k <= 3; k++) s += (h[i + k] || 0) * [0.3, 0.7, 1, 1, 1, 0.7, 0.3][k + 3]; return s; }), top = Math.max(...K); this.hautVotes = top; this.hauts = K; if (top < 6) return 3; for (let i = 136; i > 2; i--) if (K[i] > 0.38 * top && K[i] >= K[i - 1] && K[i] >= K[i + 1] && K[i] >= K[i - 2] && K[i] >= K[i + 2]) { let s = 0, n = 0; for (let k = -3; k <= 3; k++) { s += h[i + k] * k; n += h[i + k]; } return Math.max(2.3, 1.9 + (i + 0.5 + s / n) * 0.03 + 0.04); } return 3;
  }

  /** Une même réponse plusieurs fois de suite : on peut s'y fier. */
  dire(P, sur, assez = false) {
    const a = this.piece; if (P && a) { const proche = Math.abs(P.z - a.z) < 0.08 && Math.abs(P.xg - a.xg) < 0.12 && Math.abs(P.xd - a.xd) < 0.12 && Math.abs(P.sol - a.sol) < 0.03 && Math.abs(((P.az - a.az + 540) % 360) - 180) < 0.8; this.suite = proche && assez && this.bonnes ? this.suite + 1 : 0; } else this.suite = 0; if (P) this.piece = P; return { piece: P, sur: Math.min(1, sur * 0.9 + 0.025 * Math.min(4, this.suite)), pret: !!P && this.suite >= 4 && (!!P.pied || !this.noms.length || ++this.attend > 12), net: this.net };      // le pied des meubles place bien mieux la coupe : on l'attend un peu
  }
}
