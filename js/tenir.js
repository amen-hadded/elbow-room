// La pièce reste à sa place même quand le téléphone se trompe de position. Le téléphone (ARCore) suit très bien le mouvement d'une image à
// l'autre, mais il glisse de quelques centimètres, saute quand il se corrige, et se perd si on tourne vite. On garde donc nos propres repères :
// des petits détails de l'image, avec leur place dans la pièce. Quelques fois par seconde, on les retrouve et on en déduit la correction.
// Tout se calcule sur de petites images grises (première ligne en haut), dans un ouvrier : l'affichage n'attend jamais.

import { ajuster } from "./ajuster.js";

const NIVEAUX = 3, PAS = 1.5, BITS = 256, MOTS = 8, RAYON = 15, TOURS = 32;

/* ---------- Des détails qu'on sait reconnaître ---------- */

// Paires de points comparées (BRIEF), tirées une fois pour toutes, et tournées de 32 façons : on suit la verticale de la pièce, pas celle du téléphone.
const MOTIF = (() => {
  let g = 12345; const hasard = () => ((g = (Math.imul(g, 1103515245) + 12345) >>> 0) / 4294967296), normal = () => { let s = 0; for (let i = 0; i < 6; i++) s += hasard(); return (s - 3) * 1.41 * 5.6; };
  const brut = []; while (brut.length < BITS) { const p = [normal(), normal(), normal(), normal()]; if (Math.hypot(p[0], p[1]) < 13 && Math.hypot(p[2], p[3]) < 13 && Math.hypot(p[0] - p[2], p[1] - p[3]) > 3) brut.push(p); }
  const m = new Int8Array(TOURS * BITS * 4); for (let t = 0; t < TOURS; t++) { const c = Math.cos((2 * Math.PI * t) / TOURS), s = Math.sin((2 * Math.PI * t) / TOURS); brut.forEach(([a, b, d, e], i) => { const k = 4 * (t * BITS + i); m[k] = Math.round(a * c - b * s); m[k + 1] = Math.round(a * s + b * c); m[k + 2] = Math.round(d * c - e * s); m[k + 3] = Math.round(d * s + e * c); }); }
  return m;
})();
const compte = (v) => { v -= (v >>> 1) & 0x55555555; v = (v & 0x33333333) + ((v >>> 2) & 0x33333333); return Math.imul((v + (v >>> 4)) & 0x0f0f0f0f, 0x01010101) >>> 24; };
export const ecart = (A, i, B, j) => { let s = 0; for (let k = 0; k < MOTS; k++) s += compte(A[i * MOTS + k] ^ B[j * MOTS + k]); return s; };

function reduire(g, l, h, l2, h2) {
  const r = new Uint8Array(l2 * h2), fx = l / l2, fy = h / h2; for (let y = 0; y < h2; y++) { const v = Math.min(h - 1.001, (y + 0.5) * fy - 0.5), j = v | 0, b = v - j; for (let x = 0; x < l2; x++) { const u = Math.min(l - 1.001, (x + 0.5) * fx - 0.5), i = u | 0, a = u - i, k = j * l + i; r[y * l2 + x] = (g[k] * (1 - a) + g[k + 1] * a) * (1 - b) + (g[k + l] * (1 - a) + g[k + l + 1] * a) * b + 0.5; } } return r;
}
function flouter(g, l, h) {                                      // 1 4 6 4 1, dans les deux sens
  const t = new Uint16Array(l * h), r = new Uint8Array(l * h); for (let y = 0; y < h; y++) for (let x = 2, k = y * l + 2; x < l - 2; x++, k++) t[k] = g[k - 2] + g[k + 2] + 4 * (g[k - 1] + g[k + 1]) + 6 * g[k];
  for (let y = 2; y < h - 2; y++) for (let x = 2, k = y * l + 2; x < l - 2; x++, k++) r[k] = (t[k - 2 * l] + t[k + 2 * l] + 4 * (t[k - l] + t[k + l]) + 6 * t[k] + 128) >> 8; return r;
}

/** Détails d'une image : place (en points de l'image entière), étage, empreinte. haut(x, y) : direction du haut de la pièce à cet endroit, en radians. */
export function details(gris, l, h, haut, max = 300) {
  const X = [], Y = [], E = [], D = [], A = []; let g = gris, lx = l, hx = h, k = 1;
  for (let e = 0; e < NIVEAUX; e++) {
    if (e) { const l2 = Math.round(lx / PAS), h2 = Math.round(hx / PAS); g = reduire(g, lx, hx, l2, h2); lx = l2; hx = h2; k = l / l2; } const f = flouter(g, lx, hx), n = lx * hx;
    // coin : la plus petite variation, dans toutes les directions (Shi et Tomasi)
    const a = new Float32Array(n), b = new Float32Array(n), c = new Float32Array(n), S = new Float32Array(n); for (let y = 3; y < hx - 3; y++) for (let x = 3, i = y * lx + 3; x < lx - 3; x++, i++) { const u = f[i + 1] - f[i - 1], v = f[i + lx] - f[i - lx]; a[i] = u * u; b[i] = v * v; c[i] = u * v; }
    const somme = (m) => { const t = new Float32Array(n); for (let y = 3; y < hx - 3; y++) for (let x = 5, i = y * lx + 5; x < lx - 5; x++, i++) t[i] = m[i - 2] + m[i - 1] + m[i] + m[i + 1] + m[i + 2]; for (let y = 5; y < hx - 5; y++) for (let x = 5, i = y * lx + 5; x < lx - 5; x++, i++) m[i] = t[i - 2 * lx] + t[i - lx] + t[i] + t[i + lx] + t[i + 2 * lx]; }; somme(a); somme(b); somme(c);
    const bord = RAYON + 1; for (let y = bord - 1; y < hx - bord + 1; y++) for (let x = bord - 1, i = y * lx + bord - 1; x < lx - bord + 1; x++, i++) { const d = a[i] - b[i]; S[i] = 0.5 * (a[i] + b[i] - Math.sqrt(d * d + 4 * c[i] * c[i])); }
    // les meilleurs de chaque case : des repères partout, pas seulement là où c'est chargé
    const nx = Math.max(1, Math.round(lx / 27)), ny = Math.max(1, Math.round(hx / 27)), part = Math.ceil((max * [0.52, 0.3, 0.18][e]) / (nx * ny) * 1.6), cases = Array.from({ length: nx * ny }, () => []);
    for (let y = bord; y < hx - bord; y++) for (let x = bord, i = y * lx + bord; x < lx - bord; x++, i++) { const s = S[i]; if (s < 60 || s < S[i - 1] || s <= S[i + 1] || s < S[i - lx] || s <= S[i + lx] || s < S[i - lx - 1] || s < S[i - lx + 1] || s <= S[i + lx - 1] || s <= S[i + lx + 1]) continue; const q = cases[Math.min(ny - 1, (y * ny / hx) | 0) * nx + Math.min(nx - 1, (x * nx / lx) | 0)]; q.push([s, x, y]); }
    for (const q of cases) { q.sort((u, v) => v[0] - u[0]); for (const [s, x, y] of q.slice(0, part)) {
      const i = y * lx + x, dx = (S[i + 1] - S[i - 1]) / (2 * (2 * s - S[i + 1] - S[i - 1]) + 1e-6), dy = (S[i + lx] - S[i - lx]) / (2 * (2 * s - S[i + lx] - S[i - lx]) + 1e-6), px = (x + 0.5 + Math.max(-0.5, Math.min(0.5, dx))) * k - 0.5, py = (y + 0.5 + Math.max(-0.5, Math.min(0.5, dy))) * k - 0.5;
      const t = haut(px, py), tour = ((Math.round((t * TOURS) / (2 * Math.PI)) % TOURS) + TOURS) % TOURS, base = 4 * tour * BITS; X.push(px); Y.push(py); E.push(e); A.push(s); for (let w = 0; w < MOTS; w++) { let m = 0; for (let q = 0; q < 32; q++) { const o = base + 4 * (32 * w + q); if (f[i + MOTIF[o + 1] * lx + MOTIF[o]] < f[i + MOTIF[o + 3] * lx + MOTIF[o + 2]]) m |= 1 << q; } D.push(m >>> 0); }
    } }
  }
  return { n: X.length, x: Float32Array.from(X), y: Float32Array.from(Y), e: Uint8Array.from(E), d: Uint32Array.from(D), force: Float32Array.from(A) };
}

/* ---------- Petites maths ---------- */

const lacet = (a, t) => { const c = Math.cos(a), s = Math.sin(a); return [c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, t[0], t[1], t[2], 1]; };          // tourner autour de la verticale, puis déplacer
const fois = (a, b) => { const r = new Array(16); for (let c = 0; c < 4; c++) for (let l = 0; l < 4; l++) r[c * 4 + l] = a[l] * b[c * 4] + a[4 + l] * b[c * 4 + 1] + a[8 + l] * b[c * 4 + 2] + a[12 + l] * b[c * 4 + 3]; return r; };
const inverse = (m) => { const r = [m[0], m[4], m[8], 0, m[1], m[5], m[9], 0, m[2], m[6], m[10], 0, 0, 0, 0, 1]; for (let l = 0; l < 3; l++) r[12 + l] = -(r[l] * m[12] + r[4 + l] * m[13] + r[8 + l] * m[14]); return r; };
function resoudre(H, g, n) { const L = H.slice(), x = g.slice(); for (let i = 0; i < n; i++) { for (let j = 0; j <= i; j++) { let s = L[i * n + j]; for (let k = 0; k < j; k++) s -= L[i * n + k] * L[j * n + k]; if (i === j) { if (s <= 1e-12) return null; L[i * n + i] = Math.sqrt(s); } else L[i * n + j] = s / L[j * n + j]; } } for (let i = 0; i < n; i++) { for (let k = 0; k < i; k++) x[i] -= L[i * n + k] * x[k]; x[i] /= L[i * n + i]; } for (let i = n - 1; i >= 0; i--) { for (let k = i + 1; k < n; k++) x[i] -= L[k * n + i] * x[k]; x[i] /= L[i * n + i]; } return x; }

function inverser(M, n) { const r = new Float64Array(n * n); for (let c = 0; c < n; c++) { const e = new Float64Array(n); e[c] = 1; const x = resoudre(M, e, n); if (!x) return null; for (let l = 0; l < n; l++) r[l * n + c] = x[l]; } return r; }

/* ---------- La carte des repères ---------- */

const MAXI = 6000;
const RISQUE = 0.3;      // mètres, l'angle compté à un mètre et demi

export class Tenir {
  constructor({ garde = 56, tous = 2 } = {}) { Object.assign(this, { garde, tous, ancre: () => 1 }); this.vider(); }
  vider() {
    Object.assign(this, { n: 0, P: new Float64Array(3 * MAXI), M: new Float64Array(9 * MAXI), sur: new Float32Array(MAXI), vus: new Uint16Array(MAXI), rates: new Uint16Array(MAXI), D: new Uint32Array(MOTS * MAXI), de: new Float32Array(3 * MAXI), E: new Uint8Array(MAXI), S: new Float64Array(9 * MAXI), base: new Float32Array(MAXI), T: lacet(0, [0, 0, 0]), I4: null, ou: null, avant: null, cles: [], hote: new Int32Array(MAXI), renvoi: new Map(), suite: 0, neufs: 0, saute: false, version: 0, echecs: 0, doute: false, perdu: false });
  }
  /**
   * Une image : im = { gris, l, h, C, P, t, D?, rupture? } ; C : caméra → repère du téléphone, P : projection, D : carte de distance brute,
   * rupture : la position a sauté ou manqué depuis l'image d'avant.
   * Rend { T, accord, nombre, etat } ; T : repère du téléphone → pièce. etat : "neuf", "suivi", "retrouvé", "seul" (rien de connu en vue), "perdu".
   */
  voir(im) {
    const { l, h, C, P } = im, up = [C[1], C[5], C[9]], fx = (P[0] * l) / 2, fy = (P[5] * h) / 2, cx = (1 - P[8]) * l / 2, cy = (1 + P[9]) * h / 2; this.f = fx;
    const F = details(im.gris, l, h, (x, y) => { const u = (x + 0.5 - cx) / fx, v = -(y + 0.5 - cy) / fy; return Math.atan2(up[0] + u * up[2], up[1] + v * up[2]); }); F.u = new Float32Array(F.n); F.v = new Float32Array(F.n); for (let i = 0; i < F.n; i++) { F.u[i] = (F.x[i] + 0.5 - cx) / fx; F.v[i] = -(F.y[i] + 0.5 - cy) / fy; } this.F = F; F.pris = new Int32Array(F.n).fill(-1);
    if (F.n < 25) return this.rendre("seul", 0, 0);
    if (!this.cles.length) { if (!this.planter(im, F, this.T)) return this.rendre("seul", 0, 0); this.noter(im, F, true); return this.rendre("neuf", 0, 0); }
    // la correction d'avant reste valable, à peu de chose près : le téléphone dérive lentement. C'est l'avis de départ, qui compte peu dès que les repères parlent.
    if (im.rupture) this.sauter(im.saut); const prevu = this.vieillir(im), avis = this.doute ? null : prevu, r = this.pres(F, C, this.T, 14, 60), attendus = r.attendus; let s = r.n >= 8 ? this.caler(F, r, C, this.T, [4, 2.5], avis) : null, etat = "suivi"; if (s && !this.croire(s, r, avis ? 8 : 16, 0.3)) s = null;
    // sauf s'il vient de sauter : les repères, écoutés seuls, s'accordent alors bien mieux ailleurs
    if (!s || s.n < 0.62 * r.n) { const large = this.pres(F, C, this.T, 40, 56), libre = large.n >= 12 ? this.caler(F, large, C, this.T, [12, 5, 2.5], null) : null; if (libre && this.croire(libre, large, 18, 0.4) && (!s || libre.n > 1.25 * s.n + 6)) { s = libre; etat = "saut"; } }
    if (!s && (this.doute || this.echecs % 4 === 3)) { s = this.chercher(F, C); if (s) etat = "retrouvé"; }
    // rien de reconnu : si le téléphone n'a pas sauté, on lui fait confiance et on note ce qu'on voit ; sinon, on attend de reconnaître quelque chose
    if (!s) {
      this.echecs++; this.perdu = this.doute && this.echecs > 2; const fausse = !this.doute && !this.risque && attendus >= 12 && this.echecs > 4 && F.n > 110; if (fausse) this.demolir(C);      // beaucoup de repères attendus, aucun reconnu, plusieurs fois de suite : la carte se trompe ici. Sauf après un saut : c'est peut-être nous qui sommes mal placés
      if (!this.doute && (attendus < 12 || fausse || this.neuve(C)) && this.planter(im, F, this.T)) { this.noter(im, F, true); if (fausse) this.echecs = 0; } return this.rendre(this.perdu ? "perdu" : "seul", 0, attendus); }
    this.echecs = this.risque = 0; this.doute = this.perdu = false; this.T = s.T; this.I4 = s.H; this.apprendre(F, s, C); this.noter(im, F, s.n >= 20 && (s.n < 60 || s.n < 0.33 * F.n) && this.neuve(C) && this.planter(im, F, this.T)); const jauge = im.D ? this.jauger(im.D, s, im) : null; return { ...this.rendre(etat, s.n, attendus, s.e), jauge };
  }
  /**
   * ARCore vient de se corriger d'un coup. L'image, elle, n'a pas bougé : saut dit de combien (nouveau repère du téléphone → ancien), à deux ou trois centimètres
   * près. Sans saut (la position a manqué un moment), on ne sait plus rien : il faudra reconnaître la pièce. De même après un grand saut, ou plusieurs
   * petits sans rien reconnaître entre eux : pendant une secousse, chacun se trompe, et les erreurs s'ajoutent.
   */
  sauter(saut) {
    this.saute = true; if (!saut) { this.doute = true; return; } this.risque = (this.risque || 0) + Math.hypot(saut[12], saut[13], saut[14]) + 1.5 * Math.acos(Math.max(-1, Math.min(1, (saut[0] + saut[5] + saut[10] - 1) / 2))); if (this.risque > RISQUE) this.doute = true; const N = fois(this.T, saut); this.T = lacet(Math.atan2(N[8], N[10]), [N[12], N[13], N[14]]); if (this.avant) this.avant.C = fois(inverse(saut), this.avant.C);
    const K = this.I4 && inverser(this.I4, 4); if (K) { K[0] += 0.012 ** 2; for (const q of [5, 10, 15]) K[q] += 0.025 ** 2; this.I4 = inverser(K, 4); }
  }
  /** Assez de repères d'accord ? Peu nombreux, ils doivent tomber très juste. */
  croire(s, r, min, part) { return s.n >= min && s.n > part * r.n && (s.e * this.f < 1.6 + s.n / 25 || (s.n >= 40 && s.n > 0.55 * r.n)); }
  /** Ce qu'on sait encore de la correction : moins, avec le temps et le chemin parcouru. Rend l'inverse de l'incertitude [lacet, x, y, z], autour de la caméra. */
  vieillir({ C, t }) {
    const a = this.avant; this.avant = { C, t }; if (!this.I4 || !a) return null; const dt = Math.min(2, Math.max(0, t - a.t)), va = Math.acos(Math.max(-1, Math.min(1, C[8] * a.C[8] + C[9] * a.C[9] + C[10] * a.C[10]))), A = fois(this.T, C), B = fois(this.T, a.C), d = [A[12] - B[12], A[13] - B[13], A[14] - B[14]], vd = Math.hypot(...d);
    const K = inverser(this.I4, 4); if (!K) return null; const J = [1, 0, 0, 0, d[2], 1, 0, 0, 0, 0, 1, 0, -d[0], 0, 0, 1], t1 = new Float64Array(16), N = new Float64Array(16); for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) for (let k = 0; k < 4; k++) t1[4 * i + j] += J[4 * i + k] * K[4 * k + j]; for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) for (let k = 0; k < 4; k++) N[4 * i + j] += t1[4 * i + k] * J[4 * j + k];
    const qa = 0.001 ** 2 * dt + (0.003 * va) ** 2, qd = 0.003 ** 2 * dt + (0.01 * vd) ** 2 + (0.005 * va) ** 2; N[0] += qa; N[5] += qd; N[10] += qd; N[15] += qd; return inverser(N, 4);
  }
  /** Combien de fois plus loin sont vraiment les choses que ne le dit cette carte de distance ? Comparé aux repères bien triangulés, vus en ce moment. */
  jauger(D, s, { l, h, C }) {
    const V = inverse(fois(this.T, C)), m = D.uv, R = []; for (let k = 0; k < s.J.length; k++) { const j = s.J[k], i = s.I[k], p = 3 * j, q = 9 * j, x = this.P[p], y = this.P[p + 1], z = this.P[p + 2], w = -(V[2] * x + V[6] * y + V[10] * z + V[14]), e = Math.sqrt(this.S[q] + this.S[q + 4] + this.S[q + 8]); if (w < 0.4 || e > 0.06 * w) continue; const u = (this.F.x[i] + 0.5) / l, v = (this.F.y[i] + 0.5) / h, a = Math.floor((m[0] * u + m[4] * v + m[12]) * D.l), b = Math.floor((m[1] * u + m[5] * v + m[13]) * D.h); if (a < 1 || b < 1 || a >= D.l - 1 || b >= D.h - 1) continue; let mi = 99, ma = 0, t = 0; for (let y2 = -1; y2 <= 1; y2++) for (let x2 = -1; x2 <= 1; x2++) { const o = 2 * ((b + y2) * D.l + a + x2), d = (D.octets[o] + 256 * D.octets[o + 1]) * D.echelle; mi = Math.min(mi, d); ma = Math.max(ma, d); t += d / 9; } if (mi > 0.25 && ma - mi < 0.1 * mi) R.push(w / t); }
    if (R.length < 12) return null; R.sort((a, b) => a - b); const c = R[R.length >> 1]; return R[Math.floor(R.length * 0.75)] - R[Math.floor(R.length * 0.25)] > 0.3 * c ? null : { r: c, n: R.length };
  }
  rendre(etat, nombre, attendus, erreur = 0) { return { T: this.T.slice(), etat, nombre, attendus, erreur: erreur * this.f, reperes: this.n, cles: this.cles.length }; }
  /** Oublie les repères qu'on devrait voir d'ici. */
  demolir(C) { const V = inverse(fois(this.T, C)), { umax: a, vmax: b } = this.F; for (let j = 0; j < this.n; j++) { const p = 3 * j, x = this.P[p], y = this.P[p + 1], z = this.P[p + 2], w = -(V[2] * x + V[6] * y + V[10] * z + V[14]); if (w > 0.25 && Math.abs(V[0] * x + V[4] * y + V[8] * z + V[12]) < a * w && Math.abs(V[1] * x + V[5] * y + V[9] * z + V[13]) < b * w) this.sur[j] = -1; } }
  /** Vue assez différente de celles qu'on a déjà ? */
  neuve(C) { const A = fois(this.T, C); return !this.cles.some(({ A: K, semis }) => semis && Math.hypot(K[12] - A[12], K[13] - A[13], K[14] - A[14]) < 0.3 && K[8] * A[8] + K[9] * A[9] + K[10] * A[10] > 0.965); }

  /** Ajoute les détails de cette image à la carte : leur distance vient de la carte de distance, puis des autres vues. */
  planter(im, F, T) {
    const { D } = im; if (!D) return false; const A = fois(T, im.C), m = D.uv, z = new Float32Array(F.n); let bons = 0;
    for (let i = 0; i < F.n; i++) { const u = (F.x[i] + 0.5) / im.l, v = (F.y[i] + 0.5) / im.h, x = (m[0] * u + m[4] * v + m[12]) * D.l, y = (m[1] * u + m[5] * v + m[13]) * D.h; let mi = 99, ma = 0, s = 0, n = 0; for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) { const q = Math.floor(x) + a, w = Math.floor(y) + b; if (q < 0 || w < 0 || q >= D.l || w >= D.h) continue; const k = 2 * (w * D.l + q), d = (D.octets[k] + 256 * D.octets[k + 1]) * D.echelle; if (d < 0.25 || d > 7) continue; mi = Math.min(mi, d); ma = Math.max(ma, d); s += d; n++; } if (n >= 5 && ma - mi < 0.12 * mi) { z[i] = s / n; bons++; } }
    if (bons < 20) return false; for (let i = 0; i < F.n && this.n < MAXI; i++) { if (!z[i] || F.pris[i] >= 0) continue; const j = this.n++, r = [F.u[i], F.v[i], -1], d = [0, 1, 2].map((q) => A[q] * r[0] + A[4 + q] * r[1] + A[8 + q] * r[2]), P = [0, 1, 2].map((q) => A[12 + q] + z[i] * d[q]), nd = Math.hypot(...d), b = d.map((q) => q / nd), dist = z[i] * nd;
      // ce qu'on sait du point : bien placé en travers du regard, très mal en profondeur. Une carte se trompe parfois de 25 %, et partout du même côté :
      // si on la croyait, tous les déplacements paraîtraient plus courts, et le mur glisserait. Seuls les pas de la personne donnent les vraies distances.
      const wt = 1 / (0.0025 * dist) ** 2, wp = 1 / (0.5 * dist) ** 2, k = 9 * j; for (let p = 0; p < 3; p++) for (let q = 0; q < 3; q++) this.M[k + 3 * p + q] = wt * ((p === q ? 1 : 0) - b[p] * b[q]) + wp * b[p] * b[q]; const Sj = inverser(this.M.subarray(k, k + 9), 3); if (Sj) this.S.set(Sj, k); this.P.set(P, 3 * j); this.D.set(F.d.subarray(i * MOTS, i * MOTS + MOTS), j * MOTS); this.de.set([A[12], A[13], A[14]], 3 * j); this.E[j] = F.e[i]; this.vus[j] = 1; this.rates[j] = 0; this.base[j] = 0; this.hote[j] = this.suite; F.pris[i] = j; }
    return true;
  }

  /** Garde cette image si le téléphone a bougé depuis la dernière gardée ; de temps en temps, on remet tout d'accord. */
  noter({ C, t }, F, semis) {
    const d = this.cles[this.cles.length - 1], a = d && d.C; if (!semis && d && !this.saute && Math.hypot(C[12] - a[12], C[13] - a[13], C[14] - a[14]) < 0.08 && C[8] * a[8] + C[9] * a[9] + C[10] * a[10] > 0.993) return; const j = [], u = [], v = [], s = []; for (let i = 0; i < F.n; i++) if (F.pris[i] >= 0) { j.push(F.pris[i]); u.push(F.u[i]); v.push(F.v[i]); s.push((0.9 * PAS ** F.e[i]) / this.f); } if (j.length < 10) return;
    this.cles.push({ id: this.suite++, t, C: Array.from(C), T: this.T.slice(), A: fois(this.T, C), semis: !!semis, saut: this.saute, j, u, v, s }); this.saute = false; this.neufs++;
    // trop d'images : on retire celle qui en apprend le moins, dont les voisines sont les plus proches
    if (this.cles.length > this.garde) { let mi = 1e9, q = -1; for (let i = 1; i < this.cles.length - 6; i++) { const x = this.cles[i - 1], y = this.cles[i + 1], e = Math.hypot(x.A[12] - y.A[12], x.A[13] - y.A[13], x.A[14] - y.A[14]) + 0.8 * Math.acos(Math.max(-1, Math.min(1, x.A[8] * y.A[8] + x.A[9] * y.A[9] + x.A[10] * y.A[10]))) + (this.cles[i].saut || y.saut ? 0.5 : 0); if (e < mi) { mi = e; q = i; } } const [o] = this.cles.splice(q, 1); if (o.saut) this.cles[q].saut = true; if (o.semis) this.cles[q - 1].semis = true; this.renvoi.set(o.id, this.cles[q - 1].id); }
    if (this.neufs >= this.tous && this.cles.length >= 4) this.accorder();
  }
  accorder(tours = 4) {
    const avant = this.cles.map((c) => c.T), P0 = this.P.slice(0, 3 * this.n), r = ajuster(this.cles, this.P, this.n, { tours }); this.neufs = 0; if (!r) return; this.accord = r; this.version++;
    const G = this.retenue(P0, r); if (G) { for (let j = 0; j < this.n; j++) if (r.vus[j] || r.I[9 * j]) { const p = 3 * j, [x, y, z] = [this.P[p], this.P[p + 1], this.P[p + 2]]; for (let q = 0; q < 3; q++) this.P[p + q] = G[q] * x + G[4 + q] * y + G[8 + q] * z + G[12 + q]; } for (const c of this.cles) c.T = fois(G, c.T); } const D = new Map(); this.cles.forEach((c, i) => { D.set(c.id, fois(c.T, inverse(avant[i]))); c.A = fois(c.T, c.C); });
    for (let j = 0; j < this.n; j++) {
      const p = 3 * j, m = 9 * j; if (!r.vus[j] && !r.I[m]) { let h = this.hote[j]; while (this.renvoi.has(h)) h = this.renvoi.get(h); this.hote[j] = h; const d = D.get(h); if (d) { const [x, y, z] = [this.P[p], this.P[p + 1], this.P[p + 2]]; for (let q = 0; q < 3; q++) this.P[p + q] = d[q] * x + d[4 + q] * y + d[8 + q] * z + d[12 + q]; } continue; }      // vu une seule fois : il suit l'image qui l'a trouvé
      if (!r.vus[j]) { this.rates[j]++; if (this.rates[j] > 2) this.sur[j] = -1; continue; } this.rates[j] = 0; const d2 = (this.P[p] - this.de[p]) ** 2 + (this.P[p + 1] - this.de[p + 1]) ** 2 + (this.P[p + 2] - this.de[p + 2]) ** 2, f = 1 / (0.25 * d2), M = r.I.slice(m, m + 9); M[0] += f; M[4] += f; M[8] += f; const S = inverser(M, 3); if (!S) continue; for (const q of [0, 4, 8]) S[q] += 4e-6 * d2; this.S.set(S, m); this.borner(j); const N = inverser(this.S.subarray(m, m + 9), 3); if (N) this.M.set(N, m); this.vus[j] = r.vus[j];
    }
    const k = this.cles.length - 1; this.T = fois(this.cles[k].T, fois(inverse(avant[k]), this.T));
  }

  /**
   * La distance d'un repère ne vient que des pas de la personne. Vu d'endroits trop proches, il peut être n'importe où le long du regard : le calcul se
   * croit alors bien trop sûr, parce que toutes ces vues portent la même petite erreur. S garde donc un doute, qui ne baisse que si l'on bouge.
   */
  borner(j) {
    const p = 3 * j, m = 9 * j, { S } = this, v = [0, 1, 2].map((q) => this.P[p + q] - this.de[p + q]), d = Math.hypot(...v), b = v.map((q) => q / d), bas = Math.min(0.5 * d, (0.004 * d * d) / Math.max(0.01, this.base[j])) ** 2; let e = 0; for (let a = 0; a < 3; a++) for (let c = 0; c < 3; c++) e += b[a] * b[c] * S[m + 3 * a + c];
    if (e < bas) for (let a = 0; a < 3; a++) for (let c = 0; c < 3; c++) S[m + 3 * a + c] += (bas - e) * b[a] * b[c]; return e < bas;
  }

  /** ancre(x, y, z) : combien compte cet endroit de la pièce. Quand la carte se précise, il ne bouge pas : ce sont les autres qui bougent autour de lui. */
  retenue(P0, r) {
    let w = 0, a = [0, 0, 0], b = [0, 0, 0], n = 0; const L = []; for (let j = 0; j < this.n; j++) { if (r.vus[j] < 3) continue; const p = 3 * j, m = 9 * j, d = Math.hypot(this.P[p] - P0[p], this.P[p + 1] - P0[p + 1], this.P[p + 2] - P0[p + 2]); if (d > 0.3) continue; const sur = Math.min(r.I[m], r.I[m + 4], r.I[m + 8]), q = this.ancre(P0[p], P0[p + 1], P0[p + 2]) / (1e-4 + 1 / (sur + 1) + 0.3 * d * d); if (!(q > 0)) continue; L.push([p, q]); w += q; n++; for (let k = 0; k < 3; k++) { a[k] += q * P0[p + k]; b[k] += q * this.P[p + k]; } } if (n < 12) return null;
    a = a.map((v) => v / w); b = b.map((v) => v / w); let s = 0, c = 0; for (const [p, q] of L) { const x = P0[p] - a[0], z = P0[p + 2] - a[2], X = this.P[p] - b[0], Z = this.P[p + 2] - b[2]; c += q * (X * x + Z * z); s += q * (Z * x - X * z); } const t = Math.atan2(s, c), R = lacet(t, [0, 0, 0]), o = [0, 1, 2].map((k) => a[k] - (R[k] * b[0] + R[4 + k] * b[1] + R[8 + k] * b[2])); return lacet(t, o);
  }

  /** Repères de la carte attendus dans l'image, chacun cherché autour de sa place prévue. */
  pres(F, C, T, rayon, seuil) {
    const V = inverse(fois(T, C)), O = fois(T, C), R = rayon / this.f, c = R, nx = 64, ny = 64, cases = new Map(); for (let i = 0; i < F.n; i++) { const k = (Math.floor(F.v[i] / c) + 4096) * 8192 + Math.floor(F.u[i] / c) + 4096, q = cases.get(k); if (q) q.push(i); else cases.set(k, [i]); }
    const mU = F.umax ??= F.u.reduce((a, b) => Math.max(a, Math.abs(b)), 0), mV = F.vmax ??= F.v.reduce((a, b) => Math.max(a, Math.abs(b)), 0), I = [], J = [], best = new Int32Array(F.n).fill(999), qui = new Int32Array(F.n).fill(-1); let attendus = 0;
    for (let j = 0; j < this.n; j++) {
      if (this.sur[j] < 0) continue; const p = 3 * j, x = this.P[p], y = this.P[p + 1], z = this.P[p + 2], w = -(V[2] * x + V[6] * y + V[10] * z + V[14]); if (w < 0.25) continue; const u = (V[0] * x + V[4] * y + V[8] * z + V[12]) / w, v = (V[1] * x + V[5] * y + V[9] * z + V[13]) / w; if (Math.abs(u) > mU || Math.abs(v) > mV) continue;
      // vu d'un endroit trop différent, l'empreinte ne ressemble plus
      const ax = x - O[12], ay = y - O[13], az = z - O[14], bx = x - this.de[p], by = y - this.de[p + 1], bz = z - this.de[p + 2], na = Math.hypot(ax, ay, az), nb = Math.hypot(bx, by, bz); if ((ax * bx + ay * by + az * bz) / (na * nb) < 0.8 || na > 2.2 * nb || nb > 2.2 * na) continue; attendus++;
      const gu = Math.floor(u / c), gv = Math.floor(v / c); let b1 = 999, b2 = 999, ib = -1; for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) { const q = cases.get((gv + b + 4096) * 8192 + gu + a + 4096); if (q) for (const i of q) { if (Math.hypot(F.u[i] - u, F.v[i] - v) > R) continue; const e = ecart(F.d, i, this.D, j); if (e < b1) { b2 = b1; b1 = e; ib = i; } else if (e < b2) b2 = e; } }
      if (b1 <= seuil && b1 < 0.85 * b2 && b1 < best[ib]) { best[ib] = b1; qui[ib] = j; }
    }
    for (let i = 0; i < F.n; i++) if (qui[i] >= 0) { I.push(i); J.push(qui[i]); } return { n: I.length, I, J, attendus };
  }
  /**
   * Meilleure correction (un lacet, un déplacement) pour ces paires. Un repère dont la distance est mal connue compte peu en travers de cette
   * erreur, et beaucoup dans l'autre sens. seuils : écarts tolérés, en nombre d'erreurs habituelles ; avis : ce qu'on savait déjà.
   */
  caler(F, { I, J }, C, T, seuils, avis) {
    const A0 = fois(T, C), n = I.length; let A = A0, da = 0, bons = null, e2 = 0, H; const px = 0.9 / this.f;
    for (const s of seuils) for (let tour = 0; tour < 5; tour++) {
      const V = inverse(A), g = new Float64Array(4); H = new Float64Array(16); bons = []; e2 = 0; for (let k = 0; k < n; k++) {
        const j = J[k], p = 3 * j, dx = this.P[p] - A[12], dy = this.P[p + 1] - A[13], dz = this.P[p + 2] - A[14], X = V[0] * dx + V[4] * dy + V[8] * dz, Y = V[1] * dx + V[5] * dy + V[9] * dz, W = -(V[2] * dx + V[6] * dy + V[10] * dz); if (W < 0.2) continue; const u = X / W, v = Y / W, ru = F.u[I[k]] - u, rv = F.v[I[k]] - v;
        // dérivée de l'image du repère quand il bouge de x, y, z
        const j0 = (V[0] + u * V[2]) / W, j1 = (V[4] + u * V[6]) / W, j2 = (V[8] + u * V[10]) / W, k0 = (V[1] + v * V[2]) / W, k1 = (V[5] + v * V[6]) / W, k2 = (V[9] + v * V[10]) / W, q = 9 * j, S = this.S;
        const a0 = j0 * S[q] + j1 * S[q + 3] + j2 * S[q + 6], a1 = j0 * S[q + 1] + j1 * S[q + 4] + j2 * S[q + 7], a2 = j0 * S[q + 2] + j1 * S[q + 5] + j2 * S[q + 8], b0 = k0 * S[q] + k1 * S[q + 3] + k2 * S[q + 6], b1 = k0 * S[q + 1] + k1 * S[q + 4] + k2 * S[q + 7], b2 = k0 * S[q + 2] + k1 * S[q + 5] + k2 * S[q + 8], bruit = (px * PAS ** F.e[I[k]]) ** 2;
        const cuu = a0 * j0 + a1 * j1 + a2 * j2 + bruit, cuv = a0 * k0 + a1 * k1 + a2 * k2, cvv = b0 * k0 + b1 * k1 + b2 * k2 + bruit, det = cuu * cvv - cuv * cuv, m0 = cvv / det, m1 = -cuv / det, m2 = cuu / det, r2 = m0 * ru * ru + 2 * m1 * ru * rv + m2 * rv * rv, t = r2 / (9 * s * s); if (t >= 1) continue; const w = (1 - t) ** 2; if (r2 < s * s) { bons.push(k); e2 += ru * ru + rv * rv; }
        const G = [-(-dz * j0 + dx * j2), j0, j1, j2, -(-dz * k0 + dx * k2), k0, k1, k2]; for (let a = 0; a < 4; a++) { const la = w * (m0 * -G[a] + m1 * -G[4 + a]), lb = w * (m1 * -G[a] + m2 * -G[4 + a]); g[a] += la * ru + lb * rv; for (let b = 0; b < 4; b++) H[4 * a + b] -= la * G[b] + lb * G[4 + b]; }
      }
      if (bons.length < 6) return null; if (avis) { const x = [da, A[12] - A0[12], A[13] - A0[13], A[14] - A0[14]]; for (let a = 0; a < 4; a++) for (let b = 0; b < 4; b++) { H[4 * a + b] += avis[4 * a + b]; g[a] -= avis[4 * a + b] * x[b]; } } for (let a = 0; a < 4; a++) H[5 * a] *= 1.0001;
      const d = resoudre(H, g, 4); if (!d) return null; da += d[0]; const o = [A[12] + d[1], A[13] + d[2], A[14] + d[3]], R = fois(lacet(d[0], [0, 0, 0]), [...A.slice(0, 12), 0, 0, 0, 1]); A = [...R.slice(0, 12), ...o, 1]; if (Math.abs(d[0]) < 1e-5 && Math.hypot(d[1], d[2], d[3]) < 2e-4) break;
    }
    // les écarts entre repères ne sont pas indépendants : on se croit bien moins sûr que le calcul, sans oublier ce que dit le téléphone
    const N = fois(A, inverse(C)); return { T: lacet(Math.atan2(N[8], N[10]), [N[12], N[13], N[14]]), H: H.map((v, k) => { const a = avis ? avis[k] : 0; return (v - a) / 20 + a; }), n: bons.length, I: bons.map((k) => I[k]), J: bons.map((k) => J[k]), e: Math.sqrt(e2 / Math.max(1, bons.length)) };
  }

  /** Le téléphone s'est perdu : on compare cette image à toute la carte, puis deux paires suffisent pour proposer une position. */
  chercher(F, C) {
    const I = [], J = []; for (let i = 0; i < F.n; i++) { let b1 = 999, b2 = 999, jb = -1; for (let j = 0; j < this.n; j++) { if (this.sur[j] < 0) continue; const e = ecart(F.d, i, this.D, j); if (e < b1) { const p = 3 * j, q = 3 * jb; if (jb < 0 || Math.hypot(this.P[p] - this.P[q], this.P[p + 1] - this.P[q + 1], this.P[p + 2] - this.P[q + 2]) > 0.12) b2 = b1; b1 = e; jb = j; } else if (e < b2) { const p = 3 * j, q = 3 * jb; if (Math.hypot(this.P[p] - this.P[q], this.P[p + 1] - this.P[q + 1], this.P[p + 2] - this.P[q + 2]) > 0.12) b2 = e; } } if (b1 < 58 && b1 < 0.86 * b2) { I.push(i); J.push(jb); } }
    this.paires = I.length; if (I.length < 12) return null; const n = I.length, B = I.map((i) => [0, 1, 2].map((q) => C[q] * F.u[i] + C[4 + q] * F.v[i] - C[8 + q])), Q = J.map((j) => [this.P[3 * j], this.P[3 * j + 1], this.P[3 * j + 2]]), hasard = this.hasard ||= (() => { let g = 777; return () => ((g = (Math.imul(g, 1103515245) + 12345) >>> 0) / 4294967296); })(); let mieux = null, nb = 0;
    for (let t = 0; t < 400; t++) {
      let a = (hasard() * n) | 0, b = (hasard() * n) | 0; if (a === b) continue; let A = B[a], E = B[b]; if (Math.abs(A[1]) < Math.abs(E[1])) { [a, b] = [b, a]; [A, E] = [E, A]; } if (Math.abs(A[1]) < 0.08) continue; const D = [Q[a][0] - Q[b][0], Q[a][1] - Q[b][1], Q[a][2] - Q[b][2]], al = D[1] / A[1], be = E[1] / A[1], px = al * A[0], pz = al * A[2], qx = be * A[0] - E[0], qz = be * A[2] - E[2], qa = qx * qx + qz * qz, qb = 2 * (px * qx + pz * qz), qc = px * px + pz * pz - D[0] * D[0] - D[2] * D[2], de = qb * qb - 4 * qa * qc; if (de < 0 || qa < 1e-9) continue;
      for (const s of [-1, 1]) { const l2 = (-qb + s * Math.sqrt(de)) / (2 * qa), l1 = al + be * l2; if (l1 < 0.3 || l2 < 0.3 || l1 > 9 || l2 > 9) continue; const hx = l1 * A[0] - l2 * E[0], hz = l1 * A[2] - l2 * E[2], th = Math.atan2(D[0], D[2]) - Math.atan2(hx, hz), c = Math.cos(th), si = Math.sin(th), o = [Q[a][0] - l1 * (c * A[0] + si * A[2]), Q[a][1] - l1 * A[1], Q[a][2] - l1 * (-si * A[0] + c * A[2])];
        let k = 0; for (let i = 0; i < n; i++) { const x = Q[i][0] - o[0], y = Q[i][1] - o[1], z = Q[i][2] - o[2], bx = c * B[i][0] + si * B[i][2], bz = -si * B[i][0] + c * B[i][2], by = B[i][1], nn = (x * x + y * y + z * z) * (bx * bx + by * by + bz * bz), sc = x * bx + y * by + z * bz; if (sc > 0 && sc * sc > 0.9994 * nn) k++; } if (k > nb) { nb = k; mieux = [th, o]; } }
    }
    this.soutien = nb; if (nb < 9) return null; const [th, o] = mieux, R = lacet(th, [0, 0, 0]), T = lacet(th, [0, 1, 2].map((q) => o[q] - (R[q] * C[12] + R[4 + q] * C[13] + R[8 + q] * C[14]))); let s = this.caler(F, { I, J }, C, T, [8, 4], null); if (!s || s.n < 9) return null; const r = this.pres(F, C, s.T, 16, 60); s = r.n >= 12 ? this.caler(F, r, C, s.T, [6, 3, 2.5], null) : null; return s && this.croire(s, r, 20, 0.35) ? s : null;
  }

  /**
   * Chaque nouvelle vue précise la place des repères reconnus. L'écart se mesure en travers de la direction prévue, jamais le long : sinon le
   * tremblement des détails tire peu à peu chaque repère vers le téléphone, et toute la pièce rétrécit.
   */
  apprendre(F, s, C) {
    const A = fois(this.T, C), o = [A[12], A[13], A[14]]; for (let k = 0; k < s.n; k++) {
      const i = s.I[k], j = s.J[k], p = 3 * j; F.pris[i] = j; if (this.vus[j] > 250) continue; const r = [F.u[i], F.v[i], -1], d = [0, 1, 2].map((q) => A[q] * r[0] + A[4 + q] * r[1] + A[8 + q] * r[2]), v = [this.P[p] - o[0], this.P[p + 1] - o[1], this.P[p + 2] - o[2]], dist = Math.hypot(...v), b = v.map((q) => q / dist), c = d[0] * b[0] + d[1] * b[1] + d[2] * b[2]; if (!(c > 0)) continue;
      const w = 1 / (0.003 * PAS ** F.e[i] * dist) ** 2, m = 9 * j, M = new Float64Array(9), g = [0, 1, 2].map((q) => w * dist * (d[q] / c - b[q])); for (let a = 0; a < 3; a++) for (let e = 0; e < 3; e++) M[3 * a + e] = this.M[m + 3 * a + e] + w * ((a === e ? 1 : 0) - b[a] * b[e]);
      const N = inverser(M, 3); if (!N) continue; for (let a = 0; a < 3; a++) this.P[p + a] += N[3 * a] * g[0] + N[3 * a + 1] * g[1] + N[3 * a + 2] * g[2]; this.S.set(N, m); this.vus[j]++;
      const e = [0, 1, 2].map((q) => o[q] - this.de[p + q]), l = e[0] * b[0] + e[1] * b[1] + e[2] * b[2]; this.base[j] = Math.max(this.base[j], Math.sqrt(Math.max(0, e[0] ** 2 + e[1] ** 2 + e[2] ** 2 - l * l))); this.M.set((this.borner(j) && inverser(this.S.subarray(m, m + 9), 3)) || M, m);
    }
  }
}
