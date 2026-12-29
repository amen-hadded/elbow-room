// Téléphone : le cadre du mur se colle tout seul au vrai mur.
//
// Un doigt vise à un degré près, et la distance donnée par le téléphone peut être celle d'une chaise placée devant le coin.
// La direction visée, elle, est bonne. On garde donc quelques petites images prises pendant un pas de côté, puis :
//  1. le long de la direction visée, on cherche où une droite verticale tombe sur une arête dans toutes les images à la fois ;
//  2. on demande que chaque point du mur, des côtés et du plafond ait le même aspect vu de partout : si le mur est placé trop près ou
//     trop loin, les images ne se superposent plus ;
//  3. les arêtes et la superposition sont ajustées ensemble, au centimètre.
import { invRigide, mul } from "./maths.js";

const lisser = (g, l, h) => { const t = new Float32Array(l * h), o = new Float32Array(l * h); for (let j = 0; j < h; j++) for (let i = 0; i < l; i++) { const k = j * l; t[k + i] = (g[k + Math.max(0, i - 1)] + 2 * g[k + i] + g[k + Math.min(l - 1, i + 1)]) / 4; } for (let j = 0; j < h; j++) for (let i = 0; i < l; i++) o[j * l + i] = (t[Math.max(0, j - 1) * l + i] + 2 * t[j * l + i] + t[Math.min(h - 1, j + 1) * l + i]) / 4; return o; };
const moitie = (g, l, h) => { const L = l >> 1, H = h >> 1, o = new Float32Array(L * H); for (let j = 0; j < H; j++) for (let i = 0; i < L; i++) { const k = 2 * j * l + 2 * i; o[j * L + i] = (g[k] + g[k + 1] + g[k + l] + g[k + l + 1]) / 4; } return o; };
/** Moyenne dans un carré de côté 2r + 1. */
function carre(e, l, h, r) {
  const t = new Float32Array(l * h), o = new Float32Array(l * h); for (let j = 0; j < h; j++) { let s = 0; for (let i = 0; i < r; i++) s += e[j * l + i]; for (let i = 0; i < l; i++) { if (i + r < l) s += e[j * l + i + r]; if (i - r - 1 >= 0) s -= e[j * l + i - r - 1]; t[j * l + i] = s / (Math.min(l - 1, i + r) - Math.max(0, i - r) + 1); } }
  for (let i = 0; i < l; i++) { let s = 0; for (let j = 0; j < r; j++) s += t[j * l + i]; for (let j = 0; j < h; j++) { if (j + r < h) s += t[(j + r) * l + i]; if (j - r - 1 >= 0) s -= t[(j - r - 1) * l + i]; o[j * l + i] = s / (Math.min(h - 1, j + r) - Math.max(0, j - r) + 1); } } return o;
}
/** Pentes et courbures de l'image, ramenées au relief des alentours : une arête faible sur un mur lisse compte autant qu'un cadre de porte. */
function reliefs(g, l, h, rayon) {
  const n = l * h, x = new Float32Array(n), y = new Float32Array(n), xx = new Float32Array(n), yy = new Float32Array(n), xy = new Float32Array(n), e = new Float32Array(n);
  for (let j = 1; j < h - 1; j++) for (let i = 1; i < l - 1; i++) { const k = j * l + i, c = g[k]; x[k] = (g[k + 1] - g[k - 1]) / 2; y[k] = (g[k + l] - g[k - l]) / 2; xx[k] = g[k + 1] + g[k - 1] - 2 * c; yy[k] = g[k + l] + g[k - l] - 2 * c; xy[k] = (g[k + l + 1] - g[k + l - 1] - g[k - l + 1] + g[k - l - 1]) / 4; e[k] = x[k] ** 2 + y[k] ** 2 + 0.5 * (xx[k] ** 2 + yy[k] ** 2); }
  const E = carre(e, l, h, rayon); for (let k = 0; k < n; k++) { const r = 1 / Math.sqrt(E[k] + 6e-6); x[k] *= r; y[k] *= r; xx[k] *= r; yy[k] *= r; xy[k] *= r; } return { x, y, xx, yy, xy, l, h };
}
/** Détails de l'image, sans la lumière générale : c'est ce qu'on compare d'une vue à l'autre. */
function details(g, l, h, r) { const m = carre(g, l, h, r), o = new Float32Array(l * h), e = new Float32Array(l * h); for (let k = 0; k < o.length; k++) { o[k] = g[k] - m[k]; e[k] = o[k] * o[k]; } const E = carre(e, l, h, r); for (let k = 0; k < o.length; k++) o[k] = Math.max(-2, Math.min(2, o[k] / Math.sqrt(E[k] + 2e-5))); return { v: o, l, h }; }

const MORCEAUX = 7, tourner = ([x, z], a) => { const c = Math.cos(a), s = Math.sin(a); return [c * x - s * z, s * x + c * z]; };

export class Calage {
  vues = [];

  /** Une petite image (RVBA, première ligne en bas), la pose de la caméra et, si le téléphone en a une, une fonction qui mesure la distance en un point. */
  ajouter(rgba, l, h, C, proj, distance = null) {
    const g = new Float32Array(l * h); for (let k = 0; k < g.length; k++) g[k] = Math.log(0.06 + (0.3 * rgba[4 * k] + 0.6 * rgba[4 * k + 1] + 0.1 * rgba[4 * k + 2]) / 255) / 2;
    const f = lisser(g, l, h), L = l >> 1, H = h >> 1, m = lisser(moitie(f, l, h), L, H); this.vues.push({ arete: reliefs(m, L, H, 5), fin: reliefs(f, l, h, 7), det: [details(m, L, H, 6), details(f, l, h, 8)], VP: mul(proj, invRigide(C)), C, o: [C[12], C[13], C[14]], distance }); if (this.vues.length > 26) this.vues.splice(1 + 2 * Math.floor(Math.random() * 11), 1);
  }

  /** Accord d'une droite [P, Q] avec les arêtes de toutes les images, que le coin se marque par une ombre ou par un changement de ton. */
  accord(P, Q, pas = 3, fin = false) {
    const sa = new Float64Array(MORCEAUX), sb = new Float64Array(MORCEAUX), sn = new Float64Array(MORCEAUX); let n = 0; for (const v of this.vues) {
      const m = v.VP, { x: gx, y: gy, xx, yy, xy, l, h } = fin ? v.fin : v.arete, a = [0, 0, 0], b = [0, 0, 0]; for (const [p, r] of [[P, a], [Q, b]]) { r[0] = m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12]; r[1] = m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13]; r[2] = m[3] * p[0] + m[7] * p[1] + m[11] * p[2] + m[15]; }
      if (a[2] < 0.2 && b[2] < 0.2) continue; let u0 = 0, u1 = 1; const w = (t) => a[2] + (b[2] - a[2]) * t; if (a[2] < 0.2) u0 = (0.2 - a[2]) / (b[2] - a[2]); if (b[2] < 0.2) u1 = (0.2 - a[2]) / (b[2] - a[2]);
      for (const [i, c] of [[0, 1], [0, -1], [1, 1], [1, -1]]) { const f0 = 0.985 * w(u0) - c * (a[i] + (b[i] - a[i]) * u0), f1 = 0.985 * w(u1) - c * (a[i] + (b[i] - a[i]) * u1); if (f0 < 0 && f1 < 0) { u1 = u0; break; } if (f0 < 0) u0 += ((u1 - u0) * -f0) / (f1 - f0); else if (f1 < 0) u1 = u0 + ((u1 - u0) * f0) / (f0 - f1); } if (u1 - u0 < 0.02) continue;
      const en = (t) => { const q = w(t); return [((a[0] + (b[0] - a[0]) * t) / q * 0.5 + 0.5) * l - 0.5, ((a[1] + (b[1] - a[1]) * t) / q * 0.5 + 0.5) * h - 0.5]; }, A = en(u0), B = en(u1), dx = B[0] - A[0], dy = B[1] - A[1], d = Math.hypot(dx, dy); if (d < 6) continue;
      const N = Math.max(3, Math.ceil(d / pas)), nx = dy / d, ny = -dx / d;
      for (let k = 0; k < N; k++) { const t = u0 + ((u1 - u0) * (k + 0.5)) / N, [X, Y] = en(t), i = Math.floor(X), j = Math.floor(Y); if (i < 0 || j < 0 || i >= l - 1 || j >= h - 1) continue; const f = X - i, g = Y - j, o = j * l + i, lit = (T) => (T[o] * (1 - f) + T[o + 1] * f) * (1 - g) + (T[o + l] * (1 - f) + T[o + l + 1] * f) * g; let r = nx * lit(gx) + ny * lit(gy), c = 0.9 * (nx * nx * lit(xx) + ny * ny * lit(yy) + 2 * nx * ny * lit(xy)); const q = Math.hypot(r, c); if (q > 2) { r *= 2 / q; c *= 2 / q; } const z = Math.min(MORCEAUX - 1, Math.floor(t * MORCEAUX)); sa[z] += r; sb[z] += c; sn[z]++; n++; }
    }
    if (n < 25) return 0; let t = 0; for (let k = 0; k < MORCEAUX; k++) if (sn[k]) { const c = Math.hypot(sa[k], sb[k]) / sn[k]; t += sn[k] * (c < 0.8 ? c : 0.8 + 0.3 * (c - 0.8)); } return t / n;      // un coin se voit sur toute sa hauteur ; un pied de lampe, seulement en bas
  }
  vertical(A, bas, haut, pas, fin) { return this.accord([A[0], bas, A[1]], [A[0], haut, A[1]], pas, fin); }

  /** Endroits possibles d'un coin, le long de la direction visée { o, r } ; mesure : distance donnée par le téléphone, à titre d'indice. */
  coins({ o, r, mesure }, sol, oeil, haut = 2.3) {
    const n = Math.hypot(r[0], r[2]), d0 = [r[0] / n, r[2] / n], I = 62, J = 11, c = []; for (let j = 0; j < J; j++) { const d = tourner(d0, ((j - 5) * 0.4 * Math.PI) / 180); for (let i = 0; i < I; i++) { const D = 1 / (0.1 + (1.15 * i) / (I - 1)), A = [o[0] + D * d[0], o[2] + D * d[1]], e = mesure ? Math.min(1, (Math.log(D / mesure) / 0.35) ** 2) : 0; c.push({ i, j, A, note: this.vertical(A, sol + 0.25, sol + haut) - 0.06 * e - 0.05 * (0.4 * (j - 5)) ** 2 }); } }
    return c.filter((p) => { for (let y = -1; y <= 1; y++) for (let x = -2; x <= 2; x++) { if (!(x || y) || p.j + y < 0 || p.j + y >= J || p.i + x < 0 || p.i + x >= I) continue; if (c[(p.j + y) * I + p.i + x].note > p.note) return false; } return true; }).sort((a, b) => b.note - a.note).slice(0, 10).map((u) => this.serrer(u, oeil, sol)).sort((a, b) => b.note - a.note).filter((u, i, t) => !t.slice(0, i).some((v) => Math.hypot(u.A[0] - v.A[0], u.A[1] - v.A[1]) < 0.12)).slice(0, 6);
  }

  /** Points à comparer : tout le haut du mur, et des bandes de part et d'autre des deux coins et du plafond. */
  grille([ax, az, bx, bz, H], sol) {
    const L = Math.hypot(bx - ax, bz - az), X = [(bx - ax) / L, (bz - az) / L], P = [], mur = (s, y) => P.push(ax + s * X[0], sol + y, az + s * X[1]); let Z = [-X[1], X[0]]; const o = this.vues[0].o; if (Z[0] * (o[0] - ax) + Z[1] * (o[2] - az) < 0) Z = [-Z[0], -Z[1]];
    for (let j = 0; j < 22; j++) for (let i = 0; i < 44; i++) mur((L * (i + 0.5)) / 44, H * (0.45 + (0.54 * (j + 0.5)) / 22)); const bande = [0.015, 0.045, 0.08, 0.12, 0.17];
    for (let j = 0; j < 40; j++) { const y = 0.3 + ((H - 0.32) * (j + 0.5)) / 40; for (const e of bande) { mur(e, y); mur(L - e, y); P.push(ax + e * Z[0], sol + y, az + e * Z[1], bx + e * Z[0], sol + y, bz + e * Z[1]); } }
    for (let i = 0; i < 56; i++) { const s = (L * (i + 0.5)) / 56; for (const e of bande) { mur(s, H - e); P.push(ax + s * X[0] + e * Z[0], sol + H, az + s * X[1] + e * Z[1]); } } return P;
  }
  /** Les images se superposent-elles si le mur est là ? 1 : parfaitement ; proche de 0 : pas du tout. */
  superposer(q, sol, niveau) {
    const P = this.grille(q, sol), V = this.vues, n = P.length / 3; let haut = 0, bas = 1e-6; for (let k = 0; k < n; k++) {
      const x = P[3 * k], y = P[3 * k + 1], z = P[3 * k + 2]; let s = 0, e = 0, c = 0; for (const v of V) { const m = v.VP, w = m[3] * x + m[7] * y + m[11] * z + m[15]; if (w < 0.2) continue; const { v: T, l, h } = v.det[niveau], X = (((m[0] * x + m[4] * y + m[8] * z + m[12]) / w) * 0.5 + 0.5) * l - 0.5, Y = (((m[1] * x + m[5] * y + m[9] * z + m[13]) / w) * 0.5 + 0.5) * h - 0.5; if (X < 1 || Y < 1 || X >= l - 2 || Y >= h - 2) continue; const i = X | 0, j = Y | 0, f = X - i, g = Y - j, o = j * l + i, r = (T[o] * (1 - f) + T[o + 1] * f) * (1 - g) + (T[o + l] * (1 - f) + T[o + l + 1] * f) * g; s += r; e += r * r; c++; }
      if (c > 2) { haut += (s * s - e) / (c - 1); bas += e; }
    } return haut / bas;
  }
  /** Le mur entier : a et b, coins visés ; p, direction visée au plafond ; sol, hauteur du sol. */
  mur(a, b, p, sol) {
    const L = this.coins(a, sol, a.o), R = this.coins(b, sol, b.o), idees = [];
    const devie = ({ o, r }, x, z) => { const c = (x - o[0]) * r[2] - (z - o[2]) * r[0], d = (x - o[0]) * r[0] + (z - o[2]) * r[2]; return (Math.atan2(c, d) * 57.3) ** 2; }, doigt = (q) => 0.05 * (devie(a, q[0], q[1]) + devie(b, q[2], q[3]));      // de combien de degrés faudrait-il que le doigt se soit trompé ?
    const plafond = (A, B) => { const X = B[0] - A[0], Z = B[1] - A[1], t = ((A[0] - p.o[0]) * Z - (A[1] - p.o[2]) * X) / (p.r[0] * Z - p.r[2] * X); return t > 0.3 ? p.o[1] + t * p.r[1] - sol : NaN; };
    for (const u of L) for (const v of R) {
      const l = Math.hypot(u.A[0] - v.A[0], u.A[1] - v.A[1]), h0 = plafond(u.A, v.A); if (l < 1 || l > 12 || !(h0 > 1.7 && h0 < 7)) continue; let H = h0, n = -1; for (let k = -10; k <= 10; k++) { const h = h0 * (1 + 0.01 * k), s = this.accord([u.A[0], sol + h, u.A[1]], [v.A[0], sol + h, v.A[1]], 4); if (s > n) { n = s; H = h; } }
      const q = [...u.A, ...v.A, H], note = u.note + v.note + n + 0.6 * this.relief(q, sol) + 2 * this.superposer(q, sol, 0) - doigt(q); idees.push({ note, q });
    }
    // plusieurs idées franchement différentes sont poussées jusqu'au bout : le pied de lampe devant le coin finit par perdre
    const ecart = (p, q) => Math.max(Math.hypot(p[0] - q[0], p[1] - q[1]), Math.hypot(p[2] - q[2], p[3] - q[3])), choix = []; for (const i of idees.sort((x, y) => y.note - x.note)) { if (choix.length < 3 && choix.every((c) => ecart(c.q, i.q) > 0.2)) choix.push(i); } if (!choix.length) return null; this.brut = choix[0].q;
    for (const c of choix) { c.q = this.grimper(this.grimper(c.q, sol, 0.06, a.o), sol, 0.03, a.o); c.note = this.total(c.q, sol) + 4 * this.superposer(c.q, sol, 1) - doigt(c.q); } choix.sort((x, y) => y.note - x.note); this.choix = choix; let q = choix[0].q; for (const pas of [0.012, 0.005]) q = this.grimper(q, sol, pas, a.o);
    const [ax, az, bx, bz, H] = q; return { A: [ax, az], B: [bx, bz], H, sol, accord: this.superposer(q, sol, 1), notes: [this.vertical([ax, az], sol + 0.25, sol + H, 2, true), this.vertical([bx, bz], sol + 0.25, sol + H, 2, true), this.accord([ax, sol + H, az], [bx, sol + H, bz], 2, true)] };
  }
  total(q, sol) { const [ax, az, bx, bz, H] = q; return this.vertical([ax, az], sol + 0.25, sol + H, 2, true) + this.vertical([bx, bz], sol + 0.25, sol + H, 2, true) + this.accord([ax, sol + H, az], [bx, sol + H, bz], 3, true) + 2.5 * this.superposer(q, sol, 1) + 0.3 * this.relief(q, sol); }
  /** Un coin possible, repris sur les images fines : un peu plus près, plus loin, à gauche, à droite. */
  serrer({ A, note }, o, sol) { const x = A[0] - o[0], z = A[1] - o[2], n = Math.hypot(x, z), r = [x / n, z / n]; let m = -1, B = A; for (let e = -0.24; e <= 0.241; e += 0.08) for (let t = -0.06; t <= 0.0601; t += 0.015) { const C = [A[0] + e * r[0] - t * r[1], A[1] + e * r[1] + t * r[0]], v = this.vertical(C, sol + 0.25, sol + 2.3, 2, true); if (v > m) { m = v; B = C; } } return { A: B, note: m + 0.5 * note }; }
  /** Ajustement : chaque coin glisse le long du regard et en travers ; le plafond suit. */
  grimper(q, sol, pas, o) {
    const vers = (x, z) => { const n = Math.hypot(x - o[0], z - o[2]) || 1; return [(x - o[0]) / n, (z - o[2]) / n, n]; }, d1 = vers(q[0], q[1]), d2 = vers(q[2], q[3]), h = q[4] - (o[1] - sol), k1 = h / d1[2], k2 = h / d2[2]; let m = this.total(q, sol);
    const dirs = [[d1[0], d1[1], d2[0], d2[1], (k1 + k2) / 2], [d1[0], d1[1], 0, 0, k1 / 2], [0, 0, d2[0], d2[1], k2 / 2], [-d1[1] / 3, d1[0] / 3, 0, 0, 0], [0, 0, -d2[1] / 3, d2[0] / 3, 0], [0, 0, 0, 0, 1 / 3]];
    for (let tour = 0; tour < 8; tour++) { let mieux = false; for (const d of dirs) for (const s of [1, -1]) for (let g = 0; g < 8; g++) { const p = q.map((v, i) => v + s * pas * d[i]), n = this.total(p, sol); if (n <= m + 1e-6) break; m = n; q = p; mieux = true; } if (!mieux) break; } return q;
  }
  /** Le téléphone voit-il bien un mur à cet endroit ? De 0 (non) à 1 (oui), d'après sa carte de distance, au-dessus des meubles. */
  relief([ax, az, bx, bz, H], sol) {
    let oui = 0, n = 0; for (const v of this.vues) { if (!v.distance) continue; const m = v.VP; for (let i = 1; i < 8; i++) for (const y of [0.55, 0.7, 0.85]) { const t = i / 8, p = [ax + (bx - ax) * t, sol + y * H, az + (bz - az) * t], w = m[3] * p[0] + m[7] * p[1] + m[11] * p[2] + m[15], x = (m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12]) / w, z = (m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13]) / w; if (w < 0.4 || Math.abs(x) > 0.95 || Math.abs(z) > 0.95) continue; const d = v.distance(x * 0.5 + 0.5, 0.5 - z * 0.5); if (!d) continue; n++; oui += Math.exp(-((Math.log(d / w) / 0.09) ** 2)); } } return n > 20 ? oui / n : 0.5;
  }
}

// Dans son propre fil : le calcul (une demi-seconde) ne fait pas sauter d'image.
if (typeof WorkerGlobalScope !== "undefined" && self instanceof WorkerGlobalScope) {
  let K = new Calage(); self.onmessage = ({ data: d }) => {
    if (d.vider) { K = new Calage(); return; }
    if (d.rgba) { const p = d.prof; K.ajouter(d.rgba, d.l, d.h, d.C, d.proj, p && ((u, v) => { const m = p.uv, x = Math.floor((m[0] * u + m[4] * v + m[12]) * p.l), y = Math.floor((m[1] * u + m[5] * v + m[13]) * p.h); if (x < 0 || y < 0 || x >= p.l || y >= p.h) return 0; const k = 2 * (y * p.l + x); return (p.octets[k] + 256 * p.octets[k + 1]) * p.echelle; })); return; }
    const m = d.mur, t = performance.now(), r = m && K.vues.length ? K.mur(m.a, m.b, m.p, m.sol) : null; self.postMessage({ r, vues: K.vues.length, n: d.n, ms: performance.now() - t });
  };
}
