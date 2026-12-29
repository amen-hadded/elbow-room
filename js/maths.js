// Matrices 4×4 rangées par colonnes, comme WebGL et WebXR.
export const identite = () => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

export function mul(a, b) {
  const r = new Array(16);
  for (let c = 0; c < 4; c++) for (let l = 0; l < 4; l++) {
    r[c * 4 + l] = a[l] * b[c * 4] + a[4 + l] * b[c * 4 + 1] + a[8 + l] * b[c * 4 + 2] + a[12 + l] * b[c * 4 + 3];
  }
  return r;
}

/** Inverse d'une transformation rigide (rotation + translation). */
export function invRigide(m) {
  const r = [m[0], m[4], m[8], 0, m[1], m[5], m[9], 0, m[2], m[6], m[10], 0, 0, 0, 0, 1];
  for (let l = 0; l < 3; l++) r[12 + l] = -(r[l] * m[12] + r[4 + l] * m[13] + r[8 + l] * m[14]);
  return r;
}

export const point = (m, p) => [0, 1, 2].map((l) => m[l] * p[0] + m[4 + l] * p[1] + m[8 + l] * p[2] + m[12 + l]);
export const direction = (m, d) => [0, 1, 2].map((l) => m[l] * d[0] + m[4 + l] * d[1] + m[8 + l] * d[2]);
export const moins = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const plus = (a, b, k = 1) => [a[0] + k * b[0], a[1] + k * b[1], a[2] + k * b[2]];
export const scal = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const vect = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const norme = (a) => Math.hypot(a[0], a[1], a[2]);
export const unite = (a) => { const n = norme(a) || 1; return [a[0] / n, a[1] / n, a[2] / n]; };

/** Pose d'une caméra (caméra → monde) à partir de deux angles, façon tête humaine. */
export function pose(pos, lacet, tangage, roulis = 0) {
  const cy = Math.cos(lacet), sy = Math.sin(lacet), cp = Math.cos(tangage), sp = Math.sin(tangage), cr = Math.cos(roulis), sr = Math.sin(roulis);
  const X = [cy, 0, -sy], Y = [sy * sp, cp, cy * sp], Z = [sy * cp, -sp, cy * cp];
  const x = plus(X.map((v) => v * cr), Y, sr), y = plus(Y.map((v) => v * cr), X, -sr);
  return [...x, 0, ...y, 0, ...Z, 0, ...pos, 1];
}

/** Projection à partir du champ horizontal (en radians). */
export function projection(champ, aspect, pres = 0.05, loin = 60) {
  const f = 1 / Math.tan(champ / 2);
  return [f, 0, 0, 0, 0, f * aspect, 0, 0, 0, 0, (loin + pres) / (pres - loin), -1, 0, 0, (2 * loin * pres) / (pres - loin), 0];
}

/** Rayon (repère caméra, z = -1) passant par un point de l'écran en coordonnées -1..1. */
export const rayonCamera = (P, x, y) => [(x + P[8]) / P[0], (y + P[9]) / P[5], -1];

/** Résout A x = b (pivot partiel) ; A est une liste de lignes. */
export function resoudre(A, b) {
  const n = b.length, M = A.map((l, i) => [...l, b[i]]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let l = c + 1; l < n; l++) if (Math.abs(M[l][c]) > Math.abs(M[p][c])) p = l;
    if (Math.abs(M[p][c]) < 1e-14) return null;
    [M[c], M[p]] = [M[p], M[c]];
    for (let l = 0; l < n; l++) if (l !== c) {
      const k = M[l][c] / M[c][c];
      if (k) for (let j = c; j <= n; j++) M[l][j] -= k * M[c][j];
    }
  }
  return M.map((l, i) => l[n] / l[i]);
}

/** Homographie envoyant quatre points sur quatre autres. */
export function homographie(de, vers) {
  const A = [], b = [];
  for (let i = 0; i < 4; i++) {
    const [x, y] = de[i], [u, v] = vers[i];
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]); b.push(u);
    A.push([0, 0, 0, x, y, 1, -v * x, -v * y]); b.push(v);
  }
  const h = resoudre(A, b);
  return h && [...h, 1];
}
