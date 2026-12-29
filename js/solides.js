// Additionne les distances du téléphone, case par case, autour de la coupe : ce qui est solide devant elle (un lit, une chaise) ne reculera pas,
// et ce qu'il y a derrière dit de combien le mur et les meubles sont en retrait. Une carte seule se trompe de plusieurs centimètres ; cent, non.
import { nomEn, OBJET, PERSONNE } from "./noms.js";

const COTE = 0.1, PROF = 3, BORD = 0.15, RX = 32, RY = 40, ENDROIT = 0.2;

/** L'endroit d'où l'on regarde, parmi ceux déjà notés : sans bouger, le téléphone refait toujours la même erreur, et ses images se confirment à tort. */
const endroit = (L, x, y, z, neuf) => { let e = L.find((p) => Math.hypot(p.o[0] - x, p.o[1] - y, p.o[2] - z) < ENDROIT); if (!e) L.push((e = { o: [x, y, z], ...neuf() })); return e; };

export class Solides {
  /** P : la pièce trouvée { X, Z, sol, xg, xd, z, H } ; oeil : la place d'où se lit le retrait (x, y, z dans le repère de la coupe). */
  constructor(P, oeil) {
    this.P = P; this.oeil = oeil; this.lx = P.xd - P.xg + 2 * BORD; this.nx = Math.round(this.lx / COTE); this.ny = Math.round(P.H / COTE); this.nz = Math.round(PROF / COTE); this.cx = this.lx / this.nx; this.cy = P.H / this.ny; this.cz = PROF / this.nz;
    this.endroits = []; this.fonds = Array.from({ length: RX * RY }, () => []); this.cartes = 0;
  }

  /** Une carte : Q, points mesurés (x, y, z dans le repère du suivi) ; z, leur distance (0 si inconnue) ; o, d'où ils ont été vus. */
  ajouter({ Q, z: loin, o }) {
    const { P, nx, ny, nz, cx, cy, cz, fonds } = this, { X, Z } = P, n_ = nx * ny * nz, { plein, vide } = endroit(this.endroits, ...o, () => ({ plein: new Uint16Array(n_), vide: new Uint16Array(n_) })), vers = (x, y, z) => [x * X[0] + z * X[2] - P.xg, y - P.sol, x * Z[0] + z * Z[2] - P.z], [ox, oy, oz] = vers(...o); this.cartes++;
    for (let k = 0; k < Q.length; k += 3) {
      if (!loin[k / 3]) continue; const [px, py, pz] = vers(Q[k], Q[k + 1], Q[k + 2]), dx = px - ox, dy = py - oy, dz = pz - oz, n = Math.hypot(dx, dy, dz); if (n < 0.2) continue;
      if (pz < 0.05 && pz > -1.3) { const e = this.oeil, a = pz / (e[2] - pz), qx = (px + (e[0] - P.xg - px) * -a) / (this.lx - 2 * BORD), qy = (py + (e[1] - py) * -a) / P.H; if (qx > 0 && qx < 1 && qy > 0 && qy < 1) { const l = fonds[Math.floor(qy * RY) * RX + Math.floor(qx * RX)]; if (l.length < 120) l.push(-pz); else l[(Math.random() * 120) | 0] = -pz; } }
      const f = Math.min(1, Math.max(0, 1 - 0.12 / n)), pas = 0.07 / n; let der = -1;
      for (let t = 0.3 / n; t < f; t += pas) { const z = oz + t * dz; if (z < 0) break; if (z >= PROF) continue; const x = ox + t * dx + BORD, y = oy + t * dy; if (x < 0 || y < 0 || x >= this.lx || y >= P.H) continue; const c = (Math.floor(z / cz) * ny + Math.floor(y / cy)) * nx + Math.floor(x / cx); if (c !== der) { vide[c]++; der = c; } }
      if (pz >= 0 && pz < PROF && px >= -BORD && px < this.lx - BORD && py >= 0 && py < P.H) plein[(Math.floor(pz / cz) * ny + Math.floor(py / cy)) * nx + Math.floor((px + BORD) / cx)]++;
    }
  }

  /** Une case n'est pas solide si, à travers elle, on reconnaît surtout un mur ou le sol, chaque endroit comptant une fois. vues : [{ N, A, P }]. Près d'un mur vu de biais, les distances en inventent. */
  traverser(S, vues) {
    const { P, nx, ny, cx, cy, cz } = this, { X, Z } = P, L = []; for (const v of vues) endroit(L, v.A[12], v.A[13], v.A[14], () => ({ vues: [] })).vues.push(v);
    for (let k = 0; k < S.length; k++) if (S[k] === 1) {
      const a = P.xg + ((k % nx) + 0.5) * cx - BORD, y = P.sol + ((Math.floor(k / nx) % ny) + 0.5) * cy, b = P.z + (Math.floor(k / (nx * ny)) + 0.5) * cz, x = a * X[0] + b * Z[0], z = a * X[2] + b * Z[2]; let total = 0, part = 0, lieux = 0;
      for (const { vues: V } of L) { let plein = 0, vide = 0; for (const { N, A, P: Q } of V) { const u = x - A[12], v = y - A[13], w = z - A[14], d = -(u * A[8] + v * A[9] + w * A[10]); if (d < 0.35) continue; const e = (((u * A[0] + v * A[1] + w * A[2]) / d) * Q[0] - Q[8] + 1) / 2, f = (1 - ((u * A[4] + v * A[5] + w * A[6]) / d) * Q[5] + Q[9]) / 2; if (e < 0.02 || f < 0.02 || e > 0.98 || f > 0.98) continue; const n = nomEn(N, e, f); if (n === OBJET) plein++; else if (n !== PERSONNE) vide++; } if (plein + vide) { total += plein + vide; part += vide / (plein + vide); lieux++; } }
      if (total > 2 && part > 0.45 * lieux) S[k] = 0;
    }
  }

  /** Les objets devant la coupe : un volume de cases de 0 (libre) à 255 (solide), ou null s'il n'y a rien. */
  devant(vues = []) {
    const { P, nx, ny, nz, cx, cy, endroits } = this, n = nx * ny * nz, S = new Uint8Array(n), fort = new Uint8Array(n), I = (x, y, z) => (z * ny + y) * nx + x, large = this.lx - 2 * BORD, sur = endroits.length > 2 ? 2 : 1;
    for (let z = 0; z < nz; z++) for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) { const X = (x + 0.5) * cx - BORD, Y = (y + 0.5) * cy; if (Y < 0.09 || Y > P.H - 0.2 || X < 0.1 || X > large - 0.1) continue;
      // plein pour la plupart des endroits d'où on la voit ; confirmé s'il y en a deux
      const k = I(x, y, z); let a = 0, b = 0, oui = 0, non = 0; for (const { plein, vide } of endroits) { const p = plein[k], v = vide[k]; a += p; b += v; if (p + v > 1) { if (p > 0.35 * v) oui++; else non++; } } if (a + b < 3) S[k] = 2; else if (a > 2 && oui > non) { S[k] = 1; fort[k] = oui >= sur ? 2 : 1; } }
    this.traverser(S, vues);
    // dessous d'un objet, jamais vu : plein aussi
    for (let z = 0; z < nz; z++) for (let x = 0; x < nx; x++) { let d = false; for (let y = ny - 1; y >= 0; y--) { const k = I(x, y, z); if (S[k] === 1) d = true; else if (S[k] === 2) S[k] = d ? 1 : 0; else d = false; } }
    // tout contre la coupe, les distances bavent d'un objet sur l'autre : là, tout part avec le bloc
    // sauf si l'objet continue loin vers la personne : un lit va jusqu'à la coupe
    const pres = Math.round(0.3 / this.cz), loin = Math.round(0.9 / this.cz); for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) { let d = 0; for (let z = pres; z < loin; z++) d += S[I(x, y, z)] === 1; const long = d >= 0.8 * (loin - pres) ? 1 : 0; for (let z = 0; z < pres; z++) S[I(x, y, z)] = long; }
    // un vrai objet est assez gros, tient au sol, et se voit de deux endroits au moins
    const vu = new Uint8Array(n), file = new Int32Array(n); let reste = 0;
    for (let k0 = 0; k0 < n; k0++) { if (!S[k0] || vu[k0]) continue; let a = 0, b = 0, bas = ny, forts = 0, vus = 0; file[b++] = k0; vu[k0] = 1; while (a < b) { const k = file[a++], x = k % nx, y = Math.floor(k / nx) % ny, z = Math.floor(k / (nx * ny)); bas = Math.min(bas, y); forts += fort[k] === 2; vus += fort[k] > 0; for (const [i, j, l] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) { const X = x + i, Y = y + j, Z = z + l; if (X < 0 || Y < 0 || Z < 0 || X >= nx || Y >= ny || Z >= nz) continue; const q = I(X, Y, Z); if (S[q] && !vu[q]) { vu[q] = 1; file[b++] = q; } } } if (b < 12 || bas * cy > 0.35 || forts < 0.25 * vus) for (let i = 0; i < b; i++) S[file[i]] = 0; else reste += b; }
    if (!reste) return null; const A = Float32Array.from(S), B = new Float32Array(n); for (const [d, l, m] of [[1, nx, (k) => k % nx], [nx, ny, (k) => Math.floor(k / nx) % ny], [nx * ny, nz, (k) => Math.floor(k / (nx * ny))]]) { for (let k = 0; k < n; k++) { const i = m(k); B[k] = 0.6 * A[k] + 0.2 * (i ? A[k - d] : A[k]) + 0.2 * (i < l - 1 ? A[k + d] : A[k]); } A.set(B); }
    return { nx, ny, nz, octets: Uint8Array.from(A, (v) => Math.min(255, v * 330)), prof: PROF, bord: BORD, haut: P.H, cases: reste };
  }

  /** De combien ce qui est derrière la coupe est en retrait, sur 32 × 40 cases, de bas en haut. */
  relief() {
    const R = Float32Array.from(this.fonds, (l) => (l.length < 5 ? NaN : [...l].sort((a, b) => a - b)[l.length >> 1])), S = new Float32Array(R.length);
    for (let tour = 0; tour < 40 && R.some((v) => v !== v); tour++) { const A = R.slice(); for (let y = 0; y < RY; y++) for (let x = 0; x < RX; x++) { const k = y * RX + x; if (A[k] === A[k]) continue; let s = 0, n = 0; for (const [i, j] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const X = x + i, Y = y + j; if (X < 0 || Y < 0 || X >= RX || Y >= RY) continue; const v = A[Y * RX + X]; if (v === v) { s += v; n++; } } if (n) R[k] = s / n; } }
    for (let y = 0; y < RY; y++) for (let x = 0; x < RX; x++) { const l = []; for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) { const X = x + i, Y = y + j; if (X >= 0 && Y >= 0 && X < RX && Y < RY && R[Y * RX + X] === R[Y * RX + X]) l.push(R[Y * RX + X]); } S[y * RX + x] = l.length ? Math.max(0.02, l.sort((a, b) => a - b)[l.length >> 1]) : 0.3; }
    return S;
  }
}
