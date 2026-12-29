// Du cadre dessiné à l'écran à la caméra : d'où filme-t-on, et où sont les murs ?
//
// L'orientation de la pièce (ses trois directions) et le champ de la caméra se lisent dans les lignes de l'image. Il ne reste
// alors que quatre nombres : les bords du mur du fond, notés par leur pente (décalage / distance) vue de la caméra.
import { homographie, resoudre, unite, plus, vect, scal, norme } from "./maths.js";

const DIAGONALE = 1.54 / Math.hypot(1, 9 / 16);                // caméra ordinaire : environ 73° d'un coin à l'autre, soit 66° de large pour une webcam
/** Focale supposée, en demi-largeurs d'image. Un téléphone tenu debout voit moins large et plus haut qu'une webcam. */
export const champ = (aspect) => DIAGONALE * Math.hypot(1, 1 / aspect);
const HAUTEUR = 2.7;                                           // hauteur supposée sous plafond, en mètres

/** Direction, dans la pièce, du rayon passant par un point de l'image (-1..1, y vers le haut) ; en pentes [droite, haut], ou null s'il ne va pas vers le mur. */
export function pente({ axes, focale, aspect }, u, v) {
  const d = [u / focale, v / (focale * aspect), -1], [x, y, z] = axes.map((a) => scal(a, d)); return z < -0.05 ? [x / -z, y / -z] : null;
}
/** Où tombe, dans l'image, un point du mur donné par ses pentes. */
export function versImage({ axes: [X, Y, Z], focale, aspect }, sx, sy) {
  const p = [0, 1, 2].map((i) => sx * X[i] + sy * Y[i] - Z[i]), q = Math.max(1e-3, -p[2]); return [(focale * p[0]) / q, (focale * aspect * p[1]) / q];
}
/** Point de fuite des lignes qui s'enfoncent dans la pièce. */
export const fuite = (o) => versImage(o, 0, 0);

/**
 * La pièce que l'on va modifier. bords : { g, d, b, h }, pentes des bords du mur. avance : de combien le cadre passe devant le mur, pour
 * englober les meubles qui y sont collés. Un bord hors de l'image est ramené au bord de l'image : rien de ce qu'on voit n'est alors inventé.
 */
export function piece(o, { g, d, b, h }, { avance = 0, hauteur = HAUTEUR, rogne = true } = {}) {
  const D0 = hauteur / (h - b), a = Math.max(0, Math.min(avance, 0.7 * D0)), D = D0 - a, k = D0 / D; let G = g * k, Q = d * k, B = b * k, T = h * k; const [X, Y, Z] = o.axes;
  if (!(D0 > 0.4 && D0 < 40) || Q - G < 0.05) return null;
  if (rogne) {
    const t = Array.from({ length: 17 }, (_, i) => i / 8 - 1), tri = (p, i, a0, a1) => { const l = p.filter((s) => s && s[i] > a0 && s[i] < a1).map((s) => s[1 - i]); return l.length ? l : [NaN]; }, serrer = (v, m, haut) => (Number.isNaN(m) ? v : haut ? Math.min(v, m) : Math.max(v, m));
    G = serrer(G, Math.min(...tri(t.map((v) => pente(o, -1, v)), 1, B, T))); Q = serrer(Q, Math.max(...tri(t.map((v) => pente(o, 1, v)), 1, B, T)), true);
    B = serrer(B, Math.min(...tri(t.map((u) => pente(o, u, -1)), 0, G, Q))); T = serrer(T, Math.max(...tri(t.map((u) => pente(o, u, 1)), 0, G, Q)), true); if (Q - G < 0.05 || T - B < 0.05) return null;
  }
  const oeil = [-G * D, -B * D, D], t = [0, 1, 2].map((i) => -(X[i] * oeil[0] + Y[i] * oeil[1] + Z[i] * oeil[2])), pres = 0.05, loin = 80, f = o.focale;
  return {
    ...o, L: (Q - G) * D, H: (T - B) * D, oeil, avance: a, vue: [...X, 0, ...Y, 0, ...Z, 0, ...t, 1],
    proj: [f, 0, 0, 0, 0, f * o.aspect, 0, 0, 0, 0, (loin + pres) / (pres - loin), -1, 0, 0, (2 * loin * pres) / (pres - loin), 0],
  };
}

/** Orientation d'après quatre coins posés à la main : [bas gauche, bas droite, haut droite, haut gauche]. Rend aussi les bords. */
export function depuisCoins(coins, aspect) {
  const p = coins.map(([x, y]) => [x, y / aspect]), aire = p.reduce((s, a, i) => { const b = p[(i + 1) % 4]; return s + a[0] * b[1] - a[1] * b[0]; }, 0) / 2;
  if (aire < 0.01) return null;
  for (let i = 0; i < 4; i++) { const a = p[i], b = p[(i + 1) % 4], c = p[(i + 2) % 4]; if ((b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]) < 1e-3) return null; }      // cadre croisé ou aplati
  const m = homographie([[0, 0], [1, 0], [1, 1], [0, 1]], p); if (!m) return null;
  const col = (f, i) => [m[i] / f, m[3 + i] / f, -m[6 + i]];
  // Vu de face, le cadre ne dit rien du champ de la caméra : on garde alors celui d'une caméra ordinaire.
  const F = champ(aspect); let f = F, mieux = Infinity;
  for (let k = 0; k <= 120; k++) { const g = 0.49 * F * 3.47 ** (k / 120), a = col(g, 0), b = col(g, 1), c = scal(a, b) / (norme(a) * norme(b)), e = (c / 0.02) ** 2 + (Math.log(g / F) / 0.2) ** 2; if (e < mieux) { mieux = e; f = g; } }
  const a = unite(col(f, 0)), b = unite(col(f, 1)), c = unite(plus(a, b)), d = unite(plus(a, b, -1)), s = Math.SQRT1_2;
  const x = [0, 1, 2].map((i) => s * (c[i] + d[i])), y = [0, 1, 2].map((i) => s * (c[i] - d[i])), o = { axes: [x, y, vect(x, y)], focale: f, aspect };
  // les quatre bords au plus près des coins dessinés
  const S = coins.map(([u, v]) => pente(o, u, v)); if (S.some((v) => !v)) return null;
  return { ...o, bords: { g: (S[0][0] + S[3][0]) / 2, d: (S[1][0] + S[2][0]) / 2, b: (S[0][1] + S[1][1]) / 2, h: (S[2][1] + S[3][1]) / 2 } };
}

/** Où tombe un point de la pièce dans l'image : [x, y] en -1..1, et sa distance. */
export function image({ vue, proj }, P) { const [x, y, z] = [0, 1, 2].map((l) => vue[l] * P[0] + vue[4 + l] * P[1] + vue[8 + l] * P[2] + vue[12 + l]); return [(proj[0] * x) / -z, (proj[5] * y) / -z, -z]; }

/** Rayon partant de l'œil par un point de l'image, dans la pièce. */
export function rayon({ vue, proj }, u, v) { const d = [u / proj[0], v / proj[5], -1]; return [0, 1, 2].map((i) => vue[4 * i] * d[0] + vue[4 * i + 1] * d[1] + vue[4 * i + 2] * d[2]); }

/** La même chose, pour une caméra qui se déplace (téléphone, pièce d'essai) : tout se déduit de sa position. */
export const cameraDe = (vue, proj, oeil) => ({ vue, proj, oeil, axes: [vue.slice(0, 3), vue.slice(4, 7), vue.slice(8, 11)], focale: proj[0], aspect: proj[5] / proj[0] });

/** Le doigt attrape le mur : quel point tient-il ? Rend [x, y] sur le mur, ou null si le doigt ne vise pas le mur. */
export function saisir(cam, [u, v], recul) {
  const r = rayon(cam, u, v); if (r[2] > -1e-3) return null;
  const t = (-recul - cam.oeil[2]) / r[2]; return [cam.oeil[0] + t * r[0], cam.oeil[1] + t * r[1]];
}

/** De combien le mur doit-il reculer pour que le point P reste sous le doigt ? null trop près du point de fuite, où le mur ne semble pas bouger. */
export function tirer(cam, P, vers) {
  const F = fuite(cam), o = image(cam, [P[0], P[1], 0]), a = [o[0] - F[0], o[1] - F[1]], n = Math.hypot(...a); if (n < 0.08) return null;      // seul compte le trajet du doigt vers le point de fuite
  let bas = -0.9 * cam.oeil[2], haut = 40; const cote = (d) => { const i = image(cam, [P[0], P[1], -d]); return (i[0] - vers[0]) * a[0] + (i[1] - vers[1]) * a[1]; };
  for (let k = 0; k < 40; k++) { const d = (bas + haut) / 2; if (cote(d) > 0) bas = d; else haut = d; }
  return (bas + haut) / 2;
}

/** Pentes extrêmes que montre l'image : au-delà, un bord du mur est hors du champ. */
export function etendue(o) {
  const l = []; for (let i = 0; i <= 16; i++) { const t = i / 8 - 1; for (const [u, v] of [[-1, t], [1, t], [t, -1], [t, 1]]) { const p = pente(o, u, v); if (p) l.push(p); } }
  const x = l.map((p) => p[0]), y = l.map((p) => p[1]); return { g: Math.max(-4, Math.min(...x)), d: Math.min(4, Math.max(...x)), b: Math.max(-1.6, Math.min(...y)), h: Math.min(1.6, Math.max(...y)) };
}
/** Bords complets : un bord inconnu (null) est placé juste au-delà de ce que montre l'image. */
export function completerBords(o, b) { const e = etendue(o); return { g: b.g ?? Math.min(-0.5, e.g - 0.03), d: b.d ?? Math.max(0.5, e.d + 0.03), b: b.b ?? Math.min(-0.48, e.b - 0.03), h: b.h ?? Math.max(0.62, e.h + 0.03) }; }

/** Corrige l'orientation pour que le point de fuite tombe en (u, v), sans pencher la pièce. */
export function viser(o, u, v) {
  const Z = unite([-u / o.focale, -v / (o.focale * o.aspect), 1]), X = unite(vect(o.axes[1], Z)); return { ...o, axes: [X, vect(Z, X), Z], traits: [] };
}
