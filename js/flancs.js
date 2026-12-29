// Les murs neufs. En balayant, le téléphone a gardé une bande de chaque côté (mur de droite, plafond, mur de gauche) de part et d'autre de la coupe.
// On y lit la peinture et sa lumière, hauteur par hauteur. Une porte, un cadre ou un rideau au ras de la coupe ne doit pas s'étirer avec le mur.
export const FL = 256, FZ = 120, Z0 = -0.6, Z1 = 0.9;      // cases le long du bord, cases en profondeur, et de quelle profondeur à quelle profondeur (mètres, vers la personne)

const mediane = (l) => l.sort((a, b) => a - b)[l.length >> 1];
/** Médiane de couples [valeur, poids]. */
const milieu = (l) => { l.sort((a, b) => a[0] - b[0]); let t = 0; for (const p of l) t += p[1]; let s = 0; for (const p of l) if ((s += p[1]) >= t / 2) return p[0]; return l.at(-1)[0]; };

/** Teinte la plus répandue (rouge et bleu rapportés au vert, en logarithme), ou null. */
function teinte(P) {
  if (P.length < 60) return null; const N = 60, H = new Float32Array(N * N), i = (v) => Math.max(1, Math.min(N - 2, Math.floor((v + 1.2) / 0.04))); for (const p of P) H[i(p[1]) * N + i(p[2])]++;
  let b = N + 1, top = 0; for (let y = 1; y < N - 1; y++) for (let x = 1; x < N - 1; x++) { let s = 0; for (let j = -1; j <= 1; j++) for (let k = -1; k <= 1; k++) s += H[(y + j) * N + x + k] * (j || k ? 0.6 : 1); if (s > top) { top = s; b = y * N + x; } }
  let m = [(Math.floor(b / N) + 0.5) * 0.04 - 1.2, ((b % N) + 0.5) * 0.04 - 1.2]; for (let t = 0; t < 3; t++) { let a = 0, c = 0, n = 0; for (const p of P) if (Math.hypot(p[1] - m[0], p[2] - m[1]) < 0.08) { a += p[1]; c += p[2]; n++; } if (n) m = [a / n, c / n]; } return m;
}

/** Une bande → sa couleur propre, case par case le long du bord. pas : taille d'une case (m) ; plafond : pas de haut ni de bas. */
function bande(rgba, b, pas, plafond) {
  const R = []; for (let s = 0; s < FL; s++) { const l = []; for (let z = 0; z < FZ; z++) { const k = 4 * ((b * FZ + z) * FL + s), a = rgba[k + 3]; if (a < 40) continue; const g = Math.log(Math.max(0.004, rgba[k + 1] / a)); l.push([g, Math.log(Math.max(0.004, rgba[k] / a)) - g, Math.log(Math.max(0.004, rgba[k + 2] / a)) - g, Z0 + ((z + 0.5) / FZ) * (Z1 - Z0)]); } R.push(l); }
  const vu = R.reduce((s, l) => s + l.length, 0) / (FL * FZ), haut = FL * pas, tout = (p) => R.filter((_, s) => p((s + 0.5) * pas)).flat(); let ref = plafond ? teinte(tout(() => true)) : teinte(tout((y) => y > haut - 0.6 && y < haut - 0.06)) || teinte(tout((y) => y > 0.3)); if (!ref) return null;
  // le haut d'un mur dit sa peinture ; on la suit en descendant, elle peut virer doucement avec la lumière
  const c = Array.from({ length: FL }, () => null), genre = new Uint8Array(FL); let cours = ref, lum = null;
  for (let i = 0; i < FL; i++) {
    const s = plafond ? i : FL - 1 - i, l = R[s], y = (s + 0.5) * pas; if (l.length < 4) continue; const P = l.filter((p) => Math.hypot(p[1] - cours[0], p[2] - cours[1]) < 0.12 && (lum === null || Math.abs(p[0] - lum) < 0.45));
    if (P.length >= Math.max(4, 0.08 * l.length) && (plafond || y < haut - 0.04)) {
      let a = 0, d = 0, w = 0; for (const p of P) { const q = Math.exp(-Math.abs(p[3]) / 0.35); a += q * p[1]; d += q * p[2]; w += q; } const g = milieu(P.map((p) => [p[0], Math.exp(-((p[3] / 0.07) ** 2)) + 0.03 * Math.exp(-Math.abs(p[3]) / 0.15) + 1e-6])); c[s] = [g, a / w, d / w, Math.min(1, P.length / 25)]; genre[s] = 1; cours = [cours[0] * 0.95 + (0.05 * a) / w, cours[1] * 0.95 + (0.05 * d) / w]; lum = lum === null ? g : 0.9 * lum + 0.1 * g; continue;
    }
    // ni peinture ni objet : une plinthe, un bas de mur carrelé — la même couleur des deux côtés de la coupe, tout du long
    const m = [0, 1, 2].map((q) => mediane(l.map((p) => p[q]))), memes = (f) => { const q = l.filter(f); return q.length ? q.filter((p) => Math.abs(p[0] - m[0]) < 0.3 && Math.hypot(p[1] - m[1], p[2] - m[2]) < 0.14).length / q.length : 0; }, n = (f) => l.filter(f).length, avant = (p) => p[3] > 0.05, apres = (p) => p[3] < -0.05;
    if ((y < 0.16 && l.length > 20 && memes(() => true) > 0.6) || (n(avant) > 20 && n(apres) > 8 && memes(avant) > 0.65 && memes(apres) > 0.65)) { c[s] = [...m, 1]; genre[s] = 2; }
  }
  // une plinthe part du sol et ne s'interrompt pas ; un trait isolé est une ombre ou le bord d'un tapis
  if (!plafond) { let e = 0; while (e < FL && (genre[e] === 2 || (e < 2 && genre[e] !== 1))) e++; const bas = e * pas; for (let s = 0; s < FL && (s + 0.5) * pas < 0.2; s++) if (genre[s] === 2 && (s >= e || bas < 0.035)) { genre[s] = 0; c[s] = null; } }
  const peint = c.map((v, s) => (genre[s] === 1 ? v : null)), n = genre.filter((g) => g === 1).length; if (n < 8) return null; const O = new Float32Array(FL * 3);
  for (let s = 0; s < FL; s++) { let v = c[s]; if (genre[s] !== 2) { const lisse = (e, q) => { let a = 0, w = 0; for (let k = 0; k < FL; k++) { if (!peint[k]) continue; const p = peint[k][3] * (Math.exp(-(((k - s) * pas) ** 2) / (2 * e * e)) + 1e-9); a += p * peint[k][q]; w += p; } return a / w; }; v = [lisse(0.07, 0), lisse(0.3, 1), lisse(0.3, 2)]; } O[3 * s] = Math.exp(v[0] + v[1]); O[3 * s + 1] = Math.exp(v[0]); O[3 * s + 2] = Math.exp(v[0] + v[2]); }
  return { O, vu, peint: n / FL, plinthe: genre.filter((g) => g === 2).length };
}

/** rgba : la mémoire des trois bandes ; sol : { rgba, l, h } celle du sol. Rend les couleurs du tour (sol, droite, plafond, gauche), 256 × 4, et ce qu'on en a vu. */
export function mursNeufs({ rgba, large, haut, sol }) {
  const M = new Float32Array(FL * 16), B = [bande(rgba, 0, haut / FL, false), bande(rgba, 1, large / FL, true), bande(rgba, 2, haut / FL, false)], pose = (r, O) => { for (let s = 0; s < FL; s++) { for (let q = 0; q < 3; q++) M[4 * (r * FL + s) + q] = O[3 * s + q]; M[4 * (r * FL + s) + 3] = 1; } };
  // un côté jamais vu ressemble à celui d'en face ; un plafond jamais vu, à un plafond
  const blanc = new Float32Array(FL * 3).fill(0.62), [D, P, G] = B; pose(1, (D || G)?.O || blanc); pose(3, (G || D)?.O || blanc); pose(2, P?.O || blanc); const l = [[], [], []]; if (sol) for (const [de, a_] of [[0.03, 0.2], [0, 1]]) if (l[0].length < 60) for (let k = Math.floor(de * sol.h) * sol.l; k < a_ * sol.l * sol.h; k += 37) { const a = sol.rgba[4 * k + 3]; if (a > 40) for (let q = 0; q < 3; q++) l[q].push(sol.rgba[4 * k + q] / a); } const m = l.map((v) => (v.length > 20 ? mediane(v) : 0.5)); pose(0, Float32Array.from({ length: FL * 3 }, (_, k) => m[k % 3]));
  return { M, infos: B.map((b) => b && { vu: +b.vu.toFixed(2), peint: +b.peint.toFixed(2), plinthe: b.plinthe }) };
}
