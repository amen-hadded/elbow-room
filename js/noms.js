// Les huit familles de choses que nommer.js reconnaît, et de quoi lire sa réponse en un point de l'image.
export const NOMS = ["mur", "sol", "plafond", "tapis", "porte", "ouverture", "personne", "objet"], MUR = 0, SOL = 1, PLAFOND = 2, TAPIS = 3, PORTE = 4, OUVERTURE = 5, PERSONNE = 6, OBJET = 7;

/** N : { l, h, v : huit notes par case }. Rend la famille au point (x, y), de 0 à 1, première ligne en haut. */
export function nomEn(N, x, y) {
  const { l, h, v } = N, u = Math.max(0, Math.min(l - 1, x * l - 0.5)), w = Math.max(0, Math.min(h - 1, y * h - 0.5)), x0 = Math.floor(u), y0 = Math.floor(w), dx = x0 < l - 1 ? 8 : 0, dy = y0 < h - 1 ? 8 * l : 0, fx = u - x0, fy = w - y0, o = 8 * (y0 * l + x0); let b = 0, m = -Infinity;
  for (let k = 0; k < 8; k++) { const z = (1 - fy) * ((1 - fx) * v[o + k] + fx * v[o + dx + k]) + fy * ((1 - fx) * v[o + dy + k] + fx * v[o + dy + dx + k]); if (z > m) { m = z; b = k; } } return b;
}

/**
 * Ce qu'il y a sur une surface plane de la pièce, vu de toutes les images nommées : sol, murs de côté, plafond.
 * vues : [{ N, A, P }] ; coin : un coin de la surface, a et b : ses deux côtés (vecteurs, en mètres) ; na × nb cases. Rend les votes, huit par case.
 */
export function etendue(vues, coin, a, b, na, nb) {
  const V = new Float32Array(na * nb * 8); for (const { N, A, P } of vues) for (let j = 0; j < nb; j++) for (let i = 0; i < na; i++) {
    const s = (i + 0.5) / na, t = (j + 0.5) / nb, x = coin[0] + a[0] * s + b[0] * t - A[12], y = coin[1] + a[1] * s + b[1] * t - A[13], z = coin[2] + a[2] * s + b[2] * t - A[14], w = -(x * A[8] + y * A[9] + z * A[10]); if (w < 0.25) continue;
    const u = (((x * A[0] + y * A[1] + z * A[2]) / w) * P[0] - P[8] + 1) / 2, v = (1 - ((x * A[4] + y * A[5] + z * A[6]) / w) * P[5] + P[9]) / 2; if (u < 0.01 || v < 0.01 || u > 0.99 || v > 0.99) continue; V[8 * (j * na + i) + nomEn(N, u, v)] += 1 / (1 + w);
  } return V;
}

/** La couleur de la personne reconnue dans une image (rgba, l × h ; N, ses notes) : 16 × 16 × 16 couleurs, 255 si on ne la voit que sur elle, 0 si on ne la voit qu'autour, 128 si on ne sait pas. null s'il n'y a personne. */
export function teinte(rgba, l, h, N) {
  const { l: a, h: b, v } = N, m = new Float32Array(a * b); let n = 0; for (let k = 0; k < a * b; k++) { let x = -99; for (let q = 0; q < 8; q++) if (q !== PERSONNE && v[8 * k + q] > x) x = v[8 * k + q]; m[k] = v[8 * k + PERSONNE] - x; if (m[k] > 1) n++; } if (n < 2) return null;
  const V = [new Float32Array(4096), new Float32Array(4096)], S = [1e-6, 1e-6]; for (let y = 0; y < h; y++) for (let x = 0; x < l; x++) { const e = m[Math.floor((y * b) / h) * a + Math.floor((x * a) / l)], q = e > 1 ? 0 : e < -1.5 ? 1 : 2; if (q > 1) continue; const k = 4 * (y * l + x); V[q][((rgba[k + 2] >> 4) << 8) | ((rgba[k + 1] >> 4) << 4) | (rgba[k] >> 4)]++; S[q]++; }
  for (const q of [0, 1]) for (let tour = 0; tour < 2; tour++) for (const pas of [1, 16, 256]) { const e = V[q], f = new Float32Array(4096); for (let k = 0; k < 4096; k++) { const i = Math.floor(k / pas) % 16; f[k] = 0.5 * e[k] + 0.25 * (e[i ? k - pas : k] + e[i < 15 ? k + pas : k]); } V[q] = f; }
  return Uint8Array.from({ length: 4096 }, (_, k) => Math.round(128 + 42 * Math.max(-3, Math.min(3, Math.log((V[0][k] / S[0] + 4e-4) / (V[1][k] / S[1] + 4e-4))))));
}
