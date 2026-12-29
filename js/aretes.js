// Les vraies arêtes de la pièce. Un trait de l'image n'en est une que s'il sépare un mur du sol ou du plafond ; ceux des meubles, des tapis et des
// portes, bien plus nombreux, trompaient tout le reste. Avec ces traits-là, les murs se placent à un ou deux centimètres, même pas tout à fait d'équerre.
import { nomEn, MUR, SOL, PLAFOND, TAPIS, PORTE, OBJET } from "./noms.js";

/** Les traits S d'une image qui sont des arêtes, ou le pied d'un meuble (pied : vrai). N : ce qu'on y a reconnu, A : caméra → pièce, P : projection, l × h : taille où sont donnés les traits. */
export function aretes(S, N, A, P, l, h) {
  const o = [A[12], A[13], A[14]], B = [], ecart = 0.028 * l, rayon = (x, y) => { const u = ((2 * x) / l - 1 + P[8]) / P[0], v = (1 - (2 * y) / h + P[9]) / P[5], r = [A[0] * u + A[4] * v - A[8], A[1] * u + A[5] * v - A[9], A[2] * u + A[6] * v - A[10]], n = Math.hypot(...r); return r.map((q) => q / n); };
  for (const s of S) {
    if (s.l < 0.065 * l) continue; let nx = -(s.y1 - s.y0) / s.l, ny = (s.x1 - s.x0) / s.l; const mx = (s.x0 + s.x1) / 2, my = (s.y0 + s.y1) / 2; if (rayon(mx + 8 * nx, my + 8 * ny)[1] < rayon(mx - 8 * nx, my - 8 * ny)[1]) { nx = -nx; ny = -ny; }          // vers ce qui est plus haut dans la pièce
    let haut = 0, bas = 0, pied = 0; for (let k = 0; k < 7; k++) { const f = (k + 0.5) / 7, x = s.x0 + (s.x1 - s.x0) * f, y = s.y0 + (s.y1 - s.y0) * f, a = nomEn(N, (x + ecart * nx) / l, (y + ecart * ny) / h), b = nomEn(N, (x - ecart * nx) / l, (y - ecart * ny) / h); if (a === PLAFOND && b === MUR) haut++; else if ((a === MUR || a === PORTE) && (b === SOL || b === TAPIS)) bas++; else if (a === OBJET && (b === SOL || b === TAPIS)) pied++; }
    if (Math.max(haut, bas, pied) < 5) continue; const a = rayon(s.x0, s.y0), b = rayon(s.x1, s.y1), m = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], n = Math.hypot(...m); B.push({ haut: haut > bas, pied: pied >= 5, a, b, m: m.map((q) => q / n), o, p: Math.min(1, s.l / (0.28 * l)) });
  } return B;
}

/**
 * Place les murs de côté, celui du fond et le plafond sur les arêtes B. P : la pièce d'après les distances { X, Z, sol, xg, xd, z, zf, H }, d'où l'on part.
 * Rend { xg, xd, zf, H, appui : { g, d, fond, haut } } ; les murs sont donnés à l'endroit de la coupe.
 */
export function ajuster(B, P) {
  const { X, Z, z: zc } = P, v = (r) => [r[0] * X[0] + r[2] * X[2], r[1], r[0] * Z[0] + r[2] * Z[2]], L = B.map((b) => ({ haut: b.haut, p: b.p, a: v(b.a), b: v(b.b), m: v(b.m), o: [b.o[0] * X[0] + b.o[2] * X[2], b.o[1] - P.sol, b.o[0] * Z[0] + b.o[2] * Z[2]] }));
  // inconnues : place et biais du mur de gauche, du mur de droite, du mur du fond ; hauteur du plafond
  const t0 = [P.xg, 0, P.xd, 0, P.zf, 0, P.H], w0 = [0.12, 0.05, 0.12, 0.05, 0.4, 0.05, 0.6].map((q) => 0.0003 / (q * q)), t = [...t0]; let appui = null;
  for (const [degres, tours] of [[2.5, 4], [1.5, 4], [0.9, 4], [0.5, 5]]) for (let k = 0; k < tours; k++) {
    const s = (degres * Math.PI) / 180, M = t.map((_, i) => { const r = new Float64Array(8); r[i] = w0[i]; r[7] = w0[i] * (t0[i] - t[i]); return r; }); appui = { g: 0, d: 0, fond: 0, haut: 0 };
    for (const q of L) {
      const y = q.haut ? t[6] : 0, pt = (r) => { const e = (y - q.o[1]) / r[1]; return e > 0.3 && e < 9 ? [q.o[0] + r[0] * e, q.o[2] + r[2] * e] : null; }, a = pt(q.a), b = pt(q.b); if (!a || !b) continue; const dz = Math.abs(b[1] - a[1]) / Math.hypot(b[0] - a[0], b[1] - a[1]), mur = dz > 0.9 ? ((a[0] + b[0]) / 2 < q.o[0] ? 0 : 1) : dz < 0.43 && (a[1] + b[1]) / 2 < q.o[2] ? 2 : -1; if (mur < 0) continue;
      for (const p of [a, b]) {
        const e = mur < 2 ? [t[2 * mur] + t[2 * mur + 1] * (p[1] - zc) - q.o[0], y - q.o[1], p[1] - q.o[2]] : [p[0] - q.o[0], y - q.o[1], t[4] + t[5] * p[0] - q.o[2]], ro = Math.hypot(...e), r = (q.m[0] * e[0] + q.m[1] * e[1] + q.m[2] * e[2]) / ro, w = q.p / (1 + (r / s) ** 2) ** 2, J = new Float64Array(7);
        J[2 * mur] = q.m[mur < 2 ? 0 : 2] / ro; J[2 * mur + 1] = J[2 * mur] * (mur < 2 ? p[1] - zc : p[0]); if (q.haut) J[6] = q.m[1] / ro; for (let i = 0; i < 7; i++) if (J[i]) { for (let j = 0; j < 7; j++) M[i][j] += w * J[i] * J[j]; M[i][7] -= w * J[i] * r; } appui[["g", "d", "fond"][mur]] += w / 2; if (q.haut) appui.haut += w / 2;
      }
    }
    for (let i = 0; i < 7; i++) { let b = i; for (let j = i + 1; j < 7; j++) if (Math.abs(M[j][i]) > Math.abs(M[b][i])) b = j; [M[i], M[b]] = [M[b], M[i]]; for (let j = 0; j < 7; j++) if (j !== i) { const f = M[j][i] / M[i][i]; for (let c = i; c < 8; c++) M[j][c] -= f * M[i][c]; } } for (let i = 0; i < 7; i++) t[i] += Math.max(-0.2, Math.min(0.2, M[i][7] / M[i][i]));
  }
  return { xg: t[0], xd: t[2], zf: t[4], H: t[6], appui };
}

/**
 * Où les meubles du fond touchent le sol, d'après les traits B qui séparent un meuble du sol : c'est juste devant eux qu'il faut couper. Les distances du téléphone s'y
 * trompent de vingt ou trente centimètres, ces traits d'un ou deux. Un vrai pied de meuble se retrouve dans presque toutes les images qui montrent cet endroit ; le bord
 * d'un tapis ou un joint de carrelage, dans quelques-unes. vues : les images reconnues [{ A, P }] ; P : { X, Z, sol, xg, xd, z }.
 * Rend { z, appui }, ou null si trop peu de colonnes en ont un.
 */
export function pieds(B, vues, P) {
  const { X, Z, sol, xg } = P, large = P.xd - xg, nc = Math.max(6, Math.round(large / 0.12)), pas = 0.02, nz = 55, z0 = P.z + 0.35, V = Array.from({ length: nc }, () => new Float32Array(nz)), C = [];
  for (const q of B) {
    const pt = (r) => { const t = (sol - q.o[1]) / r[1]; if (!(r[1] < -0.12) || t > 5) return null; const x = q.o[0] + t * r[0], z = q.o[2] + t * r[2]; return [x * X[0] + z * X[2] - xg, x * Z[0] + z * Z[2]]; }; let a = pt(q.a), b = pt(q.b); if (!a || !b) continue; if (a[0] > b[0]) [a, b] = [b, a]; const dx = b[0] - a[0]; if (dx < 0.08 || Math.abs(b[1] - a[1]) > 0.2 * dx) continue;
    for (let c = 0; c < nc; c++) { const x = ((c + 0.5) * large) / nc; if (x < a[0] || x > b[0]) continue; const k = (z0 - a[1] - ((b[1] - a[1]) * (x - a[0])) / dx) / pas; for (let i = Math.max(0, Math.ceil(k - 2)); i <= Math.min(nz - 1, k + 2); i++) V[c][i] += Math.min(1, 2.5 * q.p) * (1 - Math.abs(i - k) / 3); }
  }
  // combien d'images montrent cet endroit du sol ?
  const vu = (x, z) => { const wx = x * X[0] + z * Z[0], wz = x * X[2] + z * Z[2]; let n = 0; for (const { A, P: Q } of vues) { const a = wx - A[12], b = sol - A[13], c = wz - A[14], w = -(a * A[8] + b * A[9] + c * A[10]); if (w > 0.3 && Math.abs(((a * A[0] + b * A[1] + c * A[2]) / w) * Q[0] - Q[8]) < 0.95 && Math.abs(((a * A[4] + b * A[5] + c * A[6]) / w) * Q[5] - Q[9]) < 0.95) n++; } return n; };
  V.forEach((v, c) => { const haut = Math.max(...v); if (haut < 2) return; for (let i = 0; i < nz; i++) { if (v[i] < 0.5 * haut || (i + 1 < nz && v[i + 1] > v[i])) continue; if (v[i] > 0.3 * vu(xg + ((c + 0.5) * large) / nc, z0 - i * pas)) { C.push({ c, z: z0 - i * pas, w: v[i] }); break; } } }); if (C.length < Math.max(3, 0.2 * nc)) return null;
  C.sort((a, b) => b.z - a.z); const m = C.find((a) => C.some((b) => b !== a && Math.abs(b.c - a.c) < 3 && Math.abs(b.z - a.z) < 0.045)); return m ? { z: m.z, appui: C.reduce((t, q) => t + q.w, 0), C } : null;
}
