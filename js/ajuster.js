// Met d'accord, en une fois, toutes les images gardées et tous les repères : places du téléphone (un lacet, un déplacement) et places des repères.
// Sans cela, chaque petite erreur se transmet à la suivante, et la pièce change lentement de taille.

/** Résout S x = b sur place (S symétrique, rangée par lignes, moitié basse remplie). */
function cholesky(S, b, n) {
  for (let j = 0; j < n; j++) { const J = j * n; let s = S[J + j]; for (let k = 0; k < j; k++) s -= S[J + k] * S[J + k]; if (!(s > 1e-12)) return false; const d = Math.sqrt(s); S[J + j] = d; for (let i = j + 1; i < n; i++) { const I = i * n; let t = S[I + j]; for (let k = 0; k < j; k++) t -= S[I + k] * S[J + k]; S[I + j] = t / d; } }
  for (let i = 0; i < n; i++) { let t = b[i]; for (let k = 0; k < i; k++) t -= S[i * n + k] * b[k]; b[i] = t / S[i * n + i]; }
  for (let i = n - 1; i >= 0; i--) { let t = b[i]; for (let k = i + 1; k < n; k++) t -= S[k * n + i] * b[k]; b[i] = t / S[i * n + i]; } return true;
}

/**
 * cles : images gardées, dans l'ordre du temps : { C (caméra → repère du téléphone, 16 nombres par colonnes), T (repère du téléphone → pièce),
 * saut (la position a sauté depuis l'image d'avant), j (repères vus), u, v (où, en tangentes), s (précision, en tangentes) }.
 * P : places des n repères ; elles sont corrigées sur place, comme les T. Rend { I (information sur chaque repère, 9 nombres), vus, erreur, tours }.
 */
export function ajuster(cles, P, n, { tours = 4 } = {}) {
  const K = cles.length, N = 4 * K; if (K < 3) return null; const nb = new Int32Array(n + 1); for (const c of cles) for (let i = 0; i < c.j.length; i++) nb[c.j[i]]++; let m = 0, plus = 0; const ou = new Int32Array(n + 1); for (let j = 0; j < n; j++) { if (nb[j] < 2) nb[j] = 0; ou[j] = m; m += nb[j]; plus = Math.max(plus, nb[j]); } ou[n] = m; if (m < 40) return null;
  const qui = new Int32Array(m), U = new Float64Array(m), V = new Float64Array(m), G = new Float64Array(m), pos = ou.slice(); cles.forEach((c, k) => { for (let i = 0; i < c.j.length; i++) { const j = c.j[i]; if (!nb[j]) continue; const o = pos[j]++; qui[o] = k; U[o] = c.u[i]; V[o] = c.v[i]; G[o] = 1 / c.s[i]; } });
  let th = new Float64Array(K), O = new Float64Array(3 * K); cles.forEach(({ C, T }, k) => { th[k] = Math.atan2(T[8], T[10]); for (let q = 0; q < 3; q++) O[3 * k + q] = T[q] * C[12] + T[4 + q] * C[13] + T[8 + q] * C[14] + T[12 + q]; });
  const R = new Float64Array(9 * K), tourner = () => { for (let k = 0; k < K; k++) { const C = cles[k].C, c = Math.cos(th[k]), s = Math.sin(th[k]); for (let q = 0; q < 3; q++) { const x = C[4 * q], y = C[4 * q + 1], z = C[4 * q + 2]; R[9 * k + 3 * q] = c * x + s * z; R[9 * k + 3 * q + 1] = y; R[9 * k + 3 * q + 2] = -s * x + c * z; } } };
  // d'une image gardée à la suivante, le téléphone sait très bien de combien il a bougé, sauf quand il s'est perdu
  const liens = []; for (let k = 1; k < K; k++) { const a = cles[k - 1].C, b = cles[k].C, d = [b[12] - a[12], b[13] - a[13], b[14] - a[14]], l = Math.hypot(...d), an = Math.acos(Math.max(-1, Math.min(1, a[8] * b[8] + a[9] * b[9] + a[10] * b[10]))); liens.push({ d, wt: cles[k].saut ? 1 : 1 / (0.0015 + 0.015 * l + 0.006 * an) ** 2, wa: cles[k].saut ? 0.5 : 1 / (0.0006 + 0.004 * an + 0.002 * l) ** 2 }); }
  const S = new Float64Array(N * N), b = new Float64Array(N), W = new Float64Array(12 * plus), E = new Float64Array(12 * plus), Hi = new Float64Array(9 * n), gp = new Float64Array(3 * n), WW = new Float64Array(12 * m), I = new Float64Array(9 * n), vus = new Uint16Array(n); let lam = 1e-4, cout = Infinity, garde = null, faits = 0, erreur = 0;
  const monter = () => {
    S.fill(0); b.fill(0); tourner(); let c = 0, e2 = 0, ne = 0; for (let j = 0; j < n; j++) {
      const t = nb[j]; if (!t) continue; const px = P[3 * j], py = P[3 * j + 1], pz = P[3 * j + 2]; let h0 = 0, h1 = 0, h2 = 0, h3 = 0, h4 = 0, h5 = 0, g0 = 0, g1 = 0, g2 = 0, bons = 0;
      for (let i = 0; i < t; i++) {
        const o = ou[j] + i, k = qui[o], r = 9 * k, dx = px - O[3 * k], dy = py - O[3 * k + 1], dz = pz - O[3 * k + 2], X = R[r] * dx + R[r + 1] * dy + R[r + 2] * dz, Y = R[r + 3] * dx + R[r + 4] * dy + R[r + 5] * dz, Z = -(R[r + 6] * dx + R[r + 7] * dy + R[r + 8] * dz), w12 = 12 * o; if (Z < 0.15) { WW.fill(0, w12, w12 + 12); c += 9; continue; }
        const u = X / Z, v = Y / Z, ru = U[o] - u, rv = V[o] - v, g = G[o] * G[o], q2 = (ru * ru + rv * rv) * g, w = g / (1 + q2 / 9) ** 2; c += q2 / (1 + q2 / 9); if (q2 < 9) { bons++; e2 += q2; ne++; }
        const a0 = (R[r] + u * R[r + 6]) / Z, a1 = (R[r + 1] + u * R[r + 7]) / Z, a2 = (R[r + 2] + u * R[r + 8]) / Z, b0 = (R[r + 3] + v * R[r + 6]) / Z, b1 = (R[r + 4] + v * R[r + 7]) / Z, b2 = (R[r + 5] + v * R[r + 8]) / Z, at = -dz * a0 + dx * a2, bt = -dz * b0 + dx * b2;
        h0 += w * (a0 * a0 + b0 * b0); h1 += w * (a0 * a1 + b0 * b1); h2 += w * (a0 * a2 + b0 * b2); h3 += w * (a1 * a1 + b1 * b1); h4 += w * (a1 * a2 + b1 * b2); h5 += w * (a2 * a2 + b2 * b2); g0 += w * (a0 * ru + b0 * rv); g1 += w * (a1 * ru + b1 * rv); g2 += w * (a2 * ru + b2 * rv);
        const A = [at, -a0, -a1, -a2], B = [bt, -b0, -b1, -b2], s = 4 * k; for (let p = 0; p < 4; p++) { b[s + p] += w * (A[p] * ru + B[p] * rv); for (let q = 0; q <= p; q++) S[(s + p) * N + s + q] += w * (A[p] * A[q] + B[p] * B[q]); WW[w12 + 3 * p] = w * (A[p] * a0 + B[p] * b0); WW[w12 + 3 * p + 1] = w * (A[p] * a1 + B[p] * b1); WW[w12 + 3 * p + 2] = w * (A[p] * a2 + B[p] * b2); }
      }
      vus[j] = bons; I.set([h0, h1, h2, h1, h3, h4, h2, h4, h5], 9 * j); const f = 1 + lam; h0 = h0 * f + 0.5; h3 = h3 * f + 0.5; h5 = h5 * f + 0.5; const c0 = h3 * h5 - h4 * h4, c1 = h2 * h4 - h1 * h5, c2 = h1 * h4 - h2 * h3, de = h0 * c0 + h1 * c1 + h2 * c2, z = 9 * j; Hi[z] = c0 / de; Hi[z + 1] = Hi[z + 3] = c1 / de; Hi[z + 2] = Hi[z + 6] = c2 / de; Hi[z + 4] = (h0 * h5 - h2 * h2) / de; Hi[z + 5] = Hi[z + 7] = (h1 * h2 - h0 * h4) / de; Hi[z + 8] = (h0 * h3 - h1 * h1) / de; gp[3 * j] = g0; gp[3 * j + 1] = g1; gp[3 * j + 2] = g2;
      // on élimine le repère : il ne reste que les places du téléphone
      for (let i = 0; i < t; i++) { const w = 12 * (ou[j] + i), s = 4 * qui[ou[j] + i]; for (let p = 0; p < 4; p++) { const x = WW[w + 3 * p], y = WW[w + 3 * p + 1], q = WW[w + 3 * p + 2], e0 = x * Hi[z] + y * Hi[z + 3] + q * Hi[z + 6], e1 = x * Hi[z + 1] + y * Hi[z + 4] + q * Hi[z + 7], e2_ = x * Hi[z + 2] + y * Hi[z + 5] + q * Hi[z + 8]; b[s + p] -= e0 * g0 + e1 * g1 + e2_ * g2; const L = (s + p) * N; for (let a = 0; a <= i; a++) { const y0 = 12 * (ou[j] + a), s2 = 4 * qui[ou[j] + a], fin = a === i ? p : 3; for (let r = 0; r <= fin; r++) S[L + s2 + r] -= e0 * WW[y0 + 3 * r] + e1 * WW[y0 + 3 * r + 1] + e2_ * WW[y0 + 3 * r + 2]; } } }
    }
    for (let k = 1; k < K; k++) {
      const { d, wt, wa } = liens[k - 1], co = Math.cos(th[k - 1]), si = Math.sin(th[k - 1]), x = co * d[0] + si * d[2], y = d[1], z = -si * d[0] + co * d[2], a = 3 * (k - 1), e = [Math.atan2(Math.sin(th[k] - th[k - 1]), Math.cos(th[k] - th[k - 1])), O[a + 3] - O[a] - x, O[a + 4] - O[a + 1] - y, O[a + 5] - O[a + 2] - z], q2 = wa * e[0] ** 2 + wt * (e[1] ** 2 + e[2] ** 2 + e[3] ** 2), q = Math.sqrt(q2), ro = q < 3 ? 1 : 3 / q; c += q < 3 ? q2 : 6 * q - 9; const w = [wa * ro, wt * ro, wt * ro, wt * ro];
      // un déplacement qui contredit les repères compte moins, mais compte toujours : c'est lui qui donne la taille de la pièce
      // dérivées : colonnes lacet, x, y, z de l'image d'avant puis de celle-ci
      const J = [[-1, 0, 0, 0, 1, 0, 0, 0], [-z, -1, 0, 0, 0, 1, 0, 0], [0, 0, -1, 0, 0, 0, 1, 0], [x, 0, 0, -1, 0, 0, 0, 1]], s = 4 * (k - 1); for (let l = 0; l < 4; l++) for (let p = 0; p < 8; p++) { if (!J[l][p]) continue; b[s + p] -= w[l] * J[l][p] * e[l]; for (let q = 0; q <= p; q++) S[(s + p) * N + s + q] += w[l] * J[l][p] * J[l][q]; }
    }
    erreur = Math.sqrt(e2 / Math.max(1, 2 * ne)); return c;
  };
  for (let t = 0; t <= tours; t++) {
    const c = monter(); if (c > cout * 1.0001) { P.set(garde.P); th = garde.th; O = garde.O; lam *= 30; cout = Infinity; garde = null; if (lam > 1) break; monter(); } const fini = cout - c < 1e-3 * c; cout = c; faits = t; if (t === tours || fini) break; garde = { P: P.slice(0, 3 * n), th: th.slice(), O: O.slice() };
    for (let i = 0; i < N; i++) S[i * N + i] *= 1 + lam; for (let i = 0; i < 4; i++) S[i * N + i] += 1e12; if (!cholesky(S, b, N)) break;
    for (let j = 0; j < n; j++) { const q = nb[j]; if (!q) continue; let x = gp[3 * j], y = gp[3 * j + 1], z = gp[3 * j + 2]; for (let i = 0; i < q; i++) { const w = 12 * (ou[j] + i), s = 4 * qui[ou[j] + i]; for (let p = 0; p < 4; p++) { const d = b[s + p]; x -= WW[w + 3 * p] * d; y -= WW[w + 3 * p + 1] * d; z -= WW[w + 3 * p + 2] * d; } } const h = 9 * j; P[3 * j] += Hi[h] * x + Hi[h + 1] * y + Hi[h + 2] * z; P[3 * j + 1] += Hi[h + 3] * x + Hi[h + 4] * y + Hi[h + 5] * z; P[3 * j + 2] += Hi[h + 6] * x + Hi[h + 7] * y + Hi[h + 8] * z; }
    for (let k = 0; k < K; k++) { th[k] += b[4 * k]; for (let q = 0; q < 3; q++) O[3 * k + q] += b[4 * k + 1 + q]; } lam = Math.max(1e-5, lam / 5);
  }
  cles.forEach((k, i) => { const c = Math.cos(th[i]), s = Math.sin(th[i]), [x, y, z] = [k.C[12], k.C[13], k.C[14]]; k.T = [c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, O[3 * i] - c * x - s * z, O[3 * i + 1] - y, O[3 * i + 2] + s * x - c * z, 1]; });
  return { I, vus, erreur, tours: faits, cout };
}
