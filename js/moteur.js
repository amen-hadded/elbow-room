// Le moteur : à partir d'une image de caméra et de sa position, redessine la pièce modifiée.
// Tout ce qui se fait à chaque image reste sur la carte graphique, sans jamais attendre un résultat.
import { mul, invRigide, direction, rayonCamera } from "./maths.js";
import * as N from "./nuanceurs.js";
import { Eau } from "./eau.js";

const T = 768, TD = 1024, R = 128, ZE = 4;                    // finesse du relevé, du détail, des rejets ; prolongement en mètres
export const RECULS = [0.12, 0.3, 0.6, 1, 1.5, 2, 2.6, 3.3, 4];

export class Moteur {
  constructor(G, { l, h, basse = 480 } = {}) {
    this.G = G; const a = l / h, p = (s) => Math.max(8, Math.round(s / 2) * 2);
    const bl = a >= 1 ? basse : p(basse * a), bh = a >= 1 ? p(basse / a) : basse;
    this.p = this.programmes((src, def = "") => G.programme(src.replace("#version 300 es\n", "#version 300 es\n" + def)));
    this.basse = G.rendu(bl, bh, "rgba8"); this.a = [0, 1].map(() => G.rendu(bl, bh, "rgba8")); this.alpha = G.rendu(bl, bh, "rgba8");
    this.prof = G.rendu(a >= 1 ? 160 : p(160 * a), a >= 1 ? p(160 / a) : 160, "rgba16f"); this.calme = [0, 1].map(() => G.rendu(bl, bh, "rgba16f")); this.vpAvant = null;
    this.presence = G.rendu(Math.ceil(bl / 8), Math.ceil(bh / 8), "rgba8");
    this.gains = [0, 1].map(() => G.rendu(64, 36, ["rgba16f", "rgba16f"], { mips: true })); this.gi = 0;
    for (const g of this.gains) this.neutre(g);
    this.expo = G.rendu(48, 27, ["rgba16f", "rgba16f"], { mips: true });
    this.eau = this.verserEau();
    this.marge = 0.05; this.grain = 1.2 / 255; this.pret = false; this.tour = 0; this.deplus = {}; this.finesse = { T, TD, R, ze: ZE, reculs: RECULS };
  }

  programmes(f) {
    return {
      prof: f(N.PROFONDEUR), apaiser: f(N.APAISER), presence: f(N.PRESENCE), reduire: f(N.REDUIRE), exposition: f(N.EXPOSITION), relever: f(N.RELEVER), rejeter: f(N.RELEVER, "#define REJET\n"), resoudre: f(N.RESOUDRE), resoudreR: f(N.RESOUDRE, "#define REJET\n"),
      silhouette: f(N.SILHOUETTE), contour: f(N.CONTOUR), nettoyer: f(N.CONTOUR, "#define TACHES\n"), elargir: f(N.ELARGIR), gain: f(N.GAIN), mur: f(N.MUR), scene: f(N.MUR, "#define SCENE\n"),
    };
  }
  verserEau() { return new Eau(this.G); }

  neutre(g) { const { gl } = this.G; gl.bindFramebuffer(gl.FRAMEBUFFER, g.fbo); gl.clearBufferfv(gl.COLOR, 0, [1, 1, 1, 1]); gl.clearBufferfv(gl.COLOR, 1, [1, 1, 1, 1]); g.texs.forEach((t) => this.G.mips(t)); }

  /** M : monde → pièce. L, H : largeur et hauteur du mur ; zs : profondeur relevée devant le mur. */
  definirPiece({ M, L, H, zs = 3 }) {
    const { G } = this, { gl } = G;
    this.M = M; this.L = L; this.H = H; this.zs = zs; this.pret = false; this.vues = new Array(5).fill(0);
    const c = { couches: 5 }, f = (t) => [0, 1, 2, 3, 4].map((i) => G.couche(t, i));
    if (!this.etatA) {                                                        // ce que la caméra relève
      this.etatA = G.texture(T, T, "rgba16f", c); this.etatB = G.texture(T, T, "rgba16f", c); this.brouillon = G.rendu(T, T, ["rgba16f", "rgba16f"]); this.net = G.rendu(T, T, "rgba8");
      this.sommeR = G.texture(R, R, "rgba16f", c); this.totalR = G.texture(R, R, "rgba16f", c); this.moyenneR = G.texture(R, R, "rgba8", c);
      this.fA = f(this.etatA); this.fB = f(this.etatB); this.fMoyR = f(this.moyenneR);
      this.fRej = [0, 1, 2, 3, 4].map((i) => {
        const c = G.couche(this.sommeR, i); gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, this.totalR.tex, 0, i);
        gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]); return c;
      });
    }
    if (!this.detail) {                                                       // ce que le calcul en tire
      this.voile = G.texture(R, R, "rgba8"); this.fixe = G.texture(R, R, "rgba8"); this.detail = G.texture(TD, TD, "rgba8", { couches: 5, mips: true }); this.ombre = G.texture(64, 64, "rgba16f", c);
      this.lum = G.texture(10, 10, "rgba16f", { couches: 9 * RECULS.length }); this.base = G.texture(10, 10, "rgba16f", c); this.niveau = new Float32Array(15).fill(1);
    }
    for (const c of [...this.fA, ...this.fB, ...this.fMoyR]) G.effacer(c);
    for (const c of this.fRej) { gl.bindFramebuffer(gl.FRAMEBUFFER, c.fbo); gl.clearBufferfv(gl.COLOR, 0, [0, 0, 0, 0]); gl.clearBufferfv(gl.COLOR, 1, [0, 0, 0, 0]); }
  }

  /** Rend à la carte le relevé, une fois lu (60 Mo) ; definirPiece en refait un au besoin. */
  alleger() { this.G.liberer(this.etatA, this.etatB, this.brouillon, this.net, this.sommeR, this.totalR, this.moyenneR, ...this.fA, ...this.fB, ...this.fMoyR, ...this.fRej); this.etatA = null; }

  /** Réglages communs à tous les programmes pour une image donnée. */
  communs(im) {
    const V = mul(im.vue, invRigide(this.M)), C = invRigide(V);          // pièce → caméra, caméra → pièce
    const r0 = direction(C, rayonCamera(im.proj, 0, 0)), rx = direction(C, [1 / im.proj[0], 0, 0]), ry = direction(C, [0, 1 / im.proj[5], 0]);
    return { uVP: mul(im.proj, V), uOeil: [C[12], C[13], C[14]], uPiece: [this.L, this.H, this.zs, ZE], uR0: r0, uRx: rx, uRy: ry };
  }

  preparerImage(im, c) {
    const { G, p } = this;
    if (im.profondeur) G.passe(p.prof, { ...c, uBrut: im.profondeur.tex, uUVProf: im.profondeur.uv, uDimProf: [im.profondeur.l, im.profondeur.h], uEchelle: im.profondeur.echelle }, this.prof);
    G.passe(p.reduire, { ...c, uImage: im.tex, uPasImage: [0.25 / this.basse.l, 0.25 / this.basse.h] }, this.basse);
  }

  /** Une image de plus pour le relevé : une surface à la fois, à tour de rôle. */
  relever(im, combien = 1) {
    const { G, p } = this, { gl } = G, c = this.communs(im);
    this.preparerImage(im, c);
    G.passe(p.exposition, { ...c, uBasse: this.basse, uProf: this.prof, uEtatA: this.etatA }, this.expo); this.expo.texs.forEach((t) => G.mips(t));
    for (let n = 0; n < combien; n++) {
      const f = this.tour++ % 5, v = { ...c, uFace: f, uImage: im.tex, uProf: this.prof, uEtatA: this.etatA, uEtatB: this.etatB, uExpI: this.expo.texs[0], uExpB: this.expo.texs[1] };
      G.passe(p.relever, v, this.brouillon);
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.brouillon.fbo);
      for (const [i, d] of [[0, this.fA[f]], [1, this.fB[f]]]) { gl.readBuffer(gl.COLOR_ATTACHMENT0 + i); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, d.fbo); gl.blitFramebuffer(0, 0, T, T, 0, 0, T, T, gl.COLOR_BUFFER_BIT, gl.NEAREST); }
      gl.readBuffer(gl.COLOR_ATTACHMENT0);
      if (f === 0 && p.rejeter) { gl.enable(gl.BLEND); gl.blendColor(0, 0, 0, 0.95); gl.blendFunc(gl.ONE, gl.CONSTANT_ALPHA); G.passe(p.rejeter, v, this.fRej[0]); gl.disable(gl.BLEND); }
      this.vues[f]++;
    }
  }

  /** Couleur relevée d'une surface, en huit bits. */
  resoudre(f, autre = false) { const [a, b] = autre ? [this.etatB, this.etatA] : [this.etatA, this.etatB]; this.G.passe(this.p.resoudre, { uVP: new Array(16).fill(0), uOeil: [0, 0, 0], uPiece: [this.L, this.H, this.zs, ZE], uSomme: a, uAutre: b, uFace: f }, this.net); return this.net; }

  /** Lecture sans bloquer l'affichage : on ne récupère les données que lorsque la carte a fini. */
  async lire(cible, l, h) {
    const { gl } = this.G, b = gl.createBuffer(), d = new Uint8Array(l * h * 4);
    gl.bindFramebuffer(gl.FRAMEBUFFER, cible.fbo); gl.bindBuffer(gl.PIXEL_PACK_BUFFER, b); gl.bufferData(gl.PIXEL_PACK_BUFFER, d.length, gl.STREAM_READ);
    gl.readPixels(0, 0, l, h, gl.RGBA, gl.UNSIGNED_BYTE, 0); gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    const s = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0); gl.flush();
    while (gl.clientWaitSync(s, 0, 0) === gl.TIMEOUT_EXPIRED) await new Promise((o) => setTimeout(o, 4));
    gl.deleteSync(s); gl.bindBuffer(gl.PIXEL_PACK_BUFFER, b); gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, d); gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null); gl.deleteBuffer(b);
    return d;
  }

  /** Ce que la caméra a vu de chaque surface, rapporté de la carte graphique. */
  async recolter() {
    const { G, p } = this, faces = [], c = { uVP: new Array(16).fill(0), uOeil: [0, 0, 0], uPiece: [this.L, this.H, this.zs, ZE] };
    for (let f = 0; f < 5; f++) faces.push(await this.lire(this.resoudre(f), T, T));
    const reste = []; for (const r of [0, 1]) { G.passe(p.resoudreR, { ...c, uSomme: this.sommeR, uTotal: this.totalR, uFace: 0, uRelief: r }, this.fMoyR[r]); reste.push(await this.lire(this.fMoyR[r], R, R)); }
    const [rejets, relief] = reste, second = await this.lire(this.resoudre(0, true), T, T);
    return { T, TD, R, faces, rejets, relief, second, L: this.L, H: this.H, zs: this.zs, ze: ZE, marge: this.marge, reculs: RECULS };
  }

  /** Fin du relevé : complète la pièce dans un « worker », puis envoie le résultat à la carte par petits morceaux. */
  async completer() {
    const { G } = this, { gl } = G, travail = await this.recolter();
    const o = (this.ouvrier = new Worker(new URL("./completer.js", import.meta.url), { type: "module" })); let r;
    try {
      r = await new Promise((ok, ko) => {
        o.onmessage = (e) => ok(e.data.r); o.onerror = (e) => ko(new Error(e.message));
        o.postMessage({ travail }, [...travail.faces, travail.rejets, travail.relief, travail.second].filter(Boolean).map((x) => x.buffer));
      });
    } finally { o.terminate(); if (this.ouvrier === o) this.ouvrier = null; }      // sa mémoire est rendue tout de suite
    const A = gl.TEXTURE_2D_ARRAY, bande = 128;
    for (let f = 0; f < 5; f++) for (let y = 0; y < TD; y += bande) {
      gl.bindTexture(A, this.detail.tex); gl.texSubImage3D(A, 0, 0, y, f, TD, bande, 1, gl.RGBA, gl.UNSIGNED_BYTE, r.details[f], y * TD * 4);
      if (this.doux) await new Promise((o) => setTimeout(o, 0));
    }
    G.mips(this.detail);
    gl.bindTexture(A, this.ombre.tex); gl.texSubImage3D(A, 0, 0, 0, 0, 64, 64, 5, gl.RGBA, gl.FLOAT, r.ombres);
    gl.bindTexture(A, this.lum.tex); r.lumiere.couches.forEach((d, k) => gl.texSubImage3D(A, 0, 0, 0, 9 * k, 10, 10, 9, gl.RGBA, gl.FLOAT, d));
    gl.bindTexture(A, this.base.tex); gl.texSubImage3D(A, 0, 0, 0, 0, 10, 10, 5, gl.RGBA, gl.FLOAT, r.lumiere.base); this.niveau = new Float32Array(r.lumiere.niveau.flat());
    gl.bindTexture(gl.TEXTURE_2D, this.voile.tex); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, R, R, gl.RGBA, gl.UNSIGNED_BYTE, r.voile); gl.bindTexture(gl.TEXTURE_2D, this.fixe.tex); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, R, R, gl.RGBA, gl.UNSIGNED_BYTE, r.fixe);
    for (const g of this.gains) this.neutre(g);
    this.pret = true; { const { couches, base, ...l } = r.lumiere; this.bilan = { infos: r.infos, ms: r.ms, lumiere: l }; }
    return this.bilan;
  }

  /** Quels objets sont devant la pièce, et quelle lumière fait-il maintenant ? */
  analyser(im, c) {
    const { G, p } = this, pasB = [1 / this.basse.l, 1 / this.basse.h], g = this.gains[this.gi];
    const s = { ...c, uDetail: this.detail, uOmbre: this.ombre, uGainI: g.texs[0], uGainB: g.texs[1], uBasse: this.basse, uProf: this.prof, uPas: [2 / this.basse.l, 2 / this.basse.h], uPasB: pasB };
    G.passe(p.silhouette, { ...s, uEtatA: this.etatA, uEtatB: this.etatB, uVoile: this.voile, uFixe: this.fixe }, this.a[0]);
    G.passe(p.nettoyer, { ...s, uAlpha: this.a[0], uEcart: 1 }, this.a[1]);
    G.passe(p.contour, { ...s, uAlpha: this.a[1], uEcart: 2 }, this.a[0]);
    G.passe(p.contour, { ...s, uAlpha: this.a[0], uEcart: 1 }, this.a[1]);
    G.passe(p.elargir, { ...s, uAlpha: this.a[1] }, this.alpha);
    const n = this.gains[1 - this.gi];
    G.passe(p.gain, { ...s, uAlpha: this.alpha, uPas: [2 / 64, 2 / 36] }, n); n.texs.forEach((t) => G.mips(t)); this.gi = 1 - this.gi;
  }

  /** Dessine l'image modifiée. recul : mètres ; vp : zone de l'écran ; dt : secondes depuis l'image précédente. */
  rendre(im, cible, { recul = 0, vp, dt = 1 / 60 } = {}) {
    const { G, p, eau } = this, c = this.communs(im), v = vp || [0, 0, cible.l, cible.h];
    if (this.pret && im.neuve !== false) { this.preparerImage(im, c); this.analyser(im, c); }      // même image, mur déplacé : inutile de tout refaire
    const d = this.pret ? Math.min(recul, RECULS.at(-1)) : 0, g = this.gains[this.gi], mouille = this.pret && (eau.but > 0 || eau.niveau > 0 || eau.mouille > 0);
    let k = RECULS.findIndex((x) => x >= d), t; if (k <= 0) { k = 0; t = 1; } else t = (d - RECULS[k - 1]) / (RECULS[k] - RECULS[k - 1]);
    const pas = (l, h) => ({ uPas: [2 / l, 2 / h] }), temps = ((im.t || 0) * 60) % 60000, lum = this.pret ? this.bilan.lumiere : null;
    const s = {
      ...c, uImage: im.tex, uBasse: this.basse, uAlpha: this.alpha, uProf: this.prof, uDetail: this.detail, uOmbre: this.ombre, uLum: this.lum, uBase: this.base, uNiveau: this.niveau, uFondu: Math.min(1, d / RECULS[0]), uGainI: g.texs[0], uGainB: g.texs[1],
      uRecul: d, uMarge: this.marge, uGrain: this.grain, uTemps: temps % 997, uK: [k - 1, k, t], uPasB: [1 / this.basse.l, 1 / this.basse.h], uPasImage: [1 / im.l, 1 / im.h], ...this.deplus,
    };
    if (!mouille) { this.vpAvant = null; eau.avancer(dt, c, null, d); G.passe(p.mur, { ...s, ...pas(v[2], v[3]) }, cible, v); return; }
    // avec de l'eau : la scène d'abord, en lumière linéaire avec sa distance, puis l'eau par-dessus
    const l = Math.min(v[2], im.l), h = Math.round((l * v[3]) / v[2]);
    if (!this.scene || this.scene.l !== l || this.scene.h !== h) { if (this.scene) G.liberer(this.scene); this.scene = G.rendu(l, h, "rgba16f"); }
    if (!this.vpAvant) G.effacer(this.calme[1]); G.passe(p.apaiser, { ...c, uProf: this.prof, uBasse: this.basse, uAlpha: this.alpha, uAvant: this.calme[1], uVPa: this.vpAvant || c.uVP }, this.calme[0]); this.vpAvant = c.uVP; this.calme.reverse();
    G.passe(p.presence, s, this.presence); G.passe(p.scene, { ...s, uProf: this.calme[1], ...pas(l, h) }, this.scene);
    eau.bassin(this.L, this.zs, ZE); eau.avancer(dt, c, this.scene, d);
    eau.dessiner({ ...s, ...pas(v[2], v[3]), uTemps: temps, uScene: this.scene, uPresence: this.presence, uFond: lum.fond.map((x) => Math.max(0.05, x)), uClarte: lum.clarte[1] }, cible, v);
  }
}
