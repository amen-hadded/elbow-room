// La lumière de la pièce : la séparer de la peinture, puis prévoir ce qu'elle devient quand le mur recule.

export const N = 64;                                // finesse de l'éclairage rendu
const G = 128;                                      // finesse du calcul

/** Couleur la plus fréquente d'un nuage de points (trois logarithmes par point). */
export function dominante(r, poids, pas = 0.08) {
  const H = new Map(), n = poids.length, cle = (a, b, c) => (a + 200) * 160000 + (b + 200) * 400 + c + 200;
  for (let k = 0; k < n; k++) if (poids[k] > 0) { const c = cle(Math.round(r[3 * k] / pas), Math.round(r[3 * k + 1] / pas), Math.round(r[3 * k + 2] / pas)); H.set(c, (H.get(c) || 0) + poids[k]); }
  let best = -1, m = [0, 0, 0];
  for (const [c] of H) {
    let s = 0; for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (let d = -1; d <= 1; d++) s += (H.get(c + a * 160000 + b * 400 + d) || 0) / (1 + a * a + b * b + d * d);
    if (s > best) { best = s; m = [Math.floor(c / 160000) - 200, Math.floor((c % 160000) / 400) - 200, (c % 400) - 200].map((v) => v * pas); }
  }
  for (let t = 0; t < 6; t++) {
    let s = 1e-9; const v = [0, 0, 0];
    for (let k = 0; k < n; k++) if (poids[k] > 0) { const a = r[3 * k] - m[0], b = r[3 * k + 1] - m[1], c = r[3 * k + 2] - m[2], g = poids[k] * Math.exp(-(a * a + b * b + c * c) / (2 * pas * pas)); s += g; v[0] += g * a; v[1] += g * b; v[2] += g * c; }
    m = m.map((x, q) => x + v[q] / s);
  }
  return m;
}

/**
 * Sépare la lumière de la peinture. La lumière varie lentement, la peinture par sauts : on ne garde que la pente
 * médiane autour de chaque point (un cadre, une porte ou un canapé n'y comptent pas), puis on reconstruit la surface
 * qui a ces pentes et qui passe par les endroits peints de la couleur dominante.
 * Rend S : couleur de cette peinture partout, sous la lumière du lieu ; c : couleur moyenne réellement vue.
 */
export function eclairage(col, ok, T, pres = null) {
  const p = T / G, n = G * G, l = new Float32Array(3 * n), vu = new Float32Array(n), brut = new Float32Array(3 * n);
  for (let j = 0; j < G; j++) for (let i = 0; i < G; i++) {
    let s = 0, r = 0, g = 0, b = 0;
    for (let y = Math.floor(j * p); y < Math.floor((j + 1) * p); y++) for (let x = Math.floor(i * p); x < Math.floor((i + 1) * p); x++) { const k = y * T + x; if (ok[k]) { s++; r += col[3 * k]; g += col[3 * k + 1]; b += col[3 * k + 2]; } }
    const k = j * G + i, f = s / (p * p); if (f < 0.35) continue;
    vu[k] = f; brut[3 * k] = r / s; brut[3 * k + 1] = g / s; brut[3 * k + 2] = b / s;
    for (let q = 0; q < 3; q++) l[3 * k + q] = Math.log(brut[3 * k + q] + 0.002);
  }
  const pente = [1, G].map((saut, axe) => {
    const v = new Float32Array(3 * n), w = new Float32Array(n), t = new Float32Array(33), trav = axe ? 1 : G;
    for (let j = 0; j < G; j++) for (let i = 0; i < G; i++) {
      const k = j * G + i, a = axe ? j : i, b = axe ? i : j; if (a >= G - 1) continue;
      for (let q = 0; q < 3; q++) {
        let m = 0;
        for (let e = -2; e <= 2; e += 2) { if (b + e < 0 || b + e >= G) continue; for (let u = -5; u <= 5; u++) { if (a + u < 0 || a + u >= G - 1) continue; const z = k + e * trav + u * saut; if (vu[z] && vu[z + saut]) { const d = l[3 * (z + saut) + q] - l[3 * z + q]; let h = m++; while (h > 0 && t[h - 1] > d) { t[h] = t[h - 1]; h--; } t[h] = d; } } }
        if (m >= 6) { v[3 * k + q] = m & 1 ? t[m >> 1] : 0.5 * (t[m >> 1] + t[(m >> 1) - 1]); w[k] = Math.min(1, m / 16); }
      }
    }
    return { v, w };
  });
  // même problème à cinq finesses : le grossier porte la lumière à travers toute la surface, le fin la précise.
  // Les pentes ne comptent vraiment que là où la peinture est reconnue ; ailleurs, on relie les bords en douceur.
  const etager = (sur) => {
    const etages = [{ g: G, x: 0, y: 0 }];
    [["x", 1], ["y", G]].forEach(([nom, saut], axe) => { const P = pente[axe], w = new Float32Array(n); for (let k = 0; k < n - saut; k++) if (P.w[k]) w[k] = P.w[k] * Math.min(sur[k], sur[k + saut]); etages[0][nom] = { v: P.v, w }; });
    while (etages.at(-1).g > 8) {
      const F = etages.at(-1), g = F.g >> 1, e = { g }, f = F.g;
      for (const [nom, sa, tr] of [["x", 1, f], ["y", f, 1]]) {
        const v = new Float32Array(3 * g * g), w = new Float32Array(g * g), P = F[nom];
        for (let j = 0; j < g; j++) for (let i = 0; i < g; i++) {
          const k = 2 * j * f + 2 * i, z = j * g + i; if ((sa === 1 ? i : j) >= g - 1) continue; let t = 1e-9;
          for (let r = 0; r < 2; r++) for (const [d, c] of [[0, 0.5], [1, 1], [2, 0.5]]) { const u = k + r * tr + d * sa, W = c * (0.02 + P.w[u]); w[z] += P.w[u] * c * 0.25; t += W; for (let q = 0; q < 3; q++) v[3 * z + q] += W * P.v[3 * u + q]; }
          for (let q = 0; q < 3; q++) v[3 * z + q] *= 2 / t;
        }
        e[nom] = { v, w };
      }
      etages.push(e);
    }
    return etages;
  };
  const resoudre = (ancre, sur) => {
    const etages = etager(sur), A = [ancre], B = [Float32Array.from(l, (v, k) => v * ancre[(k / 3) | 0])];
    for (let e = 1; e < etages.length; e++) {
      const g = etages[e].g, f = 2 * g, a = new Float32Array(g * g), b = new Float32Array(3 * g * g);
      for (let j = 0; j < f; j++) for (let i = 0; i < f; i++) { const z = (j >> 1) * g + (i >> 1), k = j * f + i; a[z] += A[e - 1][k]; for (let q = 0; q < 3; q++) b[3 * z + q] += B[e - 1][3 * k + q]; }
      A.push(a); B.push(b);
    }
    let s = null;
    for (let e = etages.length - 1; e >= 0; e--) {
      const { g, x, y } = etages[e], a = A[e], b = B[e], z = new Float32Array(3 * g * g);
      if (!s) { let u = 1e-9; const v = [0, 0, 0]; for (let k = 0; k < g * g; k++) { u += a[k]; for (let q = 0; q < 3; q++) v[q] += b[3 * k + q]; } for (let k = 0; k < 3 * g * g; k++) z[k] = v[k % 3] / u; } else {
        const f = g >> 1; for (let j = 0; j < g; j++) for (let i = 0; i < g; i++) { const X = Math.max(0, Math.min(f - 1.001, i / 2 - 0.25)), Y = Math.max(0, Math.min(f - 1.001, j / 2 - 0.25)), I = Math.floor(X), J = Math.floor(Y), u = X - I, t = Y - J, k = 3 * (J * f + I); for (let q = 0; q < 3; q++) z[3 * (j * g + i) + q] = (s[k + q] * (1 - u) + s[k + 3 + q] * u) * (1 - t) + (s[k + 3 * f + q] * (1 - u) + s[k + 3 * f + 3 + q] * u) * t; }
      }
      s = z;
      for (let t = 0; t < (e ? 40 : 22); t++) for (let j = 0; j < g; j++) for (let i = 0; i < g; i++) {
        const k = j * g + i, w0 = i ? x.w[k - 1] : 0, w1 = i < g - 1 ? x.w[k] : 0, w2 = j ? y.w[k - g] : 0, w3 = j < g - 1 ? y.w[k] : 0, den = a[k] + w0 + w1 + w2 + w3 + 0.04 * ((i > 0) + (i < g - 1) + (j > 0) + (j < g - 1));
        for (let q = 0; q < 3; q++) {
          const c = 3 * k + q; let v = b[c];
          if (i) v += 0.04 * s[c - 3] + w0 * (s[c - 3] + x.v[c - 3]); if (i < g - 1) v += 0.04 * s[c + 3] + w1 * (s[c + 3] - x.v[c]); if (j) v += 0.04 * s[c - 3 * g] + w2 * (s[c - 3 * g] + y.v[c - 3 * g]); if (j < g - 1) v += 0.04 * s[c + 3 * g] + w3 * (s[c + 3 * g] - y.v[c]);
          s[c] += 1.5 * (v / den - s[c]);
        }
      }
    }
    return s;
  };
  // grain de la matière (granito, crépi) : écart ordinaire entre deux cases voisines, en clarté et en teinte ; les tolérances en tiennent compte
  const [gy, gt] = (() => { const a = [], b = []; for (let k = 0; k < n - 1; k += 3) { if (vu[k] < 0.9 || vu[k + 1] < 0.9 || k % G === G - 1) continue; const d = [0, 1, 2].map((q) => l[3 * k + 3 + q] - l[3 * k + q]), y = (d[0] + d[1] + d[2]) / 3; a.push(Math.abs(y)); b.push(Math.hypot(d[0] - y, d[1] - y, d[2] - y)); } if (a.length < 50) return [0, 0]; const m = (t) => t.sort((x, y) => x - y)[t.length >> 1]; return [Math.min(0.12, 1.05 * m(a)) ** 2, Math.min(0.05, 0.75 * m(b)) ** 2]; })();
  // un mur n'est presque jamais la chose la plus sombre de l'image : un fauteuil noir, un écran éteint ne passent pas pour sa peinture
  const clair = (() => { const y = []; for (let k = 0; k < n; k += 2) if (vu[k]) y.push(0.3 * brut[3 * k] + 0.6 * brut[3 * k + 1] + 0.1 * brut[3 * k + 2]); return y.length ? y.sort((a, b) => a - b)[Math.floor(0.6 * y.length)] : 0; })();
  const poids = Float32Array.from(vu, (v, k) => { if (!v) return 0; const e = (0.3 * brut[3 * k] + 0.6 * brut[3 * k + 1] + 0.1 * brut[3 * k + 2]) / (clair + 1e-6), s = Math.max(0, Math.min(1, (e - 0.12) / 0.2)); return v * (0.02 + 0.98 * s) * (pres ? pres((k % G + 0.5) / G, (Math.floor(k / G) + 0.5) / G) : 1); });
  // la lumière change en douceur, la peinture par sauts : de proche en proche, on reste sur la même peinture
  const suivre = (w, tol) => {
    for (let t = 0; t < 24; t++) for (let e = 0; e < n; e++) {
      const k = t & 1 ? n - 1 - e : e; if (!vu[k]) continue; const i = k % G, j = (k / G) | 0; let m = w[k];
      for (const z of [i ? k - 1 : -1, i < G - 1 ? k + 1 : -1, j ? k - G : -1, j < G - 1 ? k + G : -1]) {
        if (z < 0 || w[z] * vu[k] <= m) continue; const a = l[3 * k] - l[3 * z], b = l[3 * k + 1] - l[3 * z + 1], c = l[3 * k + 2] - l[3 * z + 2], y = (a + b + c) / 3;
        m = Math.max(m, 0.995 * w[z] * vu[k] * Math.exp(-(y * y) / (tol + 6 * gy) - ((a - y) ** 2 + (b - y) ** 2 + (c - y) ** 2) / (0.0015 + 6 * gt)));
      }
      w[k] = m;
    }
  };
  // premier appui : la couleur la plus fréquente ; ensuite, tout ce que la lumière trouvée explique
  let m = dominante(l, poids, 0.12), s = Float32Array.from(l, (_, k) => m[k % 3]), sur;
  for (const [tol, lambda] of [[0.3, 0.002], [0.25, 0.004], [0.2, 0.01], [0.14, 0.03]]) {
    const r = Float32Array.from(l, (v, k) => v - s[k]);
    m = dominante(r, poids);
    sur = Float32Array.from(vu, (v, k) => { if (!v) return 0; const a = r[3 * k] - m[0], b = r[3 * k + 1] - m[1], c = r[3 * k + 2] - m[2], y = (a + b + c) / 3; return v * Math.exp(-(y * y) / (tol * tol + 5 * gy) - ((a - y) ** 2 + (b - y) ** 2 + (c - y) ** 2) / ((tol * tol) / 6 + 5 * gt)); });
    suivre(sur, 0.006);
    s = resoudre(sur.map((v) => v * lambda), sur);
  }
  // Ce qui reste de lent sur chaque grande couleur unie (la peinture, une porte) est encore de la lumière : halo, ombre douce.
  { const total = vu.reduce((x, v) => x + v, 0), r = Float32Array.from(l, (v, k) => v - s[k]), pris = Float32Array.from(sur), v = new Float32Array(3 * n), w = new Float32Array(n);
    for (let k = 0; k < n; k++) { w[k] = sur[k]; for (let q = 0; q < 3; q++) v[3 * k + q] = sur[k] * r[3 * k + q]; }
    for (let t = 0; t < 4; t++) {
      const reste = Float32Array.from(vu, (x, k) => Math.max(0, x - 1.5 * pris[k])); if (reste.reduce((x, y) => x + y, 0) < 0.05 * total) break;
      const c = dominante(r, reste), p = Float32Array.from(reste, (x, k) => { if (!x) return 0; const a = r[3 * k] - c[0], b = r[3 * k + 1] - c[1], d = r[3 * k + 2] - c[2], y = (a + b + d) / 3; return x * Math.exp(-(y * y + 6 * ((a - y) ** 2 + (b - y) ** 2 + (d - y) ** 2)) / 0.09); });
      const g = (c[0] + c[1] + c[2]) / 3; suivre(p, Math.hypot(c[0] - g, c[1] - g, c[2] - g) > 0.5 ? 0.04 : 0.006); for (let k = 0; k < n; k++) p[k] = Math.min(p[k], reste[k]);   // couleur vive : une ombre se reconnaît à sa teinte
      const grand = p.reduce((x, y) => x + y, 0) > 0.05 * total;
      for (let k = 0; k < n; k++) if (p[k] > 0) { pris[k] = Math.max(pris[k], p[k]); if (grand) { w[k] += p[k]; for (let q = 0; q < 3; q++) v[3 * k + q] += p[k] * (r[3 * k + q] - c[q]); } }
    }
    const flou = (T, c) => { for (let e = 0; e < 3; e++) for (const [pas, saut] of [[1, G], [G, 1]]) { const u = Float32Array.from(T); for (let j = 0; j < G; j++) for (let i = 0; i < G; i++) for (let q = 0; q < c; q++) { let x = 0; for (let d = -2; d <= 2; d++) x += u[(j * saut + Math.max(0, Math.min(G - 1, i + d)) * pas) * c + q]; T[(j * saut + i * pas) * c + q] = x / 5; } } };
    flou(v, 3); flou(w, 1); for (let k = 0; k < n; k++) for (let q = 0; q < 3; q++) s[3 * k + q] += v[3 * k + q] / (w[k] + 0.03);
  }
  const S = new Float32Array(3 * N * N), c = new Float32Array(3 * N * N), part = new Float32Array(N * N), a = G / N;
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) for (let q = 0; q < 3; q++) {
    let t = 0, u = 0, b = 0; for (let y = 0; y < a; y++) for (let x = 0; x < a; x++) { const k = (j * a + y) * G + i * a + x; t += Math.exp(s[3 * k + q]) / a / a; u += vu[k]; b += vu[k] * brut[3 * k + q]; }
    S[3 * (j * N + i) + q] = Math.max(0.003, t); c[3 * (j * N + i) + q] = u > 0 ? b / u : t; part[j * N + i] = u / a / a;
  }
  return { S, c, vu: part, grain: Math.sqrt(gy), peint: Float32Array.from({ length: N * N }, (_, k) => { let t = 0; for (let y = 0; y < a; y++) for (let x = 0; x < a; x++) t = Math.max(t, sur[(Math.floor(k / N) * a + y) * G + (k % N) * a + x]); return t; }) };
}

export function lireOmbre(S, a, b, q) {
  const X = Math.max(0, Math.min(N - 1.001, a * N - 0.5)), Y = Math.max(0, Math.min(N - 1.001, b * N - 0.5));
  const i = Math.floor(X), j = Math.floor(Y), u = X - i, t = Y - j, k = 3 * (j * N + i) + q;
  return (S[k] * (1 - u) + S[k + 3] * u) * (1 - t) + (S[k + 3 * N] * (1 - u) + S[k + 3 * N + 3] * u) * t;
}

/* ---------- Prévoir la lumière quand le mur recule ---------- */

const SEUIL = 0.94;                                  // une lampe doit expliquer au moins 6 % de mieux
export const M = 10;                                // cases par côté dans les tables de lumière
// Cases plus fines près des coins, là où la lumière change vite. Les nuanceurs font le calcul inverse.
const serre = (w) => (1 - Math.cos(Math.PI * w)) / 2, versCoin = (w) => Math.sin((Math.PI / 2) * w), carre = (w) => w * w;

/**
 * Rend, pour chaque recul, 9 tables M × M :
 *   0 le mur poussé : rapport avec le même point de l'ancien mur ; 1 à 4 la partie ajoutée du sol, du plafond et des côtés :
 *   couleur unie de la surface sous sa nouvelle lumière ; 5 à 8 leur partie d'origine, qui perd la lumière que le mur lui
 *   renvoyait : rapport. `base` : la même couleur unie avant le recul, selon le modèle ; `niveau` : son écart général à la mesure.
 * `ecran(a, b)` : part de l'ancien mur masquée par un meuble (0 à 1) ; il arrête la lumière entre les deux parties.
 * Méthode : les surfaces filmées servent de sources ; ce qui n'a pas été filmé (le fond de la pièce, le plafond au-dessus de la
 * personne, une fenêtre derrière elle) est découpé en grandes zones dont on cherche la clarté, la plus étale possible, pour
 * expliquer la lumière mesurée ; une lampe n'est ajoutée que si elle explique nettement mieux ; puis on refait les rebonds.
 */
export function prevoir({ S, C, P, V, L, H, zs, reculs, ecran = null }) {
  const PI = Math.PI, med = (l) => (l.length ? [...l].sort((a, b) => a - b)[l.length >> 1] : 1), lum = (c) => 0.3 * c[0] + 0.6 * c[1] + 0.1 * c[2];
  const lire = (T, f, a, b) => [0, 1, 2].map((q) => lireOmbre(T[f], a, b, q)), peint = (f, a, b) => P[f][Math.min(N - 1, Math.floor(b * N)) * N + Math.min(N - 1, Math.floor(a * N))];

  // clarté de chaque surface, comparée au mur de part et d'autre de leur coin commun
  const rel = [1, 2, 3, 4].map((f) => {
    const l = [], e = 0.25;
    for (let i = 0; i < 32; i++) {
      const t = (i + 0.5) / 32, a = f < 3 ? [t, f === 1 ? e / H : 1 - e / H] : [f === 3 ? e / L : 1 - e / L, t], b = f < 3 ? [t, e / zs] : [e / zs, t];
      if (peint(f, ...b) > 0.5 && (f === 1 || peint(0, ...a) > 0.5)) { const x = lire(S, 0, ...a), y = lire(S, f, ...b); l.push(y.map((v, q) => v / x[q])); }
    }
    if (l.length < 3) return f === 1 ? [0.6, 0.6, 0.6] : [1, 1, 1];
    l.sort((x, y) => lum(x) - lum(y)); const u = l[Math.floor(l.length * (f === 1 ? 0.85 : 0.5))], m = lum(u), r = u.map((v, q) => (m * med(l.map((x) => x[q] / lum(x)))));
    const net = f > 1 && m > 0.75 && m < 1.33 ? 1 : m; return r.map((v) => Math.max(0.05, Math.min(1.6, (v * net) / m)));      // clarté presque pareille : même peinture
  });
  rel.unshift([1, 1, 1]);
  const mx = Math.max(...rel.flat()), rho = rel.map((r) => r.map((v) => (0.8 * v) / mx));

  // pavés : [x, y, z, nx, ny, nz, aire]
  const bornes = (f) => Array.from({ length: M + 1 }, (_, i) => f(i / M)), bs = bornes(serre), bc = bornes(carre), bv = bornes(versCoin), mil = (b, i) => (b[i] + b[i + 1]) / 2;
  const face = (f, i, j, zb) => {
    const t = mil(bs, f < 3 ? i : j), dt = bs[(f < 3 ? i : j) + 1] - bs[f < 3 ? i : j], w = f < 3 ? j : i, z = mil(zb, w), dz = Math.abs(zb[w + 1] - zb[w]);
    return f < 3 ? [t * L, f === 1 ? 0 : H, z, 0, f === 1 ? 1 : -1, 0, dt * L * dz] : [f === 3 ? 0 : L, t * H, z, f === 3 ? 1 : -1, 0, 0, dt * H * dz];
  };
  const mur = (z) => { const l = []; for (let j = 0; j < M; j++) for (let i = 0; i < M; i++) l.push([mil(bs, i) * L, mil(bs, j) * H, z, 0, 0, 1, (bs[i + 1] - bs[i]) * L * (bs[j + 1] - bs[j]) * H]); return l; };
  const cotes = (zb) => { const l = []; for (let f = 1; f < 5; f++) for (let j = 0; j < M; j++) for (let i = 0; i < M; i++) l.push(face(f, i, j, zb)); return l; };
  const loin = []; for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) loin.push([((i + 0.5) * L) / 4, ((j + 0.5) * H) / 4, zs, 0, 0, -1, (L * H) / 16]);
  const vus = cotes(bc.map((v) => v * zs)), ancien = mur(0), nn = M * M, nf = vus.length;
  const forme = (a, b) => {
    const x = b[0] - a[0], y = b[1] - a[1], z = b[2] - a[2], ci = x * a[3] + y * a[4] + z * a[5], cj = -(x * b[3] + y * b[4] + z * b[5]);
    if (ci <= 0 || cj <= 0) return 0; const r2 = x * x + y * y + z * z; return (ci * cj * b[6]) / (r2 * (PI * r2 + b[6]));
  };
  // couleur moyenne d'un pavé d'origine et part trop claire pour la caméra
  const couleur = (f, a0, a1, b0, b1) => { const c = [0, 0, 0]; let s = 0, u = 0; for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) { const a = a0 + ((i + 0.5) / 4) * (a1 - a0), b = b0 + ((j + 0.5) / 4) * (b1 - b0), v = lire(C, f, a, b); if (Math.max(...v) > 0.86 && peint(f, a, b) < 0.4) s += 1 / 16; u += V[f][Math.min(N - 1, Math.floor(b * N)) * N + Math.min(N - 1, Math.floor(a * N))] / 16; for (let q = 0; q < 3; q++) c[q] += v[q] / 16; } return { c, s, u, g: 0 }; };
  const Bv = vus.map((_, k) => { const f = 1 + Math.floor(k / nn), i = k % M, j = Math.floor(k / M) % M; return f < 3 ? couleur(f, bs[i], bs[i + 1], bc[j], bc[j + 1]) : couleur(f, bc[i], bc[i + 1], bs[j], bs[j + 1]); });
  const Bm = ancien.map((_, k) => couleur(0, bs[k % M], bs[(k % M) + 1], bs[Math.floor(k / M)], bs[Math.floor(k / M) + 1]));

  // zones jamais filmées, chacune avec sa clarté inconnue ; la zone 0 réunit ce qui était trop clair pour la caméra
  const zones = ["trop clair"], zone = (nom) => { if (!zones.includes(nom)) zones.push(nom); return zones.indexOf(nom); };
  Bv.forEach((b, k) => { const f = 1 + Math.floor(k / nn), p = vus[k], loinDuMur = p[2] > 1.5 ? "devant" : "près"; if (f > 1 && b.u < 0.5) b.g = zone(f === 2 ? `plafond ${p[0] > L / 2 ? "droite" : "gauche"} ${loinDuMur}` : `${f === 3 ? "gauche" : "droite"} ${p[1] > 0.55 * H ? "haut" : "bas"} ${loinDuMur}`); });
  const gl = loin.map((p) => zone(`fond ${p[0] > L / 2 ? "droite" : "gauche"} ${p[1] > H / 2 ? "haut" : "bas"}`)), nz = zones.length;

  // ce que reçoit un point dans la pièce d'origine : part connue k, part de chaque zone inconnue g
  const recu = (p, avecMur) => {
    const k = [0, 0, 0], g = new Float64Array(nz); let t = 0;
    const un = (e, B) => { const f = forme(p, e); if (!f) return; t += f; g[0] += f * B.s; if (B.g) g[B.g] += f * (1 - B.u); for (let q = 0; q < 3; q++) k[q] += f * B.c[q]; };
    vus.forEach((e, i) => un(e, Bv[i])); if (avecMur) ancien.forEach((e, i) => un(e, Bm[i]));
    loin.forEach((e, i) => { const f = forme(p, e); t += f; g[gl[i]] += f; });
    return { k, g, t };
  };
  const mesures = [], ajouter = (p, f, a, b) => { if (peint(f, a, b) < 0.6) return; const r = recu(p, f > 0), y = lire(S, f, a, b).map((v, q) => v / rho[f][q]); if (Math.min(...y) < 0.01) return; mesures.push({ p, f, y, k: r.k.map((v) => v / r.t), g: Array.from(r.g, (v) => v / r.t), poids: p[1] < 0.5 ? 0.4 : 1 }); };      // le bas des murs est souvent sali
  ancien.forEach((p) => ajouter(p, 0, p[0] / L, p[1] / H));
  vus.forEach((p, k) => { const f = 1 + Math.floor(k / nn); if (p[2] < 2.2) f < 3 ? ajouter(p, f, p[0] / L, p[2] / zs) : ajouter(p, f, p[2] / zs, p[1] / H); });
  const point = (p, l) => { const x = l[0] - p[0], y = l[1] - p[1], z = l[2] - p[2], c = x * p[3] + y * p[4] + z * p[5], r2 = x * x + y * y + z * z + 0.02; return c > 0 ? c / (r2 * Math.sqrt(r2)) : 0; };
  const cone = (p, l) => { const v = point(p, l); if (!v) return 0; const y = l[1] - p[1]; return (3 * v * y * y) / ((l[0] - p[0]) ** 2 + y * y + (l[2] - p[2]) ** 2 + 0.02); };

  const moyen = [0, 1, 2].map((q) => med(mesures.map((m) => m.y[q])));
  // moindres carrés positifs, en écart relatif, insensibles aux points inexplicables (ombre d'un meuble)
  const ajuster = (lampes, tours = 4) => {
    const col = mesures.map((m) => [...m.g, ...lampes.flatMap((l) => [point(m.p, l), cone(m.p, l)])]), n = nz + 2 * lampes.length, X = [[], [], []]; let cout = 0; const w = Float32Array.from(mesures, (m) => m.poids);
    for (let q = 0; q < 3; q++) X[q] = new Array(n).fill(0);
    for (let t = 0; t < tours; t++) {
      for (let q = 0; q < 3; q++) {
        const A = Array.from({ length: n }, () => new Float64Array(n)), B = new Float64Array(n), etale = (3e-5 * mesures.length) / (moyen[q] * moyen[q]);
        mesures.forEach((m, i) => { const g = w[i] / (m.y[q] * m.y[q]), y = m.y[q] - m.k[q]; for (let a = 0; a < n; a++) { const v = g * col[i][a]; if (!v) continue; B[a] += v * y; for (let b = 0; b <= a; b++) A[a][b] += v * col[i][b]; } });
        for (let a = 0; a < n; a++) { for (let b = 0; b < a; b++) A[b][a] = A[a][b]; if (a && a < nz) A[a][a] += etale; }
        for (let r = 0; r < 60; r++) for (let a = 0; a < n; a++) { let v = B[a]; for (let b = 0; b < n; b++) if (b !== a) v -= A[a][b] * X[q][b]; X[q][a] = Math.max(0, v / (A[a][a] + 1e-6)); }
      }
      cout = 0;
      mesures.forEach((m, i) => { let e = 0; for (let q = 0; q < 3; q++) { let v = m.k[q]; for (let a = 0; a < n; a++) v += col[i][a] * X[q][a]; e += (v / m.y[q] - 1) ** 2 / 3; } w[i] = m.poids / (1 + e / 0.03); cout += m.poids * Math.log(1 + e / 0.03); });
    }
    return { X, cout: cout / mesures.reduce((s, m) => s + m.poids, 0) };
  };
  const lampes = []; let A = ajuster(lampes);
  for (let essai = 0; essai < 2 && mesures.length > 40; essai++) {
    // une lampe se trouve près du plafond, près d'un mur, ou derrière la personne ; au milieu de l'image, on l'aurait vue
    let best = null; const voir = (l) => { if (l[0] < 0.2 || l[1] < 0.9 || l[2] < 0.2 || l[0] > L - 0.2 || l[1] > H - 0.15 || l[2] > zs + 2.6 || (l[2] < zs && l[1] < H - 1 && Math.min(l[0], L - l[0], l[2]) > 0.5)) return; const a = ajuster([...lampes, l], 2); if (!best || a.cout < best.a.cout) best = { l, a }; };
    for (let x = 0; x < 7; x++) for (let y = 0; y < 5; y++) for (let z = 0; z < 7; z++) voir([((x + 0.5) * L) / 7, ((y + 0.7) * H) / 5.4, z < 5 ? 0.2 + ((z * z) / 16) * (zs - 0.4) : zs + 1.2 * (z - 4)]);      // les deux derniers rangs : derrière la personne
    for (let pas = 0.28; pas > 0.05 && best; pas /= 2) { const c = best.l; for (let x = -1; x <= 1; x++) for (let y = -1; y <= 1; y++) for (let z = -1; z <= 1; z++) if (x || y || z) voir([c[0] + x * pas, c[1] + y * pas, c[2] + z * pas]); }
    if (!best) break; const a = ajuster([...lampes, best.l]); if (a.cout > SEUIL * A.cout) break; lampes.push(best.l); A = a;
  }
  const { X } = A, direct = (p, r) => [0, 1, 2].map((q) => { let v = 0; for (let g = 0; g < nz; g++) v += r.g[g] * X[q][g]; lampes.forEach((l, i) => (v += r.t * (point(p, l) * X[q][nz + 2 * i] + cone(p, l) * X[q][nz + 1 + 2 * i]))); return v; });

  // lumière d'origine selon le modèle, et écart local avec la mesure (halo d'une lampe, ombre d'un meuble)
  const E0 = [...ancien, ...vus].map((p, i) => { const r = recu(p, i >= nn), d = direct(p, r); return [0, 1, 2].map((q) => (r.k[q] + d[q]) / r.t); });
  const ecarts = [[], [], [], [], []]; [...ancien, ...vus].forEach((p, i) => { const f = Math.floor(i / nn), a = f === 0 ? [p[0] / L, p[1] / H] : f < 3 ? [p[0] / L, p[2] / zs] : [p[2] / zs, p[1] / H]; if (p[2] < 0.7 && peint(f, ...a) > 0.5) ecarts[f].push(lire(S, f, ...a).map((v, q) => Math.max(0.3, Math.min(3, v / rho[f][q] / Math.max(1e-4, E0[i][q]))))); });
  // niveau général de chaque surface ; au sol, l'ombre des meubles ne compte pas
  const niveau = ecarts.map((l, f) => { if (l.length < 4) return [1, 1, 1]; l.sort((x, y) => lum(x) - lum(y)); const u = l[Math.floor(l.length * (f === 1 ? 0.8 : 0.5))], m = lum(u); return [0, 1, 2].map((q) => m * med(l.map((x) => x[q] / lum(x)))); });
  const base = new Float32Array(5 * nn * 4).fill(1); E0.forEach((e, i) => { for (let q = 0; q < 3; q++) base[4 * i + q] = e[q] * rho[Math.floor(i / nn)][q]; });
  const nl = loin.length, couches = [], nv = nf + nl, zero = mur(0);
  const masque = Float32Array.from({ length: nn }, (_, k) => { if (!ecran) return 0; let s = 0; const i = k % M, j = Math.floor(k / M); for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) s += ecran(bs[i] + ((x + 0.5) / 4) * (bs[i + 1] - bs[i]), bs[j] + ((y + 0.5) / 4) * (bs[j + 1] - bs[j])) / 16; return s; });
  const casier = (t) => Math.max(0, Math.min(M - 1, Math.floor((Math.acos(1 - 2 * Math.max(0, Math.min(1, t))) / PI) * M)));
  const libre = (a, b) => { const t = a[2] / (a[2] - b[2]); return 1 - masque[casier((a[1] + t * (b[1] - a[1])) / H) * M + casier((a[0] + t * (b[0] - a[0])) / L)]; };   // a devant, b derrière l'ancien mur
  const dos = zero.map((p, k) => [p[0], p[1], 0, 0, 0, -1, p[6] * masque[k]]), avantM = zero.map((p, k) => [p[0], p[1], 0, 0, 0, 1, p[6] * masque[k]]);
  const origine = [...vus, ...loin], F0 = new Float32Array(nv * nv), Fa = new Float32Array(nv * 3), T0 = new Float32Array(nv);
  origine.forEach((a, i) => { origine.forEach((b, j) => { const f = i === j ? 0 : forme(a, b); F0[i * nv + j] = f; T0[i] += f; }); avantM.forEach((b, j) => { const f = b[6] ? forme(a, b) : 0; T0[i] += f; for (let q = 0; q < 3; q++) Fa[3 * i + q] += f * Bm[j].c[q]; }); });
  const Ef = new Float32Array(3 * nl); loin.forEach((p, k) => { const r = recu(p, true), e = direct(p, r); for (let q = 0; q < 3; q++) Ef[3 * k + q] = (r.k[q] + e[q]) / r.t; });
  const emis = Bv.map((b) => (b.s || b.g ? [0, 1, 2].map((q) => b.s * X[q][0] + (b.g ? (1 - b.u) * X[q][b.g] : 0)) : null));
  for (const d of reculs) {
    // d'abord les surfaces d'origine, puis le mur poussé, la partie ajoutée et le dos des meubles
    const Q = [...mur(-d), ...cotes(bv.map((v) => -v * d)), ...dos], P = [...origine, ...Q], n = P.length, F = new Float32Array(n * n), dir = new Float32Array(3 * n), tot = new Float32Array(n);
    for (let i = 0; i < nv; i++) { tot[i] = T0[i]; for (let j = 0; j < nv; j++) F[i * n + j] = F0[i * nv + j]; }
    for (let i = 0; i < n; i++) for (let j = i < nv ? nv : 0; j < n; j++) {
      if (i === j) continue; let f = forme(P[i], P[j]); if (!f) continue;
      if (i < nv) f *= libre(P[i], P[j]); else if (j < nv) f *= libre(P[j], P[i]);
      F[i * n + j] = f; tot[i] += f;
    }
    // lumière directe : fenêtre et lampes ; elles ne dépendent pas du mur, mais un meuble peut les cacher
    for (let i = 0; i < n; i++) {
      const v = [0, 0, 0]; for (let j = 0; j < nf; j++) { const f = F[i * n + j]; if (f && emis[j]) for (let q = 0; q < 3; q++) v[q] += f * emis[j][q]; }
      lampes.forEach((l, u) => { const o = tot[i] * (i < nv ? 1 : libre(l, P[i])), g = o * point(P[i], l), c = o * cone(P[i], l); for (let q = 0; q < 3; q++) v[q] += g * X[q][nz + 2 * u] + c * X[q][nz + 1 + 2 * u]; });
      for (let q = 0; q < 3; q++) dir[3 * i + q] = (v[q] + (i < nv ? Fa[3 * i + q] : 0)) / tot[i];
    }
    // rebonds : chaque surface d'origine renvoie sa couleur filmée, corrigée du changement de lumière
    const E = new Float32Array(3 * n), B = new Float32Array(3 * n);
    const renvoi = (i) => { for (let q = 0; q < 3; q++) { const e = E[3 * i + q]; B[3 * i + q] = i < nf ? Bv[i].c[q] * (Bv[i].s + (1 - Bv[i].s) * (e / Math.max(1e-4, E0[nn + i][q]))) : i < nv ? X[q][gl[i - nf]] * (0.5 + 0.5 * (e / Math.max(1e-4, Ef[3 * (i - nf) + q]))) : (i < nv + 5 * nn ? rho[Math.floor((i - nv) / nn)][q] : 0.35) * e; } };
    for (let i = 0; i < n; i++) { for (let q = 0; q < 3; q++) E[3 * i + q] = i < nf ? E0[nn + i][q] : i < nv ? Ef[3 * (i - nf) + q] : dir[3 * i + q] + 0.3; renvoi(i); }
    for (let tour = 0; tour < 7; tour++) for (let i = 0; i < n; i++) {
      let r = 0, g = 0, b = 0; const l = i * n; for (let j = 0; j < n; j++) { const f = F[l + j]; if (f) { r += f * B[3 * j]; g += f * B[3 * j + 1]; b += f * B[3 * j + 2]; } }
      E[3 * i] = r / tot[i] + dir[3 * i]; E[3 * i + 1] = g / tot[i] + dir[3 * i + 1]; E[3 * i + 2] = b / tot[i] + dir[3 * i + 2]; renvoi(i);
    }
    const O = new Float32Array(9 * nn * 4).fill(1);
    for (let k = 0; k < nn; k++) for (let q = 0; q < 3; q++) {
      O[4 * k + q] = E[3 * (nv + k) + q] / Math.max(1e-4, E0[k][q]);
      for (let f = 1; f < 5; f++) { O[4 * (f * nn + k) + q] = E[3 * (nv + f * nn + k) + q] * rho[f][q]; O[4 * ((f + 4) * nn + k) + q] = E[3 * ((f - 1) * nn + k) + q] / Math.max(1e-4, E0[nn + (f - 1) * nn + k][q]); }
    }
    couches.push(O);
  }
  return { n: M, reculs, couches, base, niveau, clarte: rho, lampes: lampes.map((l, i) => ({ ou: l.map((v) => +v.toFixed(2)), force: [0, 1, 2].map((q) => +X[q][nz + 2 * i].toFixed(3)), cone: [0, 1, 2].map((q) => +X[q][nz + 1 + 2 * i].toFixed(3)) })), fond: X.map((v) => gl.reduce((s, g) => s + v[g] / gl.length, 0)), zones: Object.fromEntries(zones.map((z, g) => [z, +(X[1][g] / moyen[1]).toFixed(2)])), ecartMoyen: +Math.sqrt(0.03 * (Math.exp(A.cout) - 1)).toFixed(3), mesures: mesures.length };
}
