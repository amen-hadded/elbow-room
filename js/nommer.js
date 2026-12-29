// Dit ce qu'on voit à chaque endroit de l'image : mur, sol, plafond, tapis, porte, fenêtre ou rideau, personne, objet.
// Le réseau est PP-MobileSeg Tiny (PaddleSeg / OpenMMLab, licence Apache 2.0, appris sur ADE20K) ; ses poids sont rangés un octet chacun dans noms.bin.
// Le calcul est fait ici, sur l'appareil, par noyau.js.
import { noyau } from "./noyau.js";
import { MUR, SOL, PLAFOND, TAPIS, PORTE, OUVERTURE, PERSONNE, OBJET } from "./noms.js";

// les 150 choses que connaît le réseau, rangées dans ces huit familles
const FAMILLE = new Uint8Array(150).fill(OBJET); for (const [f, l] of [[MUR, [0, 1, 22, 27, 42, 100, 134, 144, 148]], [SOL, [3, 6, 11, 13, 29, 46, 52, 54]], [PLAFOND, [2, 5]], [TAPIS, [28]], [PORTE, [14, 58]], [OUVERTURE, [8, 18, 63]], [PERSONNE, [12, 126]]]) for (const k of l) FAMILLE[k] = f;
const INF = 1e30, rond = (n, m) => Math.ceil(n / m) * m;

export class Nommer {
  static async ouvrir(d) { const m = new WebAssembly.Memory({ initial: 640, maximum: 4096 }), N = await noyau(m).catch(() => null); return N && new Nommer(new Uint8Array(d), m, N); }
  constructor(d, m, N) {
    Object.assign(this, { m, N, f: new Float32Array(m.buffer), haut: 0 }); const t = new DataView(d.buffer, d.byteOffset), nf = t.getUint32(4, true), no = t.getUint32(8, true); this.nb = new Float32Array(d.slice(12, 12 + 4 * nf).buffer); this.oc = new Int8Array(d.buffer, d.byteOffset + 12 + 4 * nf, no); this.i = this.j = 0;
    const bloc = (a, m, b, K, pas, se, act) => ({ large: this.melangeur(a, m, act), voisins: this.voisinage(K, m, act), se: se && [this.petite(m, m / 4), this.petite(m / 4, m)], etroit: this.melangeur(m, b), pas, saut: pas === 1 && a === b }), etage = (a, l) => l.map(([K, m, b, se, act, pas]) => { const r = bloc(a, m, b, K, pas, se, act); a = b; return r; });
    const attention = (d, kd) => { const n = 4 * kd, v = 2 * n; return { kd, n, v, pas: this.voisinage(3, d), qkv: this.melangeur(d, 2 * v), voisins: this.voisinage(3, 2 * v, "6"), etroit: this.melangeur(2 * v, d), lieux: [0, 1, 2, 3].map(() => this.nombres(16 * n)), rang: this.melangeur(v, v), colonne: this.melangeur(v, v), sortie: this.melangeur(v, d) }; }, trans = (d, kd, e) => [0, 1].map(() => ({ att: attention(d, kd), large: this.melangeur(d, d * e), voisins: this.voisinage(3, d * e, "6"), etroit: this.melangeur(d * e, d) }));
    this.debut = this.melangeur(27, 16, "h", true); this.e1 = etage(16, [[3, 16, 16, 1, "r", 1], [3, 64, 32, 0, "r", 2], [3, 48, 24, 0, "r", 1]]); this.e2 = etage(24, [[5, 96, 32, 1, "h", 2], [5, 96, 32, 1, "h", 1]]); this.e3 = etage(32, [[5, 160, 64, 1, "h", 2], [5, 160, 64, 1, "h", 1]]); this.t1 = trans(64, 16, 2); this.e4 = etage(64, [[3, 384, 128, 1, "h", 2], [3, 384, 128, 1, "h", 1]]); this.t2 = trans(128, 24, 4);
    this.fusion = [32, 64, 128].map((c) => ({ porte: this.melangeur(c, 256), val: this.melangeur(c, 256) })); this.unir = { e: this.nombres(256), b: this.nombres(256), o: this.octets(256) }; this.classes = this.melangeur(256, 150); if (this.i !== nf || this.j !== no) throw new Error("poids illisibles"); this.base = this.haut; this.oc = this.nb = null;
  }

  /* ----- Lire les poids ----- */

  nombres(n) { return this.nb.slice(this.i, (this.i += n)); }
  octets(n) { return this.oc.slice(this.j, (this.j += n)); }
  place(n) { const a = this.haut; this.haut += rond(n, 4); if (4 * this.haut + 65536 > this.m.buffer.byteLength) { this.m.grow(Math.ceil((4 * this.haut + 65536 - this.m.buffer.byteLength) / 65536) + 64); this.f = new Float32Array(this.m.buffer); } return a; }
  bornes(act) { return act === "r" ? [0, INF] : act === "6" ? [0, 6] : [-INF, INF]; }
  /** Matrice ci -> co. image : la toute première, dont les poids arrivent couleur par couleur. */
  melangeur(ci, co, act = "", image = false) {
    const e = this.nombres(co), b = this.nombres(co), o = this.octets(co * ci), c4 = rond(ci, 4), c8 = rond(co, 8), po = this.place(c4 * c8), bi = this.place(c8), { f } = this; f.fill(0, po, po + c4 * c8); f.fill(0, bi, bi + c8); f.set(b, bi);
    for (let s = 0; s < co; s++) for (let c = 0; c < ci; c++) f[po + ((s >> 3) * c4 + (image ? (c % 9) * 3 + Math.floor(c / 9) : c)) * 8 + (s & 7)] = o[s * ci + c] * e[s]; const [bas, haut] = this.bornes(act); return { po, bi, ci: c4, co, c8, act, bas, haut };
  }
  voisinage(K, C, act = "") { const e = this.nombres(C), b = this.nombres(C), o = this.octets(C * K * K), po = this.place(C * K * K), bi = this.place(C), { f } = this; f.set(b, bi); for (let c = 0; c < C; c++) for (let t = 0; t < K * K; t++) f[po + (c >> 2) * K * K * 4 + t * 4 + (c & 3)] = o[c * K * K + t] * e[c]; const [bas, haut] = this.bornes(act); return { K, C, po, bi, act, bas, haut }; }
  petite(ci, co) { const e = this.nombres(co), b = this.nombres(co), o = this.octets(co * ci), W = new Float32Array(co * ci); for (let s = 0; s < co; s++) for (let c = 0; c < ci; c++) W[s * ci + c] = o[s * ci + c] * e[s]; return { ci, co, W, b }; }

  /* ----- Les couches : une image est { a : place, h, l, c } ----- */

  melange(t, m) { const n = t.h * t.l, a = this.place((n + 4) * m.c8); this.N.melange(4 * t.a, 4 * a, 4 * m.po, 4 * m.bi, n, m.ci, m.c8, m.bas, m.haut); if (m.act === "h") this.N.hswish(4 * a, rond(n * m.c8, 4)); return { a, h: t.h, l: t.l, c: m.c8 }; }
  voisins(t, v, pas = 1) {
    const { K, C } = v, p = K >> 1, H = t.h + 2 * p, L = t.l + 2 * p, h = Math.ceil(t.h / pas), l = Math.ceil(t.l / pas), a = this.place(h * l * C + 16), marque = this.haut, b = this.place(H * L * C + 16), { f } = this; f.fill(0, b, b + H * L * C); for (let y = 0; y < t.h; y++) f.copyWithin(b + ((y + p) * L + p) * C, t.a + y * t.l * C, t.a + (y + 1) * t.l * C);
    this.N["voisins" + K](4 * b, 4 * a, 4 * v.po, 4 * v.bi, h, l, 4 * C, 4 * L * C, 4 * pas * C, 4 * pas * L * C, v.bas, v.haut); if (v.act === "h") this.N.hswish(4 * a, h * l * C); this.haut = marque; return { a, h, l, c: C };
  }
  /** Chaque couleur dosée d'après la moyenne de toute l'image. */
  doser(t, [m, n]) {
    const { f } = this, { a, c } = t, N = t.h * t.l, s = new Float32Array(c), x = new Float32Array(m.co), y = new Float32Array(c); for (let p = 0, k = a; p < N; p++) for (let i = 0; i < c; i++) s[i] += f[k++]; for (let i = 0; i < c; i++) s[i] /= N;
    for (let i = 0; i < m.co; i++) { let v = m.b[i]; for (let j = 0; j < c; j++) v += m.W[i * c + j] * s[j]; x[i] = Math.max(0, v); } for (let i = 0; i < c; i++) { let v = n.b[i]; for (let j = 0; j < m.co; j++) v += n.W[i * m.co + j] * x[j]; y[i] = Math.min(1, Math.max(0, 0.2 * v + 0.5)); } for (let p = 0, k = a; p < N; p++) for (let i = 0; i < c; i++) f[k++] *= y[i];
  }
  bloc(t, b) { const r = this.place(Math.ceil(t.h / b.pas) * Math.ceil(t.l / b.pas) * b.etroit.c8 + 16), m1 = this.haut, x = this.voisins(this.melange(t, b.large), b.voisins, b.pas); if (b.se) this.doser(x, b.se); const y = this.melange(x, b.etroit); if (b.saut) this.N.additionne(4 * y.a, 4 * t.a, rond(y.h * y.l * y.c, 4)); this.f.copyWithin(r, y.a, y.a + y.h * y.l * y.c); this.haut = m1; return { ...y, a: r }; }
  /** Agrandit ou réduit, en mélangeant les voisins. */
  tailler(t, h, l) {
    const { c } = t, a = this.place(h * l * c + 16), { f } = this; for (let y = 0; y < h; y++) { const v = Math.max(0, Math.min(t.h - 1, ((y + 0.5) * t.h) / h - 0.5)), y0 = Math.floor(v), y1 = Math.min(t.h - 1, y0 + 1), fy = v - y0; for (let x = 0; x < l; x++) { const w = Math.max(0, Math.min(t.l - 1, ((x + 0.5) * t.l) / l - 0.5)), x0 = Math.floor(w), x1 = Math.min(t.l - 1, x0 + 1), fx = w - x0, A = t.a + (y0 * t.l + x0) * c, B = t.a + (y0 * t.l + x1) * c, C = t.a + (y1 * t.l + x0) * c, D = t.a + (y1 * t.l + x1) * c, wa = (1 - fx) * (1 - fy), wb = fx * (1 - fy), wc = (1 - fx) * fy, wd = fx * fy, o = a + (y * l + x) * c; for (let i = 0; i < c; i++) f[o + i] = wa * f[A + i] + wb * f[B + i] + wc * f[C + i] + wd * f[D + i]; } } return { a, h, l, c };
  }
  attention(t, A) {
    const x = this.voisins(t, A.pas, 2), q = this.melange(x, A.qkv), m = this.melange(this.voisins(q, A.voisins), A.etroit), { n, v, kd } = A, { h, l } = x, c = 2 * v;
    // une rangée, puis une colonne : chacune se compare à toutes les autres
    const axe = (N, M, pas, saut, [lq, lk], sortie) => {
      const r = this.place((N + 4) * v), { f } = this, s = new Float32Array(N * c); for (let i = 0; i < N; i++) for (let j = 0; j < M; j++) { const k = q.a + (i * pas + j * saut) * c; for (let b = 0; b < c; b++) s[i * c + b] += f[k + b] / M; }
      for (let i = 0; i < N; i++) { const w = Math.max(0, Math.min(15, ((i + 0.5) * 16) / N - 0.5)), a = Math.floor(w), b = Math.min(15, a + 1), e = w - a; for (let k = 0; k < n; k++) { s[i * c + k] += lq[k * 16 + a] * (1 - e) + lq[k * 16 + b] * e; s[i * c + n + k] += lk[k * 16 + a] * (1 - e) + lk[k * 16 + b] * e; } }
      f.fill(0, r, r + N * v); const p = new Float32Array(N), d = v / 4; for (let t = 0; t < 4; t++) for (let i = 0; i < N; i++) { let top = -1e9, S = 0; for (let j = 0; j < N; j++) { let z = 0; for (let k = 0; k < kd; k++) z += s[i * c + t * kd + k] * s[j * c + n + t * kd + k]; p[j] = z / Math.sqrt(kd); top = Math.max(top, p[j]); } for (let j = 0; j < N; j++) S += p[j] = Math.exp(p[j] - top); for (let j = 0; j < N; j++) { const w = p[j] / S; for (let k = 0; k < d; k++) f[r + i * v + t * d + k] += w * s[j * c + 2 * n + t * d + k]; } }
      this.N.borne(4 * r, rond(N * v, 4), 0, 6); return this.melange({ a: r, h: N, l: 1, c: v }, sortie); };
    const R = axe(h, l, l, 1, A.lieux, A.rang), C = axe(l, h, 1, l, A.lieux.slice(2), A.colonne), { f } = this, z = this.place((h * l + 4) * v); for (let y = 0; y < h; y++) for (let x = 0; x < l; x++) for (let k = 0; k < v; k++) f[z + (y * l + x) * v + k] = f[q.a + (y * l + x) * c + 2 * n + k] + f[R.a + y * v + k] + f[C.a + x * v + k];
    this.N.borne(4 * z, rond(h * l * v, 4), 0, 6); const o = this.melange({ a: z, h, l, c: v }, A.sortie), g = this.f; for (let i = 0; i < h * l * o.c; i++) g[o.a + i] = (Math.min(6, Math.max(0, g[o.a + i] + 3)) / 6) * g[m.a + i]; return this.tailler(o, t.h, t.l);
  }
  transformer(t, T) { for (const b of T) { const marque = this.haut, n = rond(t.h * t.l * t.c, 4), a = this.attention(t, b.att); this.N.additionne(4 * t.a, 4 * a.a, n); this.haut = marque; const m = this.melange(this.voisins(this.melange(t, b.large), b.voisins), b.etroit); this.N.additionne(4 * t.a, 4 * m.a, n); this.haut = marque; } return t; }

  /** rgba : première ligne en haut, l × h multiples de 32. Rend { l, h, v } : pour chaque case de 16 points, la note de chacune des huit familles. */
  voir(rgba, l, h) {
    this.haut = this.base; const H = h / 2, W = l / 2, a = this.place(H * W * 28 + 16), T = [new Float32Array(256), new Float32Array(256), new Float32Array(256)]; for (let i = 0; i < 256; i++) { T[0][i] = (i - 123.675) / 58.395; T[1][i] = (i - 116.28) / 57.12; T[2][i] = (i - 103.53) / 57.375; }
    let f = this.f; f.fill(0, a, a + H * W * 28); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const o = a + (y * W + x) * 28; for (let j = 0; j < 3; j++) { const v = 2 * y + j - 1; if (v < 0 || v >= h) continue; for (let i = 0; i < 3; i++) { const u = 2 * x + i - 1; if (u < 0 || u >= l) continue; const k = 4 * (v * l + u), q = o + 3 * (3 * j + i); f[q] = T[0][rgba[k]]; f[q + 1] = T[1][rgba[k + 1]]; f[q + 2] = T[2][rgba[k + 2]]; } } }
    const passe = (t, e) => e.reduce((x, b) => this.bloc(x, b), t), x8 = passe(passe(this.melange({ a, h: H, l: W, c: 28 }, this.debut), this.e1), this.e2), x16 = this.transformer(passe(x8, this.e3), this.t1), x32 = this.transformer(passe(x16, this.e4), this.t2), h16 = h / 16, l16 = l / 16, n = h16 * l16 * 256;
    const sig = (t) => { const { f } = this; for (let i = t.a, b = t.a + t.h * t.l * t.c; i < b; i++) f[i] = 1 / (1 + Math.exp(-f[i])); return t; }, a8 = this.tailler(x8, h16, l16), [F8, F16, F32] = this.fusion, r = this.melange(a8, F8.val); this.N.additionne(4 * r.a, 4 * this.melange(x16, F16.val).a, n);
    this.N.multiplie(4 * r.a, 4 * sig(this.melange(a8, F8.porte)).a, n); this.N.multiplie(4 * r.a, 4 * sig(this.melange(x16, F16.porte)).a, n); this.N.multiplie(4 * r.a, 4 * this.tailler(sig(this.melange(x32, F32.porte)), h16, l16).a, n); this.N.additionne(4 * r.a, 4 * this.tailler(this.melange(x32, F32.val), h16, l16).a, n);
    f = this.f; const { e, b, o } = this.unir; for (let p = 0, k = r.a; p < h16 * l16; p++) for (let i = 0; i < 256; i++, k++) f[k] = Math.max(0, f[k] * o[i] * e[i] + b[i]); const c = this.melange(r, this.classes), v = new Float32Array(h16 * l16 * 8).fill(-1e9), g = this.f; for (let p = 0; p < h16 * l16; p++) for (let i = 0; i < 150; i++) { const q = 8 * p + FAMILLE[i], z = g[c.a + p * c.c + i]; if (z > v[q]) v[q] = z; } this.brut = c; return { l: l16, h: h16, v };
  }
}
