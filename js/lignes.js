// Lit l'orientation de la pièce dans une seule image, grâce à ses lignes droites : les verticales (portes, coins, armoires),
// les horizontales du mur du fond (étagères, plinthes) et celles qui s'enfoncent (bords du plafond, tapis, carrelage).
import { champ, completerBords, pente, versImage } from "./cadre.js";

const RAD = Math.PI / 180;
/** Part de l'image que traverse un trait : une verticale compte autant dans une image debout que dans une image couchée. */
const portee = (dx, dy, w, h) => Math.hypot(dx / w, (9 * dy) / (16 * h));

/** Segments droits d'une image en gris (Float32, 0 à 255, première ligne en haut) : [{ x0, y0, x1, y1, l }], en points. */
export function segments(gris, w, h, { min = 0.045 } = {}) {
  const n = w * h, g = new Float32Array(n), a = new Float32Array(n), libre = new Uint8Array(n), forts = [], lisse = new Float32Array(n);
  for (let y = 1; y < h - 1; y++) for (let x = 1, k = y * w + 1; x < w - 1; x++, k++) lisse[k] = (4 * gris[k] + 2 * (gris[k - 1] + gris[k + 1] + gris[k - w] + gris[k + w]) + gris[k - w - 1] + gris[k - w + 1] + gris[k + w - 1] + gris[k + w + 1]) / 16;
  const seaux = Array.from({ length: 64 }, () => []);
  for (let y = 2; y < h - 2; y++) for (let x = 2, k = y * w + 2; x < w - 2; x++, k++) {
    const dx = lisse[k + 1] - lisse[k - 1] + 0.5 * (lisse[k - w + 1] - lisse[k - w - 1] + lisse[k + w + 1] - lisse[k + w - 1]), dy = lisse[k + w] - lisse[k - w] + 0.5 * (lisse[k + w - 1] - lisse[k - w - 1] + lisse[k + w + 1] - lisse[k - w + 1]), m = Math.hypot(dx, dy) / 4;
    if (m > 1.3) { g[k] = m; a[k] = Math.atan2(dy, dx); }
  }
  // seule la crête de chaque bord compte : deux bords voisins (montant de porte) restent séparés
  for (let y = 2; y < h - 2; y++) for (let x = 2, k = y * w + 2; x < w - 2; x++, k++) {
    if (!g[k]) continue; const c = Math.cos(a[k]), s = Math.sin(a[k]), h_ = Math.abs(c) > Math.abs(s), t = h_ ? Math.abs(s / c) : Math.abs(c / s), p = h_ ? Math.sign(c) : w * Math.sign(s), d = p + (h_ ? w * Math.sign(s) : Math.sign(c)), m = 0.93 * g[k];
    if (g[k] >= 0.93 * ((1 - t) * g[k + p] + t * g[k + d]) && g[k] >= 0.93 * ((1 - t) * g[k - p] + t * g[k - d]) && m > 0) { libre[k] = 1; seaux[Math.min(63, Math.floor(g[k] * 2))].push(k); }
  }
  const pile = new Int32Array(n), voisins = [-1, 1, -w, w, -w - 1, -w + 1, w - 1, w + 1], W = Math.max(w, h), court = Math.max(10, min * W), petit = 0.4 * court;
  for (let s = 63; s >= 0; s--) for (const k0 of seaux[s]) {
    if (!libre[k0]) continue;
    let fin = 1, cx = Math.cos(a[k0]), cy = Math.sin(a[k0]); pile[0] = k0; libre[k0] = 0;
    for (let i = 0; i < fin; i++) for (const v of voisins) { const k = pile[i] + v; if (!libre[k]) continue; const c = Math.cos(a[k]), t = Math.sin(a[k]); if (c * cx + t * cy < 0.93 * Math.hypot(cx, cy)) continue; libre[k] = 0; pile[fin++] = k; cx += c; cy += t; }
    if (fin < petit) continue;
    let S = 0, X = 0, Y = 0, XX = 0, YY = 0, XY = 0; for (let i = 0; i < fin; i++) { const k = pile[i], p = g[k], x = k % w, y = (k - x) / w; S += p; X += p * x; Y += p * y; XX += p * x * x; YY += p * y * y; XY += p * x * y; }
    X /= S; Y /= S; XX = XX / S - X * X; YY = YY / S - Y * Y; XY = XY / S - X * Y; const t = 0.5 * Math.atan2(2 * XY, XX - YY), ux = Math.cos(t), uy = Math.sin(t), large = Math.sqrt(Math.max(0, XX * uy * uy + YY * ux * ux - 2 * XY * ux * uy));
    let bas = 1e9, haut = -1e9; for (let i = 0; i < fin; i++) { const k = pile[i], x = k % w, y = (k - x) / w, d = (x - X) * ux + (y - Y) * uy; if (d < bas) bas = d; if (d > haut) haut = d; }
    const l = haut - bas; if (l < petit || large > 1.3 || fin < 0.7 * l) continue; forts.push({ x0: X + bas * ux, y0: Y + bas * uy, x1: X + haut * ux, y1: Y + haut * uy, l, f: S / fin });
  }
  // recoudre les morceaux d'une même ligne, coupée par un objet mince ou une image un peu floue
  forts.sort((a, b) => b.l - a.l); for (let i = 0; i < forts.length; i++) for (let j = i + 1; j < forts.length; j++) {
    const A = forts[i], B = forts[j], u = [(A.x1 - A.x0) / A.l, (A.y1 - A.y0) / A.l], q = (x, y) => [(x - A.x0) * u[0] + (y - A.y0) * u[1], Math.abs((y - A.y0) * u[0] - (x - A.x0) * u[1])], [p, dp] = q(B.x0, B.y0), [r, dr] = q(B.x1, B.y1);
    if (Math.max(dp, dr) > 1.5 + 0.004 * Math.max(-Math.min(p, r), Math.max(p, r) - A.l, 0)) continue; const a = Math.min(p, r), b = Math.max(p, r); if (a > A.l + 0.03 * W || b < -0.03 * W) continue;
    const bouts = [[0, A.x0, A.y0], [A.l, A.x1, A.y1], [p, B.x0, B.y0], [r, B.x1, B.y1]].sort((x, y) => x[0] - y[0]), [d, e] = [bouts[0], bouts[3]]; Object.assign(A, { x0: d[1], y0: d[2], x1: e[1], y1: e[2], f: (A.f * A.l + B.f * B.l) / (A.l + B.l), l: Math.hypot(e[1] - d[1], e[2] - d[2]) }); forts.splice(j, 1); j = i;
  }
  return forts.filter((s) => s.l >= court);
}

const tourner = (lacet, tangage, roulis) => {                 // directions de la pièce vues de la caméra
  const [a, b, c, d, e, f] = [Math.cos(lacet), Math.sin(lacet), Math.cos(tangage), Math.sin(tangage), Math.cos(roulis), Math.sin(roulis)];
  return [[e * a - f * d * b, f * a + e * d * b, -c * b], [-f * c, e * c, d], [e * b + f * d * a, f * b - e * d * a, c * a]];
};

/** Orientation de la pièce d'après les segments. sur : de 0 (rien trouvé, on suppose la caméra bien en face) à 1. */
export function orienter(segs, w, h) {
  const aspect = w / h, F = champ(aspect), n = segs.length, mx = new Float64Array(n), my = new Float64Array(n), sx = new Float64Array(n), sy = new Float64Array(n), p = new Float64Array(n);
  segs.forEach((s, i) => { mx[i] = (s.x0 + s.x1) / w - 1; my[i] = (1 - (s.y0 + s.y1) / h) / aspect; const l = Math.hypot(s.x1 - s.x0, s.y1 - s.y0); sx[i] = (s.x1 - s.x0) / l; sy[i] = (s.y0 - s.y1) / l; p[i] = Math.min(portee(s.x1 - s.x0, s.y1 - s.y0, w, h), 0.35); });
  const total = p.reduce((s, v) => s + v, 0) || 1, faux = (A, i, f) => { const x = A[0] + (mx[i] / f) * A[2], y = A[1] + (my[i] / f) * A[2]; return Math.abs(x * sy[i] - y * sx[i]) / (Math.hypot(x, y) + 1e-6); };
  const accord = (axes, f, s) => { let r = 0; for (let i = 0; i < n; i++) { const e = Math.min(faux(axes[0], i, f), faux(axes[1], i, f), faux(axes[2], i, f)) / s; if (e < 3) r += p[i] * Math.exp(-e * e); } return r / total; };
  // sans indice, une webcam est droite, à peu près en face, et regarde un peu vers le haut ou le bas
  const avis = (a, b, c, f) => 0.05 * ((a / 0.7) ** 2 + (b / 0.45) ** 2 + (c / 0.06) ** 2 + (Math.log(f / F) / 0.12) ** 2);
  let m = [0, 0, 0, F], v = -1e9; const large = Math.sin(3.2 * RAD), fin = Math.sin(1.1 * RAD), Vy = new Float64Array(n);
  for (let b = -32; b <= 32; b += 3) for (let c = -8; c <= 8; c += 2) {
    const Y = tourner(0, b * RAD, c * RAD)[1]; for (let i = 0; i < n; i++) Vy[i] = faux(Y, i, F);
    for (let a = -45; a <= 45; a += 3) { const [X, , Z] = tourner(a * RAD, b * RAD, c * RAD); let r = 0; for (let i = 0; i < n; i++) { const e = Math.min(Vy[i], faux(X, i, F), faux(Z, i, F)) / large; if (e < 3) r += p[i] * Math.exp(-e * e); } r = r / total - avis(a * RAD, b * RAD, c * RAD, F); if (r > v) { v = r; m = [a * RAD, b * RAD, c * RAD, F]; } }
  }
  const note = (q, s) => accord(tourner(q[0], q[1], q[2]), q[3], s) - avis(...q);
  for (const s of [large, (large + fin) / 2, fin]) { v = note(m, s); let pas = [2 * RAD, 2 * RAD, 1 * RAD, 0.08]; for (let k = 0; k < 40 && pas[0] > 0.03 * RAD; k++) { let mieux = false; for (let j = 0; j < 4; j++) for (const d of [-1, 1]) { const q = m.slice(); q[j] += d * pas[j]; const r = note(q, s); if (r > v + 1e-6) { v = r; m = q; mieux = true; } } if (!mieux) pas = pas.map((x) => x / 2); } }
  const axes = tourner(m[0], m[1], m[2]), o = { axes, focale: m[3], aspect, angles: m.slice(0, 3).map((x) => x / RAD), sur: accord(axes, m[3], fin) };
  // chaque segment rejoint une direction ; ceux du mur donnent des bords possibles
  o.traits = segs.map((s, i) => { const e = axes.map((A) => faux(A, i, m[3])), k = e.indexOf(Math.min(...e)); if (e[k] > Math.sin(2.5 * RAD)) return null; const a = pente(o, (s.x0 / w) * 2 - 1, 1 - (s.y0 / h) * 2), b = pente(o, (s.x1 / w) * 2 - 1, 1 - (s.y1 / h) * 2); return a && b ? { axe: k, a, b, l: portee(s.x1 - s.x0, s.y1 - s.y0, w, h), f: s.f } : null; }).filter(Boolean);
  return o;
}

/**
 * Où est le mur du fond, et où couper ? On cherche la pièce entière : les quatre bords du mur et les quatre arêtes qui en partent vers la
 * caméra. Un faux bord, comme un montant de porte, se trahit : une ligne qui s'enfonce (haut de porte, plinthe de côté) ne peut pas être sur
 * le mur du fond, ni une ligne de face (étagère) sur un côté. Puis la coupe avance devant les meubles collés au mur, pour ne trancher aucun
 * d'eux. Rend { bords: { g, d, b, h }, avance } ; null : bord hors de l'image, ou rien de sûr. rgb : image réduite (0 à 255, première ligne en haut).
 */
export function proposer(o, rgb, w, h) {
  const { traits } = o, vide = completerBords(o, {}), P = traits.map((t) => ({ ...t, p: Math.min(0.35, t.l) })), dans = (x, y) => x >= 6 && y >= 6 && x < w - 6 && y < h - 6;
  const px = (x, y) => { const [u, v] = versImage(o, x, y); return [((u + 1) / 2) * w, ((1 - v) / 2) * h]; }, moy = (x, y) => { x = Math.round(x); y = Math.round(y); const r = [0, 0, 0]; for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) for (let c = 0; c < 3; c++) r[c] += rgb[3 * ((y + j) * w + x + i) + c] / 9; return r; };
  // une ligne possible, pas à pas : visible ? soutenue par un trait, par un changement de couleur ? Sommes cumulées, en parts de l'image traversée
  const PAS = 0.01, M = 400, cache = new Map(), profil = (axe, c) => {
    const cle = axe + "/" + Math.round(c * 500); if (cache.has(cle)) return cache.get(cle); const V = new Float32Array(M + 1), A = new Float32Array(M + 1), point = axe === 1 ? (t) => [c, t - 2] : axe === 0 ? (t) => [t - 2, c] : (t) => [Math.cos(c) * t, Math.sin(c) * t];
    const siens = P.filter((t) => t.axe === axe && (axe === 1 ? Math.abs((t.a[0] + t.b[0]) / 2 - c) < 0.012 : axe === 0 ? Math.abs((t.a[1] + t.b[1]) / 2 - c) < 0.012 : [t.a, t.b].every((q) => Math.abs(q[0] * Math.sin(c) - q[1] * Math.cos(c)) < 0.014 && q[0] * Math.cos(c) + q[1] * Math.sin(c) > 0))).map((t) => [t.a, t.b].map((q) => (axe === 1 ? q[1] + 2 : axe === 0 ? q[0] + 2 : Math.hypot(...q))).sort((x, y) => x - y));
    let q = px(...point(0)); for (let i = 0; i < M; i++) {
      const t = (i + 1) * PAS, r = px(...point(t)), l = Math.hypot(r[0] - q[0], r[1] - q[1]); let a = 0, v = 0;
      if (l < 60 && dans(...q) && dans(...r)) { v = portee(r[0] - q[0], r[1] - q[1], w, h); const nx = -(r[1] - q[1]) / l, ny = (r[0] - q[0]) / l; const e = Math.max(0, Math.min(1, (Math.min(...[2.5, 4, 8, 13].map((d) => { const x = q[0] + d * nx, y = q[1] + d * ny, X = q[0] - d * nx, Y = q[1] - d * ny; if (!dans(x, y) || !dans(X, Y)) return 1e3; const A = moy(x, y), B = moy(X, Y); return Math.hypot(A[0] - B[0], A[1] - B[1], A[2] - B[2]); })) - 3) / 12)); a = v * (siens.some(([x, y]) => t > x - 0.01 && t < y + 0.02) ? 0.35 + 0.65 * e : 0.3 * e); }
      V[i + 1] = V[i] + v; A[i + 1] = A[i] + a; q = r;
    }
    const f = (t0, t1) => { const i = Math.max(0, Math.min(M, Math.round(t0 / PAS))), j = Math.max(i, Math.min(M, Math.round(t1 / PAS))); return [A[j] - A[i], V[j] - V[i]]; }; cache.set(cle, f); return f;
  };
  const part = ([a, v]) => (v > 0.01 ? 1 - a / v : 0), cimes = new Map(), cime = (x, h_) => { const cle = Math.round(x * 500) + "/" + Math.round(h_ * 100); if (!cimes.has(cle)) { const f = profil(1, x); let t = h_ + 2; while (t > 0.5 && f(t, h_ + 2)[1] < 0.05) t -= 0.01; cimes.set(cle, f(t, h_ + 2)); } return cimes.get(cle); };
  // couleur la plus courante dans le haut du mur, entre deux verticales
  const teintes = new Map(), teinte = (x0, x1, h_) => {
    const cle = [x0, x1, h_].map((v) => Math.round(v * 100)).join("/"); if (teintes.has(cle)) return teintes.get(cle); const C = []; let haut = h_ - 0.02; while (haut > 0 && ![x0, (x0 + x1) / 2, x1].some((x) => dans(...px(x, haut)))) haut -= 0.02;
    for (let i = 0; i < 9; i++) for (let j = 0; j < 9; j++) { const p = px(x0 + ((i + 0.5) / 9) * (x1 - x0), haut - 0.012 - ((j + 0.5) / 9) * Math.min(0.2, 0.6 * haut + 0.05)); if (dans(...p)) C.push(moy(...p)); }
    const r = C.length < 12 ? null : [0, 1, 2].map((z) => C.map((v) => v[z]).sort((a, b) => a - b)[C.length >> 1]); teintes.set(cle, r); return r;
  };
  const longues = P.filter((t) => t.axe === 0 && t.a[1] + t.b[1] > 0.16 && t.l > 0.7).map((t) => [(t.a[1] + t.b[1]) / 2, Math.min(1, (t.l - 0.7) / 0.2)]).sort((a, b) => b[1] - a[1]);
  const vaut = ([a, v], manque) => a - manque * (v - a), unir = (l, e = 0.01) => { const r = []; for (const c of l) if (!r.some((x) => Math.abs(x - c) < e)) r.push(c); return r; };
  const cands = (axe, signe, min, n) => unir(P.filter((t) => t.axe === axe).map((t) => [axe ? (t.a[0] + t.b[0]) / 2 : (t.a[1] + t.b[1]) / 2, t.p]).filter(([c]) => c * signe > min).sort((a, b) => b[1] - a[1]).map(([c]) => c)).map((c) => [c, vaut(profil(axe, c)(0, 4), 0.05)]).filter(([, v]) => v > 0.07).sort((a, b) => b[1] - a[1]).slice(0, n).map(([c]) => c);
  const G = [null, ...cands(1, -1, 0.06, 9)], D = [null, ...cands(1, 1, 0.06, 9)], T = cands(0, 1, 0.08, 7), B = cands(0, -1, 0.08, 7);
  // les arêtes qui s'enfoncent, dans chaque quart de l'image : elles donnent le sol et le plafond même quand un meuble cache le bas du mur
  const fuites = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, y]) => unir(P.filter((t) => t.axe === 2 && (t.a[0] + t.b[0]) * x > 0.12 && (t.a[1] + t.b[1]) * y > 0.12).map((t) => Math.atan2(t.a[1] + t.b[1], t.a[0] + t.b[0])), 0.03));
  const points = []; for (const t of P) for (let i = 0; i < 6; i++) { const u = (i + 0.5) / 6; points.push([t.axe, t.a[0] + u * (t.b[0] - t.a[0]), t.a[1] + u * (t.b[1] - t.a[1]), t.p / 6]); }
  const contre = (g, d, b, h) => { let r = 0; for (const [axe, x, y, p] of points) { const X = x > 0 ? x / d : x / g, Y = y > 0 ? y / h : y / b; if (X <= 1 && Y <= 1) { if (axe === 2 && Math.max(X, Y) < 0.96) r += p; } else if (Math.abs(X - Y) > 0.05) { if (X > Y ? axe === 0 && X > 1.03 : axe === 1 && Y > 1.03) r += X > Y ? p : 0.5 * p; } } return r; };
  // le sol se prouve aussi par ce qui s'y enfonce : rayures d'un tapis, joints du carrelage
  const raies = (g, d, b) => { let r = 0; for (const [axe, x, y, p] of points) if (axe === 2 && y < b - 0.02 && y / b > (x > 0 ? x / d : x / g)) r += p; return r; };
  let mieux = null; const essais = [];
  for (const g of G) for (const d of D) {
    const g_ = g ?? vide.g, d_ = d ?? vide.d, bas = [null, ...B], hauts = [null, ...T]; if (d_ - g_ < 0.25) continue;
    fuites.forEach((l, i) => { const x = i === 0 || i === 3 ? g : d; if (x !== null) for (const a of l) (i < 2 ? bas : hauts).push(x * Math.tan(a)); });
    for (const h of unir(hauts.filter((v) => v !== null && v > 0.08 && v < 1.6)).concat(null)) for (const b of unir(bas.filter((v) => v !== null && v < -0.08 && v > -1.6)).concat(null)) {
      const h_ = h ?? vide.h, b_ = b ?? vide.b; let n = 0;
      // un vrai plafond se voit sur presque toute sa largeur. Un sol se prouve par une plinthe de côté, ou par une ligne vue tout du long : un dossier de canapé n'en est pas un
      if (h !== null) { const [a, v] = profil(0, h)(g_ + 2, d_ + 2); if (v < 0.1 || a < 0.45 * v) continue; }
      if (b !== null) { const [a, v] = profil(0, b)(g_ + 2, d_ + 2); if (!(v > 0.1 && (a > 0.6 * v || (a > 0.4 * v && raies(g_, d_, b) > 1.3))) && ![g, d].some((x) => { if (x === null) return false; const [a, v] = profil(2, Math.atan2(b, x))(Math.hypot(x, b), 4); return a > 0.045 && a > 0.4 * v; })) continue; } const mi = 0.5 * (h_ + b_), detail = {};
      // un meuble cache souvent le bas d'un coin, rarement le haut : ce qui manque en haut compte davantage
      if (g !== null) n += detail.g = vaut(profil(1, g)(mi + 2, h_ + 2), 0.35) + vaut(profil(1, g)(b_ + 2, mi + 2), 0.08); if (d !== null) n += detail.d = vaut(profil(1, d)(mi + 2, h_ + 2), 0.35) + vaut(profil(1, d)(b_ + 2, mi + 2), 0.08);
      if (h !== null) n += detail.h = vaut(profil(0, h)(g_ + 2, d_ + 2), 0.35); if (b !== null) n += detail.b = vaut(profil(0, b)(g_ + 2, d_ + 2), 0.06);
      for (const [x, y, m] of [[g, b, 0.06], [d, b, 0.06], [d, h, 0.3], [g, h, 0.3]]) if (x !== null && y !== null) n += 0.8 * vaut(profil(2, Math.atan2(y, x))(Math.hypot(x, y), 4), m);
      // au coin, les deux lignes du mur s'arrêtent ensemble : un plafond qui finit avant le bord proposé le dément
      if (h !== null) for (const x of [g, d]) if (x !== null) n -= 0.12 * part(profil(0, h)(x < 0 ? x + 2 : x + 1.92, x < 0 ? x + 2.08 : x + 2)) + 0.05 * part(profil(1, x)(h + 1.9, h + 2)); if (b !== null) for (const x of [g, d]) if (x !== null) n -= 0.03 * part(profil(0, b)(x < 0 ? x + 2 : x + 1.92, x < 0 ? x + 2.08 : x + 2));
      // une ligne qui traverse toute l'image au-dessus des yeux est l'arête du plafond : elle ne peut pas être sur le mur
      if (h !== null) for (const [y, l] of longues) if (y < h - 0.03) { n -= 0.3 * l; break; }
      // un coin monte jusqu'en haut ; une porte, une armoire s'arrêtent avant
      for (const x of [g, d]) if (x !== null) n -= 0.22 * part(cime(x, h_));
      // et la peinture, juste avant lui, est celle du mur du fond (sa teinte : l'ombre, elle, varie) ; entre le vrai coin et une porte de côté, c'est celle du côté
      const mur = teinte(g_ + 0.03, d_ - 0.03, h_); for (const x of [g, d]) if (x !== null && mur) { const t = x < 0 ? teinte(x + 0.012, x + 0.05, h_) : teinte(x - 0.05, x - 0.012, h_); if (t) n -= 0.3 * Math.max(0, Math.min(1, (Math.hypot(...[0, 2].map((z) => Math.log(((t[z] + 6) * (mur[1] + 6)) / ((t[1] + 6) * (mur[z] + 6))))) - 0.06) / 0.12)); }
      // chaque bord de plus doit se justifier
      n -= 1.3 * contre(g_, d_, b_, h_) + 0.12 * [g, d, b, h].filter((v) => v !== null).length; essais.push(n); if (!mieux || n > mieux.n) mieux = { n, g, d, b, h, detail };
    }
  }
  const bords = { g: mieux.g, d: mieux.d, b: mieux.b, h: mieux.h }, { g, d, b, h: ht } = { ...vide, ...Object.fromEntries(Object.entries(bords).filter(([, v]) => v !== null)) };
  // la coupe : à quelle échelle, vue du point de fuite, son contour ne traverse-t-il plus de meuble ? Ce qu'il touche au-dehors doit être de la peinture, du sol ou du plafond.
  const coupe = (k) => {
    let prix = 0, vu = 0; for (const [cle, axe, c, s, poids] of [["g", 1, g, -1, 1], ["d", 1, d, 1, 1], ["b", 0, b, -1, 0.3], ["h", 0, ht, 1, 0.6]]) {
      if (bords[cle] === null) continue; const [t0, t1] = axe ? [b, ht] : [g, d], C = []; let q = null, l = 0;
      for (let i = 0; i <= 80; i++) { const t = k * (t0 + (i / 80) * (t1 - t0)), p = px(...(axe ? [k * c, t] : [t, k * c])); if (q && dans(...p) && dans(...q)) { const m = Math.hypot(p[0] - q[0], p[1] - q[1]), nx = -(p[1] - q[1]) / m, ny = (p[0] - q[0]) / m, u = px(...(axe ? [k * c + 0.02 * s, t] : [t, k * c + 0.02 * s])), e = Math.sign((u[0] - p[0]) * nx + (u[1] - p[1]) * ny); l += portee(p[0] - q[0], p[1] - q[1], w, h); for (const o of [3, 6]) { const x = p[0] + e * o * nx, y = p[1] + e * o * ny; if (dans(x, y)) C.push(moy(x, y)); } } q = p; }
      if (C.length < 8) continue; vu += l;
      // une paroi garde sa teinte et s'assombrit régulièrement ; ce qui s'en écarte est un objet
      const V = C.map((v) => { const [a, b, c] = v.map((x) => Math.log(x + 6)); return [a - b, c - b, 0.3 * a + 0.6 * b + 0.1 * c]; }), med = (l) => l.sort((x, y) => x - y)[l.length >> 1], n = V.length, m = n >> 1, pas = med(V.slice(m).map((v, i) => (v[2] - V[i][2]) / m)), [r0, b0, l0] = [med(V.map((v) => v[0])), med(V.map((v) => v[1])), med(V.map((v, i) => v[2] - pas * i))];
      prix += poids * l * (V.filter((v, i) => Math.hypot(v[0] - r0, v[1] - b0) > 0.12 || Math.abs(v[2] - pas * i - l0) > 0.22).length / n);
    }
    const franchit = (x0, x1, c) => { const [i, j] = [x0, x1].sort((u, v) => u - v), m = Math.min(c - i, j - c); return m > 0.012 ? Math.min(1, m / 0.05) : 0; };
    for (const t of P) {
      if (t.axe === 2) { const [x0, x1] = [t.a[0], t.b[0]], s = (t.a[1] + t.b[1]) / (x0 + x1); for (const [cle, x] of [["g", g], ["d", d]]) if (bords[cle] !== null && x0 * x > 0 && x1 * x > 0 && s * x > b + 0.03 && s * x < ht - 0.03) prix += 0.08 * franchit(x0, x1, k * x); continue; }
      const u = t.axe ? t.a.concat(t.b) : [t.a[1], t.a[0], t.b[1], t.b[0]], m = (u[0] + u[2]) / 2 / k; if (t.axe ? m < g || m > d : m < b || m > ht) continue; for (const [cle, c] of t.axe ? [["b", b], ["h", ht]] : [["g", g], ["d", d]]) if (bords[cle] !== null) prix += 0.08 * franchit(u[1], u[3], k * c); }
    return { prix, vu };
  };
  // on avance pour dégager les meubles rangés contre les côtés ; quand aucun côté ne se voit, avancer couperait plutôt la table posée devant le canapé
  const seul = bords.g === null && bords.d === null, frein = seul ? 0.8 : 0.12; let k = 1, prix0 = 1e9; const vu0 = coupe(1).vu; if (vu0 > 0) for (let e = 1; e <= 1.72 && (2.7 / (ht - b)) * (1 - 1 / e) < 1.3; e += 0.02) { const { prix, vu } = coupe(e), q = prix + frein * (e - 1) + 0.4 * Math.max(0, vu0 - vu); if (q < prix0 - 1e-4) { prix0 = q; k = e; } }
  // le bas trouvé est alors souvent le pied du canapé, plus proche que le mur : une petite marge, pour qu'il ne dépasse pas de la coupe quand la caméra bouge
  if (seul && bords.b !== null) k = Math.max(k, 1.06);
  return { bords, avance: (2.7 / (ht - b)) * (1 - 1 / k), notes: [{ k: +k.toFixed(2), prix: +prix0.toFixed(3), prix1: +coupe(1).prix.toFixed(3), n: +mieux.n.toFixed(3), essais: essais.length, contre: +contre(mieux.g ?? vide.g, mieux.d ?? vide.d, mieux.b ?? vide.b, mieux.h ?? vide.h).toFixed(3), ...mieux.detail }] };
}
