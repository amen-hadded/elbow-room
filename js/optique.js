// L'objectif courbe un peu les lignes droites, surtout près des bords de l'image. Dans la pièce vide, bords de portes, d'étagères et de plafond
// sont droits en vrai : leur courbure dit donc de combien redresser l'image. Sans cela, le mur glisse de quelques points quand la caméra tourne.
import { segments } from "./lignes.js";

const DROIT = 0.001, AVIS = 0.03, MAX = 0.12;                   // un objet « droit » l'est à un millième de sa longueur près ; ce qu'on s'attend à trouver ; au-delà de MAX, ce n'est plus une webcam
const BRUIT = 8;                                                // points voisins le long d'un bord : leurs erreurs se ressemblent

/** Ce qu'il faut pour redresser une image : [courbure, hauteur / largeur, agrandissement]. L'agrandissement évite les coins noirs, sans rien perdre de plus. */
export function lentille(c, aspect) { const r2 = c > 0 ? 1 + aspect * aspect : Math.min(1, aspect * aspect); let z = 1; for (let i = 0; i < 8; i++) z = 1 / (1 + c * r2 * z * z); return [c, aspect, z]; }
/** D'un point de l'image redressée au même point de l'image reçue, en demi-largeurs à partir du centre. */
export function recu([c, , z], [x, y]) { const k = z * (1 + c * z * z * (x * x + y * y)); return [x * k, y * k]; }

/** Le bord exact, au dixième de point, tous les deux points le long d'un segment : [place le long du segment, écart à la corde]. */
function suivre(I, w, h, { x0, y0, x1, y1, l }) {
  const ux = (x1 - x0) / l, uy = (y1 - y0) / l, nx = -uy, ny = ux, lire = (x, y) => { if (x < 0 || y < 0 || x > w - 1.01 || y > h - 1.01) return NaN; const a = x | 0, b = y | 0, f = x - a, g = y - b, k = b * w + a; return (1 - g) * ((1 - f) * I[k] + f * I[k + 1]) + g * ((1 - f) * I[k + w] + f * I[k + w + 1]); };
  let courbe = [0, 0, 0], P = [], signe = 0; for (const [large, tour] of [[4, 0], [1.6, 1], [1.2, 2]]) {
    P = []; let somme = 0; for (let s = 0; s <= l; s += 2) {
      const t = (2 * s) / l - 1, c = courbe[0] + courbe[1] * t + courbe[2] * t * t, X = x0 + s * ux, Y = y0 + s * uy, D = []; for (let e = -large - 1; e <= large + 1.01; e += 0.5) { const m = lire(X + (c + e - 0.75) * nx, Y + (c + e - 0.75) * ny), M = lire(X + (c + e + 0.75) * nx, Y + (c + e + 0.75) * ny); D.push(M - m); }
      if (D.some(Number.isNaN)) continue; if (!tour) somme += D.reduce((a, v) => a + v, 0); let m = 0, k = -1; for (let i = 2; i < D.length - 2; i++) { const v = tour ? signe * D[i] : Math.abs(D[i]); if (v > m) { m = v; k = i; } } if (k < 0) continue; const z = tour ? signe : Math.sign(D[k]), a = z * D[k - 1], b = z * D[k], d = z * D[k + 1], q = a - 2 * b + d; if (!(q < 0) || a > b || d > b) continue; P.push([t, c - large - 1 + 0.5 * (k + (0.5 * (a - d)) / q), b]);
    }
    if (P.length < 8) return null; if (!tour) signe = Math.sign(somme) || 1; const F = P.map((p) => p[2]).sort((a, b) => a - b), fort = 0.35 * F[F.length >> 1]; P = P.filter((p) => p[2] > fort);
    // parabole au plus près des points, sans se laisser tirer par un objet qui passe devant
    let poids = P.map(() => 1); for (let i = 0; i < 6; i++) { const r = moindres(P.map((p) => [1, p[0], p[0] ** 2]), P.map((p) => p[1]), poids); if (!r) return null; courbe = r; const e = P.map((p) => Math.abs(p[1] - r[0] - r[1] * p[0] - r[2] * p[0] ** 2)), s = Math.max(0.12, 1.5 * e.slice().sort((a, b) => a - b)[e.length >> 1]); poids = e.map((v) => (v < 3 * s ? (1 - (v / (3 * s)) ** 2) ** 2 : 0)); }
    P.forEach((p, i) => (p[3] = poids[i]));
  }
  return P.filter((p) => p[3] > 0).map(([t, e, , p]) => { const s = ((t + 1) * l) / 2; return [x0 + s * ux + e * nx, y0 + s * uy + e * ny, p]; });
}
/** Moindres carrés pondérés, trois inconnues. */
function moindres(A, b, p) {
  const H = [0, 0, 0, 0, 0, 0], g = [0, 0, 0]; A.forEach(([x, y, z], i) => { const w = p[i], v = b[i]; H[0] += w * x * x; H[1] += w * x * y; H[2] += w * x * z; H[3] += w * y * y; H[4] += w * y * z; H[5] += w * z * z; g[0] += w * x * v; g[1] += w * y * v; g[2] += w * z * v; });
  const [a, b1, c, d, e, f] = H, A0 = d * f - e * e, B0 = c * e - b1 * f, C0 = b1 * e - c * d, D = a * A0 + b1 * B0 + c * C0; if (!(Math.abs(D) > 1e-12)) return null;
  return [(A0 * g[0] + B0 * g[1] + C0 * g[2]) / D, (B0 * g[0] + (a * f - c * c) * g[1] + (b1 * c - a * e) * g[2]) / D, (C0 * g[0] + (b1 * c - a * e) * g[1] + (a * d - b1 * b1) * g[2]) / D];
}

/**
 * Déformation de l'objectif : un point à la distance r du centre (en demi-largeurs d'image) apparaît à r · (1 + c · r²).
 * gris : image nette et sans bruit de la pièce vide, première ligne en haut. Rend { c, lue, doute, lignes, … } ; c = 0 si les lignes ne s'accordent pas : l'image reste alors telle quelle.
 */
export function courbure(gris, w, h) {
  const I = new Float32Array(w * h); for (let y = 1; y < h - 1; y++) for (let x = 1, k = y * w + 1; x < w - 1; x++, k++) I[k] = 0.25 * gris[k] + 0.125 * (gris[k - 1] + gris[k + 1] + gris[k - w] + gris[k + w]) + 0.0625 * (gris[k - w - 1] + gris[k - w + 1] + gris[k + w - 1] + gris[k + w + 1]);
  const V = []; for (const s of segments(gris, w, h, { min: 0.1 })) {
    const P = suivre(I, w, h, s); if (!P || P.length < 0.3 * s.l / 2) continue; const u = 2 / w, n = [-(s.y1 - s.y0) / s.l, (s.x1 - s.x0) / s.l], t = [n[1], -n[0]];
    // écart = place + pente + c · r² · (distance de la ligne au centre) : une ligne qui passe au centre ne dit rien
    const Q = P.map(([x, y, p]) => { const X = (x - w / 2 + 0.5) * u, Y = (y - h / 2 + 0.5) * u, e = X * n[0] + Y * n[1]; return [X * t[0] + Y * t[1], e, (X * X + Y * Y) * e, p]; }); let W = 0, a = 0, b = 0, c = 0; for (const [q, e, g, p] of Q) { W += p; a += p * q; b += p * e; c += p * g; } a /= W; b /= W; c /= W;
    let tt = 0, te = 0, tg = 0; for (const [q, e, g, p] of Q) { tt += p * (q - a) ** 2; te += p * (q - a) * (e - b); tg += p * (q - a) * (g - c); } let gg = 0, ge = 0, ee = 0; for (const [q, e, g, p] of Q) { const E = e - b - ((q - a) * te) / tt, H = g - c - ((q - a) * tg) / tt; gg += p * H * H; ge += p * H * E; ee += p * E * E; }
    const v = ge / gg, bruit = Math.max(0.12 * u, Math.sqrt(Math.max(0, ee - v * ge) / W)), doute = Math.hypot(bruit * Math.sqrt(BRUIT / gg), (0.3 * DROIT * s.l * u) / Math.sqrt(gg / W));
    if (doute < 0.06 && Math.abs(v) < 3 * MAX) V.push({ v, s: doute, n, t, m: [b * n[0] + a * t[0], b * n[1] + a * t[1]], b });
  }
  // plusieurs bords d'un même objet (les plis d'un rideau) ne comptent guère plus qu'un seul
  for (const A of V) { let k = 0; for (const B of V) k += Math.max(0, 1 - Math.abs(A.n[0] * B.t[0] + A.n[1] * B.t[1]) / 0.12) * Math.max(0, 1 - Math.abs(A.b - B.m[0] * A.n[0] - B.m[1] * A.n[1]) / 0.15); A.p = 1 / Math.max(1, k); }
  // la valeur sur laquelle le plus de lignes s'accordent ; une ligne courbe en vrai (câble, dossier de chaise) reste seule de son avis
  let c = 0, mieux = 0; const voix = (x) => V.reduce((q, { v, s, p }) => q + (p / s) * Math.max(0, 1 - ((x - v) / (2.5 * s)) ** 2) ** 2, 0); for (let x = -MAX; x <= MAX; x += 0.0005) { const n = voix(x); if (n > mieux) { mieux = n; c = x; } }
  let S = 1 / AVIS ** 2, T = 0, n = 0; for (const { v, s, p } of V) { const w = Math.max(0, 1 - ((c - v) / (3 * s)) ** 2) ** 2 * p; S += w / s ** 2; T += (w * v) / s ** 2; n += Math.min(w, 0.02 / s); } const total = V.reduce((q, { s, p }) => q + p / s, 0), doute = 1 / Math.sqrt(S); c = T / S;
  return { c: n >= 1.5 && doute < 0.012 && mieux > 0.35 * total ? c : 0, lue: c, doute, lignes: +n.toFixed(1), sur: V.length, accord: total ? mieux / total : 0 };
}
