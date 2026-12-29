// La carte de la pièce. En marchant, on garde quelques photos ; on ajuste ensemble leurs places et la distance de chaque pastille, jusqu'à ce
// que tout se recoupe. Tourne en arrière-plan : le suivi se sert de la dernière version.
import { BOITE, N, Reperage, cholesky, comparer, composer, eclairer, mesures, relatif, tenue, tourner } from "./reperage.js";

const PRES = 0.12, LARGE = 9;                                   // erreur tolérée partout (points du niveau 0) ; au-delà de LARGE, une mesure ne compte plus

export class Carte {
  /** cam : { l, h, f, k }, partagé avec le suivi ; surBoite(pose, a, b) : distance de la boîte ; rayon(x, y) : direction d'un point de l'image. */
  constructor(cam, { surBoite, rayon }) { this.cam = cam; this.surBoite = surBoite; this.rayon = rayon; this.photos = []; this.M = mesures(1600); this.ms = 0; }

  /** Les photos où l'on revoit le mieux les pastilles de K, et de points de vue variés. */
  vis(K, combien) {
    const { l, h, f } = this.cam, r = []; for (const P of this.photos) {
      if (P === K) continue; const { R, t } = relatif(K.pose, P.pose); let n = 0, s = 0; for (let i = 0; i < K.n; i += 3) { const a = K.a[i], b = K.b[i], d = K.d[i], w = -(R[6] * a + R[7] * b - R[8] + t[2] * d); if (w < 0.1) continue; const x = f * (R[0] * a + R[1] * b - R[2] + t[0] * d) / w, y = f * (R[3] * a + R[4] * b - R[5] + t[1] * d) / w; if (Math.abs(x) < l / 2 - 8 && Math.abs(y) < h / 2 - 8) { n++; s += d; } }
      if (3 * n > 24 && n > 0.06 * K.n) r.push({ P, n, base: Math.hypot(...t) * (s / n) });
    }
    // d'abord celles qui apportent le plus de recul, à condition de bien se recouvrir
    r.sort((a, b) => b.n * Math.min(0.3, b.base) - a.n * Math.min(0.3, a.base)); return r.slice(0, combien).map((x) => x.P);
  }

  /** Un pas : tout le monde bouge un peu, vers l'accord général. Rend l'ampleur du mouvement. */
  ajuster() {
    const t0 = performance.now(), { photos, M, cam } = this, np = photos.length; if (np < 2) return 0; const jeux = cam.flous.map((v) => Math.sqrt(BOITE * BOITE + v)), jeu = (K, i) => jeux[K.face[i]] ?? BOITE, D = 6 * (np - 1), H = new Float64Array(D * D), g = new Float64Array(D), rang = new Map(photos.map((P, i) => [P, i - 1])), suite = [];
    for (const K of photos) {
      if (!K.n) continue; const cibles = this.vis(K, K === photos[0] ? 7 : 4); if (!cibles.length) continue; const T = cibles.length, L = 6 * (T + 1), n = K.n, E = new Float64Array(n * L), hd = new Float64Array(n), gd = new Float64Array(n), vus = new Float32Array(n), bons = new Float32Array(n); K.dt.set(K.d);
      for (let i = 0; i < n; i++) { const p = tenue(K.d[i], K.db[i], K.vh[i], jeu(K, i)); hd[i] = p + 1 / (0.5 * K.db[i]) ** 2; gd[i] = p * (K.db[i] - K.d[i]); }
      const HL = new Float64Array(L * L), gL = new Float64Array(L), j0 = new Float64Array(L), j1 = new Float64Array(L);
      for (let t = 0; t < T; t++) {
        const P = cibles[t], rel = relatif(K.pose, P.pose), { R, t: [tx, ty, tz] } = rel, m = comparer(K, 0, rel, P.vues, cam, P.va, cam.lecture, 0, M, 0), o = 6 * (t + 1); eclairer(M, 0, m);
        for (let i = 0; i < m; i++) {
          const p = M.quel[i]; vus[p]++; if (M.ncc[i] < 0.55) continue; const pr = (PRES * M.taille[i]) ** 2, a = M.s00[i] + pr, b = M.s01[i], d = M.s11[i] + pr, det = 1 / (a * d - b * b), w0 = d * det, w1 = -b * det, w2 = a * det, rx = M.mx[i], ry = M.my[i], Ma = rx * (w0 * rx + w1 * ry) + ry * (w1 * rx + w2 * ry), q0 = M.q[2 * i], q1 = M.q[2 * i + 1];
          if (Ma > LARGE) continue; const w = (1 - Ma / LARGE) ** 2 * Math.min(1, (M.ncc[i] - 0.55) / 0.3); bons[p] += w;
          // lignes du système : photo de départ (0-5), photo d'arrivée
          const z = 2 * N * i; for (let c = 0; c < 2; c++) { const J = M.J, y = z + c * N, j = c ? j1 : j0, a0 = J[y], a1 = J[y + 1], a2 = J[y + 2], b0 = J[y + 3], b1 = J[y + 4], b2 = J[y + 5], c0 = a0 + b1 * tz - b2 * ty, c1 = a1 + b2 * tx - b0 * tz, c2 = a2 + b0 * ty - b1 * tx; for (let k = 0; k < 3; k++) { j[k] = -(c0 * R[k] + c1 * R[3 + k] + c2 * R[6 + k]); j[3 + k] = -(b0 * R[k] + b1 * R[3 + k] + b2 * R[6 + k]); j[o + k] = J[y + k]; j[o + 3 + k] = J[y + 3 + k]; } }
          const v0 = w * (w0 * q0 + w1 * q1), v1 = w * (w1 * q0 + w2 * q1); hd[p] += v0 * q0 + v1 * q1; gd[p] += v0 * rx + v1 * ry; const ip = p * L, ks = [0, 1, 2, 3, 4, 5, o, o + 1, o + 2, o + 3, o + 4, o + 5];
          for (let x = 0; x < 12; x++) { const k = ks[x], A = w * (j0[k] * w0 + j1[k] * w1), B = w * (j0[k] * w1 + j1[k] * w2); gL[k] += A * rx + B * ry; E[ip + k] += A * q0 + B * q1; for (let y = 0; y <= x; y++) HL[k * L + ks[y]] += A * j0[ks[y]] + B * j1[ks[y]]; }
        }
      }
      // les distances s'éliminent : chaque pastille ne retient que ce qu'elle dit des places
      for (let p = 0; p < n; p++) { const h = 1 / hd[p], ip = p * L, gp = gd[p] * h; for (let k = 0; k < L; k++) { const v = E[ip + k]; if (!v) continue; gL[k] -= v * gp; const vh = v * h; for (let c = 0; c <= k; c++) HL[k * L + c] -= vh * E[ip + c]; } }
      const ou = [rang.get(K), ...cibles.map((P) => rang.get(P))], gi = Array.from({ length: L }, (_, k) => (ou[(k / 6) | 0] < 0 ? -1 : 6 * ou[(k / 6) | 0] + (k % 6)));
      for (let k = 0; k < L; k++) { const a = gi[k]; if (a < 0) continue; g[a] += gL[k]; for (let c = 0; c <= k; c++) { const b = gi[c]; if (b < 0) continue; const v = HL[k * L + c]; if (a >= b) H[a * D + b] += v; if (b >= a && k !== c) H[b * D + a] += v; else if (b > a) H[b * D + a] += v; } }
      suite.push({ K, L, E, hd, gd, gi, vus, bons });
    }
    for (let k = 0; k < D; k++) H[k * D + k] = H[k * D + k] * 1.001 + (k % 6 < 3 ? 1e3 : 40);
    const x = cholesky(H, g, D); if (!x) return 0; let grand = 0;
    for (const { K, L, E, hd, gd, gi, vus, bons } of suite) for (let p = 0; p < K.n; p++) {
      let v = gd[p]; const ip = p * L; for (let k = 0; k < L; k++) if (gi[k] >= 0) v -= E[ip + k] * x[gi[k]]; v /= hd[p]; const lim = 0.3 * K.d[p]; K.d[p] = Math.max(0.03, K.d[p] + Math.max(-lim, Math.min(lim, v))); K.dh[p] = K.d[p]; K.vh[p] = 1.5 / Math.max(1 / (0.3 * K.db[p]) ** 2, hd[p] - tenue(K.d[p], K.db[p], K.vh[p], jeu(K, p))) + (0.003 * K.d[p]) ** 2; K.s[p] = 1 / Math.sqrt(1 / K.vh[p] + tenue(K.d[p], K.db[p], K.vh[p], jeu(K, p))) + 0.002 * K.d[p]; if (vus[p] >= 2) K.bon[p] += 0.3 * (Math.max(0.05, Math.min(1, 1.3 * bons[p] / vus[p])) - K.bon[p]);
    }
    for (let i = 1; i < np; i++) { const y = x.subarray(6 * (i - 1), 6 * i), P = photos[i]; grand = Math.max(grand, Math.hypot(y[0], y[1], y[2]) + 0.25 * Math.hypot(y[3], y[4], y[5])); P.pose = composer({ R: tourner([y[0], y[1], y[2]]), t: [y[3], y[4], y[5]] }, P.pose); }
    this.reposer(); this.ms += 0.1 * (performance.now() - t0 - this.ms); return grand;
  }

  /** Après un ajustement : directions et distances de la boîte, relues avec les nouvelles places. */
  reposer() { for (const K of this.photos) for (let i = 0; i < K.n; i++) { const [a, b] = this.rayon(K.x[i], K.y[i]), [d, pa, pb, f] = this.surBoite(K.pose, a, b); K.a[i] = a; K.b[i] = b; K.db[i] = d; K.pa[i] = pa; K.pb[i] = pb; K.face[i] = f; } }
}

/* ---------- En arrière-plan : l'atelier garde une copie des photos, ajuste, et rend ses réponses au suivi. ---------- */

const RENDUS = ["d", "dh", "vh", "s", "bon", "db", "pa", "pb", "face"];
/** Ce que le suivi envoie à chaque tour : où il en est. Les photos elles-mêmes ne partent qu'une fois. */
export const instantane = (cles) => cles.map((K) => ({ numero: K.numero, pose: K.pose, d: K.d.slice(), dh: K.dh.slice(), vh: K.vh.slice(), bon: K.bon.slice() }));
/** Le suivi reprend les places et les distances ajustées. */
export function reprendre(cles, etat) { for (const e of etat) { const K = cles.find((c) => c.numero === e.numero); if (!K) continue; K.pose = e.pose; for (const c of RENDUS) K[c].set(e[c]); K.version = -1; } }

export class Atelier {
  traiter(m) {
    if (m.debut) { const { l, h, f, k, faces } = m.debut, R = (this.R = new Reperage(l, h, { f, k, faces })); this.carte = new Carte(R, { surBoite: (...a) => R.surBoite(...a), rayon: (...a) => R.rayon(...a) }); }
    for (const K of m.photos || []) this.carte.photos.push(K);
    if (!m.etat) return null; const { carte, R } = this, t0 = performance.now(); R.lecture = m.lecture; Object.assign(R, m.murs);
    carte.photos = m.etat.map((e) => { const K = carte.photos.find((c) => c.numero === e.numero); K.pose = e.pose; for (const c of ["d", "dh", "vh", "bon"]) K[c].set(e[c]); return K; });
    if (carte.photos.length > 1) carte.ajuster(); return { etat: carte.photos.map((K) => ({ numero: K.numero, pose: K.pose, ...Object.fromEntries(RENDUS.map((c) => [c, K[c].slice()])) })), ms: performance.now() - t0 };
  }
}
if (typeof WorkerGlobalScope !== "undefined" && self instanceof WorkerGlobalScope && self.name === "carte") { const a = new Atelier(); self.onmessage = (e) => { const r = a.traiter(e.data); if (r) self.postMessage(r, r.etat.flatMap((x) => RENDUS.map((c) => x[c].buffer))); }; }
