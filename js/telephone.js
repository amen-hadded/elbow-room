// Téléphone Android tenu à la main : la pièce agrandie reste en place pendant qu'on marche.
// ARCore (à travers WebXR) donne, pour chaque image, la position du téléphone, l'image de la caméra et une carte de distance grossière.
import { Moteur } from "./moteur.js";
import { TETE, REDUIRE } from "./nuanceurs.js";
import { mul, invRigide, point, direction, rayonCamera, moins, plus, scal, vect, norme, unite } from "./maths.js";
import { cameraDe } from "./cadre.js";

export const compatible = async () => { try { return !!navigator.xr && (await navigator.xr.isSessionSupported("immersive-ar")); } catch { return false; } };

const COTE = 1280, attendre = (ms) => new Promise((o) => setTimeout(o, ms)), mediane = (l) => [...l].sort((a, b) => a - b)[l.length >> 1];
const COPIER = TETE + `uniform sampler2D uT; uniform bool uInverse; out vec4 sortie; void main() { sortie = vec4(texture(uT, vec2(vUV.x, uInverse ? 1.0 - vUV.y : vUV.y)).rgb, 1.0); }`;

/* ---------- Traits jaunes posés dans la pièce ---------- */

class Traits {
  constructor(G) {
    this.G = G; this.p = G.programme(`#version 300 es
precision highp float; uniform vec4 uCouleur; out vec4 sortie; void main() { sortie = uCouleur; }`, `#version 300 es
uniform vec2 uA, uB, uUn; uniform float uEpais;
void main() { int k = gl_VertexID; bool fin = k == 1 || k == 2 || k == 4; float c = k == 0 || k == 1 || k == 3 ? -1.0 : 1.0; vec2 d = normalize((uB - uA) / uUn + 1e-6); gl_Position = vec4((fin ? uB : uA) + (vec2(-d.y, d.x) * c + d * (fin ? 1.0 : -1.0) * 0.5) * uEpais * uUn, 0.0, 1.0); }`);
  }
  /** segments : [[P, Q], …] en mètres ; VP : pièce → image, V : pièce → caméra. */
  dessiner(segments, V, proj, vp, epais = 3, couleur = [0.96, 0.77, 0, 1]) {
    const { gl } = this.G, VP = mul(proj, V); gl.bindVertexArray(this.G.vide);
    const ecran = (P) => { const [x, y, , w] = [0, 1, 2, 3].map((l) => VP[l] * P[0] + VP[4 + l] * P[1] + VP[8 + l] * P[2] + VP[12 + l]); return [x / w, y / w]; };
    for (const [e, c] of [[epais + 3, [0.05, 0.05, 0.05, 0.75]], [epais, couleur]]) for (let [P, Q] of segments) {
      const a = -point(V, P)[2], b = -point(V, Q)[2], pres = 0.08; if (a < pres && b < pres) continue; if (a < pres) P = plus(P, moins(Q, P), (pres - a) / (b - a)); else if (b < pres) Q = plus(Q, moins(P, Q), (pres - b) / (a - b));
      const k = c[3]; this.G.regler(this.p, { uA: ecran(P), uB: ecran(Q), uUn: [2 / vp[2], 2 / vp[3]], uEpais: (e * vp[3]) / 900 / 2, uCouleur: [c[0] * k, c[1] * k, c[2] * k, k] }); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.drawArrays(gl.TRIANGLES, 0, 6); gl.disable(gl.BLEND);
    }
  }
}

/* ---------- L'image de la caméra arrive-t-elle à l'endroit ? ---------- */

// La norme ne le dit pas, et les navigateurs peuvent différer. On le mesure : quand le téléphone s'incline, l'image doit glisser du bon côté.
class Sens {
  constructor(G) { this.G = G; this.c = G.rendu(48, 48, "rgba8"); this.vues = []; this.note = 0; this.n = 0; this.decide = false; this.inverse = false; }
  async voir(M, copier, tex, C, proj) {
    if (this.decide || this.lit) return; const d = this.vues.at(-1); if (d && Math.abs(Math.asin(d.C[9]) - Math.asin(C[9])) < 0.025) return;
    this.lit = true; try { this.G.passe(copier, { uT: tex, uInverse: false }, this.c); const o = await M.lire(this.c, 48, 48), g = new Float32Array(48 * 48); for (let k = 0; k < g.length; k++) g[k] = 0.3 * o[4 * k] + 0.6 * o[4 * k + 1] + 0.1 * o[4 * k + 2]; this.vues.push({ g, C, proj }); if (this.vues.length > 8) this.vues.shift(); this.juger(); } finally { this.lit = false; }
  }
  juger() {
    const b = this.vues.at(-1); for (const a of this.vues.slice(0, -1)) { const t = Math.abs(Math.asin(a.C[9]) - Math.asin(b.C[9])); if (t < 0.05 || t > 0.28) continue; const p = this.accord(a, b, 1), m = this.accord(a, b, -1); if (p === null || m === null) continue; this.note += p - m; this.n++; }
    if (this.n >= 3 && Math.abs(this.note) / this.n > 0.12) { this.decide = true; this.inverse = this.note < 0; }
  }
  /** Ressemblance de deux vues quand on défait la rotation du téléphone ; s : +1 si le bas de l'image est en bas, -1 sinon. */
  accord(a, b, s) {
    const V = invRigide(a.C), x = [], y = []; for (let j = 2; j < 46; j += 2) for (let i = 2; i < 46; i += 2) {
      const d = direction(V, direction(b.C, rayonCamera(b.proj, (i + 0.5) / 24 - 1, s * ((j + 0.5) / 24 - 1)))); if (d[2] > -0.1) continue; const u = ((a.proj[0] * d[0]) / -d[2] - a.proj[8] + 1) * 24 - 0.5, v = (s * ((a.proj[5] * d[1]) / -d[2] - a.proj[9]) + 1) * 24 - 0.5; if (u < 0 || v < 0 || u >= 47 || v >= 47) continue;
      const I = u | 0, J = v | 0, f = u - I, h = v - J, k = J * 48 + I; x.push((a.g[k] * (1 - f) + a.g[k + 1] * f) * (1 - h) + (a.g[k + 48] * (1 - f) + a.g[k + 49] * f) * h); y.push(b.g[j * 48 + i]);
    }
    if (x.length < 120) return null; const n = x.length, mx = x.reduce((p, c) => p + c, 0) / n, my = y.reduce((p, c) => p + c, 0) / n; let xy = 0, xx = 1, yy = 1; for (let k = 0; k < n; k++) { xy += (x[k] - mx) * (y[k] - my); xx += (x[k] - mx) ** 2; yy += (y[k] - my) ** 2; } return xy / Math.sqrt(xx * yy);
  }
}

/* ---------- Le mode téléphone ---------- */

/** hote : ce que l'application prête (textes, boutons, position du mur). */
export class Telephone {
  eau = true;
  constructor(hote) { this.h = hote; }

  async demarrer() {
    const { h } = this, corps = document.body; h.aller("dehors"); h.dire("J'ouvre la réalité augmentée…");
    let S; try {
      S = await navigator.xr.requestSession("immersive-ar", { requiredFeatures: ["local", "camera-access", "dom-overlay"], optionalFeatures: ["depth-sensing", "hit-test", "anchors"], domOverlay: { root: corps }, depthSensing: { usagePreference: ["cpu-optimized"], dataFormatPreference: ["luminance-alpha", "float32"] } });
    } catch (e) { h.dire(e.name === "NotAllowedError" ? "La réalité augmentée est refusée pour cette page. Autorise la caméra et la réalité augmentée, puis réessaie." : e.name === "NotSupportedError" ? "Ce téléphone ou ce navigateur ne donne pas l'image de la caméra en réalité augmentée. Mets Chrome à jour, ou pose le téléphone et utilise-le comme une webcam." : "La réalité augmentée ne démarre pas : " + e.message, { "*Téléphone posé": () => h.poser(), Retour: () => h.retour() }); return; }
    this.S = S; S.addEventListener("end", () => { corps.classList.remove("ra", "vise"); if (this.fini) return; this.fini = true; if (h.actif(this)) h.retour(); }); corps.classList.add("ra"); corps.addEventListener("beforexrselect", this.garde = (e) => e.preventDefault());
    try { await this.preparer(S); } catch (e) { console.warn(e); this.fini = true; S.end().catch(() => {}); corps.classList.remove("ra", "vise"); h.dire("La réalité augmentée s'est arrêtée au démarrage. Ferme les autres applis qui utilisent la caméra, puis réessaie.", { "*Réessayer": () => h.marcher(), "Téléphone posé": () => h.poser(), Retour: () => h.retour() }, String(e.message || e)); }
  }
  async preparer(S) {
    const { h } = this; try { await screen.orientation.lock("landscape"); await attendre(350); } catch {}                       // couché, on voit plus large ; sinon tant pis
    h.toile(4, 4, true); const { G } = h.carte(), { gl } = G; await gl.makeXRCompatible?.(); this.G = G;
    const grand = Math.max(screen.width, screen.height) * devicePixelRatio; this.couche = new XRWebGLLayer(S, gl, { antialias: false, depth: false, stencil: false, framebufferScaleFactor: Math.min(1, COTE / grand) }); S.updateRenderState({ baseLayer: this.couche, depthNear: 0.05, depthFar: 60 });
    { const { framebufferWidth: L, framebufferHeight: H } = this.couche, k = Math.min(1, COTE / Math.max(L, H)), l = Math.round((L * k) / 2) * 2, m = Math.round((H * k) / 2) * 2; this.copie = G.rendu(l, m, "rgba8"); this.M = new Moteur(G, { l, h: m }); this.M.doux = true; G.effacer(this.M.prof, [50, 50, 50, 1]); }
    this.lien = new XRWebGLBinding(S, gl); this.ref = await S.requestReferenceSpace("local"); try { this.visee = await S.requestHitTestSource({ space: await S.requestReferenceSpace("viewer") }); } catch {}
    this.traits = new Traits(G); this.copier = G.programme(COPIER); this.sens = new Sens(G); this.reperer(); S.requestAnimationFrame((t, f) => this.battre(t, f));
  }

  /* ----- Une image ----- */

  battre(t, frame) {
    if (this.fini) return; this.S.requestAnimationFrame((a, b) => this.battre(a, b)); const { G, h } = this, { gl } = G, dt = Math.min(0.1, (t - (this.avant ?? t)) / 1000); this.avant = t; const pose = frame.getViewerPose(this.ref);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.couche.framebuffer); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
    if (!pose || pose.emulatedPosition) { this.aveugle = (this.aveugle || 0) + dt; if (this.aveugle > 1.2 && !this.dit) { this.dit = $("dire").textContent; $("dire").textContent = "Je ne reconnais plus la pièce. Montre-moi un endroit avec des détails, sans aller trop vite."; } return; }
    this.aveugle = 0; if (this.dit) { $("dire").textContent = this.dit; this.dit = null; }
    const vue = pose.views[0], z = this.couche.getViewport(vue), vp = [z.x, z.y, z.width, z.height], C = [...vue.transform.matrix], proj = [...vue.projectionMatrix], V = invRigide(C), cible = { fbo: this.couche.framebuffer, l: this.couche.framebufferWidth, h: this.couche.framebufferHeight };
    if (this.ancre) { const a = frame.getPose(this.ancre.anchorSpace, this.ref); if (a) this.M.M = mul(this.M0, mul(this.A0, invRigide([...a.transform.matrix]))); }
    h.cadence(dt); this.lireDistance(frame, vue); const im = this.prendre(vue, V, proj, t / 1000);
    this.C = C; this.proj = proj; if (this.etat !== "joue") this.point = this.viser(frame, C, proj);
    if (this.etat === "repere") {
      if (im) { const su = this.sens.decide; this.sens.voir(this.M, this.copier, this.brute, C, proj); if (!su && this.sens.decide && this.sens.inverse) { this.calage.postMessage({ vider: 1 }); this.cle = null; } if (this.pas) this.garder(C, proj); }
      if (this.pas === 4) this.chercher(C); this.suivreRepere(C); if (this.etat === "repere") this.tracer(V, proj, vp, cible); return;
    }
    if (this.etat === "balaie") { this.balayer(im, C, dt); G.cible(cible, vp); this.tracer(V, proj, vp, cible); return; }
    if (this.etat !== "joue" || !im) return;                                  // pendant le calcul, la caméra seule
    const P = mul(this.M.M, C); this.cam = cameraDe(mul(V, invRigide(this.M.M)), proj, [P[12], P[13], P[14]]); h.jeu.avancer(dt, this.cam); this.M.eau.but = h.jeu.eau; h.montrer(this.M.eau.niveau);
    h.mesurer(() => this.M.rendre(im, cible, { recul: h.comparer() ? 0 : h.jeu.recul, vp, dt }));
    // trop lent pour ce téléphone : on dessine un peu moins fin
    this.lent = 0.95 * (this.lent ?? 0.033) + 0.05 * dt; if (this.lent > 0.043 && (this.finesse ?? 1) > 0.5 && t - (this.change || 0) > 2500) { this.finesse = (this.finesse ?? 1) * 0.82; this.change = t; } if (this.finesse) vue.requestViewportScale?.(this.finesse);
  }

  /** Copie de l'image de la caméra, remise à l'endroit : la texture prêtée par le navigateur ne vit que le temps d'une image. */
  prendre(vue, V, proj, t) {
    if (!vue.camera) return null; const { G, copie } = this, { gl } = G; this.brute = { tex: this.lien.getCameraImage(vue.camera) }; if (!this.brute.tex) return null;
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.brute.tex); for (const [n, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, n, v);      // réglages inconnus : on fixe les nôtres
    G.passe(this.copier, { uT: this.brute, uInverse: this.sens.inverse !== !!this.renverse }, copie); return { tex: copie, l: copie.l, h: copie.h, vue: V, proj, t, profondeur: this.distance };
  }

  /** Carte de distance du téléphone, telle quelle. */
  lireDistance(frame, vue) {
    let d = null; try { d = frame.getDepthInformation?.(vue); } catch {} if (!d) { this.distance = null; return; } this.mesure = true; const { G } = this, { gl } = G, { width: l, height: h } = d, n = l * h; let o = new Uint8Array(d.data, 0, Math.min(d.data.byteLength, n * 2)), echelle = d.rawValueToMeters;
    if (d.data.byteLength >= n * 4) { const f = new Float32Array(d.data, 0, n); o = new Uint8Array(2 * n); echelle *= 0.001; for (let k = 0; k < n; k++) { const mm = Math.max(0, Math.min(65000, Math.round(f[k] * d.rawValueToMeters * 1000))); o[2 * k] = mm & 255; o[2 * k + 1] = mm >> 8; } echelle = 0.001; }
    if (!this.tDistance || this.tDistance.l !== l || this.tDistance.h !== h) { if (this.tDistance) G.liberer(this.tDistance); this.tDistance = G.texture(l, h, "rg8", { lisse: false }); }
    gl.bindTexture(gl.TEXTURE_2D, this.tDistance.tex); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, l, h, gl.RG, gl.UNSIGNED_BYTE, o); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    this.distance = { tex: this.tDistance, l, h, echelle, uv: [...d.normDepthBufferFromNormView.matrix], octets: o };
  }
  /** Distance en un point de l'image (u, v de 0 à 1, v vers le bas), le long de l'axe de la caméra. */
  distanceEn(u, v) { const d = this.distance; if (!d) return 0; const m = d.uv, x = Math.floor((m[0] * u + m[4] * v + m[12]) * d.l), y = Math.floor((m[1] * u + m[5] * v + m[13]) * d.h), l = []; for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) if (x + i >= 0 && y + j >= 0 && x + i < d.l && y + j < d.h) { const k = 2 * ((y + j) * d.l + x + i), z = (d.octets[k] + 256 * d.octets[k + 1]) * d.echelle; if (z > 0.1) l.push(z); } return l.length > 4 ? mediane(l) : 0; }

  /* ----- Repérer le mur : le sol, les deux coins, le plafond ; puis un pas de côté, et le cadre se colle au mur ----- */

  reperer() {
    this.etat = "repere"; this.pas = 0; this.sols = []; this.secours = this.mesure = this.malgre = false; this.depuis = performance.now(); this.ecarts = null; this.vu = 0; this.A = this.B = this.haut = this.montre = this.trouve = null; this.offert = false; this.ancre?.delete?.(); this.ancre = null; this.calage?.terminate(); this.calage = new Worker(new URL("./calage.js", import.meta.url), { type: "module" }); this.calage.onmessage = ({ data }) => this.coller(data); this.cles = 0; this.cle = null; this.attendu = false;
    this.h.jeu.zero(); document.body.classList.remove("mur", "eau"); document.body.classList.add("vise"); this.h.aller("dehors"); this.h.outils({ Quitter: () => this.S.end() }); this.demander();
  }
  demander() {
    const { h } = this, ici = { "*Ici": () => this.poser() }, encore = { ...ici, "Point précédent": () => { this.pas--; if (this.pas === 1) this.A = null; else if (this.pas === 2) this.B = null; this.demander(); } };
    if (this.pas === 0) h.dire("Montre le sol, devant toi, en bougeant doucement le téléphone.", {}, "Tiens-le couché : on voit plus large.");
    if (this.pas === 1) h.dire("Vise le coin gauche du mur du fond.", ici, "À n'importe quelle hauteur, là où aucun meuble ne le cache.");
    if (this.pas === 2) h.dire("Maintenant le coin droit.", encore, "À n'importe quelle hauteur, là où aucun meuble ne le cache.");
    if (this.pas === 3) h.dire("Vise le haut de ce mur, là où il touche le plafond.", encore);
    if (this.pas === 4) { h.dire("Garde le mur dans l'image et fais un grand pas de côté.", {}, "Le cadre jaune va se coller au vrai mur."); h.progres(0); }
  }
  /** Ce que vise le milieu de l'image : un point mesuré par le téléphone, et le rayon. */
  viser(frame, C, proj) {
    const o = [C[12], C[13], C[14]], a = direction(C, rayonCamera(proj, 0, 0)), r = unite(a); let P = null, n = null;
    const t = this.visee && frame.getHitTestResults(this.visee)[0]?.getPose(this.ref); if (t) { const m = t.transform.matrix; P = [m[12], m[13], m[14]]; n = [m[4], m[5], m[6]]; } else { const z = this.distanceEn(0.5, 0.5); if (z) P = plus(o, a, z); } return { o, r, P, n };
  }
  suivreRepere(C) {
    const v = this.point; if (this.pas === 0) {
      if (v.P && v.r[1] < -0.35 && (!v.n || v.n[1] > 0.9) && v.o[1] - v.P[1] > 0.5) this.sols.push(v.P[1]); if (this.sols.length > 60) this.sols.shift();
      if (this.sols.length >= 14) { const m = mediane(this.sols); if (this.sols.filter((y) => Math.abs(y - m) < 0.03).length > 0.7 * this.sols.length) { this.sol = m; this.pas = 1; this.h.bip(880); this.demander(); } } else if (!this.secours && performance.now() - this.depuis > 12000) { this.secours = true; this.h.dire("Je ne trouve pas le sol. Éclaire la pièce, ou montre un endroit avec des carreaux, un tapis, des taches.", { "Continuer quand même": () => { this.sol = this.C[13] - 1.45; this.pas = 1; this.demander(); } }, "Je supposerai que tu tiens le téléphone à 1,45 m du sol."); }
      return;
    }
    if (this.pas < 4) { this.essai = this.pas < 3 ? this.coin(v) : this.plafond(v); return; }
    // le cadre rejoint en douceur l'endroit trouvé
    const q = this.trouve, k = 0.2; if (q) { this.A = this.A.map((x, i) => x + k * (q.A[i] - x)); this.B = this.B.map((x, i) => x + k * (q.B[i] - x)); this.haut += k * (q.haut - this.haut); if (q.fini && Math.hypot(this.A[0] - q.A[0], this.A[2] - q.A[2], this.B[0] - q.B[0], this.B[2] - q.B[2]) < 0.01) { Object.assign(this, { A: q.A, B: q.B, haut: q.haut }); this.h.bip(660); this.batir(); } }
  }
  /** Coin visé : la direction est sûre. La distance, elle, peut être celle d'un meuble : elle ne sert que d'indice. */
  coin({ o, r, P }) { const n = Math.hypot(r[0], r[2]); if (n < 0.35) return null; const d = P ? Math.max(0.8, Math.min(9, Math.hypot(P[0] - o[0], P[2] - o[2]))) : 0, D = d || 3.5; return { P: [o[0] + (D * r[0]) / n, this.sol, o[2] + (D * r[2]) / n], vise: { o, r, mesure: d } }; }
  plafond({ o, r }) { const { A, B } = this, X = unite([B[0] - A[0], 0, B[2] - A[2]]), n = [X[2], 0, -X[0]], d = scal(n, r); if (Math.abs(d) < 0.05) return null; const t = scal(n, moins(A, o)) / d, y = o[1] + t * r[1] - this.sol; return t > 0.3 && y > 1.7 && y < 8 ? { y, vise: { o, r } } : null; }

  poser() {
    const { h } = this, e = this.essai; if (!e) { h.bip(220); $("note").textContent = this.pas < 3 ? "Tiens le téléphone plus droit : vise le coin bien en face." : "Vise la ligne où le mur rencontre le plafond, bien en face."; return; }
    if (this.pas === 2 && Math.hypot(e.P[0] - this.A[0], e.P[2] - this.A[2]) < 0.6) { h.bip(220); $("note").textContent = "Les deux coins sont trop proches : vise l'autre bout du mur."; return; }
    if (this.pas === 1) { this.A = e.P; this.viseA = e.vise; } if (this.pas === 2) { this.B = e.P; this.viseB = e.vise; } if (this.pas === 3) { this.haut = e.y; this.viseH = e.vise; } h.bip(660); this.pas++; this.essai = null; this.demander();
  }

  /** Petites images gardées pendant le repérage : assez différentes les unes des autres, et nettes. */
  async garder(C, proj) {
    const { G, M, copie } = this, d = this.cle; if (this.lit || (d && Math.hypot(C[12] - d[12], C[13] - d[13], C[14] - d[14]) < 0.045 && C[8] * d[8] + C[9] * d[9] + C[10] * d[10] > 0.997)) return; this.cle = C; this.lit = true; const W = this.calage, l = copie.l >> 2, h = copie.h >> 2;
    try { this.petite ||= G.rendu(l, h, "rgba8"); this.reduire ||= G.programme(REDUIRE); G.passe(this.reduire, { uImage: copie, uPasImage: [1 / copie.l, 1 / copie.h] }, this.petite); const D = this.distance, prof = D && { l: D.l, h: D.h, echelle: D.echelle, uv: D.uv, octets: D.octets.slice() }, rgba = await M.lire(this.petite, l, h); if (this.calage !== W || this.fini) return; W.postMessage({ rgba, l, h, C, proj, prof }, [rgba.buffer]); this.cles++; } finally { this.lit = false; }
  }
  /** Assez de recul sur le côté ? On demande alors au calcul où est vraiment le mur. */
  chercher(C) {
    const { A, B } = this, cote = (P, v) => { const o = v.o, x = P[0] - o[0], z = P[2] - o[2], n = Math.hypot(x, z); return ((C[12] - o[0]) * z - (C[14] - o[2]) * x) / n; }; this.ecarts ||= [0, 0, 0, 0]; const e = this.ecarts, a = cote(A, this.viseA), b = cote(B, this.viseB); e[0] = Math.min(e[0], a); e[1] = Math.max(e[1], a); e[2] = Math.min(e[2], b); e[3] = Math.max(e[3], b);
    const large = Math.min(e[1] - e[0], e[3] - e[2]); this.h.progres(Math.min(1, large / 0.5)); if (large > 0.22 && !this.attendu && this.cles - (this.vu || 0) >= 2) { this.vu = this.cles; this.attendu = true; this.calage.postMessage({ mur: { a: this.viseA, b: this.viseB, p: this.viseH, sol: this.sol }, n: large }); }
  }
  coller({ r, n }) {
    this.attendu = false; if (this.etat !== "repere" || this.pas !== 4) return; const avant = this.trouve; if (r) this.trouve = { A: [r.A[0], this.sol, r.A[1]], B: [r.B[0], this.sol, r.B[1]], haut: r.H }; const t = this.trouve; if (!t) { if (n > 0.8) this.trouve = { A: this.A, B: this.B, haut: this.haut, fini: true }; return; }      // rien de sûr : on garde ce que le doigt a donné
    const stable = avant && Math.max(Math.hypot(t.A[0] - avant.A[0], t.A[2] - avant.A[2]), Math.hypot(t.B[0] - avant.B[0], t.B[2] - avant.B[2])) < 0.07; if ((n > 0.45 && stable) || n > 0.9) t.fini = true;
  }
  /** Du sol, des coins et du plafond : la pièce, x le long du mur, z vers la personne. */
  batir() {
    // sans carte de distance, rien ne dit que le canapé est devant le mur : il partirait avec lui
    if (!this.mesure && !this.malgre) { this.etat = "arret"; document.body.classList.remove("vise"); this.h.dire("Ce téléphone ne mesure pas les distances : tenu à la main, il ne saura pas séparer les meubles du mur.", { "*Le poser à la place": () => this.h.poser(), "Essayer quand même": () => { this.malgre = true; document.body.classList.add("vise"); this.batir(); }, Quitter: () => this.S.end() }, "Posé contre quelque chose et bien immobile, il n'en a pas besoin."); return; }
    let { A, B } = this; const oeil = [this.C[12], this.C[13], this.C[14]]; let X = unite([B[0] - A[0], 0, B[2] - A[2]]), Z = vect(X, [0, 1, 0]); if (scal(Z, moins(oeil, A)) < 0) { [A, B] = [B, A]; X = X.map((v) => -v); Z = Z.map((v) => -v); }      // coins donnés dans l'autre sens
    const O = [A[0], this.sol, A[2]], M = invRigide([...X, 0, 0, 1, 0, 0, ...Z, 0, ...O, 1]); this.L = Math.hypot(B[0] - A[0], B[2] - A[2]); this.H = this.haut; this.zs = Math.max(1, Math.min(3.2, point(M, oeil)[2] - 0.1)); this.M0 = M; this.A0 = null; this.commencer = true;
    this.cases = [[10, 6], [8, 6], [8, 4], [5, 6], [5, 6]].map(([a, b]) => new Uint8Array(a * b)); this.cote = [Infinity, -Infinity]; this.part = 0; this.etat = "balaie";
    this.h.dire("Balaye lentement toute la pièce : le mur, ses côtés, le sol, le plafond. Fais un pas de côté.", { "Le cadre est mal placé": () => this.reperer() }, "Plus tu en montres, moins j'invente."); this.h.progres(0);
  }

  /* ----- Balayer la pièce ----- */

  balayer(im, C, dt) {
    if (!im) return; const { M } = this; if (this.commencer) { this.commencer = false; M.definirPiece({ M: this.M0, L: this.L, H: this.H, zs: this.zs }); this.debut = performance.now(); }
    const R = this.Cavant; this.Cavant = C; if (R && dt) { const w = Math.acos(Math.max(-1, Math.min(1, C[8] * R[8] + C[9] * R[9] + C[10] * R[10]))) / dt; if (w > 0.9) { $("note").textContent = "Plus lentement : l'image est floue."; return; } if ($("note").textContent.startsWith("Plus lent")) $("note").textContent = "Plus tu en montres, moins j'invente."; }
    M.relever(im, 1); const V = mul(im.vue, invRigide(this.M0)), P = mul(this.M0, C), { L, H, zs } = this; this.cote = [Math.min(this.cote[0], P[12]), Math.max(this.cote[1], P[12])];
    const place = [(a, b) => [a * L, b * H, 0], (a, b) => [a * L, 0, b * zs], (a, b) => [a * L, H, b * Math.min(zs, 1.6)], (a, b) => [0, b * H, a * Math.min(zs, 2)], (a, b) => [L, b * H, a * Math.min(zs, 2)]], poids = [3, 1.5, 1, 1, 1]; let vu = 0, tout = 0;
    this.cases.forEach((c, f) => { const nx = [10, 8, 8, 5, 5][f]; for (let k = 0; k < c.length; k++) { if (!c[k]) { const [x, y, z] = point(V, place[f](((k % nx) + 0.5) / nx, (Math.floor(k / nx) + 0.5) / (c.length / nx))); if (z < -0.4 && Math.abs((im.proj[0] * x) / -z) < 0.9 && Math.abs((im.proj[5] * y) / -z) < 0.9) c[k] = 1; } vu += poids[f] * c[k]; tout += poids[f]; } });
    const large = Math.min(1, (this.cote[1] - this.cote[0]) / 0.5), part = 0.85 * Math.min(1, vu / tout / 0.9) + 0.15 * large; this.h.progres(part); if (part > 0.6 && !this.offert) { this.offert = true; this.h.dire("Continue : il me manque encore des morceaux.", { "Ça suffit": () => this.construire(), "Le cadre est mal placé": () => { this.offert = false; this.reperer(); } }, "Montre le haut, le bas, les côtés, et fais un pas de côté."); this.h.progres(part); }
    if (part >= 0.995 && performance.now() - this.debut > 6000) this.construire();
  }
  async construire() {
    if (this.etat === "calcule") return; this.etat = "calcule"; const { h } = this; document.body.classList.remove("vise"); h.aller("calcule"); h.dire("Je construis ce qu'il y a derrière le mur…"); h.jauge(7000);
    try { await this.M.completer(); } catch (e) { h.dire("Le calcul a échoué : " + e.message, { "*Recommencer": () => this.reperer() }); return; } if (this.fini) return;
    this.S.requestAnimationFrame(async (t, f) => { try { const T = new XRRigidTransform({ x: this.A[0], y: this.sol, z: this.A[2] }), a = await f.createAnchor?.(T, this.ref); if (a && this.etat === "joue") { this.A0 = [...T.matrix]; this.ancre = a; } } catch {} });       // le mur tient à la pièce, même si le téléphone corrige sa carte
    this.etat = "joue"; this.pret = true; this.offert = false; h.aller("joue"); document.body.classList.add("mur", "eau"); h.jeu.zero(); h.bip(990);
    h.dire("Attrape le mur du fond et pousse. Puis marche : la pièce reste en place.");
    h.outils({ "Refaire le relevé": () => { this.pret = false; this.reperer(); }, "Voir le vrai mur": "tenir", "Image à l'envers": () => { this.renverse = !this.renverse; this.pret = false; this.reperer(); }, Mesures: "mesures", Quitter: () => this.S.end() });
  }

  /** Traits d'aide : le coin en cours, le mur, puis toute la pièce. */
  tracer(V, proj, vp, cible) {
    const { A, B, essai: e, sol } = this, l = [], haut = (P, h) => [P[0], P[1] + h, P[2]]; if (this.etat === "balaie") {
      const W = mul(V, invRigide(this.M0)), { L, H, zs } = this, q = [[0, 0], [L, 0], [L, H], [0, H]]; for (let i = 0; i < 4; i++) { const a = q[i], b = q[(i + 1) % 4]; l.push([[...a, 0], [...b, 0]], [[...a, 0], [...a, zs]]); } this.G.cible(cible, vp); this.traits.dessiner(l, W, proj, vp, 3); return;
    }
    if (this.pas === 1 && e) l.push([e.P, haut(e.P, 2.4)]); if (this.pas >= 2) l.push([A, haut(A, 2.4)]); if (this.pas === 2 && e) l.push([e.P, haut(e.P, 2.4)]);
    if (this.pas >= 3) { const h = this.pas === 4 ? this.haut : e ? e.y : 2.5; l.length = 0; l.push([A, B], [A, haut(A, h)], [B, haut(B, h)], [haut(A, h), haut(B, h)]); } this.G.cible(cible, vp); if (l.length && sol !== undefined) this.traits.dessiner(l, V, proj, vp, 4);
  }

  agir() { if (this.etat === "joue") this.h.dire(""); }
  redessiner() {}
  fermer() { this.fini = true; document.body.classList.remove("ra", "vise"); document.body.removeEventListener("beforexrselect", this.garde); this.M?.ouvrier?.terminate(); this.calage?.terminate(); this.S?.end().catch(() => {}); }
}
const $ = (n) => document.getElementById(n);
