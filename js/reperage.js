// Où est la caméra dans la pièce ? On suit des centaines de petites pastilles de l'image (5 × 5 points), à quatre finesses.
// Chacune a une distance : celle de la boîte de la pièce au départ, puis celle que le mouvement révèle (un meuble est devant le mur).
// Six inconnues à chaque image : trois rotations, trois déplacements ; et, pour toute la pièce, la distance des murs qu'on ne voyait pas bien au départ.
// Tout est mesuré sur l'image même que l'on va dessiner.
const FINESSES = 4, C2 = 25, SIGMA = 0.02;                      // finesses de l'image, points par pastille, bruit de la caméra
export const BOITE = 0.015; const DOUTE = 0.25, FLOU = 0.15;                 // erreur qui se répète (points) ; distance encore inconnue ; épaisseur des murs (parts de la distance)
const AILLEURS = [[0, 0.1, -0.05], [0, -0.1, -0.05]];               // perdu, on cherche aussi le mur vu d'ailleurs : à droite, en haut, en arrière (parts de la distance au mur), du plus proche au plus lointain
for (const z of [0.15, 0, -0.12, -0.24, -0.36]) for (const x of [0, 0.12, -0.12, 0.24, -0.24, 0.36, -0.36]) AILLEURS.push([x, 0, z]); AILLEURS.sort((a, b) => Math.hypot(...a) - Math.hypot(...b));
const PHOTOS = 18, POSEE = 0.8, COV = 0.2;                      // photos gardées ; part des pastilles posées sur la boîte ; part du doute sur la caméra
const MURS = 0.25, DOUTE_MUR = 1;                               // un mur mal vu : erreur possible sur sa distance (part), puis erreur qui se répète quand on le voit défiler (points)
const GLISSE = 0.004, MONTE = 0.002;                            // mouvement ordinaire d'une caméra d'une image à l'autre, à plat et en hauteur (parts de la distance au mur)

/** Une image en logarithme de lumière, et ses réductions par deux. */
export class Etages {
  constructor(l, h) { this.n = []; for (let e = 0; e < FINESSES; e++) this.n.push({ l: l >> e, h: h >> e, I: new Float32Array((l >> e) * (h >> e)) }); }
  copie() { const e = Object.create(Etages.prototype); e.n = this.n.map(({ l, h, I }) => ({ l, h, I: I.slice() })); return e; }
  reduire() { for (let e = 1; e < FINESSES; e++) { const a = this.n[e - 1], b = this.n[e], A = a.I, B = b.I; for (let y = 0, k = 0; y < b.h; y++) for (let x = 0, j = 2 * y * a.l; x < b.l; x++, k++, j += 2) B[k] = 0.25 * (A[j] + A[j + 1] + A[j + a.l] + A[j + a.l + 1]); } return this; }
}

export const tourner = ([a, b, c]) => {                 // vecteur rotation → matrice, par lignes
  const t = Math.hypot(a, b, c); if (t < 1e-9) return [1, -c, b, c, 1, -a, -b, a, 1]; const s = Math.sin(t) / t, k = (1 - Math.cos(t)) / (t * t);
  return [1 - k * (b * b + c * c), k * a * b - s * c, k * a * c + s * b, k * a * b + s * c, 1 - k * (a * a + c * c), k * b * c - s * a, k * a * c - s * b, k * b * c + s * a, 1 - k * (a * a + b * b)];
};
export const angle = (R) => { const c = Math.max(-1, Math.min(1, (R[0] + R[4] + R[8] - 1) / 2)), t = Math.acos(c), k = t < 1e-5 ? 0.5 : t / (2 * Math.sin(t)); return [k * (R[7] - R[5]), k * (R[2] - R[6]), k * (R[3] - R[1])]; };
export const fois = (A, B) => { const r = new Array(9); for (let l = 0; l < 3; l++) for (let c = 0; c < 3; c++) r[3 * l + c] = A[3 * l] * B[c] + A[3 * l + 1] * B[3 + c] + A[3 * l + 2] * B[6 + c]; return r; };
export const foisT = (A, B) => { const r = new Array(9); for (let l = 0; l < 3; l++) for (let c = 0; c < 3; c++) r[3 * l + c] = A[3 * l] * B[3 * c] + A[3 * l + 1] * B[3 * c + 1] + A[3 * l + 2] * B[3 * c + 2]; return r; };   // A · Bᵀ
export const porter = (R, v) => [R[0] * v[0] + R[1] * v[1] + R[2] * v[2], R[3] * v[0] + R[4] * v[1] + R[5] * v[2], R[6] * v[0] + R[7] * v[1] + R[8] * v[2]];
/** Pose = pièce → caméra. b suivi de l'inverse de a : le mouvement qui mène de l'une à l'autre. */
export const relatif = (a, b) => { const R = foisT(b.R, a.R), v = porter(R, a.t); return { R, t: [b.t[0] - v[0], b.t[1] - v[1], b.t[2] - v[2]] }; };
export const composer = (m, a) => { const v = porter(m.R, a.t); return { R: fois(m.R, a.R), t: [v[0] + m.t[0], v[1] + m.t[1], v[2] + m.t[2]] }; };
export const centre = (p) => { const { R, t } = p; return [-(R[0] * t[0] + R[3] * t[1] + R[6] * t[2]), -(R[1] * t[0] + R[4] * t[1] + R[7] * t[2]), -(R[2] * t[0] + R[5] * t[1] + R[8] * t[2])]; };
export const inverse = (p) => ({ R: [p.R[0], p.R[3], p.R[6], p.R[1], p.R[4], p.R[7], p.R[2], p.R[5], p.R[8]], t: centre(p) });
export const depuisVue = (V) => ({ R: [V[0], V[4], V[8], V[1], V[5], V[9], V[2], V[6], V[10]], t: [V[12], V[13], V[14]] });
export const versVue = ({ R, t }) => [R[0], R[3], R[6], 0, R[1], R[4], R[7], 0, R[2], R[5], R[8], 0, t[0], t[1], t[2], 1];

/** Système symétrique défini positif n × n (Cholesky) : H x = g. Rend null s'il est dégénéré. */
export function cholesky(H, g, n) {
  const L = new Float64Array(n * n), x = new Float64Array(n);
  for (let i = 0; i < n; i++) for (let j = 0; j <= i; j++) { let s = H[i * n + j]; for (let k = 0; k < j; k++) s -= L[i * n + k] * L[j * n + k]; if (i === j) { if (!(s > 1e-12)) return null; L[i * n + i] = Math.sqrt(s); } else L[i * n + j] = s / L[j * n + j]; }
  for (let i = 0; i < n; i++) { let s = g[i]; for (let k = 0; k < i; k++) s -= L[i * n + k] * x[k]; x[i] = s / L[i * n + i]; }
  for (let i = n - 1; i >= 0; i--) { let s = x[i]; for (let k = i + 1; k < n; k++) s -= L[k * n + i] * x[k]; x[i] = s / L[i * n + i]; }
  return x;
}

/** Résout A X = B, B ayant m colonnes (pivot partiel) ; A et B sont écrasées, la réponse est dans B. */
export function gauss(A, B, n, m) {
  for (let c = 0; c < n; c++) {
    let p = c; for (let l = c + 1; l < n; l++) if (Math.abs(A[l * n + c]) > Math.abs(A[p * n + c])) p = l; if (Math.abs(A[p * n + c]) < 1e-14) return null;
    if (p !== c) { for (let k = 0; k < n; k++) { const t = A[c * n + k]; A[c * n + k] = A[p * n + k]; A[p * n + k] = t; } for (let k = 0; k < m; k++) { const t = B[c * m + k]; B[c * m + k] = B[p * m + k]; B[p * m + k] = t; } }
    const i = 1 / A[c * n + c]; for (let l = 0; l < n; l++) if (l !== c) { const f = A[l * n + c] * i; if (!f) continue; for (let k = c; k < n; k++) A[l * n + k] -= f * A[c * n + k]; for (let k = 0; k < m; k++) B[l * m + k] -= f * B[c * m + k]; }
    for (let k = c; k < n; k++) A[c * n + k] *= i; for (let k = 0; k < m; k++) B[c * m + k] *= i;
  }
  return B;
}
/** Incertitude (6 × 6) d'une photo clé, vue depuis une autre caméra : m mène de l'une à l'autre. */
export function transporter(C, { R, t }) {
  const A = new Float64Array(36), X = [0, -t[2], t[1], t[2], 0, -t[0], -t[1], t[0], 0], Y = fois(X, R); for (let l = 0; l < 3; l++) for (let c = 0; c < 3; c++) { A[6 * l + c] = A[6 * (l + 3) + c + 3] = R[3 * l + c]; A[6 * (l + 3) + c] = Y[3 * l + c]; }
  const B = new Float64Array(36), S = new Float64Array(36); for (let l = 0; l < 6; l++) for (let c = 0; c < 6; c++) { let s = 0; for (let k = 0; k < 6; k++) s += A[6 * l + k] * C[6 * k + c]; B[6 * l + c] = s; } for (let l = 0; l < 6; l++) for (let c = 0; c < 6; c++) { let s = 0; for (let k = 0; k < 6; k++) s += B[6 * l + k] * A[6 * c + k]; S[6 * l + c] = s; } return S;
}
/**
 * Ce que la pièce impose à une pastille : beaucoup sont posées sur un mur, le sol ou le plafond (distance db) ; les autres sont devant, jamais derrière.
 * Rend la force de rappel vers la boîte, nulle pour un meuble. Tant que le mouvement n'a rien appris (doute v), elle reste souple.
 */
export function tenue(d, db, v, jeu) { const s = Math.max(jeu, Math.min(0.12, Math.sqrt(v) / db)), e = d / db - 1, c = 3.2 * s, w = e > 0 ? (e < c ? (1 - (e / c) ** 2) ** 2 : 0) : Math.min(1, (2 * s) / Math.max(1e-6, -e)); return w / (s * db) ** 2; }

/** Place pour les mesures de n pastilles. */
export function mesures(n) { const M = { max: n, quelle: new Int32Array(n), quel: new Int32Array(n), J: new Float64Array(2 * N * n), q: new Float64Array(2 * n) }; for (const c of ["mx", "my", "s00", "s01", "s11", "ncc", "poids", "maha", "taille", "ton", "boite", "net"]) M[c] = new Float64Array(n); M.hyp = new Float64Array(12 * n); M.pente = new Float64Array(2 * n); M.mur = new Uint8Array(n); return M; }

/**
 * Compare les pastilles d'une photo clé K à une image, au niveau e. rel : de la photo clé vers l'image ; cam : { l, h, f, k }.
 * va : mouvement de la caméra (rotation, déplacement) d'une image à l'autre ; lecture : part de ce temps que le capteur met à lire l'image, du haut vers le bas,
 * ou d'un côté à l'autre si l'image est debout (négative dans l'autre sens).
 * Pour chacune : l'écart mesuré (en points du niveau 0), son incertitude, et ce qui le ferait changer (mouvement, distance).
 * saut, phase : on n'en prend qu'une sur « saut », pas toujours les mêmes, quand il y en a trop pour le temps d'une image.
 */
export function comparer(K, c, { R, t }, vues, { l, h, f, k: K1 }, va, lecture, e, M, m, saut = 1, phase = 0) {
  const { mx, my, s00, s01, s11, ncc, quelle, quel, J, q, taille, ton, max } = M, [o0, o1, o2, f0, f1, f2] = va, [R0, R1, R2, R3, R4, R5, R6, R7, R8] = R, [tx, ty, tz] = t, e0 = e, debout = h > l, cote = Math.min(l, h);
  for (let i = phase; i < K.n && m < max; i += saut) {
    const e = Math.max(e0, K.niv[i]), T = K.T[e], X = K.X[e], Y = K.Y[e], E = K.E[e], G = K.G[e], S = K.S[e];
    const a = K.a[i], b = K.b[i], d = K.dt[i]; let Px = R0 * a + R1 * b - R2 + tx * d, Py = R3 * a + R4 * b - R5 + ty * d, Pz = R6 * a + R7 * b - R8 + tz * d; if (!(Pz < -0.05)) continue;
    const temps = Math.max(-0.6, Math.min(0.6, (f * (debout ? Px : Py)) / (Pz * cote))), tr = lecture * temps, vx = o1 * Pz - o2 * Py + f0 * d, vy = o2 * Px - o0 * Pz + f1 * d, vz = o0 * Py - o1 * Px + f2 * d; Px += tr * vx; Py += tr * vy; Pz += tr * vz;
    const w = -Pz, iw = 1 / w, u = Px * iw, v = Py * iw, r2 = u * u + v * v, s = 1 + K1 * r2, x0 = l / 2 + f * u * s, y0 = h / 2 + f * v * s; if (x0 < 3 || y0 < 3 || x0 > l - 3 || y0 > h - 3) continue;
    const surF = Math.abs(d - K.db[i]) < 0.05 * d, pa = surF ? K.pa[i] : 0, pb = surF ? K.pb[i] : 0, za = R6 + tz * pa, zb = R7 + tz * pb, A = (R0 + tx * pa + u * za) * iw, B = (R1 + tx * pb + u * zb) * iw, C = (R3 + ty * pa + v * za) * iw, D = (R4 + ty * pb + v * zb) * iw, det = A * D - B * C; if (!(det > 0.06 && det < 16)) continue;
    // plus près ou plus loin qu'au moment de la photo clé : on lit l'image à la finesse qui correspond
    let g = e; if (det > 2) g++; if (det > 8) g++; if (det < 0.5) g--; g = g < 0 ? 0 : g > FINESSES - 1 ? FINESSES - 1 : g; const r = g === e ? 1 : g > e ? 1 / (1 << (g - e)) : 1 << (e - g), { l: W, h: H, I } = vues.n[g], ech = 1 / (1 << g), x = x0 * ech - 0.5, y = y0 * ech - 0.5, a0 = A * r, b0 = B * r, c0 = C * r, d0 = D * r, rx = 2 * (Math.abs(a0) + Math.abs(b0)), ry = 2 * (Math.abs(c0) + Math.abs(d0));
    if (!(x - rx >= 0 && y - ry >= 0 && x + rx < W - 1.01 && y + ry < H - 1.01)) continue;
    let sI = 0, sII = 0, sIT = 0, sX = 0, sY = 0, o = i * C2; for (let v = -2; v <= 2; v++) { let px = x + b0 * v - 2 * a0, py = y + d0 * v - 2 * c0; for (let n = 0; n < 5; n++, o++, px += a0, py += c0) { const ax = px | 0, ay = py | 0, fx = px - ax, fy = py - ay, k = ay * W + ax, p = I[k], P = I[k + W], z = p + fx * (I[k + 1] - p), Z = P + fx * (I[k + W + 1] - P), val = z + fy * (Z - z); sI += val; sII += val * val; sIT += val * T[o]; sX += val * X[o]; sY += val * Y[o]; } }
    const vI = sII - (sI * sI) / C2, ET = E[i], brut = sIT / ET, cor = (sIT / Math.sqrt(Math.max(1e-9, vI * ET))) * Math.max(0, Math.min(1, 3.2 - brut)); ncc[m] = cor; ton[m] = sI / C2 - K.moy[e][i]; quelle[m] = c; quel[m] = i;
    const gain = Math.max(0.25, Math.min(4, brut)), ex = sX / gain - S[2 * i], ey = sY / gain - S[2 * i + 1], g0 = G[3 * i] + 0.0012, g1 = G[3 * i + 1], g2 = G[3 * i + 2] + 0.0012, dg = 1 / (g0 * g2 - g1 * g1); let kx = -(g2 * ex - g1 * ey) * dg, ky = -(g0 * ey - g1 * ex) * dg; const n2 = Math.hypot(kx, ky); if (n2 > 2.5) { kx *= 2.5 / n2; ky *= 2.5 / n2; }
    // incertitude : bruit de la pastille (ce que la comparaison n'explique pas), plancher, et doute quand la mesure est loin
    const pas = (taille[m] = 1 << e), reste = Math.max(SIGMA * SIGMA / (gain * gain), (vI / (gain * gain) - ET * Math.min(1, (sIT / (gain * ET)) ** 2)) / 21), i0 = g2 * dg * reste, i1 = -g1 * dg * reste, i2 = g0 * dg * reste, p2 = pas * pas, dou = p2 * (0.0064 + 0.09 * Math.min(6.25, n2 * n2)); mx[m] = pas * (A * kx + B * ky); my[m] = pas * (C * kx + D * ky);
    const h0 = A * i0 + B * i1, h1 = A * i1 + B * i2, j0 = C * i0 + D * i1, j1 = C * i1 + D * i2; s00[m] = p2 * (h0 * A + h1 * B) + dou; s01[m] = p2 * (h0 * C + h1 * D); s11[m] = p2 * (j0 * C + j1 * D) + dou;
    const F = f * s, di = d * iw, z = 2 * N * m, y9 = z + N; J[z] = F * u * v; J[z + 1] = -F * (1 + u * u); J[z + 2] = -F * v; J[z + 3] = F * di; J[z + 4] = 0; J[z + 5] = F * di * u; J[y9] = F * (1 + v * v); J[y9 + 1] = -F * u * v; J[y9 + 2] = F * u; J[y9 + 3] = 0; J[y9 + 4] = F * di; J[y9 + 5] = F * di * v; J[z + 6] = temps * (J[z] * o0 + J[z + 1] * o1 + J[z + 2] * o2 + J[z + 3] * f0 + J[z + 5] * f2); J[y9 + 6] = temps * (J[y9] * o0 + J[y9 + 1] * o1 + J[y9 + 2] * o2 + J[y9 + 4] * f1 + J[y9 + 5] * f2);
    q[2 * m] = F * iw * (tx + u * tz); q[2 * m + 1] = F * iw * (ty + v * tz); m++;
  }
  return m;
}
/** Quelqu'un passe devant : la lumière d'une pastille change alors bien plus que l'ensemble de l'image. Sa ressemblance ne compte plus. */
export function eclairer(M, de, a) { const t = []; for (let i = de; i < a; i++) if (M.ncc[i] > 0.6) t.push(M.ton[i]); if (t.length < 8) return; t.sort((x, y) => x - y); const c = t[t.length >> 1]; for (let i = de; i < a; i++) M.ncc[i] *= Math.max(0, Math.min(1, (0.55 - Math.abs(M.ton[i] - c)) / 0.3)); }
export const N = 7, NT = 12;                                  // inconnues : trois rotations, trois déplacements, la part de l'image que le capteur met à lire ses lignes ; puis la place des cinq murs autres que celui du fond

export class Reperage {
  /** faces : [[nx, ny, nz, c], …], les plans n·P = c qui ferment la pièce, vus de l'intérieur ; le premier, le mur du fond, donne l'échelle. */
  constructor(l, h, { f, k = 0, faces }) { this.l = l; this.h = h; this.f = f; this.k = k; this.faces = faces.map((f) => [...f]); this.flous = faces.map((f, i) => (i ? MURS * MURS : 0)); this.version = 0; this.vues = new Etages(l, h); this.avant = null; this.cles = []; this.budget = 1000; this.raz(); this.alloue(1400); }
  raz() { this.lumiere = 0; this.faible = 0; this.pose = null; this.vitesse = [0, 0, 0, 0, 0, 0]; this.va = [0, 0, 0, 0, 0, 0]; const debout = this.h > this.l; this.lecture = debout ? 0 : 0.6; this.sure = debout ? 4 : 1 / 0.12 ** 2; this.note = 0; this.perdu = 0; this.ms = 0; this.age = 0; }
  alloue(n) { this.max = n; this.M = mesures(n); Object.assign(this, this.M); }

  get murs() { return { faces: this.faces.map((f) => [...f]), flous: [...this.flous] }; }

  /** Point de l'image (niveau 0) → rayon (a, b, −1), objectif redressé. */
  rayon(x, y) { const xd = (x - this.l / 2) / this.f, yd = (y - this.h / 2) / this.f; let a = xd, b = yd; if (this.k) for (let i = 0; i < 6; i++) { const s = 1 + this.k * (a * a + b * b); a = xd / s; b = yd / s; } return [a, b]; }

  /** Face de la boîte vue par ce rayon : inverse de la distance, et sa pente quand le rayon tourne. */
  surBoite(pose, a, b) {
    const { R } = pose, C = centre(pose); let m = 0, r = null;
    for (let i = 0; i < this.faces.length; i++) { const [nx, ny, nz, c] = this.faces[i], k = 1 / (c - nx * C[0] - ny * C[1] - nz * C[2]), da = k * (nx * R[0] + ny * R[1] + nz * R[2]), db = k * (nx * R[3] + ny * R[4] + nz * R[5]), dc = -k * (nx * R[6] + ny * R[7] + nz * R[8]), d = da * a + db * b + dc; if (d > m) { m = d; r = [d, da, db, i]; } }
    return r || [0.2, 0, 0, -1];
  }

  /** Où poser des pastilles : les endroits les mieux dessinés, répartis partout. Là où le mur est presque uni, on se contente de dessins plus larges. */
  points(vues, { masque = null, parBloc = 2 } = {}) {
    const { l, h } = this, B = 16, nx = ((l - 12) / B) | 0, ny = ((h - 12) / B) | 0, pris = Array.from({ length: nx * ny }, () => []);
    for (let e = 0; e < 3; e++) {
      const { l: w, h: H, I } = vues.n[e], p = 1 << e, d = e ? 1 : 2, T = (this.tampons ||= [])[e] ||= Array.from({ length: 4 }, () => new Float32Array(w * H)), [XX, YY, XY, Z] = T, bas = [4e-4, 1.6e-4, 6e-5][e];
      for (let y = 1; y < H - 1; y++) for (let k = y * w + 1, f = k + w - 2; k < f; k++) { const gx = 0.5 * (I[k + 1] - I[k - 1]), gy = 0.5 * (I[k + w] - I[k - w]); XX[k] = gx * gx; YY[k] = gy * gy; XY[k] = gx * gy; }
      for (const A of [XX, YY, XY]) { for (let y = 1; y < H - 1; y++) for (let x = 4, k = y * w + 4; x < w - 4; x += d, k += d) Z[k] = A[k - 2] + A[k - 1] + A[k] + A[k + 1] + A[k + 2]; for (let y = 4; y < H - 4; y += d) for (let x = 4, k = y * w + 4; x < w - 4; x += d, k += d) A[k] = Z[k - 2 * w] + Z[k - w] + Z[k] + Z[k + w] + Z[k + 2 * w]; }
      for (let by = 0; by < ny; by++) for (let bx = 0; bx < nx; bx++) {
        const P = pris[by * nx + bx]; while (P.length < parBloc) {                         // la meilleure place libre du carré, puis la suivante
          let m = 0, r = null; const x0 = Math.max(4, ((6 + bx * B) / p) & ~1), y0 = Math.max(4, ((6 + by * B) / p) & ~1), x1 = Math.min(w - 5, (6 + bx * B + B) / p), y1 = Math.min(H - 5, (6 + by * B + B) / p);
          for (let y = y0; y < y1; y += d) for (let x = x0; x < x1; x += d) { const k = y * w + x, u = XX[k], v = YY[k], c = XY[k], t = (u + v) / 2, q = Math.sqrt(((u - v) / 2) ** 2 + c * c), grand = (t + q) / C2; if (grand < bas) continue; const n = Math.sqrt(Math.max(0, t - q) / C2) + 0.25 * Math.sqrt(grand); if (n <= m) continue; const X = (x + 0.5) * p, Y = (y + 0.5) * p; if (P.some((a) => Math.hypot(a[0] - X, a[1] - Y) < 0.45 * B) || (masque && masque(X, Y) > 0.05)) continue; m = n; r = [X, Y, e]; }
          if (!r) break; P.push(r);
        }
      }
    }
    return pris.flat();
  }

  /** Une photo clé : l'image du moment devient un modèle, avec ses pastilles. */
  retenir(vues, pose, { masque = null, premiere = false, points = null } = {}) {
    const cand = points || this.points(vues, { masque }), n = cand.length, K = { numero: (this.numeros = (this.numeros ?? -1) + 1), n, pose, premiere, C: null, x: new Float64Array(n), y: new Float64Array(n), niv: new Uint8Array(n), a: new Float64Array(n), b: new Float64Array(n), d: new Float64Array(n), s: new Float64Array(n), db: new Float64Array(n), pa: new Float64Array(n), pb: new Float64Array(n), dh: new Float64Array(n), vh: new Float64Array(n), dt: new Float64Array(n), face: new Int8Array(n), bon: new Float32Array(n).fill(0.5), T: [], X: [], Y: [], E: [], G: [], S: [], moy: [], lum: premiere ? 0 : this.lumiere, vues: vues.copie(), petit: this.avant?.slice() || null, va: this.va.slice() };
    cand.forEach(([x, y, e], i) => { K.x[i] = x; K.y[i] = y; K.niv[i] = e; }); this.placer(K); const V = new Float32Array(49);
    for (let e = 0; e < FINESSES; e++) {
      const { l: w, h: H, I } = vues.n[e], T = new Float32Array(n * C2), X = new Float32Array(n * C2), Y = new Float32Array(n * C2), E = new Float32Array(n), G = new Float64Array(3 * n), S = new Float64Array(2 * n), moy = new Float32Array(n), ech = 1 / (1 << e);
      for (let i = 0; i < n; i++) {
        const cx = K.x[i] * ech - 0.5, cy = K.y[i] * ech - 0.5, ax = Math.floor(cx), ay = Math.floor(cy), f = cx - ax, g = cy - ay, w0 = (1 - f) * (1 - g), w1 = f * (1 - g), w2 = (1 - f) * g, w3 = f * g, o = i * C2; let mt = 0, mx = 0, my = 0;
        for (let v = -3, k = 0; v <= 3; v++) { const y0 = Math.max(0, Math.min(H - 1, ay + v)) * w, y1 = Math.max(0, Math.min(H - 1, ay + v + 1)) * w; for (let u = -3; u <= 3; u++, k++) { const x0 = Math.max(0, Math.min(w - 1, ax + u)), x1 = Math.max(0, Math.min(w - 1, ax + u + 1)); V[k] = w0 * I[y0 + x0] + w1 * I[y0 + x1] + w2 * I[y1 + x0] + w3 * I[y1 + x1]; } }
        for (let v = 0, k = o, j = 8; v < 5; v++, j += 2) for (let u = 0; u < 5; u++, k++, j++) { mt += T[k] = V[j]; mx += X[k] = 0.5 * (V[j + 1] - V[j - 1]); my += Y[k] = 0.5 * (V[j + 7] - V[j - 7]); } mt /= C2; mx /= C2; my /= C2;
        let et = 0, xx = 0, xy = 0, yy = 0, sx = 0, sy = 0; for (let k = o; k < o + C2; k++) { const t = (T[k] -= mt), x = (X[k] -= mx), y = (Y[k] -= my); et += t * t; xx += x * x; xy += x * y; yy += y * y; sx += t * x; sy += t * y; }
        E[i] = et; moy[i] = mt; G[3 * i] = xx; G[3 * i + 1] = xy; G[3 * i + 2] = yy; S[2 * i] = sx; S[2 * i + 1] = sy;
      }
      K.T.push(T); K.X.push(X); K.Y.push(Y); K.E.push(E); K.G.push(G); K.S.push(S); K.moy.push(moy);
    }
    this.cles.push(K); return K;
  }
  placer(K) { for (let i = 0; i < K.n; i++) { const [a, b] = this.rayon(K.x[i], K.y[i]), [d, pa, pb, f] = this.surBoite(K.pose, a, b); K.a[i] = a; K.b[i] = b; K.db[i] = K.d[i] = K.dh[i] = d; K.pa[i] = pa; K.pb[i] = pb; K.face[i] = f; K.s[i] = this.flou(f) * d; K.vh[i] = K.s[i] ** 2; } this.eloigner(K); }
  /** Doute de départ sur une distance : une surface dont on connaît mal la place peut être bien plus loin, ou bien plus près. */
  flou(f) { return Math.sqrt(FLOU * FLOU + (this.flous[f] || 0)); }
  /** Un mur un peu plus loin ou plus près : de combien changent les distances vues de cette photo, par rapport à la première. */
  eloigner(K) { const C = centre(K.pose), O = this.cles[0] ? centre(this.cles[0].pose) : C; K.g = this.faces.map(([a, b, c, e]) => { const g = (e - a * O[0] - b * O[1] - c * O[2]) / (e - a * C[0] - b * C[1] - c * C[2]); return g > 0 && g < 5 ? g : 0; }); K.version = this.version; }

  /** Compare les pastilles des photos clés à l'image, au niveau e, pour cette pose. Rend le nombre de pastilles vues. */
  mesurer(pose, choix, e) { let m = 0; for (let c = 0; c < choix.length; c++) { const de = m; m = comparer(choix[c], c, relatif(choix[c].pt, pose), this.vues, this, this.va, this.lecture, e, this.M, m, choix[c].saut || 1, choix[c].saut > 1 ? this.age % choix[c].saut : 0); eclairer(this.M, de, m); } return m; }

  /**
   * Le mouvement qui explique le mieux les écarts mesurés ; les pastilles qui ne suivent pas (quelqu'un, un objet déplacé) s'effacent.
   * La première photo clé fait foi. Les autres ont pu être prises d'un endroit mal connu : leur propre place fait partie du problème.
   */
  resoudre(m, choix, pose, { tours = 4, c0 = 16, c1 = 8, rot = 0.03, dep = 0.03, retenue = null } = {}) {
    const { mx, my, s00, s01, s11, ncc, quelle, quel, J, q, poids, maha, boite } = this, nk = choix.length, K_ = choix, x = new Float64Array(NT), Y = choix.map(() => new Float64Array(6)), A_ = choix.map((K) => (K.C ? transporter(K.C, relatif(K.pt, pose)) : null)); let c = c0;
    // deux explications par pastille : posée sur la boîte (à BOITE près), ou libre à sa propre distance. Ce qui ne dépend pas du mouvement cherché se calcule une fois.
    const { hyp, net, pente, mur, flous } = this; for (let i = 0, o = 0; i < m; i++, o += 12) {
      const K = choix[quelle[i]], p = quel[i], q0 = q[2 * i], q1 = q[2 * i + 1]; net[i] = Math.max(0, Math.min(1, (ncc[i] - 0.35) / 0.4)) * K.bon[p];
      { const f = K.face[p], g = f > 0 && flous[f] ? K.db[p] * K.g[f] : 0; mur[i] = g ? 6 + f : 0; pente[2 * i] = q0 * g; pente[2 * i + 1] = q1 * g; }
      for (let h = 0; h < 2; h++) { const mu = K.dt[p] - (h ? K.dh[p] : K.db[p]), v = h ? K.vh[p] : (BOITE * K.db[p]) ** 2, a = s00[i] + v * q0 * q0, b = s01[i] + v * q0 * q1, d = s11[i] + v * q1 * q1, dt = a * d - b * b, det = 1 / dt, j = o + 6 * h; hyp[j] = d * det; hyp[j + 1] = -b * det; hyp[j + 2] = a * det; hyp[j + 3] = mx[i] + q0 * mu; hyp[j + 4] = my[i] + q1 * mu; hyp[j + 5] = Math.log(dt) - 2 * Math.log(h ? 1 - POSEE : POSEE); }
    }
    for (let t = 0; t < tours; t++) {
      const Hs = choix.map(() => new Float64Array(NT * NT)), gs = choix.map(() => new Float64Array(NT));
      for (let i = 0; i < m; i++) {
        if (!net[i]) { poids[i] = 0; maha[i] = 99; continue; } const nK = quelle[i], y = Y[nK], H = Hs[nK], g = gs[nK], z = 2 * N * i, z9 = z + N; let ex = J[z + 6] * x[6], ey = J[z9 + 6] * x[6], j = 12 * i;
        for (let k = 0; k < 6; k++) { const e = x[k] - y[k]; ex += J[z + k] * e; ey += J[z9 + k] * e; }
        const f = mur[i], p0 = pente[2 * i], p1 = pente[2 * i + 1], decale = f ? x[f] : 0; let w0 = hyp[j], w1 = hyp[j + 1], w2 = hyp[j + 2], ux = hyp[j + 3], uy = hyp[j + 4], rx = ux - ex - p0 * decale, ry = uy - ey - p1 * decale, M = rx * (w0 * rx + w1 * ry) + ry * (w1 * rx + w2 * ry); boite[i] = 1;
        { const v0 = hyp[j + 6], v1 = hyp[j + 7], v2 = hyp[j + 8], sx = hyp[j + 9] - ex, sy = hyp[j + 10] - ey, Q = sx * (v0 * sx + v1 * sy) + sy * (v1 * sx + v2 * sy); if (Q + hyp[j + 11] < M + hyp[j + 5]) { boite[i] = 0; M = Q; w0 = v0; w1 = v1; w2 = v2; ux = hyp[j + 9]; uy = hyp[j + 10]; } }
        maha[i] = M; const o = M < c ? net[i] * (1 - M / c) ** 2 : 0; poids[i] = o; if (!o) continue;
        for (let k = 0; k < N; k++) { const A = o * (J[z + k] * w0 + J[z9 + k] * w1), B = o * (J[z + k] * w1 + J[z9 + k] * w2), r = k * NT; g[k] += A * ux + B * uy; for (let n = 0; n <= k; n++) H[r + n] += A * J[z + n] + B * J[z9 + n]; }
        if (f && boite[i]) { const A = o * (p0 * w0 + p1 * w1), B = o * (p0 * w1 + p1 * w2), r = f * NT; g[f] += A * ux + B * uy; for (let n = 0; n < N; n++) H[r + n] += A * J[z + n] + B * J[z9 + n]; H[r + f] += A * p0 + B * p1; }
      }
      const H = new Float64Array(NT * NT), g = new Float64Array(NT); this.parts = [];
      for (let nK = 0; nK < nk; nK++) {
        const Hk = Hs[nK], gk = gs[nK], S = A_[nK]; for (let l = 0; l < NT; l++) for (let c = l + 1; c < NT; c++) Hk[l * NT + c] = Hk[c * NT + l]; let Hm = Hk, gm = gk;
        if (S) { const A = new Float64Array(NT * NT), B = new Float64Array(NT * (NT + 1)); for (let l = 0; l < NT; l++) { for (let c = 0; c < NT; c++) { let v = l === c ? 1 : 0; if (c < 6) for (let k = 0; k < 6; k++) v += Hk[l * NT + k] * S[6 * k + c]; A[l * NT + c] = v; B[l * (NT + 1) + c] = Hk[l * NT + c]; } let v = gk[l]; for (let k = 0; k < 6; k++) v -= Hk[l * NT + k] * K_[nK].ya[k]; B[l * (NT + 1) + NT] = v; } if (!gauss(A, B, NT, NT + 1)) continue; Hm = new Float64Array(NT * NT); gm = new Float64Array(NT); for (let l = 0; l < NT; l++) { for (let c = 0; c < NT; c++) Hm[l * NT + c] = B[l * (NT + 1) + c]; gm[l] = B[l * (NT + 1) + NT]; } }
        this.parts.push({ nK, Hk, gk, Hm }); for (let k = 0; k < NT * NT; k++) H[k] += Hm[k]; for (let k = 0; k < NT; k++) g[k] += gm[k];
      }
      const info = H[6 * NT + 6], sur = this.sure + 12 * info; this.info = info; for (let k = N; k < NT; k++) H[k * NT + k] += flous[k - 6] ? 1 / flous[k - 6] : 1; for (let k = 0; k < N; k++) H[k * NT + k] += k < 3 ? 1 / (rot * rot) : k < 6 ? 1 / (dep * dep) : sur; g[6] += sur * (this.appris - this.lecture);
      if (retenue) for (let l = 0; l < 3; l++) for (let c = 0; c < 3; c++) { const { p, q, u, t } = retenue, v = (l === c ? p : 0) + q * u[l] * u[c]; H[(l + 3) * NT + c + 3] += v; g[l + 3] -= v * t[c]; }
      const d = cholesky(H, g, NT); if (!d) return null; x.set(d); this.H = H;
      for (const { nK, Hk, gk } of this.parts) { const S = A_[nK]; if (!S) continue; const e = new Float64Array(6), A = new Float64Array(36), B = new Float64Array(6); for (let l = 0; l < 6; l++) { let v = -gk[l]; for (let k = 0; k < NT; k++) v += Hk[l * NT + k] * (k < 6 ? x[k] + K_[nK].ya[k] : x[k]); e[l] = v; } for (let l = 0; l < 6; l++) for (let c = 0; c < 6; c++) { let v = l === c ? 1 : 0; for (let k = 0; k < 6; k++) v += S[6 * l + k] * Hk[k * NT + c]; A[6 * l + c] = v; } for (let l = 0; l < 6; l++) for (let k = 0; k < 6; k++) B[l] += S[6 * l + k] * e[k]; if (gauss(A, B, 6, 1)) for (let k = 0; k < 6; k++) Y[nK][k] = B[k] - K_[nK].ya[k]; }
      c = Math.max(c1, c * 0.7);
    }
    this.ecarts = Y; return x;
  }

  /** La même image, vue depuis un autre endroit S de la pièce : on tourne pour garder au centre ce qui y était. */
  vuDe(pose, S) {
    const { R } = pose, C = centre(pose), z = 1 / Math.max(1e-3, this.surBoite(pose, 0, 0)[0]), d = porter(R, [0, 1, 2].map((k) => C[k] - z * R[6 + k] - S[k])), n = Math.hypot(...d), [x, y, w] = d.map((v) => v / n), s = Math.hypot(x, y), a = s < 1e-9 ? 0 : Math.atan2(s, -w) / s, Q = fois(tourner([-y * a, x * a, 0]), R);
    return { R: Q, t: porter(Q, S).map((v) => -v) };
  }
  /** Une pose modifiée d'un petit mouvement (rotation puis déplacement, dans le repère de la caméra). */
  bouger(pose, x) { const R = tourner([x[0], x[1], x[2]]); return composer({ R, t: [x[3], x[4], x[5]] }, pose); }

  /** Les photos clés les plus utiles pour cette pose : la première si elle se voit, et celles qui la recouvrent le mieux. */
  choisir(pose, combien = 3) {
    const { l, h, f } = this, r = []; for (const K of this.cles) { if (!K.n) continue; const { R, t } = relatif(K.pose, pose); let vus = 0; for (let i = 0; i < K.n; i++) { const a = K.a[i], b = K.b[i], d = K.d[i], w = -(R[6] * a + R[7] * b - R[8] + t[2] * d); if (w < 0.05) continue; const x = f * (R[0] * a + R[1] * b - R[2] + t[0] * d), y = f * (R[3] * a + R[4] * b - R[5] + t[1] * d); if (Math.abs(x) < w * l / 2 && Math.abs(y) < w * h / 2) vus++; } K.vus = vus; if (vus > 12) r.push(K); }
    r.sort((a, b) => b.vus - a.vus); const p = this.cles[0], c = p?.vus > 20 ? [p] : []; for (const K of r) { if (c.length >= combien || (c.length && K.vus < 0.25 * c.reduce((s, x) => s + x.vus, 0) / c.length)) break; if (K !== p) c.push(K); }
    // le budget de pastilles se partage : la première photo d'abord, puis les autres à parts égales
    let reste = this.budget; c.forEach((K, i) => { if (K.version !== this.version) this.reposer(K); const part = reste * (c.length === 1 ? 1 : i ? 1 / (c.length - i) : 0.5), s = Math.max(1, Math.ceil(K.vus / part - 0.15)); K.saut = s; reste -= K.vus / s; }); return c;
  }

  /** Décalage d'ensemble entre l'image précédente et celle-ci, à la plus petite taille : rattrape un geste brusque. */
  decalage(large = 7) {
    const { l, h, I } = this.vues.n[3], A = this.avant; if (!A) return [0, 0]; const B = this.tampon ||= new Float32Array(l * h), net = (S, D) => { for (let y = 0; y < h; y++) for (let x = 0; x < l; x++) { let s = 0, n = 0; for (let j = -3; j <= 3; j += 3) for (let i = -3; i <= 3; i += 3) { const X = x + i, Y = y + j; if (X < 0 || Y < 0 || X >= l || Y >= h) continue; s += S[Y * l + X]; n++; } D[y * l + x] = S[y * l + x] - s / n; } };
    net(I, B); let mieux = -1e9, r = [0, 0]; for (let b = -large; b <= large; b++) for (let a = -large; a <= large; a++) { let s = 0, n = 0; for (let y = Math.max(0, -b) + 1; y < h - Math.max(0, b) - 1; y += 1) for (let x = Math.max(0, -a) + 1 + (y & 1); x < l - Math.max(0, a) - 1; x += 2) { const d = Math.abs(A[y * l + x] - B[(y + b) * l + x + a]); s += d > 0.25 ? 0.25 : d; n++; } const v = -s / n - 2e-5 * (a * a + b * b); if (v > mieux) { mieux = v; r = [a, b]; } }
    this.tampon = A; this.avant = B; return r;
  }
  /**
   * De combien l'image est-elle décalée par rapport à ce que prévoit cette pose ? Réponse des pastilles d'une seule photo clé, à la plus petite taille.
   * Sert quand on s'est perdu, ou quand le mur d'origine revient dans l'image après un tour de la pièce.
   */
  chercher(K, pose, large = 8, combien = 90) {
    const e = 3, { l: W, h: H, I } = this.vues.n[e], { R, t } = relatif(K.pose, pose), T = K.T[e], E = K.E[e], F = this.f / 8, P = []; for (let i = 0; i < K.n; i++) { if (E[i] < 0.004) continue; const a = K.a[i], b = K.b[i], d = K.d[i], w = -(R[6] * a + R[7] * b - R[8] + t[2] * d); if (w < 0.1) continue; const u = (R[0] * a + R[1] * b - R[2] + t[0] * d) / w, v = (R[3] * a + R[4] * b - R[5] + t[1] * d) / w, s = 1 + this.k * (u * u + v * v), x = W / 2 + F * u * s - 0.5, y = H / 2 + F * v * s - 0.5; if (x > 2 - large && y > 2 - large && x < W - 3 + large && y < H - 3 + large) P.push([x, y, i, Math.min(0.5, Math.sqrt(E[i]))]); }
    if (P.length < 16) return null; const saute = Math.max(1, P.length / combien);
    const noter = (a, b) => {
      let s = 0, w = 0, n = 0; for (let j = 0; j < P.length; j += saute) { const [x, y, i, p] = P[j | 0], X = Math.round(x + a), Y = Math.round(y + b); if (X < 2 || Y < 2 || X > W - 3 || Y > H - 3) continue; let q = 0, sI = 0, sII = 0; for (let v = -2, o = i * C2; v <= 2; v++) for (let k = (Y + v) * W + X - 2, f = k + 5; k < f; k++, o++) { const z = I[k]; sI += z; sII += z * z; q += z * T[o]; } const c = q / Math.sqrt(Math.max(1e-6, sII - (sI * sI) / C2) * E[i]); s += p * Math.max(0, c); w += p; n++; }
      return n < 14 ? -1 : (s / w) * Math.min(1, n / 30) ** 0.25 - 0.0004 * (a * a + b * b);
    };
    // un décalage sur deux d'abord, puis les voisins des meilleurs
    const L = []; for (let b = -large; b <= large; b += 2) for (let a = -large; a <= large; a += 2) L.push([noter(a, b), a, b]); L.sort((x, y) => y[0] - x[0]);
    let mieux = -1, r = null; const zero = noter(0, 0); if (zero > 0) { mieux = zero; r = [0, 0]; } for (const [n, a0, b0] of L.slice(0, 5)) for (let b = b0 - 1; b <= b0 + 1; b++) for (let a = a0 - 1; a <= a0 + 1; a++) { const v = a === a0 && b === b0 ? n : noter(a, b); if (v > mieux) { mieux = v; r = [a, b]; } }
    return r && { pose: this.bouger(pose, [r[1] / F, -r[0] / F, 0, 0, 0, 0]), note: mieux, zero, decale: r };
  }
  /** État provisoire des photos clés, d'où reprendre un calcul. */
  etat(choix) { return choix.map((K) => ({ dt: K.dt.slice(), pt: K.pt, ya: K.ya })); }
  /**
   * Le mur d'origine est dans l'image mais ne tombe pas à sa place : les photos prises depuis ont dérivé. On cherche où il est vraiment ;
   * les autres photos suivent d'un bloc, puis tout s'ajuste ensemble.
   */
  revenir(mieux, depart) {
    const K0 = this.cles[0], p0 = mieux?.pose || depart, q = this.chercher(K0, p0, 8); if (!q || q.note < 0.48) return null; const w = [q.decale[1] / (this.f / 8), -q.decale[0] / (this.f / 8), 0, 0, 0, 0], c = this.choisir(q.pose); if (!c.includes(K0)) return null;
    const etat = c.map((K) => { if (K === K0) return { dt: K.dh.slice(), pt: K.pose, ya: [0, 0, 0, 0, 0, 0] }; const r = relatif(K.pose, p0); return { dt: K.dh.slice(), pt: composer(inverse(r), q.pose), ya: w }; }); this.lecture = this.appris; const r = this.affiner(q.pose, c, 3, 0, etat); let n = 0; for (let i = 0; i < r.m; i++) if (c[this.quelle[i]] === K0) n++; r.accord = this.accord(K0, c, r.m);
    if (n < 90 || r.accord < 0.4 || r.note < 0.45) return null; r.lecture = this.lecture; r.etat = this.etat(c); r.retour = p0; this.retours = (this.retours || 0) + 1; return r;
  }
  /** Perdu : à quelle photo déjà prise l'image ressemble-t-elle, vue du même endroit ou d'à côté ? On en essaie quelques-unes par image. depuis : nombre d'images sans réponse. */
  retrouver(depart, depuis) {
    const L = this.cles.filter((K) => K.n > 60), Q = []; if (!L.length) return null; const essayer = (K, p, large) => { const q = this.chercher(K, p, large); if (q && q.note >= 0.45) Q.push([q, K]); };
    if (depuis <= 12) for (const K of L.filter((K) => K.vus > 60).sort((a, b) => b.vus - a.vus).slice(0, 2)) essayer(K, depart, 8);
    for (let i = 0; depuis > 2 && i < (depuis > 12 ? 5 : 3); i++) { const n = (this.tour = (this.tour ?? -1) + 1), seule = L.length < 2, autre = !seule && n % 2, K = autre ? L[1 + ((n >> 1) % (L.length - 1))] : L[0], e = AILLEURS[autre ? 0 : (seule ? n : n >> 1) % AILLEURS.length], { R } = K.pose, C = centre(K.pose); essayer(K, this.vuDe(K.pose, C.map((v, k) => v + this.loin * (e[0] * R[k] + e[1] * R[3 + k] + e[2] * R[6 + k]))), 14); }
    for (const [q, K] of Q.sort((a, b) => b[0].note - a[0].note).slice(0, 2)) {
      this.lecture = this.appris; K.saut = Math.max(1, Math.round(K.n / 500)); const r = this.affiner(q.pose, [K], 3, 0, null, 6), a = this.accord(K, [K], r.m); if (r.m < 120 || a * r.note < 0.17 || r.note < 0.5) continue;
      const c = this.choisir(r.pose), s = this.affiner(r.pose, c.includes(K) ? c : [K], 2, 2); s.accord = this.accord(this.cles[0], s.choix, s.m); s.lecture = this.lecture; s.etat = this.etat(s.choix); this.retours = (this.retours || 0) + 1; return s;
    }
    return null;
  }
  /** Part des pastilles visibles d'une photo clé qui s'accordent avec la dernière pose calculée. */
  accord(K, choix, m) { let s = 0, n = 0; for (let i = 0; i < m; i++) if (choix[this.quelle[i]] === K) { n++; s += this.poids[i]; } return n ? s / n : 0; }
  /**
   * Accord avec la première photo, la seule dont la place est certaine ; quand elle est hors de vue, avec la meilleure des autres. C'est ce qui trahit une fausse place :
   * un geste flou ou des gens qui passent font baisser la note, mais ce qu'on voit encore de la pièce tombe juste (0,23 au moins) ; au mauvais endroit, il n'y a que des hasards (0,19 au plus).
   */
  soutien({ choix, m }) { const K0 = this.cles[0], L = K0.vus > 60 && choix.includes(K0) ? [K0] : choix.filter((K) => K.vus > 60); return Math.max(0, ...L.map((K) => this.accord(K, choix, m))); }
  premiereVue() { const { l, h } = this.vues.n[3]; if (!this.avant) { this.avant = new Float32Array(l * h); this.decalage(0); } }

  noter(m) { let bon = 0, vus = 0; for (let i = 0; i < m; i++) { const w = 0.3 + Math.min(1, 1 / Math.sqrt(this.s00[i] + this.s11[i])); vus += w; if (this.ncc[i] > 0.6 && this.maha[i] < 9) bon += w * Math.min(1, (this.ncc[i] - 0.6) / 0.25); } return vus > 6 ? bon / vus : 0; }

  /** Affine une pose, du plus grossier au plus fin. etat : distances et places provisoires d'où repartir. */
  affiner(pose, choix, de = 3, a = 0, etat = null, long = 2) {
    choix.forEach((K, i) => { if (etat) { K.dt.set(etat[i].dt); K.pt = etat[i].pt; K.ya = etat[i].ya; } else { K.dt.set(K.dh); K.pt = K.pose; K.ya = [0, 0, 0, 0, 0, 0]; } }); let m = 0;
    for (let e = de; e >= a; e--) for (let t = 0; t < (e === 0 ? 3 : e === de ? long : 2); t++) {
      const mv = relatif(this.perdu > 2 ? pose : this.pose, pose); this.va = [...angle(mv.R), ...mv.t];      // perdu depuis un moment : l'ancienne place ne dit plus rien du mouvement
      m = this.mesurer(pose, choix, e); if (m < 8) return { pose, choix, note: 0, m }; const x = this.resoudre(m, choix, pose, { c0: e > 1 ? 30 : 16, c1: e > 1 ? 14 : 8, retenue: this.retenue(mv, pose) }); if (!x) return { pose, choix, note: 0, m };
      this.distances(m, choix, x); this.glisser(choix, pose); pose = this.bouger(pose, x); this.lecture = Math.max(-1.1, Math.min(1.1, this.lecture + x[6])); if (e === 0 && t > 0 && Math.hypot(x[0], x[1], x[2]) < 2e-5 && Math.hypot(x[3], x[4], x[5]) < 1e-4) break;
    }
    return { pose, choix, note: this.noter(m), m };
  }
  /**
   * Une main ne déplace la caméra que d'un centimètre ou deux par image, et la monte encore moins. Sans ce rappel, dans le flou d'un geste brusque,
   * « la caméra penche » et « la caméra monte » se ressemblent trop. Il ne pèse rien quand l'image est nette. mv : mouvement depuis l'image précédente.
   */
  retenue(mv, { R }) { const p = 1 / (GLISSE * this.loin) ** 2, q = 1 / (MONTE * this.loin) ** 2 - p; return this.perdu ? null : { p, q, u: [R[1], R[4], R[7]], t: mv.t }; }
  /** Distance de la caméra au mur du fond, à la première photo : l'unité de la pièce est arbitraire, elle seule dit ce qu'est un petit déplacement. */
  get loin() { return (this.loin_ ||= 1 / Math.max(1e-3, this.surBoite(this.cles[0].pose, 0, 0)[0])); }
  /** Pendant le calcul d'une image, une photo clé mal placée glisse vers l'endroit que les autres imposent. */
  glisser(choix, pose) { choix.forEach((K, i) => { if (!K.C) return; const y = this.ecarts[i], { R, t } = relatif(K.pt, pose), T = this.bouger(pose, y); K.pt = composer({ R: [R[0], R[3], R[6], R[1], R[4], R[7], R[2], R[5], R[8]], t: centre({ R, t }) }, T); K.ya = K.ya.map((v, k) => v + y[k]); }); }
  /** Ce glissement devient peu à peu définitif, à mesure que d'autres images le confirment. */
  recaler(choix, pose) {
    const L = 0.12; for (const { nK, Hk, Hm } of this.parts) {
      const K = choix[nK]; if (!K.C) continue; const S = transporter(K.C, relatif(K.pt, pose)), Ho = new Float64Array(36), A = new Float64Array(36), J = new Float64Array(36); for (let l = 0; l < 6; l++) for (let c = 0; c < 6; c++) { let v = 0; for (const p of this.parts) if (p.nK !== nK) v += p.Hm[l * NT + c]; Ho[6 * l + c] = v; A[6 * l + c] = v + Hk[l * NT + c] + (l === c ? 1e-3 : 0); J[6 * l + c] = v; }
      if (!(Ho[0] > 1) || !gauss(A, J, 6, 6)) continue; const I = new Float64Array(36), P = new Float64Array(36); for (let l = 0; l < 6; l++) for (let c = 0; c < 6; c++) { let v = 0; for (let k = 0; k < 6; k++) v += Hk[l * NT + k] * J[6 * k + c]; I[6 * l + c] = v; } for (let l = 0; l < 6; l++) for (let c = 0; c < 6; c++) { let v = 0; for (let k = 0; k < 6; k++) v += S[6 * l + k] * I[6 * k + c]; P[6 * l + c] = v; }
      const A1 = P.map((v, i) => L * v + (i % 7 ? 0 : 1)), B = new Float64Array(42); for (let l = 0; l < 6; l++) { let v = K.ya[l]; for (let k = 0; k < 6; k++) { v += P[6 * l + k] * K.ya[k]; B[7 * l + k] = S[6 * l + k]; } B[7 * l + 6] = L * v; } if (!gauss(A1, B, 6, 7)) continue;
      const y = [0, 1, 2, 3, 4, 5].map((l) => B[7 * l + 6]), C = new Float64Array(36); for (let l = 0; l < 6; l++) for (let c = 0; c < 6; c++) C[6 * l + c] = 0.5 * (B[7 * l + c] + B[7 * c + l]);
      const rel = relatif(K.pose, pose), T = this.bouger(pose, y), inv = { R: [rel.R[0], rel.R[3], rel.R[6], rel.R[1], rel.R[4], rel.R[7], rel.R[2], rel.R[5], rel.R[8]], t: centre(rel) }; K.pose = composer(inv, T); K.C = transporter(C, inv); for (let k = 0; k < 6; k++) K.C[7 * k] += k < 3 ? 1e-8 : 1e-7; if (Math.hypot(y[0], y[1], y[2]) > 2e-5 || Math.hypot(y[3], y[4], y[5]) > 1e-4) this.reposer(K);
    }
  }
  /** La photo clé a bougé : ses points posés sur la boîte changent un peu de distance. */
  reposer(K) { this.eloigner(K); for (let i = 0; i < K.n; i++) { const [d, pa, pb, f] = this.surBoite(K.pose, K.a[i], K.b[i]), r = d / K.db[i]; K.db[i] = d; K.pa[i] = pa; K.pb[i] = pb; K.face[i] = f; if (K.vh[i] > (0.7 * this.flou(f) * d) ** 2) { K.dh[i] *= r; K.d[i] = K.dh[i]; } } }
  /** Distance provisoire de chaque pastille, pour que le niveau suivant parte du bon endroit. */
  distances(m, choix, x) {
    const { mx, my, s00, s01, s11, quelle, quel, J, q, maha } = this;
    for (let i = 0; i < m; i++) { if (maha[i] > 16) continue; const K = choix[quelle[i]], p = quel[i], q0 = q[2 * i], q1 = q[2 * i + 1], sur = this.boite[i], f = this.mur[i], d0 = sur ? K.db[p] * (f ? Math.max(0.3, 1 + x[f] * K.g[f - 6]) : 1) : K.dh[p], v = sur ? (BOITE * d0) ** 2 : K.vh[p], mu = K.dt[p] - d0, a = s00[i] + v * q0 * q0, b = s01[i] + v * q0 * q1, d = s11[i] + v * q1 * q1, det = 1 / (a * d - b * b), z = 2 * N * i, y = this.ecarts[quelle[i]]; let rx = mx[i] + q0 * mu, ry = my[i] + q1 * mu; for (let k = 0; k < N; k++) { const e = k < 6 ? x[k] - y[k] : x[k]; rx -= J[z + k] * e; ry -= J[z + N + k] * e; } K.dt[p] = Math.max(0.02, d0 + v * det * (q0 * (d * rx - b * ry) + q1 * (a * ry - b * rx))); }
  }

  /**
   * Après chaque image réussie : ce que le mouvement a appris sur la distance de chaque pastille. Le doute vient surtout d'erreurs qui se répètent
   * d'une image à l'autre : on se fie donc à l'ampleur du déplacement de la caméra, pas au nombre d'images.
   */
  apprendre(m, choix) {
    const { mx, my, s00, s01, s11, ncc, quelle, quel, q, maha } = this, sys = DOUTE * DOUTE, J = this.J, C = this.doute(this.pose).map((v) => COV * v);
    for (let i = 0; i < m; i++) {
      const K = choix[quelle[i]], p = quel[i], db = K.db[p]; if (ncc[i] > 0.7) {
        const q0 = q[2 * i], q1 = q[2 * i + 1], z = 2 * N * i; let c0 = 0, c1 = 0, c2 = 0; for (let k = 0; k < 6; k++) { let u = 0, v = 0; for (let n = 0; n < 6; n++) { u += C[6 * k + n] * J[z + n]; v += C[6 * k + n] * J[z + N + n]; } c0 += u * J[z + k]; c1 += v * J[z + k]; c2 += v * J[z + N + k]; } const a = s00[i] + sys + c0, b = s01[i] + c1, d = s11[i] + sys + c2, det = 1 / (a * d - b * b), w0 = d * det, w1 = -b * det, w2 = a * det, info = q0 * (w0 * q0 + w1 * q1) + q1 * (w1 * q0 + w2 * q1), dd = info > 1e-9 ? (q0 * (w0 * mx[i] + w1 * my[i]) + q1 * (w1 * mx[i] + w2 * my[i])) / info : 0, rx = mx[i] - q0 * dd, ry = my[i] - q1 * dd, hors = rx * (w0 * rx + w1 * ry) + ry * (w1 * rx + w2 * ry), dm = K.dt[p] + dd, r = 1 / Math.max(1e-9, info), v = K.vh[p] * 1.02;
        if (hors < 6) { K.bon[p] = Math.min(1, K.bon[p] + 0.05); if (dm > 0.02 && r < 4 * db * db && (dm - K.dh[p]) ** 2 < 9 * (v + r)) { const g = v / (v + r); K.dh[p] += g * (dm - K.dh[p]); K.vh[p] = Math.max(v * (1 - g), 0.25 * r, (0.004 * db) ** 2); } else if (r < 4 * db * db) K.vh[p] = 1.5 * v; } else K.bon[p] = Math.max(0.05, K.bon[p] - 0.02);
      }
      const sur = (K.dh[p] - db) ** 2 < 6.25 * (K.vh[p] + (BOITE * db) ** 2); K.d[p] = sur ? db : K.dh[p]; K.s[p] = sur ? BOITE * db : Math.sqrt(K.vh[p]) + 0.002 * db;
    }
  }

  /** L'image est dans this.vues (niveau 0 rempli) : où est la caméra ? */
  suivre({ masque = null } = {}) {
    const t0 = performance.now(); this.vues.reduire(); const D = this.decalage(), F = this.f / 8, v = this.vitesse; this.age++; this.appris = this.lecture;
    // deux départs : la caméra continue sur sa lancée, ou bien elle a fait ce que dit le décalage de l'image ; un seul suffit quand ils se touchent
    const essais = [this.bouger(this.pose, v), this.bouger(this.pose, [D[1] / F, -D[0] / F, 0, 0.5 * v[3], 0.5 * v[4], 0.5 * v[5]])], w = relatif(essais[0], essais[1]), proches = !this.perdu && this.f * (Math.hypot(...angle(w.R)) + Math.hypot(...w.t) / this.loin) < 4; let mieux = null;
    for (const p of proches ? [essais[0]] : essais) { const c = this.choisir(p); if (!c.length) continue; this.lecture = this.appris; const r = this.affiner(p, c, 3, 2); r.accord = this.accord(this.cles[0], c, r.m); if (!mieux || r.note > mieux.note + 0.02) { mieux = r; r.lecture = this.lecture; r.etat = this.etat(c); } }
    this.choisir(essais[0]); const K0 = this.cles[0]; if (K0.vus > 20 && (!mieux || mieux.accord < 0.3)) mieux = this.revenir(mieux, essais[0]) || mieux;
    const depuis = Math.max(this.perdu, this.faible && this.faible + 2); if (depuis > 0 || !mieux || mieux.note < 0.25) { const q = this.retrouver(essais[0], depuis); if (q && (this.perdu || !mieux || q.note > mieux.note + 0.05)) mieux = q; }
    let r = null; if (mieux) { this.lecture = mieux.lecture; r = this.affiner(mieux.pose, mieux.choix, 1, 0, mieux.etat); r.m = this.mesurer(r.pose, r.choix, 0); if (r.m < 8 || !(r.x = this.resoudre(r.m, r.choix, r.pose, { tours: 2, c0: 8, c1: 8 }))) r = null; else r.note = this.noter(r.m); }
    this.note = r?.note || 0; this.appui = r ? this.soutien(r) : 0; const mal = this.note < 0.5; this.faible = mal && this.appui < 0.24 ? this.faible + 1 : 0;
    if (!r || r.m < 20 || this.note < 0.2 || (mal && this.appui < (this.perdu > 2 ? 0.26 : 0.21))) { this.perdu++; this.vitesse = v.map((x) => 0.8 * x); this.pose = essais[1]; this.lecture = this.appris; } else {
      const m = relatif(this.pose, r.pose), a = angle(m.R), ancre = r.choix.includes(this.cles[0]) && r.note > 0.4; if (ancre) this.sure = Math.min(1e6, this.sure + 0.1 * this.info); else this.lecture = this.appris;
      if (this.perdu > 2) this.va = this.vitesse = [0, 0, 0, 0, 0, 0]; else this.vitesse = [...a, ...m.t].map((x) => 0.9 * x); this.pose = r.pose; this.perdu = 0;      // de retour : le saut depuis la place imaginée n'est pas un mouvement
      if (r.note > 0.7 && this.f * (Math.hypot(...a) + 0.3 * Math.hypot(...m.t)) < 15) { this.apprendre(r.m, r.choix); this.recaler(r.choix, r.pose); this.placerMurs(r.x, r.m); } this.r = r; this.eclairage(r); this.ajouter(r, masque);
    }
    this.ms += 0.1 * (performance.now() - t0 - this.ms); return this.pose;
  }

  /** De combien la lumière a changé depuis la première photo (logarithme) : une lampe, ou la caméra qui se règle. Chaque pastille retrouvée le dit, on suit la majorité. */
  eclairage({ m, choix }) {
    const t = []; for (let i = 0; i < m; i++) { if (this.ncc[i] < 0.75 || !this.poids[i]) continue; const K = choix[this.quelle[i]], p = this.quel[i], u = K.moy[K.niv[p]][p], a = Math.exp(u) - 0.03, b = Math.exp(u + this.ton[i]) - 0.03; if (Math.min(a, b) > 0.02 && Math.max(a, b) < 0.8) t.push(Math.log(b / a) + K.lum); }
    if (t.length > 20) this.lumiere = t.sort((a, b) => a - b)[t.length >> 1];
  }
  /** Faut-il garder cette image ? Oui si la caméra a assez bougé pour apprendre du relief, ou si une partie de l'image n'a plus de repère connu. */
  ajouter(r, masque) {
    const { l, h } = this, nx = 8, ny = 5, g = new Float32Array(nx * ny), v = this.vitesse, vite = this.f * Math.hypot(v[0], v[1]) + 0.3 * this.f * Math.hypot(v[3], v[4], v[5]), case_ = (x, y) => Math.max(0, Math.min(ny - 1, ((y / h) * ny) | 0)) * nx + Math.max(0, Math.min(nx - 1, ((x / l) * nx) | 0)); this.vite = vite; this.depuis = (this.depuis ?? 99) + 1; this.essai = (this.essai ?? 99) + 1;
    for (let i = 0; i < r.m; i++) { if (!this.poids[i]) continue; const k = this.ou(r.pose, r.choix[this.quelle[i]], this.quel[i]); if (k) g[case_(k[0], k[1])] += Math.min(1, 3 / (1 + this.taille[i] ** 2)); } let vides = 0; for (const v of g) if (v < 2) vides++; this.vides = vides;
    const K0 = this.cles[0], dm = this.profil ||= 1 / 4, ecart = (p) => { const d = relatif(p, r.pose); return [Math.hypot(...d.t) * dm, Math.hypot(...angle(d.R))]; }, e0 = ecart(K0.pose)[0]; let pres = 9, net = 9; for (const K of this.cles) { const [t, a] = ecart(K.pose), e = Math.hypot(t / (0.008 + 0.25 * e0), a / 0.2); pres = Math.min(pres, e); if (e < 1.2) net = Math.min(net, K.vite ?? 0); }
    if (r.note < (vides >= 12 ? 0.4 : 0.65) || (r.note < 0.65 && this.appui < 0.2)) return;      // une photo prise à la mauvaise place ferait croire que tout va bien
    const mieux = vite < 2 && net > 6;       // la photo prise ici était floue : en refaire une
    if (this.essai > 4 && (vides >= 6 || mieux) && (vite < 5 || vides >= 12)) { const P = this.points(this.vues, { masque }), N = new Float32Array(nx * ny); let n = 0; for (const [x, y] of P) if (g[case_(x, y)] < 2) n++; this.essai = 0; if (n >= 14 || mieux) { this.neuve(r, P); this.depuis = 0; return; } }
    if (r.note > 0.45 && ((pres > 1 && vite < 6) || pres > 2) && this.depuis > 2) { this.neuve(r, []); this.depuis = 0; }
  }
  ou(pose, K, p) { const { R, t } = relatif(K.pt || K.pose, pose), a = K.a[p], b = K.b[p], d = K.dt[p], w = -(R[6] * a + R[7] * b - R[8] + t[2] * d); if (w < 0.05) return null; const u = (R[0] * a + R[1] * b - R[2] + t[0] * d) / w, v = (R[3] * a + R[4] * b - R[5] + t[1] * d) / w, s = 1 + this.k * (u * u + v * v); return [this.l / 2 + this.f * u * s, this.h / 2 + this.f * v * s, d / w]; }
  /** Ce que la dernière résolution laisse libre, pour toutes les inconnues à la fois. */
  incertitude() { const H = Float64Array.from(this.H), I = new Float64Array(NT * NT); for (let l = 0; l < NT; l++) { for (let c = 0; c < l; c++) H[c * NT + l] = H[l * NT + c]; I[l * (NT + 1)] = 1; } return gauss(H, I, NT, NT) || new Float64Array(NT * NT); }
  /**
   * Un bord de la pièce caché par un meuble ou hors de l'image est placé au jugé. Dès que la caméra se déplace, ce mur défile plus ou moins vite que prévu :
   * on corrige sa distance. Comme pour les pastilles, on se fie à l'ampleur du déplacement, pas au nombre d'images.
   */
  placerMurs(x, m) {
    const { flous, faces, mur, pente, poids, boite } = this, P = this.incertitude(), O = centre(this.cles[0].pose); let change = 0;
    for (let f = 1; f < faces.length; f++) {
      const v = flous[f], k = 6 + f, p = P[k * NT + k]; if (!v || !(p > 0)) continue; let s = 0, n = 0; for (let i = 0; i < m; i++) if (mur[i] === k && boite[i]) { n += poids[i]; s += poids[i] * (pente[2 * i] ** 2 + pente[2 * i + 1] ** 2); }
      const info = 1 / p - 1 / v; if (n < 8 || !(info > 1e-3)) continue; const r = 1 / info + (DOUTE_MUR * DOUTE_MUR * n) / s, g = v / (v + r), d = Math.max(-0.4, Math.min(0.6, (g * x[k]) / (p * info))); flous[f] = Math.min(v, Math.max(v * (1 - g), 0.25 * r, 0.008 ** 2));
      const F = faces[f], D = F[3] - F[0] * O[0] - F[1] * O[1] - F[2] * O[2]; F[3] += D / (1 + d) - D; change = Math.max(change, Math.abs(d));
    }
    if (change > 1e-4) this.version++;
  }
  /** Incertitude sur la place de la caméra en ce moment : ce que les mesures laissent libre, plus un plancher qui grandit avec l'éloignement. */
  doute(pose) { const P = this.incertitude(), I = Float64Array.from({ length: 36 }, (_, i) => P[((i / 6) | 0) * NT + (i % 6)]); const d = relatif(this.cles[0].pose, pose), e = Math.hypot(...d.t), C = I.map((v) => 6 * v); for (let k = 0; k < 6; k++) C[7 * k] += k < 3 ? 0.001 ** 2 : (0.004 + 0.02 * e) ** 2; return C; }
  neuve(r, points) {
    const K = this.retenir(this.vues, r.pose, { points }); K.C = this.doute(r.pose); K.vite = this.vite;
    if (K.n) { const nx = Math.ceil(this.l / 14), ny = Math.ceil(this.h / 14), connus = Array.from({ length: nx * ny }, () => []); for (const Q of this.cles) if (Q !== K) for (let p = 0; p < Q.n; p++) { if (Math.sqrt(Q.vh[p]) > 0.06 * Q.db[p]) continue; const k = this.ou(r.pose, Q, p); if (k && k[0] > 0 && k[1] > 0 && k[0] < this.l && k[1] < this.h) connus[((k[1] / 14) | 0) * nx + ((k[0] / 14) | 0)].push(k); }      // distances déjà connues, reportées sur la nouvelle photo
      for (let i = 0; i < K.n; i++) { let m = 14, c = null; const X = (K.x[i] / 14) | 0, Y = (K.y[i] / 14) | 0; for (let y = Math.max(0, Y - 1); y <= Math.min(ny - 1, Y + 1); y++) for (let x = Math.max(0, X - 1); x <= Math.min(nx - 1, X + 1); x++) for (const k of connus[y * nx + x]) { const e = Math.hypot(k[0] - K.x[i], k[1] - K.y[i]); if (e < m) { m = e; c = k; } } if (c) { K.dh[i] = K.d[i] = c[2]; K.vh[i] = (0.08 * c[2]) ** 2; K.s[i] = 0.08 * c[2]; } } }
    if (this.cles.length > PHOTOS) { let pire = null, m = 9; for (const c of this.cles.slice(1, -1)) { let e = 9; for (const d of this.cles) if (d !== c) { const q = relatif(c.pose, d.pose); e = Math.min(e, Math.hypot(...q.t) * this.profil + 0.5 * Math.hypot(...angle(q.R))); } e *= c.n ? 3 : 1; if (e < m) { m = e; pire = c; } } this.cles.splice(this.cles.indexOf(pire), 1); }
  }
}
