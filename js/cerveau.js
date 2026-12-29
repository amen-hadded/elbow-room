// Tout ce qui réfléchit, réuni : où est le téléphone, où est la pièce, ce qui est solide devant la coupe. Rien ici ne touche à l'affichage.
import { Tenir } from "./tenir.js";
import { Trouver } from "./trouver.js";
import { Solides } from "./solides.js";

const fois = (a, b) => { const r = new Array(16); for (let c = 0; c < 4; c++) for (let l = 0; l < 4; l++) r[c * 4 + l] = a[l] * b[c * 4] + a[4 + l] * b[c * 4 + 1] + a[8 + l] * b[c * 4 + 2] + a[12 + l] * b[c * 4 + 3]; return r; };
const inverse = (m) => { const r = [m[0], m[4], m[8], 0, m[1], m[5], m[9], 0, m[2], m[6], m[10], 0, 0, 0, 0, 1]; for (let l = 0; l < 3; l++) r[12 + l] = -(r[l] * m[12] + r[4 + l] * m[13] + r[8 + l] * m[14]); return r; };
const mediane = (l) => [...l].sort((a, b) => a - b)[l.length >> 1];

export class Cerveau {
  constructor() { this.vider(); }
  vider() { this.T = new Tenir(); this.R = new Trouver(); this.R.justeSol = (y) => this.hauteurSol(y); this.jauges = []; this.n = 0; this.version = 0; this.poses = new Map(); this.places = new Map(); this.fige = null; this.adoptee = null; this.derniere = -9; }

  /**
   * Une image grise (première ligne en haut), sa place C (caméra → repère du téléphone), sa projection P, l'heure t en secondes, la carte de distance D (ou null).
   * Rend { T, etat, nombre, piece, sur, pret } ; T : repère du téléphone → pièce.
   */
  voir(im) {
    const r = this.T.voir(im); this.n++; if (r.jauge && r.jauge.n >= 15) { this.jauges.push(r.jauge.r); if (this.jauges.length > 5) this.jauges.shift(); }
    if (r.etat === "perdu" || !this.T.cles.length) return { ...r, piece: null, sur: 0, pret: false }; this.suivre(); if (im.id !== undefined && r.etat !== "seul") { this.places.set(im.id, { T: r.T, cle: this.T.cles[this.T.cles.length - 1].id }); if (this.places.size > 500) this.places.delete(this.places.keys().next().value); } 
    // les cartes de distance du téléphone se trompent d'échelle, parfois de 25 % : les repères bien connus disent de combien
    const cle = this.T.cles[this.T.cles.length - 1], neuve = cle.t === im.t || im.t - this.derniere > 0.7, k = this.jauges.length ? mediane(this.jauges) : 1, D = im.D && neuve ? { ...im.D, echelle: im.D.echelle * (r.jauge?.n >= 25 ? r.jauge.r : k) } : null; if (D) this.derniere = im.t; const A = fois(r.T, im.C); if (this.fige) { this.R.retenir({ ...im, A, cle: cle.id }); return { ...r, piece: this.R.affiner(this.fige) }; }
    const t = this.R.voir({ A, P: im.P, gris: im.gris, neuve, l: im.l, h: im.h, D, t: im.t, cle: cle.id, id: im.id }); return { ...r, ...t, piece: t.piece && this.couper(t.piece) };
  }
  /** Ce qu'on a reconnu dans l'image id arrive un peu après elle. */
  nommer(id, N) { this.R.nommer(id, N); }
  /** Le suivi vient de tout remettre d'accord : les distances et les lignes déjà notées suivent. */
  suivre() {
    const T = this.T; if (T.version !== this.version) { this.version = T.version; const D = new Map(); for (const c of T.cles) { const a = this.poses.get(c.id); if (a) D.set(c.id, fois(c.T, inverse(a))); } const ou = (id) => { while (T.renvoi.has(id)) id = T.renvoi.get(id); return [id, D.get(id) || null]; }; for (const p of this.places.values()) { const [c, d] = ou(p.cle); p.cle = c; if (d) p.T = fois(d, p.T); } this.R.deplacer(ou); }
    this.poses = new Map(T.cles.map((c) => [c.id, c.T]));
  }
  /** Où était le téléphone pour une image déjà vue, d'après tout ce qu'on a compris depuis. */
  placeDe(id) { const p = this.places.get(id); return p ? [...p.T] : null; }
  /** Le mur est poussé : la pièce ne change plus, et les corrections laissent en place ce qui est près de lui. */
  figer(P) { this.fige = P; this.R.cartes = []; this.R.traits = []; this.T.ancre = (x, y, z) => Math.exp(-(((x * P.Z[0] + z * P.Z[2] - P.z) / 1.5) ** 2)) + 0.02; }
  /** Hauteur du sol d'après les repères posés dessus, bien plus juste que les distances du téléphone. */
  hauteurSol(y0) {
    const T = this.T, H = new Float64Array(61); let n = 0; for (let j = 0; j < T.n; j++) { const y = T.P[3 * j + 1]; if (Math.abs(y - y0) > 0.14 || T.vus[j] < 3 || T.sur[j] < 0) continue; const s2 = T.S[9 * j + 4]; if (s2 > 9e-4) continue; n++; const s = Math.sqrt(s2 + 1e-4); for (let k = 0; k < 61; k++) { const d = (y0 - 0.15 + k * 0.005 - y) / s; if (Math.abs(d) < 3) H[k] += Math.exp((-d * d) / 2) / s; } } if (n < 8) return y0;
    let b = 0; for (let k = 0; k < 61; k++) if (H[k] > H[b]) b = k; const y = y0 - 0.15 + b * 0.005; let s = 0, w = 0; for (let k = Math.max(0, b - 4); k <= Math.min(60, b + 4); k++) { s += H[k] * k; w += H[k]; } return Math.abs(y - y0) > 0.13 ? y0 : y0 - 0.15 + (s / w) * 0.005;
  }
  /** Les distances du téléphone placent la coupe à dix centimètres près. Les repères, eux, sont justes : aucun meuble du fond ne doit la dépasser de peu, il serait tranché. */
  couper(P) {
    const a0 = this.adoptee; if (P.pied) return { ...P, z: a0?.pied && Math.abs(a0.z - P.z) < 0.025 ? a0.z : P.z, brut: P.z };      // on voit où les meubles touchent le sol : rien n'est plus juste
    const T = this.T, D = []; for (let j = 0; j < T.n; j++) { if (T.vus[j] < 3 || T.sur[j] < 0) continue; const x = T.P[3 * j], y = T.P[3 * j + 1] - P.sol, z = T.P[3 * j + 2], a = x * P.X[0] + z * P.X[2], d = x * P.Z[0] + z * P.Z[2] - P.z; if (y < 0.12 || y > P.H - 0.25 || a < P.xg + 0.07 || a > P.xd - 0.07 || Math.abs(d) > 1) continue; const s = Math.sqrt(T.S[9 * j] + T.S[9 * j + 8]); if (s < 0.05) D.push([d, s + 0.008]); }
    const cout = (c) => { let m = 3 * Math.abs(c); for (const [d, s] of D) { const e = d - c; m += Math.min(1, Math.max(0, 0.5 + e / (2 * s))) * Math.min(1, Math.max(0, (0.36 - e) / 0.08)); } return m; };
    let z = 0, bas = 1e9; for (let c = -0.12; c < 0.25; c += 0.01) { const m = cout(c); if (m < bas - 1e-9) { bas = m; z = c; } } const a = this.adoptee, c0 = a ? a.z - 0.08 - P.z : 9; if (Math.abs(c0) < 0.3 && cout(c0) < bas + 3) z = c0;      // la coupe déjà montrée convient encore : elle reste
    return { ...P, z: P.z + z + 0.08, brut: P.z };      // 8 cm de plus : un repère tombe rarement sur le bord même d'un meuble
  }
  /** Tout ce qui est solide devant la coupe, et le relief derrière, d'après toutes les distances notées. */
  volumes(piece, oeil) { const S = new Solides(piece, oeil); for (const c of this.R.cartes) if (!this.R.bonnes || !c.faible) S.ajouter(c); return S; }
}
