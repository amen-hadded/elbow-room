// Préparation de la pièce, faite une fois et hors de l'affichage (dans un « worker »).
//
// Entrée : ce que la caméra a vu de chaque surface (mur, sol, plafond, côtés), vu de face.
// Sortie, pour chaque surface :
//   - le « détail » (carreaux, plinthes, tableaux), complété là où un meuble cachait la vue
//     et prolongé derrière le mur ;
//   - l'« ombre », c'est-à-dire l'éclairage lent, séparé du détail ;
//   - les rapports de lumière de chaque surface selon le recul du mur (voir lumiere.js).
//
// Surfaces : 0 mur du fond, 1 sol, 2 plafond, 3 gauche, 4 droite.
import { N, M, eclairage, lireOmbre, prevoir } from "./lumiere.js";
export { lireOmbre };

const enLin = new Float32Array(256).map((_, i) => (i / 255) ** 2.2);
const VIDE = 0x7fffffff;

/**
 * Un canapé plaqué au mur a l'air d'en faire partie : trop peu de relief pour la profondeur du téléphone.
 * La profondeur moyenne de toutes les vues le voit quand même. On part de ce qui dépasse et on s'étend tant que la couleur
 * reste celle du meuble, pas celle du mur. relief : avancée moyenne devant le mur, en part de la distance.
 * stable : part de chaque case dont la couleur n'a pas changé d'une vue à l'autre (ce qui est vraiment sur le mur ne bouge pas).
 */
export function meublesPlaques(mur, rej, rel, R, S, L, H, stable) {
  const g = new Uint8Array(R * R), cg = (i, j, d) => { const k = 4 * (j * R + i); return [d[k] / 255, d[k + 1] / 255, d[k + 2] / 255, d[k + 3] / 255]; };
  const ecart = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]), peinture = (x, y) => [0, 1, 2].map((z) => lireOmbre(S, (x + 0.5) / R, (y + 0.5) / R, z) ** (1 / 2.2));
  const file = [], teinte = new Float32Array(R * R * 3), dist = new Float32Array(R * R).fill(1e9);
  // la profondeur a son propre décalage : le mur nu, reconnu à sa peinture, donne le zéro
  const avance = Float32Array.from({ length: R * R }, (_, k) => (rel[4 * k] / 255 - 0.25) / 2.5), nu = []; for (let k = 0; k < R * R; k++) { const c = cg(k % R, (k / R) | 0, mur); if (c[3] > 0.6 && ecart(c, peinture(k % R, (k / R) | 0)) < 0.03) nu.push(avance[k]); }
  const zero = nu.length > 200 ? nu.sort((a, b) => a - b)[nu.length >> 1] : 0; for (let k = 0; k < R * R; k++) avance[k] -= Math.max(-0.05, Math.min(0.05, zero));
  // la profondeur bave de plusieurs centimètres autour d'un meuble : le vrai bord est à mi-hauteur de la marche
  const voisin = (() => { let v = avance; for (const [r, d] of [[Math.round((0.13 * R) / L), 1], [Math.round((0.13 * R) / H), R]]) { const u = new Float32Array(R * R); for (let k = 0; k < R * R; k++) { const c = d === 1 ? k % R : (k / R) | 0; let m = -1; for (let t = Math.max(-r, -c); t <= Math.min(r, R - 1 - c); t++) m = Math.max(m, v[k + t * d]); u[k] = m; } v = u; } return v; })();
  // peinture du mur dans l'ombre d'un meuble : plus sombre, même teinte
  const ombree = (k) => { const c = cg(k % R, (k / R) | 0, mur); if (c[3] < 0.6) return false; const p = peinture(k % R, (k / R) | 0), r = [0, 1, 2].map((z) => c[z] / Math.max(0.03, p[z])), m = (r[0] + r[1] + r[2]) / 3; return m > 0.5 && m < 1.05 && Math.max(...r.map((v) => Math.abs(v / m - 1))) < 0.06; };
  for (let j = 0; j < R; j++) for (let i = 0; i < R; i++) {
    const r = cg(i, j, rej), k = j * R + i, nu_ = (mur[4 * k + 3] > 150 && ecart(cg(i, j, mur), peinture(i, j)) < 0.05) || ombree(k);
    if (r[3] > 0.55 || avance[k] > (nu_ ? Math.max(0.055, 0.5 * Math.min(0.25, voisin[k])) : 0.055)) { g[k] = 1; dist[k] = 0; teinte.set(r[3] > 0.3 ? r.slice(0, 3) : cg(i, j, mur).slice(0, 3), 3 * k); file.push(k); }
  }
  // couleurs habituelles du mur sur chaque ligne, loin de tout meuble (plinthe, porte, soubassement)
  const nx = Math.max(1, Math.round((0.14 * R) / L)), ny = Math.max(1, Math.round((0.14 * R) / H));
  const etaler = (s, ax, ay, max) => { let v = s; for (const [r, dx, dy] of [[ax, 1, 0], [ay, 0, 1]]) { const u = new Uint8Array(R * R); for (let y = 0; y < R; y++) for (let x = 0; x < R; x++) { let m = max ? 0 : 1; for (let t = -r; t <= r; t++) { const X = Math.max(0, Math.min(R - 1, x + t * dx)), Y = Math.max(0, Math.min(R - 1, y + t * dy)); m = max ? m | (v[Y * R + X] ? 1 : 0) : m & (v[Y * R + X] ? 1 : 0); } u[y * R + x] = m; } v = u; } return v; };
  const loin = etaler(g, Math.round((0.25 * R) / L), 1, true), net = new Float32Array(R * R * 3), habituel = new Uint8Array(R * R);
  for (let j = 0; j < R; j++) for (let i = 0; i < R; i++) { const c = cg(i, j, mur), p = peinture(i, j); for (let z = 0; z < 3; z++) net[3 * (j * R + i) + z] = c[z] / Math.max(0.05, p[z]); }
  for (let j = 0; j < R; j++) {
    const l = []; for (let y = Math.max(0, j - 1); y <= Math.min(R - 1, j + 1); y++) for (let x = 0; x < R; x++) { const q = y * R + x; if (!loin[q] && mur[4 * q + 3] > 150 && avance[q] < 0.04) l.push(3 * q); }      // un écran presque plat ne dit pas la couleur du mur
    for (let i = 0; i < R; i++) { const a = 3 * (j * R + i); let n = 0; for (const b of l) if (Math.abs(net[a] - net[b]) + Math.abs(net[a + 1] - net[b + 1]) + Math.abs(net[a + 2] - net[b + 2]) < 0.18 && ++n > 5) break; habituel[j * R + i] = n > 5 ? 1 : 0; }
  }
  for (let t = 0; t < file.length; t++) {
    const k = file[t], i = k % R, j = (k / R) | 0;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const x = i + dx, y = j + dy, q = y * R + x;
      if (x < 0 || y < 0 || x >= R || y >= R || g[q]) continue;
      const c = cg(x, y, mur); if (c[3] < 0.3) continue;
      const d = dist[k] + Math.hypot((dx * L) / R, (dy * H) / R); if (d > 0.4) continue;
      const o = [teinte[3 * k], teinte[3 * k + 1], teinte[3 * k + 2]], e = ecart(c, o), p = ecart(c, peinture(x, y));
      if (e < 0.10 && p > 0.05 && e < 0.8 * p && !habituel[q]) { g[q] = 1; dist[q] = d; file.push(q); for (let z = 0; z < 3; z++) teinte[3 * q + z] = 0.7 * o[z] + 0.3 * c[z]; }
    }
  }
  // un peu de relief et une couleur qui n'est ni la peinture ni l'habituel du mur : dossier, coussin, tête de lit.
  // Une tache isolée (tableau, horloge) n'en est un que si elle avance vraiment, en moyenne sur toute sa surface.
  { const peu = new Uint8Array(R * R), fait = new Uint8Array(R * R); for (let k = 0; k < R * R; k++) if (!g[k] && avance[k] > 0.02 && !habituel[k] && !(avance[k] < 0.5 * voisin[k] && ombree(k))) { const c = cg(k % R, (k / R) | 0, mur); if (c[3] < 0.3 || ecart(c, peinture(k % R, (k / R) | 0)) > 0.045) peu[k] = 1; }
    for (let s = 0; s < R * R; s++) { if (!peu[s] || fait[s]) continue; const f = [s]; fait[s] = 1; let colle = 0, m = 0; for (let t = 0; t < f.length; t++) { const k = f[t], i = k % R, j = (k / R) | 0; m += avance[k]; for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const x = i + dx, y = j + dy, q = y * R + x; if (x < 0 || y < 0 || x >= R || y >= R) continue; if (g[q] === 1) colle++; else if (peu[q] && !fait[q]) { fait[q] = 1; f.push(q); } } }
      if (colle > 0.15 * Math.sqrt(f.length) + 1 ? m / f.length > 0.024 : m / f.length > 0.045) for (const k of f) g[k] = 3; } }
  // un creux entouré de meuble est du meuble : on dilate puis on resserre. Mais l'espace entre un canapé et un buffet, ouvert sur le
  // mur nu et sans relief, reste du mur, avec ce qui y est posé à plat (goulotte, prise).
  const plein = etaler(etaler(g, nx, ny, true), nx, ny, false), colore = (k) => ecart(cg(k % R, (k / R) | 0, mur), peinture(k % R, (k / R) | 0)) > 0.06, aPlat = (k) => stable[k] > 0.4 && avance[k] < 0.012;
  // goulotte, câble, baguette : trait fin, droit, long d'au moins 25 cm, sans relief ; il est sur le mur même au ras d'un meuble
  const trait = new Uint8Array(R * R); { const c = Uint8Array.from({ length: R * R }, (_, k) => (mur[4 * k + 3] > 100 && rej[4 * k + 3] < 76 && avance[k] < 0.035 && colore(k) ? 1 : 0));
    for (const [du, dv, pu, pv] of [[1, R, L / R, H / R], [R, 1, H / R, L / R]]) for (let v = 0; v < R; v++) for (let u = 0, a = -1, vide = 0; u <= R; u++) {
      const k = v * dv + u * du; if (u < R && c[k]) { if (a < 0) a = u; vide = 0; continue; } if (a < 0 || (u < R && ++vide < 2)) continue;
      const b = u - vide; if ((b - a) * pu >= 0.25) for (let i = a; i < b; i++) { const q = v * dv + i * du; let n = 1; for (const s of [-1, 1]) for (let t = 1; v + s * t >= 0 && v + s * t < R && c[q + s * t * dv] && n < 9; t++) n++; if (n * pv <= 0.10 && c[q]) trait[q] = 1; } a = -1; vide = 0; } }
  const mural = (k) => mur[4 * k + 3] > 150 && rej[4 * k + 3] < 50 && (aPlat(k) || (avance[k] < 0.045 && !colore(k)) || (avance[k] < 0.03 && ombree(k))), baie = new Uint8Array(R * R), suite = [];
  for (let k = 0; k < R * R; k++) if (!g[k] && !plein[k] && mural(k)) { baie[k] = 1; suite.push(k); }
  for (let t = 0; t < suite.length; t++) { const k = suite[t], x = k % R; for (const q of [x ? k - 1 : -1, x < R - 1 ? k + 1 : -1, k - R, k + R]) if (q >= 0 && q < R * R && !baie[q] && !g[q] && mural(q)) { baie[q] = 1; suite.push(q); } }
  const h = Uint8Array.from(g, (v, k) => (v ? 1 : 0) | (plein[k] && !baie[k] && !(habituel[k] && colore(k)) ? 1 : 0));
  // feuille de plante, pied de lampe : petite tache qui n'est pas de la peinture, à moins de 30 cm d'un meuble
  const zone = etaler(h, Math.round((0.3 * R) / L), Math.round((0.3 * R) / H), true), vu = new Uint8Array(R * R), aire = (L * H) / R / R;
  for (let s = 0; s < R * R; s++) {
    if (vu[s] || h[s]) continue; const c0 = cg(s % R, (s / R) | 0, mur); if (c0[3] < 0.3 || trait[s] || habituel[s] || ecart(c0, peinture(s % R, (s / R) | 0)) < 0.09) { vu[s] = 1; continue; }
    const f = [s]; vu[s] = 1; let colle = 0;
    for (let t = 0; t < f.length; t++) { const k = f[t], i = k % R, j = (k / R) | 0, c = cg(i, j, mur); if (zone[k]) colle++; for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]]) { const x = i + dx, y = j + dy, q = y * R + x; if (x < 0 || y < 0 || x >= R || y >= R || vu[q] || h[q] || trait[q]) continue; const e = cg(x, y, mur); if (e[3] > 0.3 && ecart(e, c) < 0.13 && ecart(e, peinture(x, y)) > 0.07) { vu[q] = 1; f.push(q); } } }
    if (f.length * aire > 0.25 || colle < 0.5 * f.length) continue; let m = 0, st = 0; for (const k of f) { m += avance[k] / f.length; st += stable[k] / f.length; }
    // fine et bien droite, presque sans relief : goulotte, câble, baguette ; elle reste sur le mur, comme un calendrier
    const cx = new Uint16Array(R), cy = new Uint16Array(R); for (const k of f) { cx[k % R]++; cy[(k / R) | 0]++; } const droits = f.filter((k) => cx[k % R] > (0.2 * R) / H || cy[(k / R) | 0] > (0.2 * R) / L).length;
    if (m < 0.03 && droits > 0.6 * f.length) continue;
    if (m > 0.015 || (m > 0.0075 && st < 0.25)) for (const k of f) h[k] = 1;
  }
  // fixé au mur ou posé au sol ? Une chose qui ne descend pas jusqu'au sol et avance de moins de 38 cm est accrochée (climatiseur,
  // étagère, télévision murale) ; de même un rideau ou un radiateur, très plats. Elle partira avec le mur.
  const fixe = new Uint8Array(R * R * 4), fini = new Uint8Array(R * R), sol = Math.ceil((0.16 * R) / H), metres = (k) => (rel[4 * k + 1] / 255 - 0.2) / 0.8, petites = []; h.fixes = [];
  for (let s = 0; s < R * R; s++) {
    if (!h[s] || fini[s]) continue; const f = [s]; fini[s] = 1; let bas = R, ma = 0, me = [];
    for (let t = 0; t < f.length; t++) { const k = f[t], i = k % R, j = (k / R) | 0; bas = Math.min(bas, j); ma += avance[k]; me.push(metres(k)); for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const x = i + dx, y = j + dy, q = y * R + x; if (x >= 0 && y >= 0 && x < R && y < R && h[q] && !fini[q]) { fini[q] = 1; f.push(q); } } }
    if (f.length * aire < 0.004) { petites.push(f); continue; } const m = me.sort((a, b) => a - b)[Math.floor(me.length * 0.7)] - zero * 4, plat = ma / f.length < 0.033;
    if (!(bas >= sol ? m < 0.38 : plat && m < 0.15)) continue; h.fixes.push([+(f.length * aire).toFixed(3), +m.toFixed(2), +((bas * H) / R).toFixed(2)]);
    const marge = Math.ceil((0.05 * R) / L); for (const k of f) { h[k] = 0; g[k] = 0; const i = k % R, j = (k / R) | 0; for (let y = Math.max(0, j - marge); y <= Math.min(R - 1, j + marge); y++) for (let x = Math.max(0, i - marge); x <= Math.min(R - 1, i + marge); x++) { const q = 4 * (y * R + x); fixe[q] = 255; fixe[q + 1] = Math.max(fixe[q + 1], Math.min(255, Math.max(0, (avance[k] / 0.3) * 255))); } }
  }
  // une petite tache seule au milieu du mur, sans vraie avancée, en fait partie ; près d'un meuble, c'est une feuille, un bord de coussin
  { const gros = Uint8Array.from(h); for (const f of petites) for (const k of f) gros[k] = 0; const autour = etaler(gros, Math.ceil((0.12 * R) / L), Math.ceil((0.12 * R) / H), true); for (const f of petites) if (!f.some((k) => autour[k]) && f.reduce((s, k) => s + avance[k], 0) < 0.05 * f.length && f.reduce((s, k) => s + metres(k), 0) < 0.2 * f.length) for (const k of f) { h[k] = g[k] = 0; fixe[4 * k] = 255; } }
  for (let k = 0; k < R * R; k++) if (h[k]) fixe[4 * k] = 0;
  h.fixe = fixe;
  // où connaît-on la couleur du meuble ? Pas à son ras : ce qui a la teinte de la peinture et bien moins de relief que lui est le mur, dans son ombre
  h.coeur = Uint8Array.from(g, (v, k) => (v && (rej[4 * k + 3] > 76 || (avance[k] > 0.015 && !(avance[k] < 0.7 * voisin[k] && ombree(k)))) ? 1 : 0));
  // et la frange où meuble et mur se mélangent
  const bord = (e) => etaler(h, Math.ceil((e * R) / L), Math.ceil((e * R) / H), true), pres = bord(0.03), large = bord(0.08);
  for (let k = 0; k < R * R; k++) if (!h[k] && !trait[k]) { const c = cg(k % R, (k / R) | 0, mur); if (pres[k] ? c[3] < 0.95 || ecart(c, peinture(k % R, (k / R) | 0)) > 0.02 : large[k] && !habituel[k] && !aPlat(k) && ecart(c, peinture(k % R, (k / R) | 0)) > 0.025) h[k] = 2; }
  for (let k = 0; k < R * R; k++) if (h[k]) h[k] = 1;
  return h;
}

/* ---------- Trame d'un motif (carrelage, parquet, briques) ---------- */

/** Ressemblance d'une surface avec elle-même décalée, pour tous les décalages jusqu'à mx, my. */
function autoRessemblance(d, ok, w, h, mx, my) {
  const W = 2 * mx + 1, A = new Float32Array(W * (my + 1)).fill(-1), pts = [];
  for (let k = 0; k < w * h; k++) if (ok[k]) pts.push(k);
  const saut = Math.max(1, Math.floor(pts.length / 4000)), min = (pts.length / saut) * 0.12;
  for (let oy = 0; oy <= my; oy++) for (let ox = -mx; ox <= mx; ox++) {
    if (Math.abs(ox) < 5 && oy < 5) continue;
    let n = 0, sa = 0, sb = 0, aa = 0, bb = 0, ab = 0;
    for (let t = 0; t < pts.length; t += saut) {
      const k = pts[t], x = (k % w) + ox, y = ((k / w) | 0) + oy;
      if (x < 0 || x >= w || y >= h) continue;
      const q = y * w + x; if (!ok[q]) continue;
      const a = d[k], b = d[q]; n++; sa += a; sb += b; aa += a * a; bb += b * b; ab += a * b;
    }
    if (n < min) continue;
    const va = aa / n - (sa / n) ** 2, vb = bb / n - (sb / n) ** 2;
    A[oy * W + ox + mx] = va > 1e-9 && vb > 1e-9 ? ((ab / n - (sa * sb) / n / n) / Math.sqrt(va * vb)) * Math.min(1, n / min / 2) : 0;
  }
  return { A, W, mx, my };
}

function pics({ A, W, mx, my }, combien) {
  const l = [];
  for (let y = 0; y <= my; y++) for (let x = 0; x < W; x++) {
    const v = A[y * W + x]; if (v < 0.05) continue;
    let max = true;
    for (let j = -2; j <= 2 && max; j++) for (let i = -2; i <= 2; i++) { const X = x + i, Y = y + j; if ((i || j) && X >= 0 && X < W && Y >= 0 && Y <= my && A[Y * W + X] > v) { max = false; break; } }
    if (max) l.push({ x: x - mx, y, v });
  }
  return l.sort((a, b) => b.v - a.v).slice(0, combien);
}

/** Recale un pas trouvé en basse finesse au point près, sur l'image fine. */
function affiner(c, D, pts, ok, w, h, q) {
  let best = -2, bx = c.x * q, by = c.y * q; const cx = bx, cy = by, pas = Math.max(1, Math.floor(pts.length / 5000));
  for (let e = 0; e < 2; e++) {
    const p = e ? 1 : 2, X0 = e ? bx : cx, Y0 = e ? by : cy, R = e ? 1 : 2;
    for (let j = -R; j <= R; j++) for (let i = -R; i <= R; i++) {
      const ox = X0 + i * p, oy = Y0 + j * p; let n = 0, sa = 0, sb = 0, aa = 0, bb = 0, ab = 0;
      for (let t = 0; t < pts.length; t += pas) {
        const k = pts[t], x = (k % w) + ox, y = ((k / w) | 0) + oy; if (x < 0 || y < 0 || x >= w || y >= h) continue;
        const m = y * w + x; if (!ok[m]) continue;
        const a = Math.max(0.6, Math.min(1.4, D[3 * k + 1])), b = Math.max(0.6, Math.min(1.4, D[3 * m + 1])); n++; sa += a; sb += b; aa += a * a; bb += b * b; ab += a * b;
      }
      if (n < 50) continue;
      const v = (ab / n - (sa * sb) / n / n) / Math.sqrt(Math.max(1e-9, (aa / n - (sa / n) ** 2) * (bb / n - (sb / n) ** 2)));
      if (v > best) { best = v; bx = ox; by = oy; }
    }
  }
  c.fx = bx / q; c.fy = by / q; c.v2 = best;
}

/**
 * Joints : on relève les traits fins et sombres, on cherche les directions où ils s'alignent (en projetant tous les traits
 * sous chaque angle), puis leur écartement régulier. mx, my : mètres par point. Rend un ou deux pas { x, y } en points.
 */
function trouverJoints(D, ok, W, F, mx, my) {
  const T = [], V = [], lu = (k) => D[3 * k + 1], ex = Math.max(2, Math.round(0.018 / mx)), ey = Math.max(2, Math.round(0.018 / my));
  let total = 0; for (let k = 0; k < W * F; k++) total += ok[k]; const saut = Math.ceil(total / 90000);
  for (let y = ey; y < F - ey; y++) for (let x = ex; x < W - ex; x++) {
    const k = y * W + x; if (!ok[k] || (saut > 1 && (Math.imul(x, 73856093) ^ Math.imul(y, 19349663)) >>> 7 & 1023) >= 1024 / saut) continue; let m = 0, nb = 0; const v = lu(k);
    for (const [i, j] of [[ex, 0], [0, ey], [Math.ceil(ex * 0.7), Math.ceil(ey * 0.7)], [Math.ceil(ex * 0.7), -Math.ceil(ey * 0.7)]]) { const a = k - j * W - i, b = k + j * W + i; if (ok[a] && ok[b]) { nb++; m = Math.max(m, Math.min(lu(a), lu(b)) - v); } }
    if (nb < 4) continue;                              // au bord de la zone connue, la mesure est faussée
    V.push([x * mx, y * my]); if (m > 0.02) T.push([x * mx, y * my, Math.min(0.12, m)]);
  }
  if (T.length < 400 || V.length < 5000) return [];
  const pas = 0.006, demi = 6 / pas;
  // densité de traits le long de la normale à un angle, nettoyée de ses variations lentes
  const profil = (ang) => {
    const c = Math.cos(ang), s = Math.sin(ang), n = Math.ceil(2 * demi), p = new Float32Array(n), z = new Float32Array(n), r = new Float32Array(n);
    for (const [x, y, e] of T) { const u = (x * c + y * s) / pas + demi, i = Math.floor(u), f = u - i; if (i >= 0 && i < n - 1) { p[i] += e * (1 - f); p[i + 1] += e * f; } }
    for (const [x, y] of V) { const u = (x * c + y * s) / pas + demi, i = Math.floor(u), f = u - i; if (i >= 0 && i < n - 1) { z[i] += 1 - f; z[i + 1] += f; } }      // même partage que les traits, sinon les rangées de points battent avec les cases
    const seuil = 0.15 * [...z].sort((x, y) => y - x)[8]; for (let i = 0; i < n; i++) r[i] = z[i] > seuil ? p[i] / z[i] : NaN;
    const o = new Float32Array(n).fill(NaN), l = Math.round(0.05 / pas); for (let i = 0; i < n; i++) if (r[i] === r[i]) { let a = 0, b = 0; for (let j = -l; j <= l; j++) if (r[i + j] === r[i + j] && i + j >= 0 && i + j < n) { a += r[i + j]; b++; } o[i] = r[i] - a / b; }
    return o;
  };
  const nettete = (o) => { let s = 0, n = 0, q = 0; for (const x of o) if (x === x) { n++; s += x * x; q += x > 0 ? x ** 3 : 0; } return n > 40 ? Math.cbrt(q / n) : 0; };
  const meilleur = (de, a, p) => { let b = -1, m = 0; for (let g = de; g <= a + 1e-9; g += p) { const v = nettete(profil(g)); if (v > b) { b = v; m = g; } } return [m, b]; };
  const deg = Math.PI / 180; let [a1] = meilleur(0, 178 * deg, 2 * deg), n1, n2; [a1, n1] = meilleur(a1 - 2 * deg, a1 + 2 * deg, 0.25 * deg);
  let [a2] = meilleur(a1 + 80 * deg, a1 + 100 * deg, 2 * deg); [a2, n2] = meilleur(a2 - 2 * deg, a2 + 2 * deg, 0.25 * deg);
  const fond = [30, 45, 60, 120, 135, 150].map((d) => nettete(profil(a1 + d * deg))).sort((x, y) => x - y)[2];
  const sortie = [];
  for (const [ang, net] of [[a1, n1], [a2, n2]]) {
    if (net < 1.35 * fond) continue;
    const o = profil(ang), val = (r) => { const u = r / pas + demi, i = Math.floor(u), f = u - i, x = o[i], y = o[i + 1]; return x === x && y === y ? x * (1 - f) + y * f : NaN; };
    const auto = (L) => { let n = 0, ab = 0, aa = 0; for (let i = 0; i + L < o.length; i++) { const x = o[i], y = o[i + L]; if (x === x && y === y) { n++; ab += x * y; aa += 0.5 * (x * x + y * y); } } return n > 40 ? ab / (aa + 1e-12) : NaN; };
    const cand = []; for (let L = Math.round(0.07 / pas); L < 1.6 / pas; L++) { const x = auto(L); if (x === x && x >= (auto(L - 1) || -1) && x >= (auto(L + 1) || -1) && x > 0.15) cand.push([L, x]); }
    if (!cand.length) continue; const fort = Math.max(...cand.map((x) => x[1])), [L0, force] = cand.find(([L, x]) => { if (x < 0.6 * fort) return false; const d = Math.max(auto(2 * L - 1) || -1, auto(2 * L) || -1, auto(2 * L + 1) || -1); return d < -0.9 || d > 0.35 * x; }) || cand.sort((x, y) => y[1] - x[1])[0];
    // peigne : le pas et la position qui tombent le mieux sur tous les traits à la fois
    let best = [-1, 0, 0]; for (let e = L0 * pas - 0.008; e <= L0 * pas + 0.008; e += 0.0005) for (let r0 = 0; r0 < e; r0 += 0.003) { let s = 0, n = 0; for (let k = Math.ceil((-5.9 - r0) / e); r0 + k * e < 5.9; k++) { const x = val(r0 + k * e); if (x === x) { n++; s += x; } } if (n >= 2 && s / Math.sqrt(n) > best[0]) best = [s / Math.sqrt(n), e, r0, n]; }
    if (best[3] >= 3) sortie.push({ ang, pas: best[1], phase: best[2], force, traits: best[3], x: (Math.cos(ang) * best[1]) / mx, y: (Math.sin(ang) * best[1]) / my, dx: -Math.sin(ang) / mx, dy: Math.cos(ang) / my });
  }
  return sortie;
}

/**
 * Trame d'une surface. `base` : les pas de ses joints. `motif` : le décalage où le dessin complet se ressemble le plus
 * (papier peint, carreaux qui se répètent) ; il doit marcher dans chaque quart de la surface, car un seul objet n'est pas une trame.
 */
function trouverTrame(d, o, D, ok, w, h, q, sol, mx, my) {
  const l = new Float32Array(w * h), R = 6, W = w * q, F = h * q, y0 = premiereLigne(o, w, h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const k = y * w + x; if (!o[k]) continue; let s = 0, m = 0;
    for (let j = -R; j <= R; j += 2) for (let i = -R; i <= R; i += 2) { const X = x + i, Y = y + j; if (X >= 0 && Y >= 0 && X < w && Y < h && o[Y * w + X]) { s++; m += d[3 * (Y * w + X) + 1]; } }
    l[k] = Math.max(-0.15, Math.min(0.08, d[3 * k + 1] - m / s));
  }
  const pts = []; for (let y = 2; y < F - 2; y += 5) for (let x = 2 + (y % 3); x < W - 2; x += 5) if (ok[y * W + x]) pts.push(y * W + x);
  const quarts = [[], [], [], []]; for (const k of pts) quarts[(k % W < W / 2 ? 0 : 1) + (Math.floor(k / W) < (y0 * q + F) / 2 ? 0 : 2)].push(k);
  const partout = (c) => { let n = 0, bon = 0; for (const P of quarts) { let m = 0, sa = 0, sb = 0, aa = 0, bb = 0, ab = 0; const pas = Math.max(1, Math.floor(P.length / 1500)); for (let t = 0; t < P.length; t += pas) { const x = Math.floor((P[t] % W) / q), y = Math.floor(P[t] / W / q), X = x + c.x, Y = y + c.y; if (X < 0 || Y < 0 || X >= w || Y >= h || !o[Y * w + X] || !o[y * w + x]) continue; const a = l[y * w + x], b = l[Y * w + X]; m++; sa += a; sb += b; aa += a * a; bb += b * b; ab += a * b; } if (m < 60) continue; n++; if ((ab / m - (sa * sb) / m / m) / Math.sqrt(Math.max(1e-14, (aa / m - (sa / m) ** 2) * (bb / m - (sb / m) ** 2))) > 0.35 * c.v) bon++; } return n ? bon / n : 0; };
  const A = autoRessemblance(l, o, w, h, Math.min(80, w >> 1), Math.min(h - y0 - 6, 84)), motif = pics(A, 12).find((c) => c.y >= 6 && c.v > 0.25 && partout(c) > 0.7) || null; if (motif) affiner(motif, D, pts, ok, W, F, q);
  const lire = (x, y) => { if (y < 0) { x = -x; y = -y; } const X = Math.round(x) + A.mx, Y = Math.round(y); let m = 0; for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) if (X + i >= 0 && X + i < A.W && Y + j >= 0 && Y + j <= A.my) m = Math.max(m, A.A[(Y + j) * A.W + X + i]); return m; };
  const joints = sol ? trouverJoints(D, ok, W, F, mx, my) : [];
  return motif || joints.length ? { motif, joints, lire } : null;
}

/**
 * Sol carrelé : on repose des carreaux entiers, vus quelque part dans la pièce, exactement sur le quadrillage.
 * Rien à inventer dans un carreau, et les joints tombent d'équerre. Chaque carreau est d'abord débarrassé de la lumière
 * qu'il recevait (un plan ajusté). `sur` : sol reconnu avec certitude. Rend null si trop peu de carreaux sont visibles.
 */
function carreler(D, ok, sur, cible, w, h, [a, b], motif, mx, my) {
  const c1 = Math.cos(a.ang), s1 = Math.sin(a.ang), c2 = Math.cos(b.ang), s2 = Math.sin(b.ang), det = c1 * s2 - s1 * c2; if (Math.abs(det) < 0.5) return null;
  const U = (x, y) => ((x + 0.5) * mx * c1 + (y + 0.5) * my * s1 - a.phase) / a.pas, V = (x, y) => ((x + 0.5) * mx * c2 + (y + 0.5) * my * s2 - b.phase) / b.pas;
  const e1 = [(a.pas * s2) / det / mx, (-a.pas * c2) / det / my], e2 = [(-b.pas * s1) / det / mx, (b.pas * c1) / det / my], cle = (i, j) => (i + 500) * 1000 + j + 500, C = new Map();
  for (let y = 0; y < h; y += 3) for (let x = 0; x < w; x += 3) {
    const u = U(x, y), v = V(x, y), i = Math.floor(u), j = Math.floor(v), k = y * w + x, z = cle(i, j); let t = C.get(z); if (!t) C.set(z, (t = { i, j, n: 0, sur: 0, faire: 0, p: [] }));
    t.n++; if (cible[k]) t.faire++; if (ok[k]) { t.p.push([u - i - 0.5, v - j - 0.5, Math.log(D[3 * k]), Math.log(D[3 * k + 1]), Math.log(D[3 * k + 2])]); if (sur[k]) t.sur++; }
  }
  const entier = ((a.pas / mx) * (b.pas / my)) / 9, med = (l) => [...l].sort((x, y) => x - y)[l.length >> 1];
  const S = [...C.values()].filter((t) => t.p.length > 0.8 * entier && t.n > 0.97 * entier);
  for (const t of S) {
    // plan de lumière du carreau, insensible aux taches : trois passes repondérées
    t.plan = [2, 3, 4].map((q) => { let f = [med(t.p.map((x) => x[q])), 0, 0], e = 0.1; for (let r = 0; r < 4; r++) { const A = [0, 0, 0, 0, 0, 0], B = [0, 0, 0]; let s = 0, n = 0; for (const x of t.p) { const d = x[q] - f[0] - f[1] * x[0] - f[2] * x[1], g = 1 / (1 + (d / e) ** 2); s += Math.min(0.2, Math.abs(d)); n++; A[0] += g; A[1] += g * x[0]; A[2] += g * x[1]; A[3] += g * x[0] * x[0]; A[4] += g * x[0] * x[1]; A[5] += g * x[1] * x[1]; B[0] += g * x[q]; B[1] += g * x[q] * x[0]; B[2] += g * x[q] * x[1]; } e = Math.max(0.01, (1.5 * s) / n); const [p, o, m, c, d, l] = A, D_ = p * (c * l - d * d) - o * (o * l - d * m) + m * (o * d - c * m) || 1; f = [(B[0] * (c * l - d * d) - o * (B[1] * l - d * B[2]) + m * (B[1] * d - c * B[2])) / D_, (p * (B[1] * l - B[2] * d) - B[0] * (o * l - d * m) + m * (o * B[2] - B[1] * m)) / D_, (p * (c * B[2] - d * B[1]) - o * (o * B[2] - B[1] * m) + B[0] * (o * d - c * m)) / D_]; } return f; });
    let e = 0; for (const x of t.p) { const d = x[3] - t.plan[1][0] - t.plan[1][1] * x[0] - t.plan[1][2] * x[1]; e += Math.min(0.25, Math.abs(d)); } t.e = e / t.p.length; t.g = t.plan[1][0]; t.c = [t.plan[0][0] - t.g, t.plan[2][0] - t.g]; t.q = Math.hypot(t.plan[1][1], t.plan[1][2]);
  }
  const R0 = S.filter((t) => t.sur > 0.5 * t.p.length); if (R0.length < 2) return null; const me = med(R0.map((t) => t.e)), mc = [0, 1].map((q) => med(R0.map((t) => t.c[q]))), mg = med(R0.map((t) => t.g));
  const B = S.filter((t) => t.e < 1.7 * me + 0.004 && Math.hypot(t.c[0] - mc[0], t.c[1] - mc[1]) < 0.16 && Math.abs(t.g - mg) < 0.7 && t.q < 0.6);
  if (B.length < 3) return null;
  const mt = med(R0.map((t) => med(t.p.map((x) => Math.hypot(x[2] - x[3] - t.plan[0][0] + t.plan[1][0], x[4] - x[3] - t.plan[2][0] + t.plan[1][0])))));      // grain du carreau, en teinte
  const sale = new Uint8Array(w * h), lui = new Map(B.map((t) => [cle(t.i, t.j), t])), bu = 0.012 / a.pas, bv = 0.012 / b.pas;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const k = y * w + x; if (!ok[k]) continue; const u = U(x, y), v = V(x, y), t = lui.get(cle(Math.floor(u), Math.floor(v))); if (!t) continue;
    const p = u - t.i - 0.5, q = v - t.j - 0.5, d = [0, 1, 2].map((z) => Math.log(D[3 * k + z]) - t.plan[z][0] - t.plan[z][1] * p - t.plan[z][2] * q), joint = Math.abs(p) > 0.5 - bu || Math.abs(q) > 0.5 - bv;
    if (d[1] > Math.max(0.16, 4 * me) || d[1] < Math.min(joint ? -0.35 : -0.16 - 2 * me, -4.5 * me) || Math.hypot(d[0] - d[1], d[2] - d[1]) > Math.max(joint ? 0.2 : 0.09, 4 * mt)) sale[k] = 1;
  }
  // une tache isolée d'un ou deux points est une veine du carreau ; une vraie tache s'élargit de deux centimètres
  { const px = Math.ceil(0.02 / mx), py = Math.ceil(0.02 / my), n = Uint8Array.from(sale); sale.fill(0); for (let y = 2; y < h - 2; y++) for (let x = 2; x < w - 2; x++) { if (!n[y * w + x]) continue; let s = 0; for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) s += n[(y + j) * w + x + i]; if (s < 9) continue; for (let j = -py; j <= py; j++) for (let i = -px; i <= px; i++) if (x + i >= 0 && x + i < w && y + j >= 0 && y + j < h) sale[(y + j) * w + x + i] = 1; } }
  for (const t of B) t.sale = 0; for (let y = 0; y < h; y += 3) for (let x = 0; x < w; x += 3) if (sale[y * w + x]) { const t = lui.get(cle(Math.floor(U(x, y)), Math.floor(V(x, y)))); if (t) t.sale += 1 / entier; }
  let graine = 7; const alea = () => (graine = (graine * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff, pose = new Map(), use = new Map();
  const lire = (x, y, z) => { const i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j; if (i < 0 || j < 0 || i >= w - 1 || j >= h - 1) return -1; const k = j * w + i; if (!ok[k] || !ok[k + 1] || !ok[k + w] || !ok[k + w + 1] || sale[k]) return -1; return (D[3 * k + z] * (1 - u) + D[3 * k + 3 + z] * u) * (1 - v) + (D[3 * (k + w) + z] * (1 - u) + D[3 * (k + w) + 3 + z] * u) * v; };
  const cibles = [...C.values()].filter((t) => t.faire).sort((x, y) => y.p.length / y.n - x.p.length / x.n || y.j - x.j);
  // le dessin des carreaux se répète-t-il ? alors le bon carreau est celui qui se trouve à une période de là
  const pm = motif && motif.v > 0.5 ? [Math.round(U(motif.X, motif.Y) - U(0, 0)), Math.round(V(motif.X, motif.Y) - V(0, 0))] : null; let periode = 0;
  for (const t of cibles) {
    const l = [];
    for (const s of B) {
      const di = s.i - t.i, dj = s.j - t.j; if (!di && !dj) continue; let v = 0.25 * (use.get(s) || 0) + 0.2 * alea() + 2 * Math.max(0, 0.97 - s.p.length / entier) + 3 * s.sale, juste = false;
      if (pm && (pm[0] || pm[1])) for (let k = 1; k < 9; k++) if (di === k * pm[0] && dj === k * pm[1]) { v -= 5; juste = true; }
      for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) if (pose.get(cle(t.i + i, t.j + j)) === s) v += 1;
      l.push([v, s, juste]);
    }
    l.sort((x, y) => x[0] - y[0]); t.s = l.slice(0, 5).map((x) => x[1]); if (l[0][2]) periode++; pose.set(cle(t.i, t.j), t.s[0]); use.set(t.s[0], (use.get(t.s[0]) || 0) + 1);
    // carreau coupé par l'ancien mur : sa part visible donne son niveau
    t.niveau = [0, 0, 0]; { const p = t.p.filter((x) => Math.abs(x[3] - mg) < 0.25 && Math.hypot(x[2] - x[3] - mc[0], x[4] - x[3] - mc[1]) < 0.12); if (p.length > 0.15 * t.n) t.niveau = [2, 3, 4].map((q) => Math.max(-0.06, Math.min(0.06, med(p.map((x) => x[q]))))); }
  }
  const R = new Float32Array(D);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const k = y * w + x; if (!cible[k]) continue; const u = U(x, y), v = V(x, y), t = C.get(cle(Math.floor(u), Math.floor(v))); R[3 * k] = R[3 * k + 1] = R[3 * k + 2] = 1; if (!t || !t.s) continue;
    for (const s of t.s) {
      const di = s.i - t.i, dj = s.j - t.j, X = x + di * e1[0] + dj * e2[0], Y = y + di * e1[1] + dj * e2[1]; if (lire(X, Y, 1) < 0) continue;
      const a_ = u - t.i - 0.5, b_ = v - t.j - 0.5; for (let z = 0; z < 3; z++) R[3 * k + z] = lire(X, Y, z) * Math.exp(t.niveau[z] - s.plan[z][0] - s.plan[z][1] * a_ - s.plan[z][2] * b_); break;
    }
  }
  // le sol posé doit avoir le grain du vrai ; sinon, on renonce aux carreaux
  const rugueux = (F, m) => { let s = 0, n = 0; for (let y = 2; y < h - 2; y += 3) for (let x = 2; x < w - 2; x += 3) { const k = y * w + x; if (!m[k] || !m[k + 2] || !m[k + 2 * w]) continue; s += Math.min(0.3, Math.abs(F[3 * k + 1] - F[3 * k + 7])) + Math.min(0.3, Math.abs(F[3 * k + 1] - F[3 * (k + 2 * w) + 1])); n++; } return s / Math.max(1, n); };
  const g0 = rugueux(D, sur), g1 = rugueux(R, cible); if (g0 > 0.02 && g1 < 0.55 * g0) return null;
  D.set(R); return { carreaux: B.length, poses: cibles.length, periode };
}

/**
 * Un meuble tout proche fait sur le mur une ombre douce, trop étroite pour l'éclairage lent. Ce n'est pas un dessin du mur, et elle n'a plus
 * lieu d'être quand il recule : on la range avec la lumière. On la reconnaît à ceci : elle part du bord d'un trou, garde la teinte du mur,
 * varie doucement et s'éteint en s'éloignant. Modifie S, l'éclairage du mur ; rend le nombre de cases concernées.
 */
export function ombresProches(col, ok, T, S, L, H) {
  const g = T / 3, n = g * g, r = new Float32Array(3 * n), vu = new Uint8Array(n), px = L / g, py = H / g, dist = new Float32Array(n).fill(9), LOIN = 0.2;
  for (let y = 0; y < g; y++) for (let x = 0; x < g; x++) { const k = y * g + x; let m = 0; for (let j = 0; j < 3; j++) for (let i = 0; i < 3; i++) { const q = (3 * y + j) * T + 3 * x + i; if (ok[q]) { m++; for (let z = 0; z < 3; z++) r[3 * k + z] += col[3 * q + z]; } } if (m < 5) continue; vu[k] = 1; for (let z = 0; z < 3; z++) r[3 * k + z] = Math.log(Math.max(1e-3, r[3 * k + z] / m) / Math.max(1e-3, lireOmbre(S, (x + 0.5) / g, (y + 0.5) / g, z))); }
  for (let y = 1; y < g - 1; y++) for (let x = 1; x < g - 1; x++) { let p = 0; for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) p += vu[(y + j) * g + x + i]; if (!p) dist[y * g + x] = 0; }      // un vrai trou, pas un point manquant
  for (let y = 0; y < g; y++) for (let x = 0; x < g; x++) { const k = y * g + x; if (x) dist[k] = Math.min(dist[k], dist[k - 1] + px); if (y) dist[k] = Math.min(dist[k], dist[k - g] + py); } for (let y = g - 1; y >= 0; y--) for (let x = g - 1; x >= 0; x--) { const k = y * g + x; if (x < g - 1) dist[k] = Math.min(dist[k], dist[k + 1] + px); if (y < g - 1) dist[k] = Math.min(dist[k], dist[k + g] + py); }
  const V4 = [1, -1, g, -g], voisins = (k, f) => { const x = k % g; for (const p of V4) { const q = k + p; if (q >= 0 && q < n && Math.abs((q % g) - x) < 2) f(q); } };
  const douce = new Uint8Array(n); for (let k = 0; k < n; k++) { if (!vu[k] || dist[k] > LOIN) continue; const v = r[3 * k + 1], a = Math.abs(v); if (v > -0.02 || v < -1 || Math.abs(r[3 * k] - v) > 0.03 + 0.2 * a || Math.abs(r[3 * k + 2] - v) > 0.04 + 0.3 * a) continue; let lisse = true; voisins(k, (q) => { if (vu[q] && Math.abs(r[3 * q + 1] - v) > 0.17) lisse = false; }); if (lisse) douce[k] = 1; }
  // de proche en proche à partir du bord du trou, sans jamais s'assombrir ; puis on vérifie qu'elle s'éteint
  const pris = new Uint8Array(n), bord = 2.6 * Math.max(px, py); let combien = 0;
  for (let k0 = 0; k0 < n; k0++) {
    if (!douce[k0] || pris[k0] || dist[k0] > bord) continue; const f = [k0]; pris[k0] = 1; for (let t = 0; t < f.length; t++) voisins(f[t], (q) => { if (douce[q] && !pris[q] && (dist[q] <= bord || r[3 * q + 1] > r[3 * f[t] + 1] - 0.04)) { pris[q] = 1; f.push(q); } });
    let a = 0, na = 0, b = 0, nb = 0; for (const k of f) if (dist[k] <= bord) { a += r[3 * k + 1]; na++; } else if (dist[k] > 0.55 * LOIN) { b += r[3 * k + 1]; nb++; }
    if (f.length < 12 || a / na > -0.04 || (nb > 0.25 * na && b / nb < 0.45 * (a / na))) for (const k of f) pris[k] = 2; else combien += f.length;      // 2 : une bande de couleur, pas une ombre
  }
  if (!combien) return 0;
  // ce qui traverse l'ombre (une goulotte) est assombri autant que la peinture voisine
  const o = new Float32Array(3 * n), su = new Uint8Array(n); for (let y = 0; y < g; y++) for (let x = 0; x < g; x++) { const k = y * g + x; if (!vu[k]) continue; su[k] = 1; const R = pris[k] === 1 ? 1 : dist[k] < LOIN ? 3 : 0; let s = 1e-6, t = 0; const m = [0, 0, 0]; for (let j = -R; j <= R; j++) for (let i = -R; i <= R; i++) { const X = x + i, Y = y + j, q = Y * g + X; if (X < 0 || Y < 0 || X >= g || Y >= g || !vu[q]) continue; const p = pris[q] === 1 ? 1 : Math.abs(r[3 * q + 1]) < 0.03 ? 1 : 0; if (!p) continue; const w = Math.exp(-(i * i + j * j) * (R === 1 ? 0.8 : 0.25)); s += w; if (pris[q] === 1) { t += w; for (let z = 0; z < 3; z++) m[z] += w * r[3 * q + z]; } } if (t) for (let z = 0; z < 3; z++) o[3 * k + z] = m[z] / s; }
  // rangée dans les cases de l'éclairage : quelques corrections pour que la lecture lissée retombe juste
  const A = new Float32Array(3 * N * N), pese = new Float32Array(N * N); for (let tour = 0; tour < 6; tour++) {
    const c = new Float32Array(3 * N * N); pese.fill(0); for (let y = 0; y < g; y++) for (let x = 0; x < g; x++) { const k = y * g + x; if (!su[k]) continue; const X = Math.max(0, Math.min(N - 1.001, ((x + 0.5) / g) * N - 0.5)), Y = Math.max(0, Math.min(N - 1.001, ((y + 0.5) / g) * N - 0.5)), i = Math.floor(X), j = Math.floor(Y), u = X - i, v = Y - j; for (let z = 0; z < 3; z++) { const q = 3 * (j * N + i) + z, e = o[3 * k + z] - ((A[q] * (1 - u) + A[q + 3] * u) * (1 - v) + (A[q + 3 * N] * (1 - u) + A[q + 3 * N + 3] * u) * v); c[q] += e * (1 - u) * (1 - v); c[q + 3] += e * u * (1 - v); c[q + 3 * N] += e * (1 - u) * v; c[q + 3 * N + 3] += e * u * v; } const q = j * N + i; pese[q] += (1 - u) * (1 - v); pese[q + 1] += u * (1 - v); pese[q + N] += (1 - u) * v; pese[q + N + 1] += u * v; }
    for (let k = 0; k < N * N; k++) if (pese[k] > 0.3) for (let z = 0; z < 3; z++) A[3 * k + z] = Math.max(-1, Math.min(0, A[3 * k + z] + (1.4 * c[3 * k + z]) / pese[k]));
  }
  for (let t = 0; t < 30; t++) for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const k = y * N + x; if (pese[k] > 0.3) continue; for (let z = 0; z < 3; z++) { let s = 0; if (x) s += A[3 * k - 3 + z]; if (x < N - 1) s += A[3 * k + 3 + z]; if (y) s += A[3 * (k - N) + z]; if (y < N - 1) s += A[3 * (k + N) + z]; A[3 * k + z] = s / 4.35; } }      // sous le meuble, elle se perd
  for (let k = 0; k < 3 * N * N; k++) S[k] *= Math.exp(A[k]); return combien;
}

/* ---------- Compléter une image en recopiant des endroits vraiment vus ---------- */

/**
 * Remplit `cible` morceau par morceau, en commençant par les lignes qui butent sur le vide (bord de porte, plinthe).
 * o.pas : seuls décalages permis (trame d'un carrelage) ; sinon on cherche tout droit, puis alentour.
 */
function recopier(d, ok, cible, w, h, o) {
  const r = o.rayon, plein = Uint8Array.from(ok), conf = Float32Array.from(ok), dep = new Int32Array(w * h).fill(VIDE), depR = new Float32Array(w * h * 2), aire = (2 * r + 1) ** 2;
  const integ = new Int32Array((w + 1) * (h + 1));
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) integ[(y + 1) * (w + 1) + x + 1] = (o.source || ok)[y * w + x] + integ[y * (w + 1) + x + 1] + integ[(y + 1) * (w + 1) + x] - integ[y * (w + 1) + x];
  const vus = (x, y) => { const a = Math.max(0, x - r), b = Math.max(0, y - r), c = Math.min(w, x + r + 1), e = Math.min(h, y + r + 1); return c <= a || e <= b ? 0 : integ[e * (w + 1) + c] - integ[b * (w + 1) + c] - integ[e * (w + 1) + a] + integ[b * (w + 1) + a]; };
  const entier = (x, y) => x >= r && y >= r && x < w - r && y < h - r && vus(x, y) === aire;
  const sources = []; for (let y = r; y < h - r; y += 2) for (let x = r; x < w - r; x += 2) if (entier(x, y)) sources.push(y * w + x);
  if (!sources.length) return null;
  let graine = 12345; const alea = () => (graine = (graine * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
  const bord = new Set(); let reste = 0;
  const voisinPlein = (x, y) => (x > 0 && plein[y * w + x - 1]) || (x < w - 1 && plein[y * w + x + 1]) || (y > 0 && plein[(y - 1) * w + x]) || (y < h - 1 && plein[(y + 1) * w + x]);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (cible[y * w + x] && !plein[y * w + x]) { reste++; if (voisinPlein(x, y)) bord.add(y * w + x); }
  const lu = (k) => (d[3 * k] + d[3 * k + 1] + d[3 * k + 2]) / 3, est = (x, y) => x >= 0 && y >= 0 && x < w && y < h && plein[y * w + x];
  const priorite = (x, y) => {
    let s = 0, t = 0; for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) if (x + i >= 0 && y + j >= 0 && x + i < w && y + j < h) s += conf[(y + j) * w + x + i];
    const nx = (est(x + 1, y) ? 1 : 0) - (est(x - 1, y) ? 1 : 0), ny = (est(x, y + 1) ? 1 : 0) - (est(x, y - 1) ? 1 : 0), m = Math.hypot(nx, ny) || 1;
    for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) { const X = x + i, Y = y + j; if (!est(X + 1, Y) || !est(X - 1, Y) || !est(X, Y + 1) || !est(X, Y - 1)) continue; const k = Y * w + X, gx = lu(k + 1) - lu(k - 1), gy = lu(k + w) - lu(k - w); t = Math.max(t, Math.abs(gx * ny - gy * nx) / m); }
    return 0.25 * (0.3 + 0.7 * (s / aire)) * Math.min(1, (2.5 * s) / aire + 0.4) + 0.75 * Math.min(1, t * 2.5);
  };
  const prio = new Float32Array(w * h).fill(-1), vX = new Int32Array(aire), vY = new Int32Array(aire), vK = new Int32Array(aire);
  while (reste > 0 && bord.size) {
    let p = -1, best = -1;
    for (const k of bord) { if (prio[k] < 0) prio[k] = priorite(k % w, (k / w) | 0); if (prio[k] > best) { best = prio[k]; p = k; } }
    const px = p % w, py = (p / w) | 0; let nv = 0, cs = 0;
    for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) { const X = px + i, Y = py + j; if (X >= 0 && Y >= 0 && X < w && Y < h) { cs += conf[Y * w + X]; if (plein[Y * w + X]) { vX[nv] = i; vY[nv] = j; vK[nv++] = Y * w + X; } } }
    let uni = 0; const mo = [0, 0, 0]; if (o.sobre) { for (let t = 0; t < nv; t++) for (let z = 0; z < 3; z++) mo[z] += d[3 * vK[t] + z] / nv; let e = 0; for (let t = 0; t < nv; t++) e += (d[3 * vK[t] + 1] - mo[1]) ** 2; uni = Math.sqrt(e / nv) < 0.045 ? o.sobre : 0.01; }
    let cout = Infinity, bx = 0, by = 0, rx = 0, ry = 0;
    const essayer = (ox, oy, prix, fx = ox, fy = oy, tolere = false) => {
      const x = px + ox, y = py + oy; if (tolere ? vus(x, y) < 0.6 * aire : !entier(x, y)) return;
      let s = 0, m = 0; const lim = (cout - prix) * nv;
      for (let t = 0; t < nv; t++) {
        const X = x + vX[t], Y = y + vY[t]; if (tolere && (X < 0 || Y < 0 || X >= w || Y >= h || !ok[Y * w + X])) continue;
        const a = 3 * vK[t], b = 3 * (Y * w + X); m++; s += Math.abs(d[a] - d[b]) + Math.abs(d[a + 1] - d[b + 1]) + Math.abs(d[a + 2] - d[b + 2]); if (s > lim) return;
      }
      if (!m) return; s /= m;
      if (uni) { let e = 0, z = 0; for (let j = -r; j <= r; j += 2) for (let i = -r; i <= r; i += 2) { const X = px + i, Y = py + j; if (X >= 0 && Y >= 0 && X < w && Y < h && plein[Y * w + X]) continue; const b = 3 * ((y + j) * w + x + i); z++; e += Math.abs(d[b] - mo[0]) + Math.abs(d[b + 1] - mo[1]) + Math.abs(d[b + 2] - mo[2]); } if (z) s += (uni * e) / z; }
      if (s + prix < cout) { cout = s + prix; bx = ox; by = oy; rx = fx; ry = fy; }
    };
    for (const [i, j] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {                       // suite du voisin : gratuit
      const X = px + i, Y = py + j; if (X < 0 || Y < 0 || X >= w || Y >= h) continue;
      const q = Y * w + X; if (dep[q] !== VIDE) essayer((dep[q] << 16) >> 16, dep[q] >> 16, 0, depR[2 * q], depR[2 * q + 1], !!o.pas);
    }
    if (o.pas) for (const c of o.pas) essayer(Math.round(c.x), Math.round(c.y), c.prix, c.x, c.y, true);
    else {
      const f = o.fenetre;
      for (let t = -h; t <= h; t++) { essayer(0, t, 0.004 + (0.01 * Math.abs(t)) / h); if (Math.abs(t) < w) essayer(t, 0, 0.004 + (0.02 * Math.abs(t)) / w); }   // tout droit : plinthe, montant de porte
      for (let y = Math.max(r, py - f); y < Math.min(h - r, py + f); y += 2) for (let x = Math.max(r, px - f); x < Math.min(w - r, px + f); x += 2) essayer(x - px, y - py, 0.02 + (0.04 * Math.hypot(x - px, y - py)) / f, x - px, y - py);
      for (let t = 0; t < o.hasard; t++) { const q = sources[(alea() * sources.length) | 0]; essayer((q % w) - px, ((q / w) | 0) - py, 0.05); }
    }
    if (cout === Infinity) { let q = -1; if (o.pas) { let m = 0; for (const c of o.pas) { const X = Math.round(px + c.x), Y = Math.round(py + c.y); if (X >= 0 && Y >= 0 && X < w && Y < h && ok[Y * w + X]) { const v = vus(X, Y); if (v > m) { m = v; q = 0; bx = Math.round(c.x); by = Math.round(c.y); rx = c.x; ry = c.y; } } } } if (q < 0) { q = sources[(alea() * sources.length) | 0]; bx = rx = (q % w) - px; by = ry = ((q / w) | 0) - py; } }
    const cp = (cs / aire) * 0.985, m = Math.max(1, r - 1);
    for (let j = -m; j <= m; j++) for (let i = -m; i <= m; i++) {
      const X = px + i, Y = py + j; if (X < 0 || Y < 0 || X >= w || Y >= h) continue;
      const k = Y * w + X, sx = X + bx, sy = Y + by; if (plein[k] || !cible[k]) continue; if ((i || j) && (sx < 0 || sy < 0 || sx >= w || sy >= h || !ok[sy * w + sx])) continue;
      const q = 3 * (Math.max(0, Math.min(h - 1, sy)) * w + Math.max(0, Math.min(w - 1, sx)));
      d[3 * k] = d[q]; d[3 * k + 1] = d[q + 1]; d[3 * k + 2] = d[q + 2];
      plein[k] = 1; conf[k] = cp; dep[k] = (by << 16) | (bx & 0xffff); depR[2 * k] = rx; depR[2 * k + 1] = ry; bord.delete(k); reste--;
    }
    for (let j = -m - 1; j <= m + 1; j++) for (let i = -m - 1; i <= m + 1; i++) { const X = px + i, Y = py + j; if (X < 0 || Y < 0 || X >= w || Y >= h) continue; const k = Y * w + X; if (!plein[k] && cible[k] && voisinPlein(X, Y)) bord.add(k); }
    for (let j = -2 * r; j <= 2 * r; j++) for (let i = -2 * r; i <= 2 * r; i++) { const X = px + i, Y = py + j; if (X >= 0 && Y >= 0 && X < w && Y < h) prio[Y * w + X] = -1; }
  }
  return { dep, depR };
}

const premiereLigne = (o, w, h) => { for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (o[y * w + x]) return y; return h; };

/** Réduit d'un facteur q ; `bon(k, r, g, b)` dit si une case de la matière est utilisable. */
function reduire(D, ok, cible, w, h, q, bon = null) {
  const lw = w / q, lh = h / q, d = new Float32Array(lw * lh * 3).fill(1), o = new Uint8Array(lw * lh), c = new Uint8Array(lw * lh);
  for (let y = 0; y < lh; y++) for (let x = 0; x < lw; x++) {
    let n = 0, t = 0, r = 0, g = 0, b = 0; const k = y * lw + x;
    for (let j = 0; j < q; j++) for (let i = 0; i < q; i++) { const z = (y * q + j) * w + x * q + i; if (cible[z]) t++; if (ok[z]) { n++; r += D[3 * z]; g += D[3 * z + 1]; b += D[3 * z + 2]; } }
    if (n > q * q * 0.75 && (!bon || bon(x, y, r / n, g / n, b / n))) { o[k] = 1; d[3 * k] = r / n; d[3 * k + 1] = g / n; d[3 * k + 2] = b / n; } else if (t || n) c[k] = 1;
  }
  return { d, o, c, lw, lh };
}

/** Pleine finesse : chaque point suit les décalages des quatre cases voisines, mélangés. */
function enFin(D, ok, cible, w, h, q, res, lw, lh, defaut) {
  const S = Float32Array.from(D);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const k = y * w + x; if (!cible[k] || ok[k]) continue;
    const X = (x + 0.5) / q - 0.5, Y = (y + 0.5) / q - 0.5, i0 = Math.floor(X), j0 = Math.floor(Y), u = X - i0, v = Y - j0; let s = 0, r = 0, g = 0, b = 0;
    for (let t = 0; t < 4; t++) {
      const i = Math.max(0, Math.min(lw - 1, i0 + (t & 1))), j = Math.max(0, Math.min(lh - 1, j0 + (t >> 1))), z = j * lw + i, P = ((t & 1) ? u : 1 - u) * ((t >> 1) ? v : 1 - v); if (P < 1e-4) continue;
      let sx = x, sy = y; if (res.dep[z] !== VIDE) { sx += Math.round(res.depR[2 * z] * q); sy += Math.round(res.depR[2 * z + 1] * q); }
      if (sx < 0 || sy < 0 || sx >= w || sy >= h) continue; const m = sy * w + sx; if (!ok[m]) continue;
      s += P; r += P * D[3 * m]; g += P * D[3 * m + 1]; b += P * D[3 * m + 2];
    }
    if (s > 0.02) { S[3 * k] = r / s; S[3 * k + 1] = g / s; S[3 * k + 2] = b / s; } else { const z = 3 * (Math.min(lh - 1, Math.floor(y / q)) * lw + Math.min(lw - 1, Math.floor(x / q))); S[3 * k] = defaut[z]; S[3 * k + 1] = defaut[z + 1]; S[3 * k + 2] = defaut[z + 2]; }
  }
  D.set(S);
}

/** Raccords sans couture : on garde les variations de chaque morceau recopié, pas son niveau, et on repart des bords connus. */
function fondre(D, ok, cible, w, h, q, o, res, lw, lh) {
  const n = lw * lh, F = new Uint8Array(n), L = new Float32Array(3 * n), u = new Float32Array(3 * n), g = [1, lw].map(() => new Float32Array(3 * n));
  for (let y = 0; y < lh; y++) for (let x = 0; x < lw; x++) { const k = y * lw + x, m = [0, 0, 0]; let s = 0, f = 0; for (let j = 0; j < q; j++) for (let i = 0; i < q; i++) { const z = (y * q + j) * w + x * q + i; if (ok[z] || cible[z]) { s++; for (let e = 0; e < 3; e++) m[e] += D[3 * z + e]; } if (cible[z] && !ok[z]) f++; } if (f) F[k] = 1; for (let e = 0; e < 3; e++) L[3 * k + e] = u[3 * k + e] = s ? Math.log(Math.max(0.01, m[e] / s)) : 0; }
  const src = (k, dx, dy) => { if (res.dep[k] === VIDE) return -1; const x = (k % lw) + Math.round(res.depR[2 * k]) + dx, y = Math.floor(k / lw) + Math.round(res.depR[2 * k + 1]) + dy; return x < 0 || y < 0 || x >= lw || y >= lh || !o[y * lw + x] ? -1 : y * lw + x; };
  [[1, 0], [0, 1]].forEach(([dx, dy], a) => { for (let y = 0; y < lh - dy; y++) for (let x = 0; x < lw - dx; x++) { const k = y * lw + x, v = k + dx + dy * lw; if (!F[k] && !F[v]) continue; const p = []; if (F[k]) p.push([src(k, 0, 0), src(k, dx, dy)]); if (F[v]) p.push([src(v, -dx, -dy), src(v, 0, 0)]); for (let e = 0; e < 3; e++) { let m = null; for (const [i, j] of p) if (i >= 0 && j >= 0) { const d = L[3 * j + e] - L[3 * i + e]; if (m === null || Math.abs(d) < Math.abs(m)) m = d; } g[a][3 * k + e] = m === null ? L[3 * v + e] - L[3 * k + e] : m; } } });
  const libre = [1, lw].map((s, a) => { const l = new Uint8Array(n); for (let k = 0; k + s < n; k++) if (F[k] || F[k + s]) for (let e = 0; e < 3; e++) if (Math.abs(L[3 * (k + s) + e] - L[3 * k + e] - g[a][3 * k + e]) > (F[k] !== F[k + s] ? 0.12 : 0.3)) l[k] = 1; return l; });      // deux matières qui se touchent ne déteignent pas l'une sur l'autre
  const pts = []; for (let k = 0; k < n; k++) if (F[k]) pts.push(k);
  for (let t = 0; t < 260; t++) for (let i = 0; i < pts.length; i++) { const k = pts[t & 1 ? pts.length - 1 - i : i], x = k % lw, y = (k / lw) | 0; const O = x && !libre[0][k - 1], E = x < lw - 1 && !libre[0][k], N_ = y && !libre[1][k - lw], S_ = y < lh - 1 && !libre[1][k], s = 0.002 + O + E + N_ + S_; for (let e = 0; e < 3; e++) { const c = 3 * k + e; let v = 0.002 * L[c]; if (O) v += u[c - 3] + g[0][c - 3]; if (E) v += u[c + 3] - g[0][c]; if (N_) v += u[c - 3 * lw] + g[1][c - 3 * lw]; if (S_) v += u[c + 3 * lw] - g[1][c]; u[c] += 1.8 * (v / s - u[c]); } }
  for (let k = 0; k < 3 * n; k++) u[k] = Math.exp(Math.max(-0.2, Math.min(0.2, u[k] - L[k])));
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const k = y * w + x; if (!cible[k] || ok[k]) continue; const X = Math.max(0, Math.min(lw - 1.001, (x + 0.5) / q - 0.5)), Y = Math.max(0, Math.min(lh - 1.001, (y + 0.5) / q - 0.5)), i = Math.floor(X), j = Math.floor(Y), a = X - i, b = Y - j, z = 3 * (j * lw + i); for (let e = 0; e < 3; e++) D[3 * k + e] *= (u[z + e] * (1 - a) + u[z + 3 + e] * a) * (1 - b) + (u[z + 3 * lw + e] * (1 - a) + u[z + 3 * lw + 3 + e] * a) * b; }
}

/**
 * Ce qu'on a le droit de recopier sur le mur : la peinture, et ce qui touche le trou (plinthe, porte), car cela peut s'y prolonger.
 * Un tableau vu en entier ne se prolonge pas. Un petit reste collé au trou est un bout de meuble
 * (sauf au ras du sol : c'est la plinthe ; et sauf s'il s'éloigne du trou : une goulotte) : on le remplit aussi.
 */
function trier(d, o, c, w, h, aire, garde, rude) {
  const loin = new Uint16Array(w * h).fill(999); for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) { let p = 0; for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) p += c[(y + j) * w + x + i]; if (p === 9) loin[y * w + x] = 0; }      // distance au vrai trou ; un trou d'un ou deux points ne compte pas
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const k = y * w + x; loin[k] = Math.min(loin[k], x ? loin[k - 1] + 1 : 999, y ? loin[k - w] + 1 : 999); } for (let y = h - 1; y >= 0; y--) for (let x = w - 1; x >= 0; x--) { const k = y * w + x; loin[k] = Math.min(loin[k], x < w - 1 ? loin[k + 1] + 1 : 999, y < h - 1 ? loin[k + w] + 1 : 999); }
  const n = w * h, autre = new Uint8Array(n), vu = new Uint8Array(n), s = Uint8Array.from(o), D8 = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]];
  for (let k = 0; k < n; k++) if (o[k] && Math.max(Math.abs(Math.log(d[3 * k])), Math.abs(Math.log(d[3 * k + 1])), Math.abs(Math.log(d[3 * k + 2]))) > 0.10 || rude[k]) autre[k] = 1;      // un calendrier, vu de loin, a la couleur moyenne du mur
  for (let k0 = 0; k0 < n; k0++) {
    if (!autre[k0] || vu[k0]) continue; const f = [k0]; vu[k0] = 1; let trait = false, touche = 0, sommet = 0, pied = h, part = 0, colle = 0, ga = w, dr = 0;
    for (let t = 0; t < f.length; t++) { const x = f[t] % w, y = (f[t] / w) | 0; sommet = Math.max(sommet, y); pied = Math.min(pied, y); if (garde[f[t]]) trait = true; part = Math.max(part, loin[f[t]]); ga = Math.min(ga, x); dr = Math.max(dr, x); if (loin[f[t]] < 4) colle++; for (const [i, j] of D8) for (const p of [1, 2]) { const X = x + p * i, Y = y + p * j, q = Y * w + X; if (X < 0 || Y < 0 || X >= w || Y >= h) continue; if (c[q]) touche++; if (autre[q] && !vu[q] && p === 1) { vu[q] = 1; f.push(q); } } }
    if (!touche || trait) for (const k of f) s[k] = 0; else if (f.length * aire < 0.03 && part < 9 && !(Math.max(dr - ga, sommet - pied) * Math.sqrt(aire) > 0.2 && colle < 0.5 * f.length) && !(pied < 4 && sommet < 0.09 * h)) for (const k of f) { s[k] = 0; o[k] = 0; c[k] = 1; }
    else for (const k of f) if (loin[k] * Math.sqrt(aire) > 0.5) s[k] = 0;      // le climatiseur au bout de sa goulotte ne se prolonge pas, lui
  }
  return s;
}

/**
 * Un trou ne peut que prolonger ce qui y entre. Un bout de tuyau posé au milieu, sans lien avec rien de pareil au bord, est une copie
 * de trop : on remet la peinture. Du plus marqué au plus pâle, pour qu'une ombre légère ne serve pas d'attache à un tuyau. La plinthe et la
 * corniche (bas, haut : rangées) sont mises à part, sinon tout ce qui les touche paraîtrait attaché. Exception : le papier peint à motifs ;
 * des taches isolées comme elle, on en voit alors partout ailleurs. o : cases vues ; res : d'où vient chaque case remplie.
 */
function sansFlottants(d, o, c, w, h, res, bas, haut) {
  const n = w * h, e = new Float32Array(n), D8 = [1, -1, w, -w, w + 1, w - 1, 1 - w, -w - 1], rempli = (k) => c[k] && !o[k] && k >= bas * w && k < (h - haut) * w, mesurer = (k) => { e[k] = Math.max(Math.abs(Math.log(d[3 * k])), Math.abs(Math.log(d[3 * k + 1])), Math.abs(Math.log(d[3 * k + 2]))); }; for (let k = 0; k < n; k++) mesurer(k);
  const voisins = (k, f) => { const x = k % w; for (const p of D8) { const q = k + p; if (q >= 0 && q < n && Math.abs((q % w) - x) < 2) f(q); } };
  const propre = new Uint8Array(n), liste = []; for (let y = 2; y < h - 2; y++) for (let x = 2; x < w - 2; x++) { let p = 1; for (let j = -2; j <= 2 && p; j++) for (let i = -2; i <= 2; i++) { const q = (y + j) * w + x + i; if (!o[q] || e[q] > 0.04) { p = 0; break; } } if (p) { propre[y * w + x] = 1; liste.push(y * w + x); } }
  // bords droits déjà vus d'un objet (porte, cadre, bas de mur peint) : au-dessus du meuble qui le cache, on a vu où il s'arrête
  const LIBRE = [-1, w, -1, h], bornes = (f, t0) => {      // [gauche, droite, bas, haut] ; LIBRE : aucun bord droit vu
    const r = [...LIBRE]; if (f.length < 60) return r;
    for (const s of [0, 1]) {
      const par = new Map(); for (const k of f) { const x = k % w, y = (k / w) | 0, u = s ? x : y, v = s ? y : x, m = par.get(u); if (!m) par.set(u, [v, v]); else { m[0] = Math.min(m[0], v); m[1] = Math.max(m[1], v); } }
      for (const bout of [0, 1]) {
        const pas = bout ? 1 : -1, max = s ? h : w, vus = []; for (const [u, m] of par) { let net = true; for (let t = 1; t <= 3 && net; t++) { const v = m[bout] + pas * t, q = s ? v * w + u : u * w + v; if (v < 0 || v >= max || !o[q] || (t > 1 && e[q] > t0)) net = false; } if (net) vus.push(m[bout]); }
        if (vus.length < 12) continue; const b = vus.sort((x, y) => x - y)[vus.length >> 1]; if (vus.filter((v) => Math.abs(v - b) <= 1).length < 0.5 * vus.length) continue;
        let plus = 0; for (const [, m] of par) if ((m[bout] - b) * pas > 2) plus++; if (plus <= 0.1 * vus.length) r[2 * s + bout] = b + pas;
      }
    }
    return r;
  };
  const BAS = 0.55; let combien = 0, graine = 7;
  for (const seuil of [0.3, 0.15, 0.07]) {
    const marque = new Int32Array(n), oter = new Uint8Array(n), taille = [0], cadres = [null], limites = [], seuls = [], force = (f) => f.reduce((a, k) => a + e[k], 0) / f.length; let no = 0, ici = 0;
    const amas = (k0, dans, t0) => { const f = [k0]; marque[k0] = ++no; for (let t = 0; t < f.length; t++) voisins(f[t], (q) => { if (!marque[q] && e[q] > t0 && dans(q)) { marque[q] = no; f.push(q); } }); return f; };
    const vue = (k) => o[k] && k >= bas * w && k < (h - haut) * w; for (let k = 0; k < n; k++) if (vue(k) && e[k] > BAS * seuil && !marque[k]) { const f = amas(k, vue, BAS * seuil); taille[no] = f.length; cadres[no] = bornes(f, BAS * seuil); if (cadres[no].some((v, z) => v !== LIBRE[z])) { const m = [0, 0, 0]; for (const i of f) for (let z = 0; z < 3; z++) m[z] += Math.log(d[3 * i + z]) / f.length; limites.push([...cadres[no], ...m]); } let touche = false; for (const i of f) voisins(i, (q) => { if (rempli(q)) touche = true; }); if (!touche) seuls.push([f.length, force(f)]); }
    for (let k = 0; k < n; k++) {
      if (!rempli(k) || e[k] <= seuil || marque[k]) continue; const f = amas(k, rempli, BAS * seuil), m = force(f);      // jusqu'au pied : un montant de porte à peine plus clair par endroits reste d'un seul tenant
      const liens = new Set();
      // l'attache : quelque chose de vu, de la même couleur, à moins de quatre cases (le bord d'un trou est souvent un peu effacé)
      for (const i of f) { const x = i % w, y = Math.floor(i / w); for (let Y = Math.max(0, y - 3); Y <= Math.min(h - 1, y + 3); Y++) for (let X = Math.max(0, x - 3); X <= Math.min(w - 1, x + 3); X++) { const q = Y * w + X; if (!o[q] || !marque[q] || liens.has(marque[q])) continue; let g = 0; for (let z = 0; z < 3; z++) g = Math.max(g, Math.abs(Math.log(d[3 * q + z] / d[3 * i + z]))); if (g < 0.05 + 0.35 * e[i]) liens.add(marque[q]); } }
      if (seuls.filter(([t, g]) => t > f.length / 2 && t < f.length * 2 && g > 0.7 * m && g < 1.4 * m).length >= 8) continue;
      const l = [...liens].filter((j) => taille[j] >= 8).map((j) => cadres[j]), hors = f.filter((i) => { const x = i % w, y = (i / w) | 0; return !l.some(([a, b, c, d]) => x >= a && x <= b && y >= c && y <= d); }); if (hors.length) { ici++; for (const i of hors) oter[i] = 1; }
    }
    if (limites.length) for (const [de, a] of [[0, bas], [h - haut, h]]) for (let y = de; y < a; y++) for (let x = 0; x < w; x++) { const k = y * w + x; if (!c[k] || o[k] || e[k] <= seuil) continue; if (limites.some((b) => (x < b[0] || x > b[1]) && [0, 1, 2].every((z) => Math.abs(Math.log(d[3 * k + z]) - b[4 + z]) < 0.25))) { oter[k] = 1; ici++; } }      // au ras du sol aussi, sous la porte
    if (!ici) continue; combien += ici;
    const l = []; for (let k = 0; k < n; k++) if (!oter[k] && rempli(k) && e[k] > 0.02 && e[k] <= seuil) { let a = false; voisins(k, (q) => { if (oter[q]) a = true; }); if (a) l.push(k); } for (const k of l) oter[k] = 1;
    const file = [], pris = new Uint8Array(n), prendre = (k) => { if (oter[k] && !pris[k]) { pris[k] = 1; file.push(k); } }; for (let k = 0; k < n; k++) if (oter[k]) { let a = false; voisins(k, (q) => { if (rempli(q) && !oter[q]) a = true; }); if (a) prendre(k); } for (let t = 0; t < file.length; t++) voisins(file[t], prendre); for (let k = 0; k < n; k++) prendre(k);
    for (const k of file) {                                                        // la peinture d'à côté, avec son grain
      let s = -1, X = 0, Y = 0; voisins(k, (q) => { if (s >= 0 || !rempli(q) || oter[q] || res.dep[q] === VIDE) return; const u = Math.round(res.depR[2 * q]), v = Math.round(res.depR[2 * q + 1]), x = (k % w) + u, y = Math.floor(k / w) + v; if (x >= 0 && y >= 0 && x < w && y < h && propre[y * w + x]) { s = y * w + x; X = u; Y = v; } });
      if (s < 0 && liste.length) { graine = (graine * 1103515245 + 12345) & 0x7fffffff; s = liste[graine % liste.length]; X = (s % w) - (k % w); Y = Math.floor(s / w) - Math.floor(k / w); }
      oter[k] = 0; for (let z = 0; z < 3; z++) d[3 * k + z] = s < 0 ? 1 : d[3 * s + z]; mesurer(k); if (s < 0) { res.dep[k] = VIDE; continue; } res.dep[k] = (Y << 16) | (X & 0xffff); res.depR[2 * k] = X; res.depR[2 * k + 1] = Y;
    }
  }
  return combien;
}

/**
 * Goulotte, câble, baguette : un trait fin et droit qui entre dans un trou s'y prolonge. S'il y rencontre un autre trait, ils font un coin.
 * mx, my : taille d'un point en mètres. Rend les points posés et ceux du trait, à ne pas effacer ensuite.
 */
function droites(D, ok, cible, w, h, mx, my) {
  const garde = new Uint8Array(w * h), bandes = [];
  for (const s of [0, 1]) for (const dir of [1, -1]) {           // s = 0 : traits couchés ; 1 : traits debout. dir : sens du prolongement
    const U = s ? h : w, V = s ? w : h, pu = s ? my : mx, pv = s ? mx : my, at = (u, v) => (s ? u * w + v : v * w + u), m = Math.round(0.1 / pu), saut = Math.round(0.02 / pu), creux = Math.round(0.03 / pu);
    const vus = Array.from({ length: V }, () => []);
    for (let v = 0; v < V; v++) for (let u = 0; u < U; u++) {
      const a = dir > 0 ? u : U - 1 - u; if (!cible[at(a, v)] || a - dir < 0 || a - dir >= U || cible[at(a - dir, v)]) continue;                // a : premier point du trou
      let t = 0; while (t < creux && a + dir * t >= 0 && a + dir * t < U && cible[at(a + dir * t, v)]) t++; if (t < creux) continue;
      const l = [[], [], []]; for (let i = saut; i < saut + m; i++) { const p = a - dir * i; if (p < 0 || p >= U) break; const k = at(p, v); if (!ok[k]) continue; for (let z = 0; z < 3; z++) l[z].push(Math.log(D[3 * k + z])); }
      const n = l[1].length; if (n < 0.9 * m) continue; const c = l.map((t) => t.sort((x, y) => x - y)[n >> 1]), g = l[1], entre = (p) => g[Math.floor((0.5 + p) * n)] - g[Math.floor((0.5 - p) * n)], e = Math.max(...c.map(Math.abs));
      vus[v].push({ a, c, e, nu: e < 0.06 && entre(0.35) < 0.08, trait: e > 0.10 && entre(0.2) < 0.10 + 0.25 * e, v });      // l'ombre d'une goulotte se perd par endroits : on juge sur le milieu des valeurs
    }
    // rangées voisines entrant dans le trou au même endroit : un trait, s'il est fin et bordé de peinture nue
    const pris = new Set(), proche = Math.round(0.08 / pu), voisin = (v, a, q) => v >= 0 && v < V && vus[v].find((x) => Math.abs(x.a - a) < proche && x[q]);
    for (let v = 0; v < V; v++) for (const r of vus[v]) {
      if (!r.trait || pris.has(r)) continue; const l = [r]; pris.add(r); for (let q = v + 1, vides = []; q < V && vides.length * pv < 0.012; q++) { const x = voisin(q, l.at(-1).a, "trait"); if (x) { for (const y of vides) if (y) l.push(y); l.push(x); pris.add(x); vides = []; } else vides.push(voisin(q, l.at(-1).a, "a")); }      // entre la goulotte et son ombre, une rangée ou deux ont la couleur du mur
      let v0 = l[0].v, v1 = l.at(-1).v; const e = (v1 - v0 + 1) * pv; if (e < 0.004 || e > 0.09 || Math.max(...l.map((x) => x.e)) < 0.2) continue; const bord = (q) => [2, 4, 6, 8, 10, 12].filter((i) => voisin(q * i > 0 ? v1 + i : v0 - i, l[0].a, "nu")).length;
      if (bord(1) < 3 || bord(-1) < 3) continue; let f = l[l.length >> 1].a, n = 0; while (f >= 0 && f < U && (cible[at(f, l[l.length >> 1].v)] || n < 2)) { n = cible[at(f, l[l.length >> 1].v)] ? 0 : n + 1; f += dir; } if (Math.abs(f - l[0].a) * pu > 1.7) f = l[0].a + dir * Math.round(1.2 / pu);
      // son ombre et son halo avec lui, jusqu'à la peinture nue
      for (const d of [-1, 1]) for (let i = 1; i * pv < 0.04; i++) { const v = (d < 0 ? v0 : v1) + d, x = v >= 0 && v < V && vus[v].find((t) => Math.abs(t.a - l[0].a) < proche && t.e > 0.02 && t.e < 0.3); if (!x) break; l.push(x); if (d < 0) v0 = v; else v1 = v; }
      bandes.push({ s, dir, l, v0, v1, a: l[l.length >> 1].a, fin: f, at, m, saut });
    }
  }
  for (const b of bandes) for (const c of bandes) if (!b.s && c.s) {      // un coin : chacun s'arrête sur l'autre
    const x = (c.v0 + c.v1) / 2, y = (b.v0 + b.v1) / 2, dans = (t, q, tol) => (q - t.a) * t.dir > -tol && (t.fin - q) * t.dir > 0; if (!dans(b, x, 0.05 / mx) || !dans(c, y, 0.05 / my)) continue;
    b.fin = b.dir > 0 ? c.v1 + 1 : c.v0 - 1; c.fin = c.dir > 0 ? b.v1 + 1 : b.v0 - 1;
  }
  const poses = []; for (const { dir, l, fin, at, m, saut, v0, v1 } of bandes) for (let v = v0; v <= v1; v++) {
    const r = l.find((x) => x.v === v) || l[0]; for (let i = 1; i < saut + m; i++) garde[at(r.a - dir * i, v)] = 1;
    for (let u = r.a; dir > 0 ? u < fin : u > fin; u += dir) { const k = at(u, v); if (k < 0 || k >= ok.length) break; if (ok[k] && !cible[k]) continue; for (let z = 0; z < 3; z++) D[3 * k + z] = Math.exp(r.c[z]); ok[k] = 1; cible[k] = 0; garde[k] = 1; poses.push(k); }
  }
  return { garde, poses, combien: bandes.length };
}

/**
 * Plinthe ou corniche : là où le mur est nu juste à côté, son profil est le même partout. On le pose sur les endroits remplis.
 * modele : le profil vu sur les murs de côté ; il sert quand le bas du mur est presque entièrement caché.
 */
function moulure(D, ok, cible, w, h, sens, bande, modele = null, mesure = false) {      // mesure : sa hauteur seulement, avant de remplir
  const Y = (y) => (sens > 0 ? y : h - 1 - y), nu = (x, vu) => { let n = 0, p = 0; for (let y = bande; y < bande * 1.5; y += 2) { const k = Y(y) * w + x; if (vu && !ok[k]) continue; n++; if (Math.max(Math.abs(D[3 * k] - 1), Math.abs(D[3 * k + 1] - 1), Math.abs(D[3 * k + 2] - 1)) < 0.09) p++; } return n > bande / 8 && p > 0.8 * n; };
  const vus = [], vides = []; for (let x = 0; x < w; x++) { let k = 0; for (let y = 0; y < bande; y += 3) if (cible[Y(y) * w + x]) k++; if (nu(x, true)) vus.push(x); if (k && nu(x, false)) { const p = vides.at(-1); if (p !== undefined && x - p > 1 && x - p < 0.015 * w) for (let i = p + 1; i < x; i++) vides.push(i); vides.push(x); } }
  const m = new Float32Array(3 * bande).fill(1), rang = (l, p) => l[Math.floor((l.length - 1) * p)]; let haut = 0, flou = 0;
  const poser = () => { if (!mesure) for (const x of vides) for (let y = 0; y < haut; y++) { const k = Y(y) * w + x; if (cible[k]) for (let z = 0; z < 3; z++) D[3 * k + z] = m[3 * y + z]; } return haut; };
  const parLesCotes = () => {
    if (!modele || !(vides.length || mesure)) return 0; haut = 0; for (let y = 0; y < bande; y++) for (let z = 0; z < 3; z++) { m[3 * y + z] = modele[3 * y + z]; if (Math.abs(m[3 * y + z] - 1) > 0.06) haut = y + 1; } if (haut < 4 || haut > 0.9 * bande) return 0;
    const e = []; for (let y = 0; y < haut; y++) for (let x = 0; x < w; x += 2) { const k = Y(y) * w + x; if (ok[k]) e.push(Math.abs(Math.log(D[3 * k + 1] / m[3 * y + 1]))); }      // ce qu'on voit du mur doit s'accorder
    return e.length > 0.01 * w * haut && rang(e.sort((a, b) => a - b), 0.5) > 0.35 ? 0 : poser();
  };
  if (vus.length < 0.04 * w || !(vides.length || mesure)) return parLesCotes();
  for (let y = 0; y < bande; y++) { const l = [[], [], []]; for (const x of vus) { const k = Y(y) * w + x; if (ok[k]) for (let z = 0; z < 3; z++) l[z].push(D[3 * k + z]); } if (l[0].length < 0.03 * w) { if (y) for (let z = 0; z < 3; z++) m[3 * y + z] = m[3 * y - 3 + z]; continue; } l.forEach((t) => t.sort((a, b) => a - b)); if (rang(l[1], 0.75) - rang(l[1], 0.25) > 0.15) flou++; for (let z = 0; z < 3; z++) m[3 * y + z] = rang(l[z], 0.5); if (Math.max(Math.abs(m[3 * y] - 1), Math.abs(m[3 * y + 1] - 1), Math.abs(m[3 * y + 2] - 1)) > 0.035) haut = y + 1; }
  return haut < 4 || haut > 0.9 * bande || flou > 0.3 * haut ? parLesCotes() : poser();
}
/** Profil du bas d'un mur de côté, près du coin, ramené à la finesse du mur du fond : [rangées × 3], ou null si on l'a trop peu vu. */
function profilCote(D, ok, w, h, z0, z1, bande, sens) {
  const m = new Float32Array(3 * bande); for (let x = 0; x < bande; x++) { const l = [[], [], []], X = sens > 0 ? x : w - 1 - x; for (let y = z0; y < z1; y++) { const k = y * w + X; if (ok[k]) for (let z = 0; z < 3; z++) l[z].push(D[3 * k + z]); } if (l[0].length < 0.12 * (z1 - z0)) return null; for (let z = 0; z < 3; z++) { l[z].sort((a, b) => a - b); m[3 * x + z] = l[z][l[z].length >> 1]; } }
  return m;
}

/** Mur : on remplit ce que les meubles cachaient. D : rapport couleur / ombre, w × h ; ok : vu ; cible : à remplir. */
export function completerDetail(D, ok, cible, w, h, { q = 4, rayon = 4, sobre = 0.5, aire = 1e-4, bande = 0.1, modeles = [null, null], mx = 0.004, my = 0.003, accroche = null } = {}) {
  const traits = droites(D, ok, cible, w, h, mx, my), { d, o, c, lw, lh } = reduire(D, ok, cible, w, h, q), avant = Uint8Array.from(o), petit = new Uint8Array(lw * lh), fort = new Uint8Array(lw * lh); for (let k = 0; k < w * h; k++) { const z = Math.floor(Math.floor(k / w) / q) * lw + Math.floor((k % w) / q); if (traits.garde[k]) petit[z] = 1; if (ok[k] && Math.abs(Math.log(D[3 * k + 1])) > 0.22) fort[z]++; }
  const source = trier(d, o, c, lw, lh, aire, petit, fort.map((n) => (n > 1 ? 1 : 0)));
  if (accroche) for (let k = 0; k < source.length; k++) if (accroche(((k % lw) + 0.5) / lw, (Math.floor(k / lw) + 0.5) / lh)) source[k] = 0;      // un climatiseur ne se recopie pas
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const z = Math.floor(y / q) * lw + Math.floor(x / q); if (avant[z] && !o[z]) { ok[y * w + x] = 0; cible[y * w + x] = 1; } }
  const res = recopier(d, o, c, lw, lh, { rayon, fenetre: 34, hasard: 0, sobre, source });
  if (!res) { for (let k = 0; k < cible.length; k++) if (cible[k]) D[3 * k] = D[3 * k + 1] = D[3 * k + 2] = 1; return { uni: true }; }
  const b = Math.round(bande * h), [bas, haut] = [1, -1].map((s, i) => { const t = moulure(D, ok, cible, w, h, s, b, modeles[i], true); return Math.ceil(t / q); }), flottants = sansFlottants(d, o, c, lw, lh, res, bas, haut); enFin(D, ok, cible, w, h, q, res, lw, lh, d); fondre(D, ok, cible, w, h, q, o, res, lw, lh);
  for (const k of traits.poses) { ok[k] = 0; cible[k] = 1; }                                     // déduit, pas vu
  return { traits: traits.combien, flottants, plinthe: moulure(D, ok, cible, w, h, 1, b, modeles[0]), corniche: moulure(D, ok, cible, w, h, -1, b, modeles[1]) };
}

/**
 * Sol, plafond et côtés : on prolonge la matière derrière l'ancien mur (lignes y < y0 = marge).
 * Trame nette : on recopie en restant sur la trame, donc les joints restent alignés. Sinon, le profil court tout droit
 * (plinthe, corniche) avec la petite texture de la surface. Sol sans trame (béton, moquette) : morceaux au hasard.
 */
export function prolonger(D, ok, cible, w, h, { q = 4, matiere, sol = false, bande, mx = 0.005, my = 0.007, coin = null, modeles = null }) {
  const { d, o, c, lw, lh } = reduire(D, ok, cible, w, h, q, (x, y, r, g, b) => matiere((x + 0.5) / lw_(w, q), (y + 0.5) / lw_(h, q)) && Math.max(Math.abs(Math.log(r)), Math.abs(Math.log(g)), Math.abs(Math.log(b))) < 0.6);
  { const b = Uint8Array.from(o), haut = premiereLigne(b, lw, lh); for (let y = haut; y < lh; y++) for (let x = 0; x < lw; x++) if (b[y * lw + x]) for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) { const X = x + i, Y = y + j; if (X >= 0 && X < lw && Y >= haut && Y < lh && !b[Y * lw + X]) { o[y * lw + x] = 0; c[y * lw + x] = 1; } } }
  let n = 0, s2 = 0; for (let k = 0; k < lw * lh; k++) if (o[k]) { n++; s2 += Math.min(0.04, (d[3 * k + 1] - 1) ** 2); }
  // un motif de côté (papier peint, faïence, lambris) couvre toute la surface ; les plis d'un rideau n'en couvrent qu'un coin
  let varie = 0, blocs = 0; for (let y = 0; y + 8 <= lh; y += 8) for (let x = 0; x + 8 <= lw; x += 8) { let m = 0, a = 0, b = 0; for (let j = y; j < y + 8; j++) for (let i = x; i < x + 8; i++) if (o[j * lw + i]) { const v = d[3 * (j * lw + i) + 1]; m++; a += v; b += v * v; } if (m < 32) continue; blocs++; if (b / m - (a / m) ** 2 > 0.0004) varie++; }
  const couvre = varie / Math.max(1, blocs);
  const infos = { cases: n, ecart: +Math.sqrt(s2 / Math.max(1, n)).toFixed(4), couvre: +couvre.toFixed(2) }, fin = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const k = y * w + x; fin[k] = ok[k] && o[Math.floor(y / q) * lw + Math.floor(x / q)] ? 1 : 0; }
  const trame = n > 400 && infos.ecart > (sol ? 0.012 : 0.035) && (sol || couvre > 0.4) ? trouverTrame(d, o, D, fin, lw, lh, q, sol, mx, my) : null;
  if (trame) infos.trame = { motif: trame.motif && [+trame.motif.fx.toFixed(2), +trame.motif.fy.toFixed(2), +trame.motif.v.toFixed(2)], joints: trame.joints.map((j) => ({ angle: +((j.ang * 180) / Math.PI).toFixed(2), cm: +(100 * j.pas).toFixed(2), force: +j.force.toFixed(2), traits: j.traits })) };
  if (trame && trame.joints.length === 2) { const p = carreler(D, ok, fin, cible, w, h, trame.joints, trame.motif && { X: trame.motif.fx * q, Y: trame.motif.fy * q, v: trame.motif.v }, mx, my); if (p) return { ...infos, ...p }; }
  if (trame && (trame.joints.length || trame.motif.v > (sol ? 0.3 : 0.45))) {
    // tous les décalages permis par la trame ; les plus ressemblants (motif qui se répète) coûtent un peu moins
    const [a, b] = trame.joints.map((j) => ({ x: j.x / q, y: j.y / q, dx: j.dx / q, dy: j.dy / q })), G = trame.motif, pas = [], mettre = (x, y, prix) => { if (y >= 2 && y < lh && Math.abs(x) < lw) pas.push({ x, y, prix: prix + 0.10 * (1 - (Math.abs(x) <= 80 && y <= 84 ? trame.lire(x, y) : 0)) + 0.02 * Math.min(1, Math.abs(x) / lw) }); };
    if (a && b) { const det = a.x * a.dy - a.y * a.dx, dt = b.x * b.dy - b.y * b.dx, P = [a.x, a.y], Q = [b.x, b.y]; if (det && dt) for (let i = -60; i <= 60; i++) for (let j = -60; j <= 60; j++) mettre(i * P[0] + j * Q[0], i * P[1] + j * Q[1], 0.01); }
    else if (a) for (let i = -60; i <= 60; i++) for (let s = -3; s <= 3; s += 0.09) mettre(i * a.x + s * a.dx, i * a.y + s * a.dy, 0.02);      // lames de parquet : libre le long des lames
    if (G && G.v > 0.3) for (let k = 1; k < 8; k++) for (let i = a ? -4 : 0; i <= (a ? 4 : 0); i++) { const u = a && (!b || Math.abs(a.x) > Math.abs(a.y)) ? a : b; mettre(k * G.fx + (i ? i * u.x : 0), k * G.fy + (i ? i * u.y : 0), i ? 0.05 : 0); }
    pas.sort((x, y) => x.prix - y.prix); infos.decalages = pas.length;
    const res = recopier(d, o, c, lw, lh, { rayon: 5, pas: pas.slice(0, 260) });
    if (res) { enFin(D, fin, cible, w, h, q, res, lw, lh, d); return infos; }
  }
  if (sol && n > 400 && infos.ecart > 0.03) { const res = recopier(d, o, c, lw, lh, { rayon: 5, fenetre: 12, hasard: 80 }); if (res) { enFin(D, fin, cible, w, h, q, res, lw, lh, d); return { ...infos, hasard: true }; } }
  // profil : à chaque hauteur, la couleur la plus courante près du mur ; la peinture dès qu'elle est présente
  const y0 = premiereLigne(ok, w, h), y1 = Math.min(h, y0 + bande), profil = new Float32Array(3 * w).fill(1), rang = (l, p) => l[Math.min(l.length - 1, Math.floor(l.length * p))];
  for (let x = 0; x < w; x++) {
    const l = [[], [], []], pe = [[], [], []]; let u = 0;
    for (let y = y0; y < y1; y += 2) { const k = y * w + x; if (!ok[k]) continue; u++; const p = matiere((x + 0.5) / w, (y + 0.5) / h) && Math.abs(Math.log(D[3 * k + 1])) < 0.15; for (let z = 0; z < 3; z++) (p ? pe : l)[z].push(D[3 * k + z]); }
    if (coin && Math.min(x, w - x) * mx > 0.13) for (let y = y0 - 2; y >= 0 && y > y0 - bande; y -= 2) { const k = y * w + x; if (!coin[k]) continue; u++; const p = Math.abs(Math.log(D[3 * k + 1])) < 0.15; for (let z = 0; z < 3; z++) (p ? pe : l)[z].push(D[3 * k + z]); }      // tout près du mur : un carton posé plus loin ne fait pas un soubassement
    const g = pe[0].length > 0.25 * u ? pe : l; if (g[0].length < Math.max(6, 0.05 / my)) { for (const [m, i] of modeles ? [[modeles[0], x], [modeles[1], w - 1 - x]] : []) if (m && 3 * i < m.length) for (let z = 0; z < 3; z++) profil[3 * x + z] = m[3 * i + z]; continue; }
    const v = g.map((t) => t.sort((a, b) => a - b)); if (g === l && rang(v[1], 0.8) / rang(v[1], 0.2) > 1.6) continue;   // trop disparate : ce n'est pas une moulure
    for (let z = 0; z < 3; z++) profil[3 * x + z] = rang(v[z], 0.5);
  }
  const haut = Math.max(8, y1 - y0);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const k = y * w + x; if (!cible[k]) continue; const e = Math.abs(y0 - y), t = e % (2 * haut), m = (y0 + (t < haut ? t : 2 * haut - 1 - t)) * w + x;
    for (let z = 0; z < 3; z++) { const v = fin[m] ? D[3 * m + z] / profil[3 * x + z] : 1; D[3 * k + z] = profil[3 * x + z] * (v > 0.94 && v < 1.06 ? v : 1); }
  }
  return { ...infos, profil: true };
}
const lw_ = (w, q) => w / q;

/* ---------- Caméra posée : une seule vue, donc des surfaces hors du champ et rien pour distinguer un meuble ---------- */

/**
 * Surface hors du champ : elle n'apparaîtra qu'une fois le mur poussé. On la suppose ordinaire, accordée à ce qu'on voit :
 * un côté ressemble à l'autre côté, ou au mur ; le plafond est clair ; le sol est un carrelage discret.
 */
function supposer(lins, E0, T, L, H, zs) {
  const S0 = E0.S;
  const pres = Math.min(1, 1.2 / zs), vue = (f) => { let n = 0, t = 0; for (let y = 0; y < T; y += 3) for (let x = 0; x < T; x += 3) { if ((f < 3 ? y : x) > pres * T) continue; t++; n += lins[f].ok[y * T + x]; } return n / t; }, dehors = [1, 2, 3, 4].filter((f) => vue(f) < 0.03);
  const bord = (f, t) => [0, 1, 2].map((q) => { let s = 0; for (let e = 0; e < 4; e++) { const d = (e + 0.5) * 0.03; s += f === 1 ? lireOmbre(S0, t, d, q) : f === 2 ? lireOmbre(S0, t, 1 - d, q) : lireOmbre(S0, f === 3 ? d : 1 - d, t, q); } return s / 4; }), lum = (c) => 0.3 * c[0] + 0.6 * c[1] + 0.1 * c[2];
  // Un mur tout en fenêtre ou en meubles ne dit pas la couleur des autres : on prend alors celle d'un côté bien vu, sinon un ton clair de l'image.
  let peinte = 0, vus = 0; for (let k = 0; k < N * N; k++) if (E0.vu[k] > 0.3) { vus++; peinte += E0.peint[k]; } const fiable = Math.max(0, Math.min(1, (peinte / Math.max(1, vus) - 0.2) / 0.25));
  const typique = (f, haut) => { const l = []; for (let y = 0; y < T; y += 5) for (let x = 0; x < T; x += 5) { const k = y * T + x; if (lins[f].ok[k] && (!f || (f < 3 ? y : x) < pres * T)) l.push([lins[f].col[3 * k], lins[f].col[3 * k + 1], lins[f].col[3 * k + 2]]); } return l.length < 200 ? null : l.sort((a, b) => lum(a) - lum(b))[Math.floor(haut * l.length)]; };
  const fade = (c, s) => c.map((v) => lum(c) + s * (v - lum(c))), secours = (f) => { const v = f > 2 && !dehors.includes(7 - f) && typique(7 - f, 0.6); return v ? fade(v, 0.8) : fade(typique(0, 0.62) || [0.3, 0.3, 0.3], 0.35).map((x) => Math.max(0.08, Math.min(0.6, x))); };
  // rapport entre un côté bien vu et le mur juste à côté de lui
  const rapport = (f) => { const l = [[], [], []]; for (let y = 0; y < T; y += 4) for (let x = Math.floor((0.02 * T) / zs); x < (0.5 * T) / zs; x += 2) { const k = y * T + x; if (lins[f].ok[k]) { const b = bord(f, (y + 0.5) / T); for (let q = 0; q < 3; q++) l[q].push(lins[f].col[3 * k + q] / Math.max(0.003, b[q])); } } return l[0].length < 60 ? null : l.map((v) => Math.max(0.5, Math.min(1.5, v.sort((a, b) => a - b)[Math.floor(v.length * 0.6)]))); };
  // un plafond blanc renvoie la couleur des murs : à moitié la leur, vue dans leur partie haute
  const reflet = [1, 1, 1]; { const l = [0, 3, 4].filter((f) => !f || !dehors.includes(f)).map((f) => { const c = [[], [], []]; for (let y = f < 3 ? 0.6 * T | 0 : 0; y < T; y += 6) for (let x = f < 3 ? 0 : (0.6 * T) | 0; x < T; x += 6) { const k = f < 3 ? y * T + x : x * T + y; if (lins[f].ok[k] && (!f || y < pres * T)) for (let q = 0; q < 3; q++) c[q].push(lins[f].col[3 * k + q]); } if (c[0].length < 60) return null; const m = c.map((v) => v.sort((a, b) => a - b)[v.length >> 1]), g = lum(m); return m.map((v) => v / g); }).filter(Boolean); if (l.length) for (let q = 0; q < 3; q++) reflet[q] = 0.5 + (0.5 * l.reduce((s, v) => s + v[q], 0)) / l.length; }
  for (const f of dehors) {
    const { col, ok } = lins[f], autre = f > 2 && !dehors.includes(7 - f) ? rapport(7 - f) : null, sec = fiable < 1 ? secours(f) : null; ok.fill(1);
    for (let t = 0; t < T; t++) {
      let b = bord(f, (t + 0.5) / T); if (sec) b = b.map((v, q) => Math.exp(fiable * Math.log(v) + (1 - fiable) * Math.log(sec[q] / (autre ? autre[q] : 1)))); const g = lum(b), c = f > 2 ? b.map((v, q) => v * (autre ? autre[q] : 0.94)) : f === 2 ? reflet.map((v) => Math.min(0.85, 1.04 * g * v)) : b.map((v, q) => 0.62 * (0.35 * v + 0.65 * g) * [1.05, 1, 0.92][q]);
      for (let s = 0; s < T; s++) { let j = 1; if (f === 1) { const u = (((t + 0.5) / T) * L) % 0.4, v = (((s + 0.5) / T) * zs) % 0.4; j = Math.min(u, 0.4 - u, v, 0.4 - v) < 0.0028 ? 0.78 : 1; } const k = 3 * (f < 3 ? s * T + t : t * T + s); for (let q = 0; q < 3; q++) col[k + q] = c[q] * j; }
    }
  }
  return dehors;
}

/** Couleur le long de la coupe (juste devant le cadre), en travers de la surface : médiane sur une douzaine de centimètres. */
function coupe(D, vu, w, y0, y1, plus = () => 0) {
  const v = new Float32Array(3 * w), ok = new Uint8Array(w);
  for (let x = 0; x < w; x++) { const l = [[], [], []], d = plus(x); for (let y = y0 + d; y < y1 + d; y++) { const k = y * w + x; if (vu(k)) for (let z = 0; z < 3; z++) l[z].push(D[3 * k + z]); } if (l[0].length < 0.3 * (y1 - y0)) continue; ok[x] = 1; for (let z = 0; z < 3; z++) v[3 * x + z] = l[z].sort((a, b) => a - b)[l[z].length >> 1]; }
  return { v, ok };
}
/**
 * Sol ou plafond vu d'une seule place : ce qui est posé contre la coupe (vêtement, sac, bout de tapis) n'est pas la surface à prolonger.
 * On l'oublie s'il est bien plus sombre, ou plus clair, que le reste, ou s'il s'arrête quelques centimètres plus loin.
 */
function sansObjets({ col, ok }, T, L, zs) {
  const n = 96, pz = zs / T, h = Math.min(T, Math.round(0.95 / pz)), hz = Math.max(1, Math.round(0.02 / pz)), nz = Math.floor(h / hz), P = new Float32Array(3 * n * nz), vu = new Uint8Array(n * nz), med = (l) => l.sort((a, b) => a - b)[l.length >> 1], faux = new Uint8Array(n * nz);
  for (let j = 0; j < nz; j++) for (let i = 0; i < n; i++) { let u = 0; const m = [0, 0, 0]; for (let y = j * hz; y < (j + 1) * hz; y++) for (let x = Math.floor((i * T) / n); x < Math.floor(((i + 1) * T) / n); x += 2) { const k = y * T + x; if (ok[k]) { u++; for (let z = 0; z < 3; z++) m[z] += col[3 * k + z]; } } if (u < 3) continue; vu[j * n + i] = 1; for (let z = 0; z < 3; z++) P[3 * (j * n + i) + z] = Math.log(m[z] / u + 0.004); }
  const tous = []; for (let k = 0; k < n * nz; k++) if (vu[k]) tous.push(P[3 * k + 1]); if (tous.length < 0.2 * n * nz) return 0; const m = med(tous), a = Math.round(0.25 / pz / hz), b = Math.round(0.42 / pz / hz);
  for (let i = 0; i < n; i++) {
    const ref = [0, 1, 2].map((z) => { const l = []; for (let j = a; j < nz; j++) if (vu[j * n + i] && Math.abs(P[3 * (j * n + i) + 1] - m) < 0.9) l.push(P[3 * (j * n + i) + z]); return l.length > 0.3 * (nz - a) ? med(l) : null; });
    for (let j = 0; j < nz; j++) { const k = j * n + i; if (vu[k] && (Math.abs(P[3 * k + 1] - m) > 0.9 || (ref[0] !== null && j < b && [0, 1, 2].some((z) => Math.abs(P[3 * k + z] - ref[z]) > 0.35)))) faux[k] = 1; }
  }
  let t = 0, u = 0; for (let k = 0; k < n * b; k++) if (vu[k]) { u++; t += faux[k]; } if (!t || t > 0.75 * u) return 0;
  for (let j = 0; j < nz; j++) for (let i = 0; i < n; i++) { let f = 0; for (let y = -1; y <= 1; y++) for (let x = -1; x <= 1; x++) if (j + y >= 0 && j + y < nz && i + x >= 0 && i + x < n) f |= faux[(j + y) * n + i + x]; if (f) for (let y = j * hz; y < (j + 1) * hz; y++) for (let x = Math.floor((i * T) / n); x < Math.floor(((i + 1) * T) / n); x++) ok[y * T + x] = 0; }
  return +(t / u).toFixed(2);
}
/** Côtés : sous la plinthe, quelques centimètres bien plus sombres sont le bord du sol ou d'un objet posé là, pas le mur. */
function sansFente(p, w, mx) {
  const l = (x) => Math.log(Math.max(0.01, p.v[3 * x + 1])), n = Math.round(0.03 / mx); let b = 0; for (let x = Math.round(0.055 / mx); x > 0 && !b; x--) if (p.ok[x] && p.ok[x + n] && l(x) < l(x + n) - 0.6 && l(x + n) > l(x + 2 * n) - 0.4) b = x + n;
  return b;
}
/**
 * Ce qui traverse le cadre (étagère, rideau, tapis, plinthe) s'allonge avec la pièce, sans couture aux deux bouts.
 * partiel : la matière posée (carrelage, papier peint) reste, sauf là où la coupe montre nettement autre chose.
 */
function etirer(D, ok, cible, w, h, yc, y0, y1, p, mx, partiel, loin) {
  const W = new Float32Array(w), log = Math.log, n0 = Math.max(0, yc - (y1 - y0)), ecart = (a, b, x, d = 0) => Math.max(...[0, 1, 2].map((z) => Math.abs(log(Math.max(0.01, a[3 * x + z])) - log(Math.max(0.01, b[3 * x + z])) - d)));
  const q = coupe(D, () => true, w, n0, yc), l = []; for (let x = 0; x < w; x += 2) if (p.ok[x]) l.push(log(Math.max(0.01, p.v[3 * x + 1])) - log(Math.max(0.01, q.v[3 * x + 1]))); const niveau = l.length > 0.1 * w ? Math.max(-0.35, Math.min(0.35, l.sort((a, b) => a - b)[l.length >> 1])) : 0, g = Math.exp(niveau);
  if (partiel) for (let k = 0; k < w * h; k++) if (cible[k]) for (let z = 0; z < 3; z++) D[3 * k + z] *= g;                                  // même clarté que le sol à la coupe
  // une chose isolée (lampe, panneau, pot) qui se trouve là par hasard ne s'allonge pas ; une plinthe, une étagère, un tapis continuent au-delà
  const court = Uint8Array.from({ length: w }, (_, x) => (p.ok[x] && loin.ok[x] && ecart(p.v, q.v, x, niveau) > 0.17 && ecart(p.v, loin.v, x) > 0.2 ? 1 : 0));
  if (!partiel) { for (let x = 0; x < w; x++) W[x] = p.ok[x] && !court[x] ? 1 : 0; } else {
    const autre = Uint8Array.from({ length: w }, (_, x) => (p.ok[x] && !court[x] && ecart(p.v, q.v, x, niveau) > 0.17 ? 1 : 0)), trou = Math.round(0.012 / mx), min = 0.03 / mx;
    for (let x = 0, a = -1, vide = 0; x <= w; x++) { if (x < w && autre[x]) { if (a < 0) a = x; vide = 0; } else if (a >= 0 && (x === w || ++vide > trou)) { const b = x - vide; if (b - a >= min) for (let i = Math.max(0, a - 2); i < Math.min(w, b + 3); i++) if (p.ok[i]) W[i] = 1; a = -1; vide = 0; } }
  }
  const lisse = Float32Array.from(W, (v, x) => (p.ok[x] && !court[x] ? (v + (W[x - 1] ?? v) + (W[x + 1] ?? v)) / 3 : 0)), haut = Math.max(8, Math.min(h - y1 - 1, 3 * (y1 - y0))); let part = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const k = y * w + x, a = lisse[x]; if (!cible[k] || !a) continue; const t = Math.abs(yc - y) % (2 * haut), m = (y1 + (t < haut ? t : 2 * haut - 1 - t)) * w + x;
    for (let z = 0; z < 3; z++) { const c = p.v[3 * x + z], v = ok[m] ? D[3 * m + z] / c : 1; D[3 * k + z] += a * (c * (v > 0.94 && v < 1.06 ? v : 1) - D[3 * k + z]); }
  }
  for (const v of W) part += v / w; return +part.toFixed(2);
}

/**
 * L'ancien coin laisse une trace dans la partie qui reste filmée : fente au plafond, corniche, haut du mur vu de biais parce qu'il
 * n'est pas d'équerre. Pour chaque surface, tranche par tranche le long du mur : à quelle distance (m) cette trace s'arrête.
 */
function traces(lins, E, T, zs, marge, cadre) {
  const P = zs / T, bords = [new Float32Array(N).fill(marge)], a0 = Math.round(0.2 / P), a1 = Math.round(0.45 / P), lg = T / N;
  for (let f = 1; f < 5; f++) {
    const { col, ok } = lins[f], S = E[f].S, cote = f > 2, brut = new Float32Array(N).fill(-1);
    for (let s = 0; s < N; s++) {
      const point = cadre ? cadre.point[f][s] : 0, p1 = Math.round(Math.max(0.01, 1.3 * point) / P), p2 = Math.round(Math.max(0.03, 3.3 * point) / P) + 1, loin = Math.round((f === 1 && !cadre ? 0.1 : 0.17) / P);      // point : profondeur couverte par un point de l'image
      const C = []; for (let z = 0; z <= a1; z++) {
        const m = [0, 0, 0]; let n = 0; for (let i = Math.floor(s * lg); i < Math.floor((s + 1) * lg); i++) { const k = cote ? i * T + z : z * T + i; if (!ok[k]) continue; n++; for (let c = 0; c < 3; c++) m[c] += col[3 * k + c]; }
        const a = (z + 0.5) / T, b = (s + 0.5) / N; C.push(n > 0.4 * lg ? m.map((v, c) => Math.log((v / n + 0.004) / (lireOmbre(S, cote ? a : b, cote ? b : a, c) + 0.004))) : null);
      }
      const R = C.slice(a0).filter(Boolean); if (R.length < 0.3 * (a1 - a0)) continue; const grain = [0, 1, 2].map((c) => { const l = R.map((v) => v[c]).sort((x, y) => x - y); return l[Math.floor(0.75 * l.length)] - l[Math.floor(0.25 * l.length)]; });
      // un bord net : la rangée ne ressemble pas à celles qui la suivent de 1 à 3 cm. Un dégradé d'ombre, lui, passe
      const autre = (z) => { if (!C[z]) return false; const l = C.slice(z + p1, z + p2).filter(Boolean); return l.length > 2 && [0, 1, 2].some((c) => Math.abs(C[z][c] - l.reduce((a, v) => a + v[c], 0) / l.length) > Math.max(0.1, 2.5 * grain[c])); };
      let z = loin; while (z > 1 && !(autre(z) && autre(z - 1))) z--; brut[s] = z > 1 && z < loin ? (z + 1) * P : 0;
      // caméra posée : au ras du cadre, l'ombre des meubles et le flou de l'image assombrissent la surface ; la suite se règle sur ce qui vient juste après
      if (cadre) { const moy = (v) => (v[0] + v[1] + v[2]) / 3, l = C.slice(Math.round(0.12 / P), Math.round(0.3 / P)).filter(Boolean).map(moy).sort((x, y) => x - y), ref = l[l.length >> 1]; let y = Math.round(0.15 / P); while (y > 1 && !(C[y] && moy(C[y]) < ref - 0.07)) y--; if (y > 1) brut[s] = Math.max(brut[s], (y + 1) * P); }
    }
    // une trace court le long du mur : un repère isolé (carreau, prise) n'en est pas une ; entre deux morceaux sûrs, elle se poursuit
    const sur = brut.map((v, s) => { if (v <= 0) return 0; let n = 0; for (let i = Math.max(0, s - 4); i <= Math.min(N - 1, s + 4); i++) if (i !== s && brut[i] > 0 && Math.abs(brut[i] - v) < 0.03) n++; return n >= 3 ? v : 0; }), plein = Float32Array.from(sur);
    for (let s = 0; s < N; s++) if (!sur[s]) { let g = s, d = s; while (g >= 0 && !sur[g]) g--; while (d < N && !sur[d]) d++; if (g >= 0 && d < N && d - g < 12) plein[s] = sur[g] + ((sur[d] - sur[g]) * (s - g)) / (d - g); else if (g >= 0 && s - g < 5) plein[s] = sur[g]; else if (d < N && d - s < 5) plein[s] = sur[d]; }
    // téléphone en main : sa place est connue à quelques millimètres, mais sur un plafond vu de biais la trace glisse alors de plusieurs centimètres d'une image à l'autre
    const l = cadre ? 1 : 5, large = plein.map((_, s) => Math.max(...plein.slice(Math.max(0, s - l), s + l + 1)));
    bords.push(large.map((_, s) => { const v = (large[Math.max(0, s - 1)] + 2 * large[s] + large[Math.min(N - 1, s + 1)]) / 4; return Math.max(marge, v + 0.012 + (cadre || v < 0.03 ? 0 : 0.008 + Math.min(0.02, 0.25 * v))); }));
  }
  return bords;
}

/**
 * Sol resté caché par un meuble pendant tout le relevé : l'eau, qui plie le regard, peut le montrer. On y retourne, colonne par colonne,
 * le sol vu juste à côté, derrière le trou ou devant : du côté où c'est bien du sol, pas le bas d'un autre meuble. Le meuble a bavé
 * tout autour de lui sur le sol relevé : on refait aussi ces quelques centimètres.
 */
function inventerSol(D, ok, cible, w, h, mx, my, matiere) {
  const n = w * h, vide = new Uint8Array(n), pres = new Uint8Array(n), fait = new Uint8Array(n), lx = 0.12 / mx, ly = 0.12 / my, ex = Math.round(0.08 / mx), ey = Math.round(0.08 / my), nu = (k) => !ok[k] && !cible[k];
  // les grands trous seulement
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { if (!nu(y * w + x)) continue; const a = x; while (x < w && nu(y * w + x)) x++; if (x - a >= lx) for (let i = a; i < x; i++) vide[y * w + i] = 1; }
  for (let x = 0; x < w; x++) for (let y = 0; y < h; y++) { if (!vide[y * w + x]) continue; const a = y; while (y < h && vide[y * w + x]) y++; if (y - a < ly) for (let i = a; i < y; i++) vide[i * w + x] = 0; }
  for (let y = 0; y < h; y++) for (let x = 0, d = 1e9; x < w; x++) { d = vide[y * w + x] ? 0 : d + 1; if (d <= ex) for (let i = Math.max(0, x - (d ? 0 : ex)); i <= x; i++) pres[y * w + i] = 1; }
  for (let x = 0; x < w; x++) { let d = 1e9; for (let y = 0; y < h; y++) { d = pres[y * w + x] === 1 ? 0 : d + 1; if (d && d <= ey) pres[y * w + x] = 2; } d = 1e9; for (let y = h - 1; y >= 0; y--) { d = pres[y * w + x] === 1 ? 0 : d + 1; if (d && d <= ey) pres[y * w + x] = 2; } }
  const trou = (k) => !cible[k] && (!ok[k] || pres[k] > 0), bande = Math.round(0.16 / my);
  // clarté moyenne à 8 cm de part et d'autre : la bande recopiée peut porter l'ombre d'un meuble, qui se répéterait en vagues
  const som = new Float64Array((w + 1) * h), nb = new Uint32Array((w + 1) * h); for (let y = 0; y < h; y++) for (let x = 0, i = y * (w + 1); x < w; x++, i++) { const k = y * w + x, t = trou(k); som[i + 1] = som[i] + (t ? 0 : D[3 * k] + D[3 * k + 1] + D[3 * k + 2]); nb[i + 1] = nb[i] + (t ? 0 : 1); }
  const clair = (x, y) => { const a = y * (w + 1) + Math.max(0, x - ex), b = y * (w + 1) + Math.min(w, x + ex + 1); return (som[b] - som[a]) / Math.max(1, nb[b] - nb[a]); };
  for (let x = 0; x < w; x++) for (let y = 0, b = 0; y < h; y++) {
    if (!trou(y * w + x)) continue; const a = y; while (y < h && trou(y * w + x)) y++; let c = y; while (c < h && c - y < bande && !trou(c * w + x)) c++;
    const av = Math.min(a - b, bande), ap = c - y, sol = (de, n) => { if (n < 8) return -1; let v = 0; for (let i = 0; i < n; i++) if (matiere((x + 0.5) / w, (de + i + 0.5) / h)) v++; return v / n; }, sa = sol(a - av, av), sp = sol(y, ap), avant = sa >= sp - 0.1, p = avant ? av : ap; b = y; if (Math.max(sa, sp) < 0) continue;
    const ligne = (m) => (avant ? a - 1 - m : y + m), e0 = (clair(x, ligne(0)) + clair(x, ligne(1)) + clair(x, ligne(2))) / 3, egal = Array.from({ length: p }, (_, m) => Math.max(0.5, Math.min(3, e0 / clair(x, ligne(m)))));
    for (let i = a; i < y; i++) { const t = (avant ? i - a : y - 1 - i) % (2 * p), m = t < p ? t : 2 * p - 1 - t, k = i * w + x, j = ligne(m) * w + x; for (let q = 0; q < 3; q++) D[3 * k + q] = D[3 * j + q] * egal[m]; fait[k] = 1; }
  }
  return fait;
}

/** Tout le travail, pour les cinq surfaces. */
export function completer({ T, TD, R, faces, rejets, relief, second, L, H, zs, ze, marge, reculs, cadre = null }) {
  const t0 = Date.now(), infos = [], ms = {}, noter = (nom, t) => (ms[nom] = Date.now() - t);
  const lins = faces.map((rgba) => {
    const col = new Float32Array(T * T * 3), ok = new Uint8Array(T * T);
    for (let k = 0; k < T * T; k++) { col[3 * k] = enLin[rgba[4 * k]]; col[3 * k + 1] = enLin[rgba[4 * k + 1]]; col[3 * k + 2] = enLin[rgba[4 * k + 2]]; ok[k] = rgba[4 * k + 3] > 100 ? 1 : 0; }
    return { col, ok };
  });
  // mur : un pied de lampe, une feuille se déplacent devant lui d'une vue à l'autre. Là où leur couleur l'emporte, les endroits
  // voisins les ont vus passer aussi (seconde couleur) : on refait. Un clou, une fente ne laissent presque rien autour d'eux.
  const mobile = new Uint16Array(R * R); if (second) {
    const d = faces[0], ok = lins[0].ok, l = Math.round((0.25 * T) / L), faux = [], de = (a, i, b, j) => Math.abs(a[4 * i] - b[4 * j]) + Math.abs(a[4 * i + 1] - b[4 * j + 1]) + Math.abs(a[4 * i + 2] - b[4 * j + 2]), pareil = (a, i, b, j) => de(a, i, b, j) < 48;
    // au bord d'une chose fixe, les deux couleurs se mélangent aussi : la seconde est alors celle du voisin immédiat
    const pres_ = [[2, 0], [-2, 0], [0, 2], [0, -2], [0, 4], [0, -4]], large = [...pres_, ...[4, 6, 9, 13].flatMap((t) => [[t, 0], [-t, 0], [0, t], [0, -t]])], bordure = (q, l = pres_) => { for (const [i, j] of l) { const x = (q % T) + i, y = ((q / T) | 0) + j; if (x >= 0 && y >= 0 && x < T && y < T && pareil(second, q, d, y * T + x)) return true; } return false; };
    const compter = (k, seuil, min = 0.025) => { const x = k % T, y = (k / T) | 0; let n = 0;
      for (const s of [-1, 1]) { let i = x + s, t = 0, rate = 0; while (i >= 0 && i < T && t < l && ok[y * T + i] && pareil(d, k, d, y * T + i)) { i += s; t++; } for (; i >= 0 && i < T && t < l && rate < 2; i += s, t++) { const q = y * T + i; if (ok[q] && second[4 * q + 3] > 130 && de(d, k, second, q) < seuil) { rate = 0; if (!bordure(q)) n++; } else rate++; } }
      return (n * L) / T > min; };
    // ce qui distingue ce point du mur autour de lui : une prise presque de la couleur du mur demande plus de finesse
    const contraste = (k) => { const x = k % T, y = (k / T) | 0, v = []; for (let t = -8; t <= 8; t++) { const i = x + Math.round((t * l) / 8); if (i >= 0 && i < T && ok[y * T + i]) { const q = 4 * (y * T + i); v.push([d[q] + d[q + 1] + d[q + 2], y * T + i]); } } v.sort((a, b) => a[0] - b[0]); return v.length ? de(d, k, d, v[v.length >> 1][1]) : 999; };
    for (let k = 0; k < T * T; k++) { if (!ok[k] || d[4 * k + 3] > 250 || !compter(k, 48)) continue; const c = contraste(k); if (c > 120 || compter(k, 0.4 * c)) faux.push(k); }
    // un trait sûr par endroits se poursuit là où ses traces sont plus rares : on l'enlève en entier, pas en pointillés
    ms.surs = faux.length; { const vu = new Uint8Array(T * T); for (const k of faux) vu[k] = 1; for (let t = 0; t < faux.length; t++) { const k = faux[t], x = k % T, y = (k / T) | 0; for (let j = -3; j <= 3; j++) for (let i = -1; i <= 1; i++) { const X = x + i, Y = y + j, q = Y * T + X; if (X < 0 || Y < 0 || X >= T || Y >= T || vu[q]) continue; vu[q] = 1; if (ok[q] && d[4 * q + 3] <= 254 && pareil(d, k, d, q) && compter(q, 48, 0.008)) faux.push(q); } } }
    // quelqu'un ou quelque chose est passé devant pendant le relevé ? Une fente de porte vue tantôt sombre, tantôt claire n'en est pas un : trop fine, et rien de mesuré devant
    const passe = new Uint8Array(T * T); for (let k = 0; k < T * T; k++) if (ok[k] && second[4 * k + 3] > 136 && !pareil(second, k, d, k) && !bordure(k, large)) passe[k] = 1;
    const frole = new Uint8Array(R * R); if (rejets) for (let y = 0; y < R; y++) for (let x = 0; x < R; x++) for (let j = -2; j <= 2 && !frole[y * R + x]; j++) for (let i = -2; i <= 2; i++) if (x + i >= 0 && y + j >= 0 && x + i < R && y + j < R && rejets[4 * ((y + j) * R + x + i) + 3] > 2) { frole[y * R + x] = 1; break; }
    for (let k = 4 * T; k < T * T - 4 * T; k++) { if (!passe[k]) continue; const c = Math.floor((Math.floor(k / T) * R) / T) * R + Math.floor(((k % T) * R) / T); if (frole[c] || (passe[k - 3] && passe[k + 3] && passe[k - 3 * T] && passe[k + 3 * T])) mobile[c]++; }
    for (const k of faux) { const x = k % T, y = (k / T) | 0; for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) if (x + i >= 0 && x + i < T && y + j >= 0 && y + j < T) ok[(y + j) * T + x + i] = 0; } ms.deplaces = faux.length;
  }
  // la peinture d'une surface à prolonger est celle qu'on voit près du mur
  let t = Date.now(); const pres = (f) => (f === 0 ? null : (a, b) => 1 / (1 + (((f < 3 ? b : a) * zs) / 0.8) ** 2)), E0 = cadre && eclairage(lins[0].col, lins[0].ok, T, null), supposees = cadre ? supposer(lins, E0, T, L, H, zs) : [], E = lins.map(({ col, ok }, f) => (f === 0 && E0) || eclairage(col, ok, T, pres(f)));
  // un petit reste sombre, seul sur la peinture, là où une autre place a montré la peinture : encore un bout de pied de lampe
  if (second) {
    const d = faces[0], ok = lins[0].ok, vu = new Uint8Array(T * T), S3 = (a, k) => a[4 * k] + a[4 * k + 1] + a[4 * k + 2], sombre = (k) => ok[k] && second[4 * k + 3] > 129 && S3(d, k) < 0.5 * S3(second, k);
    const lx = (0.035 * T) / L, ly = (0.14 * T) / H, peint = (k) => E[0].peint[Math.floor((Math.floor(k / T) * N) / T) * N + Math.floor(((k % T) * N) / T)] > 0.5; ms.restes = 0;
    for (let s = 0; s < T * T; s++) {
      if (vu[s] || !sombre(s)) continue; const f = [s]; vu[s] = 1; let x0 = T, x1 = 0, y0 = T, y1 = 0, seul = 0;
      for (let t = 0; t < f.length; t++) { const x = f[t] % T, y = (f[t] / T) | 0; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) { const X = x + i, Y = y + j, q = Y * T + X; if (X >= 0 && Y >= 0 && X < T && Y < T && !vu[q] && sombre(q)) { vu[q] = 1; f.push(q); } } }
      if (x1 - x0 > lx || y1 - y0 > ly || !f.every(peint)) continue;
      for (let y = y0; y <= y1; y++) if ([x0 - 4, x1 + 4].every((x) => { const q = 4 * (y * T + x); return x >= 0 && x < T && d[q + 3] > 100 && [0, 1, 2].every((z) => Math.abs(d[q + z] - second[4 * s + z]) < 30); })) seul++; if (seul < 0.7 * (y1 - y0 + 1)) continue;      // la peinture des deux côtés
      ms.restes += f.length; for (const k of f) for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) { const X = (k % T) + i, Y = ((k / T) | 0) + j; if (X >= 0 && Y >= 0 && X < T && Y < T) ok[Y * T + X] = 0; }
    }
  }
  // couleurs moyennes du mur à la finesse des rejets, puis meubles plaqués
  const mm = new Uint8Array(R * R * 4), p = T / R;
  for (let j = 0; j < R; j++) for (let i = 0; i < R; i++) {
    let n = 0, tot = 0; const c = [0, 0, 0], ok = lins[0].ok;
    for (let y = Math.floor(j * p); y < (j + 1) * p; y++) for (let x = Math.floor(i * p); x < (i + 1) * p; x++) { tot++; const k = y * T + x; if (ok[k]) { n++; for (let q = 0; q < 3; q++) c[q] += faces[0][4 * k + q]; } }
    const k = 4 * (j * R + i); if (n) for (let q = 0; q < 3; q++) mm[k + q] = c[q] / n; mm[k + 3] = (255 * n) / tot;
  }
  const stable = new Float32Array(R * R); for (let j = 0; j < R; j++) for (let i = 0; i < R; i++) { let n = 0, u = 0; for (let y = Math.floor(j * p); y < (j + 1) * p; y++) for (let x = Math.floor(i * p); x < (i + 1) * p; x++) { const a = faces[0][4 * (y * T + x) + 3]; if (a > 100) { u++; if (a > 248) n++; } } stable[j * R + i] = u ? n / u : 0; }
  const plaques = rejets ? meublesPlaques(mm, rejets, relief, R, E[0].S, L, H, stable) : new Uint8Array(R * R);
  if (rejets && plaques.fixes.length) { const { ok, col } = lins[0]; for (let y = 0; y < T; y++) for (let x = 0; x < T; x++) { const k = y * T + x; if (ok[k]) continue; const q = 4 * (Math.floor((y * R) / T) * R + Math.floor((x * R) / T)); if (plaques.fixe[q] && rejets[q + 3] > 100) { ok[k] = 1; for (let z = 0; z < 3; z++) col[3 * k + z] = enLin[rejets[q + z]]; } } }
  // couleur des meubles devant chaque endroit caché du mur : à l'image, elle départage meuble et mur jamais vu
  const voile = new Uint8Array(R * R * 4); if (rejets) { for (let k = 0; k < R * R; k++) if (plaques.coeur[k]) { const s = rejets[4 * k + 3] > 76 ? rejets : mm; if (s === rejets && relief[4 * k + 2] < 13) continue; /* jamais vu qu'au ras du meuble : couleur inconnue, les voisins la donnent */ for (let q = 0; q < 3; q++) voile[4 * k + q] = s[4 * k + q]; } for (let k = 0; k < R * R; k++) voile[4 * k + 3] = plaques[k] ? 255 : mobile[k] > 0.15 * (T / R) ** 2 ? 110 : 0; for (let e = 0; e < 6; e++) { const v = Uint8Array.from(voile); for (let y = 0; y < R; y++) for (let x = 0; x < R; x++) { const k = 4 * (y * R + x); if (v[k] || v[k + 1] || v[k + 2]) continue; for (const [i, j] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const z = 4 * ((y + j) * R + x + i); if (x + i >= 0 && x + i < R && y + j >= 0 && y + j < R && (v[z] || v[z + 1] || v[z + 2])) { voile[k] = v[z]; voile[k + 1] = v[z + 1]; voile[k + 2] = v[z + 2]; break; } } } } }
  if (rejets) { const { ok, col } = lins[0]; for (let y = 0; y < T; y++) for (let x = 0; x < T; x++) if (plaques[Math.min(R - 1, Math.floor((y * R) / T)) * R + Math.min(R - 1, Math.floor((x * R) / T))]) ok[y * T + x] = 0; E[0] = eclairage(col, ok, T, null); }
  noter("separation", t);
  // on rogne le bord des zones vues : c'est là que les meubles bavent
  for (const { ok } of lins) { const c = Uint8Array.from(ok); for (let y = 0; y < T; y++) for (let x = 0; x < T; x++) if (c[y * T + x]) for (const [a, b] of [[3, 0], [-3, 0], [0, 3], [0, -3]]) { const X = x + a, Y = y + b; if (X >= 0 && Y >= 0 && X < T && Y < T && !c[Y * T + X]) { ok[y * T + x] = 0; break; } } }

  if (rejets) ms.ombres = ombresProches(lins[0].col, lins[0].ok, T, E[0].S, L, H);
  const bords = traces(lins, E, T, zs, marge, cadre); ms.traces = bords.slice(1).map((b) => +(100 * Math.max(...b)).toFixed(1));
  // caméra posée : la lumière d'une surface se lit après la trace, pas dans l'ombre des meubles
  if (cadre) for (let f = 1; f < 5; f++) { if (supposees.includes(f)) continue; const { col, ok } = lins[f]; if (f < 3) (ms.objets ||= []).push(sansObjets(lins[f], T, L, zs)); for (let s = 0; s < T; s++) { const m = Math.min(T, Math.ceil((bords[f][((s * N) / T) | 0] * T) / zs)); for (let z = 0; z < m; z++) ok[f > 2 ? s * T + z : z * T + s] = 0; } E[f] = eclairage(col, ok, T, pres(f)); }
  t = Date.now(); const sortie = [], w = TD, h = TD, f_ = h / (zs + ze), bande = 0.24 / H, modeles = [null, null];
  // les côtés d'abord, le mieux vu en premier : sa plinthe renseigne sur celle de l'autre côté et du mur
  const zCoin = cadre && cadre.avance > 0.15 ? 0.03 : 0.3, yc = Math.round(ze * f_), yb = [Math.round((ze + 0.02) * f_), Math.round((ze + 0.14) * f_)];      // cadre devant les meubles : pas d'ombre de coin à écarter
  const pied = (f) => { let n = 0; for (let y = 0; y < (0.12 * T) / H; y++) for (let x = Math.floor((marge * T) / zs); x < (1.4 * T) / zs; x++) n += lins[f].ok[y * T + x]; return n; };
  for (const f of [...(pied(4) > pied(3) ? [4, 3] : [3, 4]), 1, 2, 0]) {
    const t1 = Date.now(), { col, ok } = lins[f], S = E[f].S, cote = f >= 3, D = new Float32Array(w * h * 3), K = new Uint8Array(w * h), C = new Uint8Array(w * h), coin = new Uint8Array(w * h);
    // repère commun : x = travers, y = profondeur z (y = 0 au fond de l'ajout), sauf le mur
    for (let y = 0; y < h; y++) {
      const z = ((y + 0.5) / h) * (zs + ze) - ze;
      for (let x = 0; x < w; x++) {
        const k = y * w + x; let a, b;
        if (f === 0) { a = (x + 0.5) / w; b = (y + 0.5) / h; } else { const b0 = bords[f][((x + 0.5) * N / w) | 0]; C[k] = z < Math.max(zCoin, b0) ? 1 : 0; if (z < b0) continue; if (cote) { a = z / zs; b = (x + 0.5) / w; } else { a = (x + 0.5) / w; b = z / zs; } }
        const m = Math.min(T - 1, Math.floor(b * T)) * T + Math.min(T - 1, Math.floor(a * T));
        if (ok[m]) {
          K[k] = C[k] && f ? 0 : 1; coin[k] = 1 - K[k];                       // coin : vu, mais dans l'ombre de l'ancien coin
          const gx = Math.max(0, Math.min(T - 1.001, a * T - 0.5)), gy = Math.max(0, Math.min(T - 1.001, b * T - 0.5)), i = Math.floor(gx), j = Math.floor(gy), u = gx - i, v = gy - j; let s = 0, r = 0, g = 0, bl = 0;
          for (let e = 0; e < 4; e++) { const q = (j + (e >> 1)) * T + i + (e & 1); if (!ok[q]) continue; const P = ((e & 1) ? u : 1 - u) * ((e >> 1) ? v : 1 - v); s += P; r += P * col[3 * q]; g += P * col[3 * q + 1]; bl += P * col[3 * q + 2]; }
          if (s < 1e-3) { s = 1; r = col[3 * m]; g = col[3 * m + 1]; bl = col[3 * m + 2]; }
          D[3 * k] = Math.max(0.01, Math.min(4, r / s / lireOmbre(S, a, b, 0))); D[3 * k + 1] = Math.max(0.01, Math.min(4, g / s / lireOmbre(S, a, b, 1))); D[3 * k + 2] = Math.max(0.01, Math.min(4, bl / s / lireOmbre(S, a, b, 2)));
        } else if (f === 0) C[k] = 1;
      }
    }
    const peint = E[f].peint, matiere = (x, y) => { const z = y * (zs + ze) - ze, a = cote ? z / zs : x, b = cote ? x : z / zs; if (z < bords[f][Math.min(N - 1, Math.floor(x * N))]) return false; return peint[Math.min(N - 1, Math.floor(b * N)) * N + Math.min(N - 1, Math.floor(a * N))] > 0.35; };
    if (cote) [1, -1].forEach((s, i) => { const y0 = Math.floor((ze + marge + 0.05) * f_), p = profilCote(D, K, w, h, y0, Math.floor((ze + 1.3) * f_), Math.round(bande * h), s); if (p && !modeles[i]) modeles[i] = p; });
    const tranche = cadre && f ? coupe(D, (k) => K[k] || coin[k], w, ...yb, (x) => Math.round(Math.max(0, bords[f][((x + 0.5) * N / w) | 0] - 0.02) * f_)) : null, plusLoin = cadre && f ? coupe(D, (k) => K[k] || coin[k], w, Math.round((ze + 0.25) * f_), Math.round((ze + 0.5) * f_)) : null; let fente = tranche && cote ? sansFente(tranche, w, H / w) : 0;
    const inf = f === 0 ? completerDetail(D, K, C, w, h, { aire: (16 * L * H) / w / h, bande, modeles, mx: L / w, my: H / h, accroche: plaques.fixe ? (a, b) => plaques.fixe[4 * (Math.floor(b * R) * R + Math.floor(a * R))] : null }) : prolonger(D, K, C, w, h, { matiere, sol: f === 1, bande: Math.round(1.1 * f_), mx: (cote ? H : L) / w, my: (zs + ze) / h, coin, modeles: cote ? modeles : null });
    if (tranche) { inf.etire = etirer(D, K, C, w, h, yc, ...yb, tranche, (cote ? H : L) / w, f === 1 || inf.carreaux || inf.decalages, plusLoin); if (cote) fente = Math.max(fente, sansFente(coupe(D, (k) => C[k] && k % w < 64, w, 0, yc), w, H / w)); if (fente) for (let y = 0; y < h; y++) for (let x = 0; x < fente; x++) { const k = y * w + x; if (C[k]) for (let z = 0; z < 3; z++) D[3 * k + z] = D[3 * (y * w + fente) + z]; } } if (fente) inf.fente = +((fente * H) / w).toFixed(3); if (supposees.includes(f)) inf.supposee = true;
    const invente = f === 1 && !cadre ? inventerSol(D, K, C, w, h, L / w, (zs + ze) / h, matiere) : null;
    infos.push({ surface: f, ...inf, ms: Date.now() - t1 });
    const out = new Uint8Array(TD * TD * 4);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const k = y * w + x, q = 4 * (cote ? x * TD + y : k), vu = K[k] || C[k] || invente?.[k];
      for (let c = 0; c < 3; c++) out[q + c] = Math.max(0, Math.min(255, Math.round(255 * Math.sqrt((vu ? D[3 * k + c] : 1) / 4))));
      out[q + 3] = !invente?.[k] && (K[k] || (f && C[k])) ? 255 : 0;
    }
    sortie[f] = out;
  }
  noter("detail", t); t = Date.now();
  const pose = new Uint8Array(R * R), file = []; for (let k = 0; k < R * Math.ceil((0.12 * R) / H); k++) if (plaques[k]) { pose[k] = 1; file.push(k); }
  for (let i = 0; i < file.length; i++) { const k = file[i], x = k % R; for (const z of [x ? k - 1 : -1, x < R - 1 ? k + 1 : -1, k - R, k + R]) if (z >= 0 && z < R * R && plaques[z] && !pose[z]) { pose[z] = 1; file.push(z); } }
  const lumiere = prevoir({ S: E.map((e) => e.S), C: E.map((e) => e.c), P: E.map((e) => e.peint), V: E.map((e) => e.vu), L, H, zs, reculs, ecran: (a, b) => pose[Math.min(R - 1, Math.floor(b * R)) * R + Math.min(R - 1, Math.floor(a * R))] }); noter("lumiere", t);
  const ombres = new Float32Array(5 * N * N * 4);
  for (let f = 0; f < 5; f++) for (let k = 0; k < N * N; k++) { for (let q = 0; q < 3; q++) ombres[4 * (f * N * N + k) + q] = E[f].S[3 * k + q]; ombres[4 * (f * N * N + k) + 3] = bords[f][f > 2 ? Math.floor(k / N) : k % N]; }
  // la plus sombre et la plus claire des couleurs du mur à deux cases à la ronde : à l'image, un trait fin qui en sort est un objet, pas une fissure
  const fixe = plaques.fixe || new Uint8Array(R * R * 4); if (rejets) {
    const d = sortie[0], c = TD / R, bas = new Uint8Array(R * R).fill(255), haut = new Uint8Array(R * R); for (let y = 0; y < TD; y++) for (let x = 0; x < TD; x++) { const q = 4 * (y * TD + x), v = Math.sqrt(0.3 * d[q] * d[q] + 0.6 * d[q + 1] * d[q + 1] + 0.1 * d[q + 2] * d[q + 2]), k = Math.floor(y / c) * R + Math.floor(x / c); if (v < bas[k]) bas[k] = v; if (v > haut[k]) haut[k] = v; }
    for (let y = 0; y < R; y++) for (let x = 0; x < R; x++) { let a = 255, b = 0; for (let j = Math.max(0, y - 2); j <= Math.min(R - 1, y + 2); j++) for (let i = Math.max(0, x - 2); i <= Math.min(R - 1, x + 2); i++) { a = Math.min(a, bas[j * R + i]); b = Math.max(b, haut[j * R + i]); } fixe[4 * (y * R + x) + 2] = a; fixe[4 * (y * R + x) + 3] = b; } }
  ms.total = Date.now() - t0;
  return { details: sortie, ombres, N, M, lumiere, plaques, voile, fixe, fixes: plaques.fixes, infos, ms };
}

// Utilisé comme « worker » par la page.
if (typeof self !== "undefined" && typeof document === "undefined" && typeof self.postMessage === "function") {
  self.onmessage = (e) => {
    const r = completer(e.data.travail);
    self.postMessage({ id: e.data.id, r }, [...r.details.map((d) => d.buffer), r.ombres.buffer, ...r.lumiere.couches.map((c) => c.buffer)]);
  };
}
