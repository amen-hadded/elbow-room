// Téléphone Android tenu à la main : on balaie la pièce, le mur du fond se trouve tout seul, on le pousse, et il reste en place pendant qu'on marche.
// ARCore (à travers WebXR) donne, pour chaque image, une position qui dérive et des distances grossières ; un fil séparé (atelier.js) corrige les deux ;
// un autre reconnaît murs, sol, plafond, meubles et personnes.
// Ici, rien n'attend : chaque image de la caméra est redessinée aussitôt, avec la meilleure place connue.
import { Etirer } from "./etirer.js";
import { mul, invRigide, point, moins, plus } from "./maths.js";
import { cameraDe } from "./cadre.js";

export const compatible = async () => { try { return !!navigator.xr && (await navigator.xr.isSessionSupported("immersive-ar")); } catch { return false; } };

const LG = 216, HG = 480, LARGE = 864, GARDEES = 20, UN = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1], $ = (n) => document.getElementById(n);
/** Petite image grise du suivi : quatre points par case, première ligne en haut. */
const GRISE = `#version 300 es
precision highp float; uniform sampler2D uDemi; out vec4 sortie;
float gris(float i) { return dot(textureLod(uDemi, vec2((4.0 * floor(gl_FragCoord.x) + i + 0.5) / ${LG}.0, 1.0 - gl_FragCoord.y / ${HG}.0), 1.0).rgb, vec3(0.299, 0.587, 0.114)); }
void main() { sortie = vec4(gris(0.0), gris(1.0), gris(2.0), gris(3.0)); }`;

/** Petite image en couleurs pour reconnaître ce qu'il y a dans la pièce, première ligne en haut elle aussi. */
const LN = 160, HN = 352, COULEUR = `#version 300 es
precision highp float; uniform sampler2D uDemi; out vec4 sortie; void main() { sortie = vec4(textureLod(uDemi, vec2(gl_FragCoord.x / ${LN}.0, 1.0 - gl_FragCoord.y / ${HN}.0), 1.4).rgb, 1.0); }`;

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

/* ---------- Petits outils ---------- */

/** Relit une image de la carte graphique sans jamais l'attendre. */
class Relire {
  constructor(G) { this.G = G; this.p = G.gl.createBuffer(); this.n = 0; this.f = null; }
  get libre() { return !this.f; }
  lancer(c, suite) {
    const { gl } = this.G, n = 4 * c.l * c.h; gl.bindFramebuffer(gl.FRAMEBUFFER, c.fbo); gl.bindBuffer(gl.PIXEL_PACK_BUFFER, this.p); if (n !== this.n) gl.bufferData(gl.PIXEL_PACK_BUFFER, (this.n = n), gl.STREAM_READ);
    gl.readPixels(0, 0, c.l, c.h, gl.RGBA, gl.UNSIGNED_BYTE, 0); gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null); this.f = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0); this.suite = suite; gl.flush();
  }
  voir() { const { gl } = this.G; if (!this.f || gl.clientWaitSync(this.f, 0, 0) === gl.TIMEOUT_EXPIRED) return; gl.deleteSync(this.f); this.f = null; const o = new Uint8Array(this.n); gl.bindBuffer(gl.PIXEL_PACK_BUFFER, this.p); gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, o); gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null); this.suite(o); }
}

/** À quel point une image prise en tournant de tant de radians par seconde est nette : de 0,1 à 1. */
const nettete = (vite) => Math.max(0.1, Math.min(1, 0.12 / Math.max(0.01, vite)));
const angle = (M) => Math.acos(Math.max(-1, Math.min(1, (M[0] + M[5] + M[10] - 1) / 2)));
const log = (M) => { const t = angle(M), k = t < 1e-5 ? 0.5 : t / (2 * Math.sin(t)); return [k * (M[6] - M[9]), k * (M[8] - M[2]), k * (M[1] - M[4]), M[12], M[13], M[14]]; };
const exp = (v) => { const t = Math.hypot(v[0], v[1], v[2]) || 1e-9, [x, y, z] = v.map((q) => q / t), c = Math.cos(t), s = Math.sin(t), k = 1 - c; return [c + x * x * k, y * x * k + z * s, z * x * k - y * s, 0, x * y * k - z * s, c + y * y * k, z * y * k + x * s, 0, x * z * k + y * s, y * z * k - x * s, c + z * z * k, 0, v[3], v[4], v[5], 1]; };

/** Surveille les positions du téléphone. Quand ARCore se reprend, il saute d'un coup : plus loin que ce qu'une main peut faire entre deux images. */
class Veille {
  /** C : place, ou null ; s : heure. Rend { vite : rad/s, rupture, prevue : la place où l'on attendait le téléphone }. */
  voir(C, s) {
    const { a, b } = this; if (!C) { const r = !!b; this.a = this.b = null; return { vite: 0, rupture: r, prevue: null }; } let vite = 0, rupture = !b, prevue = null;
    if (b) {
      const dt = s - b.s; if (dt > 0.6) rupture = true; else {
        vite = angle(mul(invRigide(b.C), C)) / Math.max(0.01, dt); prevue = a ? mul(b.C, exp(log(mul(invRigide(a.C), b.C)).map((x) => (x * dt) / Math.max(0.012, b.s - a.s)))) : b.C;
        if (a) { const e = mul(invRigide(prevue), C); if (Math.hypot(e[12], e[13], e[14]) > 0.035 + 3 * dt * dt || angle(e) > 0.07 + 13 * dt * dt) rupture = true; }
      }
    }
    this.a = rupture ? null : b; this.b = { C, s }; return { vite, rupture, prevue };
  }
}

/* ---------- Le mode téléphone ---------- */

/** hote : ce que l'application prête (textes, boutons, position du mur). */
export class Telephone {
  constructor(hote) { this.h = hote; this.battre = this.battre.bind(this); }

  async demarrer() {
    const { h } = this, corps = document.body; h.aller("dehors"); h.dire("J'ouvre la réalité augmentée…");
    let S; try {
      S = await navigator.xr.requestSession("immersive-ar", { requiredFeatures: ["local", "camera-access", "dom-overlay"], optionalFeatures: ["depth-sensing"], domOverlay: { root: corps }, depthSensing: { usagePreference: ["cpu-optimized"], dataFormatPreference: ["luminance-alpha", "float32"] } });
    } catch (e) { h.dire(e.name === "NotAllowedError" ? "La réalité augmentée est refusée pour cette page. Autorise la caméra et la réalité augmentée, puis réessaie." : e.name === "NotSupportedError" ? "Ce téléphone ou ce navigateur ne donne pas l'image de la caméra en réalité augmentée. Mets Chrome à jour, ou pose le téléphone et utilise-le comme une webcam." : "La réalité augmentée ne démarre pas : " + e.message, { "*Téléphone posé": () => h.poser(), Retour: () => h.retour() }); return; }
    this.S = S; S.addEventListener("end", () => { corps.classList.remove("ra"); if (this.fini) return; this.fini = true; if (h.actif(this)) h.retour(); }); corps.classList.add("ra"); corps.addEventListener("beforexrselect", this.garde = (e) => e.preventDefault());
    try { await this.preparer(S); } catch (e) { console.warn(e); this.fini = true; S.end().catch(() => {}); corps.classList.remove("ra"); h.dire("La réalité augmentée s'est arrêtée au démarrage. Ferme les autres applis qui utilisent la caméra, puis réessaie.", { "*Réessayer": () => h.marcher(), "Téléphone posé": () => h.poser(), Retour: () => h.retour() }, String(e.message || e)); }
  }
  async preparer(S) {
    const { h } = this; h.toile(4, 4, true); const { G } = h.carte(), { gl } = G; await gl.makeXRCompatible?.(); this.G = G;
    const court = Math.min(screen.width, screen.height) * devicePixelRatio; this.couche = new XRWebGLLayer(S, gl, { antialias: false, depth: false, stencil: false, framebufferScaleFactor: Math.min(1, LARGE / court) }); S.updateRenderState({ baseLayer: this.couche, depthNear: 0.05, depthFar: 60 });
    this.lien = new XRWebGLBinding(S, gl); this.ref = await S.requestReferenceSpace("local"); this.traits = new Traits(G); this.E = new Etirer(G, { l: LG, h: HG, L: LARGE, H: 1920 }); this.pGrise = G.programme(GRISE); this.cGrise = G.rendu(LG / 4, HG, "rgba8", { lisse: false }); this.pCouleur = G.programme(COULEUR); this.cCouleur = G.rendu(LN, HN, "rgba8", { lisse: false }); this.grise = new Relire(G); this.relire = new Relire(G); this.couleur = new Relire(G); this.vueNommee = G.texture(2 * LG, 2 * HG, "rgba8"); this.libres = [];
    const n = (this.nommeur = new Worker(new URL("./atelier.js", import.meta.url), { type: "module" })); this.nomme = true; n.onmessage = ({ data }) => { if (!this.fini) this.nommer(data); }; n.onerror = (e) => console.warn("nommeur", e.message); n.postMessage({ ouvre: true });
    this.recommencer(); S.requestAnimationFrame(this.battre);
  }

  /** Tout oublier et chercher le mur. */
  recommencer() {
    const { h } = this; this.cerveau?.terminate(); this.macon?.terminate(); for (const n of ["cerveau", "macon"]) { const o = (this[n] = new Worker(new URL("./atelier.js", import.meta.url), { type: "module" })); o.onmessage = ({ data }) => { if (this[n] === o && !this.fini) this.recevoir(data); }; o.onerror = (e) => console.warn(n, e.message); }
    for (const c of this.cles || []) this.libres.push(c.tex); this.E.oublier(); Object.assign(this, { veille: new Veille(), T: null, vise: null, epoque: 0, id: 0, prise: null, gensA: -9, nommeA: -9, masques: null, occupe: false, envoi: -9, perdu: false, presence: 0, cles: [], attente: null, piece: null, appris: null, numero: 0, adopte: -9, saute: null, perime: false, rejeu: [], file: [], trouveA: null, posee: false, releveA: -9, essais: 0, affineA: -9, maconne: 0, connu: 0, carreaux: 0, pret: false, pousse: false, debut: null, chemin: null, bas: 0, distances: 0, avance: 0, texte: null, cam: null });
    h.jeu.zero(); document.body.classList.remove("mur", "eau"); h.aller("dehors"); h.outils({ Mesures: "mesures", Quitter: () => this.S.end() });
  }

  /* ----- Une image ----- */

  battre(ms, frame) {
    if (this.fini) return; this.S.requestAnimationFrame(this.battre); const { G, h, E, couche } = this, { gl } = G, t = ms / 1000, dt = Math.min(0.1, t - (this.avant ?? t)); this.avant = t; this.debut ??= t; this.t = t;
    gl.bindFramebuffer(gl.FRAMEBUFFER, couche.framebuffer); gl.disable(gl.BLEND); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); this.grise.voir(); this.relire.voir(); this.couleur.voir(); h.cadence(dt);
    const pose = frame.getViewerPose(this.ref), vue = pose?.views[0], C = pose && !pose.emulatedPosition ? [...vue.transform.matrix] : null, v = this.veille.voir(C, t); if (v.rupture) this.rompre(C, v.prevue);
    if (!C) { this.presence = Math.max(0, this.presence - dt / 0.4); this.guider(v.vite); return; } this.placer(C, dt); this.C = C;
    const image = vue.camera && this.lien.getCameraImage(vue.camera); if (!image) return; if (vue.camera.width) { E.L = vue.camera.width; E.H = vue.camera.height; }
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, image); for (const [n, x] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, n, x);
    const P = [...vue.projectionMatrix], z = couche.getViewport(vue), vp = [z.x, z.y, z.width, z.height], cible = { fbo: couche.framebuffer, l: couche.framebufferWidth, h: couche.framebufferHeight };
    h.mesurer(() => {
      const rejoue = this.rejeu.length > 0; if (rejoue) this.rejouer(); else if (this.appris) this.apprendre(); E.copier(image); if (this.aEnvoyer(t, v.vite)) this.envoyer(frame, vue, C, P, t, v.vite);
      if (!this.piece || !this.T || this.presence <= 0) return; const A = mul(this.T, C); if (rejoue) { if (!this.pousse) this.encadrer(A, P, vp, cible); return; } E.suivre({ A, proj: P, calme: this.presence > 0.99 && v.vite < 0.6 && !this.perdu }); this.cam = this.pret && !this.perdu ? cameraDe(E.vue, P, E.oeil) : null; if (!this.pret) { this.encadrer(A, P, vp, cible); return; }
      h.jeu.avancer(dt, this.cam); const p = this.presence, recul = h.comparer() ? 0 : h.jeu.recul * p * p * (3 - 2 * p); if (h.jeu.recul > 0.01 && !this.pousse) this.pousser(); E.rendre(cible, { recul, vp }); h.montrer(0); if (!this.pousse) this.encadrer(A, P, vp, cible); this.completer(t);
    });
    this.guider(v.vite); this.adapter(vue, dt, t);
  }
  /** Trop lent pour ce téléphone : on dessine un peu moins fin. */
  adapter(vue, dt, t) { if (!this.pousse) return; this.lent = 0.95 * (this.lent ?? 0.033) + 0.05 * dt; if (this.lent > 0.043 && (this.finesse ?? 1) > 0.5 && t - (this.change || 0) > 2.5) { this.finesse = (this.finesse ?? 1) * 0.84; this.change = t; } if (this.finesse) vue.requestViewportScale?.(this.finesse); }

  /* ----- Où est le téléphone ? ----- */

  /** ARCore vient de sauter. L'image, elle, n'a pas bougé : on garde la pièce où elle était, et on dit au suivi de combien. */
  rompre(C, prevue) { this.epoque++; const G = C && prevue && mul(prevue, invRigide(C)); this.saute = G && this.saute !== "perdu" ? mul(this.saute || UN, G) : "perdu"; if (G && this.T) { this.T = mul(this.T, G); this.vise = null; } }
  /** La correction rejoint en douceur ce que dit le suivi : autour du téléphone, pour que rien ne balance au loin. */
  placer(C, dt) {
    if (this.vise) { if (!this.T || this.presence < 0.02) this.T = this.vise; else { const A = mul(this.T, C), e = log(mul(invRigide(A), mul(this.vise, C))), loin = Math.hypot(e[3], e[4], e[5]) + 2 * Math.hypot(e[0], e[1], e[2]), k = 1 - Math.exp(-dt / (loin > 0.25 ? 0.08 : 0.18)); this.T = mul(mul(A, exp(e.map((x) => x * k))), invRigide(C)); } }
    this.presence = this.T && !this.perdu ? Math.min(1, this.presence + dt / 0.4) : Math.max(0, this.presence - dt / 0.4);
  }
  aEnvoyer(t, vite) { return !this.occupe && this.grise.libre && t - this.envoi > 0.14 && (vite < 1.05 || this.perdu); }
  /** Une petite image grise, sa place et ses distances partent vers le suivi. */
  envoyer(frame, vue, C, P, t, vite) {
    const { G, E } = this, id = ++this.id, epoque = this.epoque, rupture = !!this.saute, saut = Array.isArray(this.saute) ? this.saute : null, D = this.distance(frame, vue); this.occupe = true; this.saute = null; this.envoi = t; G.passe(this.pGrise, { uDemi: E.demi }, this.cGrise); this.grise.lancer(this.cGrise, (gris) => this.cerveau.postMessage({ image: { id, epoque, gris, l: LG, h: HG, C, P, t, D, rupture, saut } }, [gris.buffer, ...(D ? [D.octets.buffer] : [])]));
    if (!this.pousse && this.T && !this.perdu && vite < 0.4) this.garder(id, C, P, nettete(vite));
    // une image sur deux ou trois est aussi reconnue ; une fois le mur poussé, seulement pour les gens qui passent devant
    if (!this.nomme && this.couleur.libre && vite < 1.3 && (!this.pousse || t - this.gensA < 2.5 || t - this.nommeA > 0.45)) { this.nomme = true; this.nommeA = t; this.prise = { id, epoque, C, P, net: nettete(vite) }; this.appris = null; this.recopier(this.vueNommee); G.passe(this.pCouleur, { uDemi: E.demi }, this.cCouleur); this.couleur.lancer(this.cCouleur, (rgba) => this.nommeur.postMessage({ nomme: { id, rgba, l: LN, h: HN } }, [rgba.buffer])); }
  }
  /** Les distances du téléphone, telles quelles ; null s'il ne sait rien. */
  distance(frame, vue) {
    let d = null; try { d = frame.getDepthInformation?.(vue); } catch {} if (!d) return null; const { width: l, height: h } = d, n = l * h; let octets, echelle = d.rawValueToMeters;
    if (d.data.byteLength >= n * 4) { const f = new Float32Array(d.data, 0, n); octets = new Uint8Array(2 * n); for (let k = 0; k < n; k++) { const mm = Math.max(0, Math.min(65000, Math.round(f[k] * d.rawValueToMeters * 1000))); octets[2 * k] = mm & 255; octets[2 * k + 1] = mm >> 8; } echelle = 0.001; } else octets = new Uint8Array(d.data, 0, 2 * n).slice();
    let k = 0; for (let q = 1; q < octets.length; q += 40) if (octets[q]) k++; if (k < 60) return null; this.distances++; return { l, h, echelle, uv: [...d.normDepthBufferFromNormView.matrix], octets };
  }
  /** Garde quelques images nettes, prises d'endroits différents : quand la pièce sera trouvée, elles diront tout de suite de quoi le mur, le sol et les côtés ont l'air. */
  garder(id, C, P, net) {
    const A = mul(this.T, C), ecart = (a, b) => Math.acos(Math.max(-1, Math.min(1, a[8] * b[8] + a[9] * b[9] + a[10] * b[10]))) / 0.21 + Math.hypot(a[12] - b[12], a[13] - b[13], a[14] - b[14]) / 0.15, { G, E, cles } = this, { gl } = G; if (cles.some((c) => ecart(c.A, A) < 1)) return;
    if (cles.length >= GARDEES) { let b = 0, bas = 1e9; cles.forEach((c, i) => { const e = Math.min(...cles.map((d) => (d === c ? 1e9 : ecart(c.A, d.A)))); if (e < bas) { bas = e; b = i; } }); this.libres.push(cles.splice(b, 1)[0].tex); }
    const tex = this.libres.pop() || G.texture(2 * LG, 2 * HG, "rgba8"); this.recopier(tex); cles.push({ id, A, C, P, tex, net });
  }

  /** L'image du moment, en deux fois plus petit, dans une texture à garder. */
  recopier(tex) { const { gl } = this.G; gl.bindFramebuffer(gl.FRAMEBUFFER, this.E.demi.fbo); gl.bindTexture(gl.TEXTURE_2D, tex.tex); gl.copyTexSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 0, 0, 2 * LG, 2 * HG); }

  /* ----- Réponses des fils séparés ----- */

  /** Le nommeur est prêt, ou vient de reconnaître une image. */
  nommer(d) {
    if ("nommeur" in d) { this.nomme = !d.nommeur; this.E.juge = !!d.nommeur; return; } const { noms: N } = d, { prise: p } = this; this.nomme = false; this.msNoms = 0.8 * (this.msNoms ?? d.ms) + 0.2 * d.ms; if (!p || p.id !== N.id) return; const c = this.cles.find((q) => q.id === N.id); if (c) c.noms = N;
    this.appris = { ...p, N }; this.cerveau.postMessage({ noms: N });
  }

  recevoir(d) {
    if (d.suivi) {
      const s = d.suivi; this.occupe = false; this.ms = 0.8 * (this.ms ?? d.ms) + 0.2 * d.ms; if (s.epoque !== this.epoque) return; this.dernier = s; if (s.etat === "perdu") this.perdu = true; else if (s.etat !== "seul") { if (this.perdu) this.presence = Math.min(this.presence, 0.01); this.perdu = false; this.vise = s.T; }
      if (s.piece && (s.pret || this.pousse)) this.adopter(s.piece);
    } else if (d.releve) this.installer(d.releve); else if ("masques" in d) { this.masques = d.masques; this.E.poserTapis(d.masques); if (this.piece && !this.maconne && !this.rejeu.length) this.relever(); } else if ("murs" in d || "sol" in d) this.maconner(d);
  }
  /** Le suivi a trouvé la pièce, ou l'a mieux placée. */
  adopter(P) {
    const a = this.piece, t = this.t; if (!this.pret) { const { file: f } = this; this.trouveA ??= t; f.push([t, P.xg, P.xd, P.H, P.sol, P.z]); while (f.length > 2 && t - f[1][0] > 1) f.shift(); let e = 0; for (let k = 1; k < 6; k++) { const v = f.map((q) => q[k]); e = Math.max(e, Math.max(...v) - Math.min(...v)); } this.posee = (t - f[0][0] > 0.9 && e < 0.03) || t - this.trouveA > 3.5; this.ouvrir(); }
    if (this.enCours || this.rejeu.length) return;
    if (a) {
      const tourne = Math.abs(P.X[2] * a.X[0] - P.X[0] * a.X[2]), autre = tourne > 0.3;
      if (this.pousse || (!autre && tourne < 0.012 && Math.abs(P.z - a.z) < 0.03)) {      // même mur, même coupe : les bords se recalent sans rien refaire
        const e = Math.max(Math.abs(P.xg - a.xg), Math.abs(P.xd - a.xd), Math.abs(P.H - a.H), Math.abs(P.sol - a.sol)); if (e < 0.01 || t - this.affineA < 0.35) return; this.affineA = t; const k = this.pousse ? Math.min(1, 0.012 / e + 0.15) : 1, vers = (n) => a[n] + k * (P[n] - a[n]); this.piece = { ...a, xg: vers("xg"), xd: vers("xd"), H: vers("H"), sol: vers("sol") }; this.E.ajuster(this.piece); return;
      }
      if (t - this.adopte < 2.5) return; if (autre) { this.pret = this.posee = false; this.trouveA = null; this.file = []; this.E.oublier(); this.maconne = 0; document.body.classList.remove("mur"); this.h.aller("dehors"); }
    }
    this.enCours = true; this.adopte = t; const A = mul(this.T, this.C); this.cerveau.postMessage({ releve: { piece: P, oeil: [A[12], A[13], A[14]], ids: this.cles.map((c) => c.id), numero: ++this.numero } });
  }
  installer({ numero, piece, oeil, solides, relief, places, masques }) {
    this.enCours = false; if (numero !== this.numero || this.pousse) return; const { E } = this; this.piece = piece; this.masques = masques; E.poserTapis(masques); E.poser(piece, oeil); E.poserRelief(relief); E.poserSolides(solides);
    this.rejeu = this.cles.map((c) => ({ ...c, T: places.shift() })).filter((c) => c.T).sort((a, b) => a.net - b.net); if (!this.rejeu.length) this.relever();
  }
  /** L'image qu'on vient de reconnaître entre dans la mémoire, à la place que le suivi lui donne maintenant. */
  apprendre() { const p = this.appris; this.appris = null; if (this.piece && this.T && !this.perdu && this.presence > 0.99 && p.epoque === this.epoque) { this.E.apprendre({ tex: this.vueNommee.tex, A: mul(this.T, p.C), proj: p.P, N: p.N, net: p.net }); if (this.E.gens) this.gensA = this.t; } }
  /** Repasse dans le moteur une image gardée, à sa place corrigée. */
  rejouer() { const { E } = this, c = this.rejeu.shift(); E.apprendre({ tex: c.tex.tex, A: mul(c.T, c.C), proj: c.P, N: c.noms, net: c.net }); if (!this.rejeu.length) { E.gens = false; this.perime = true; if (!this.maconne) this.relever(); } }
  /** Le sol et les côtés vus jusqu'ici partent vers le maçon, qui prépare les surfaces neuves. */
  relever() {
    const { E, G, relire, piece: P, masques: M } = this, a = E.lisible(E.flancs), b = E.lisible(E.sol), large = P.xd - P.xg, m = this.macon; this.maconne = 2; this.perime = false; this.releveA = this.t; this.connu = E.parts[1] + E.parts[2];
    const finir = (flancs) => { G.liberer(a); if (m !== this.macon) { G.liberer(b); return; } relire.lancer(b, (sol) => { const { l, h } = b; G.liberer(b); if (m !== this.macon) return; m.postMessage({ murs: { rgba: flancs, large, haut: P.H, sol: { rgba: sol, l, h }, M } }); m.postMessage({ sol: { rgba: sol, l, h, large, zs: E.zs, M } }); }); };
    const partir = () => (relire.libre ? relire.lancer(a, finir) : setTimeout(partir, 30)); partir();
  }
  /** Des surfaces neuves arrivent. Une fois le mur poussé, le sol ne change que pour un meilleur : de vrais carreaux, ou davantage. */
  maconner(d) {
    this.maconne = Math.max(0, this.maconne - 1); if ("murs" in d) { this.E.poserMurs(d.murs); this.murs = d.infos; } else if (d.sol) { const n = d.sol.infos?.carreaux || 0; if (!this.pousse || !this.E.neuf || n > this.carreaux) { this.E.poserSol(d.sol); this.carreaux = n; } } this.ouvrir();
  }
  /** On en voit bien plus qu'au dernier relevé, ou bien on n'a pas encore reconnu de carrelage : le sol et les murs neufs méritent d'être refaits, pendant que les autres servent. */
  completer(t) {
    if (this.maconne || this.enCours || t - this.releveA < 1.5 || this.presence < 1) return; const { parts } = this.E, encore = !(this.carreaux >= 1) && this.essais < 5 && t - this.releveA > 3.5; if (encore) this.essais++;
    if (encore || this.perime || parts[1] + parts[2] - this.connu > 0.07) { this.cerveau.postMessage({ masques: this.piece }); this.releveA = t; }
  }
  /** La pièce ne bouge plus et les murs neufs sont prêts : le mur s'attrape. Le sol neuf, plus long à faire, arrive en fondu. */
  ouvrir() { if (this.pret || !this.posee || this.rejeu.length || !this.piece || !this.E.murs) return; const { h } = this; this.pret = true; h.aller("joue"); document.body.classList.add("mur"); h.jeu.zero(); h.bip(990); this.texte = null; h.outils({ Recommencer: () => this.recommencer(), "Voir le vrai mur": "tenir", Mesures: "mesures", Quitter: () => this.S.end() }); }
  pousser() { this.pousse = true; this.cerveau.postMessage({ fige: this.piece }); for (const c of this.cles) this.G.liberer(c.tex); this.G.liberer(...this.libres); this.cles = []; this.libres = []; }

  /* ----- Ce qu'on dit, ce qu'on montre ----- */

  /** Cadre jaune : là où la pièce sera coupée. */
  encadrer(A, P, vp, cible) { const [g, d, H] = this.E.boite, q = [[g, 0, 0], [d, 0, 0], [d, H, 0], [g, H, 0]], k = (0.35 + 0.65 * this.presence) * (this.pret ? 1 : 0.4); this.G.cible(cible, vp); this.traits.dessiner(q.map((a, i) => [a, q[(i + 1) % 4]]), invRigide(mul(this.E.R, A)), P, vp, 3, [0.96, 0.77, 0, k]); }
  guider(vite) {
    const { h, t } = this, s = this.dernier, depuis = t - this.debut; let texte, note = "", x = null; if (this.C) { const A = this.T ? mul(this.T, this.C) : this.C, o = [A[12], A[14]]; this.chemin ||= [...o, ...o]; const c = this.chemin; c[0] = Math.min(c[0], o[0]); c[1] = Math.min(c[1], o[1]); c[2] = Math.max(c[2], o[0]); c[3] = Math.max(c[3], o[1]); this.bas = Math.min(this.bas, -A[9]); }
    if (this.pret) {
      if (this.perdu || this.presence < 0.3) { texte = this.pousse ? "Montre le mur du fond." : "Je ne reconnais plus la pièce."; note = "Dès que je le reconnais, il reprend sa place."; } else if (!this.pousse) { texte = "Attrape le mur du fond et pousse."; note = "Le cadre jaune montre où la pièce s'ouvrira."; } else texte = "";
    } else {
      const c = this.chemin || [0, 0, 0, 0], pas = Math.hypot(c[2] - c[0], c[3] - c[1]); texte = "Montre le mur du fond, puis balaie doucement la pièce."; x = this.piece ? 0.8 + 0.1 * (1 - this.rejeu.length / Math.max(1, this.cles.length)) + 0.1 * !!this.E.murs : 0.12 * Math.min(1, pas / 0.35) + 0.13 * Math.min(1, (s?.cartes || 0) / 6) + 0.55 * Math.max(0, Math.min(1, ((s?.sur || 0) - 0.2) / 0.8));
      if (this.piece) { texte = "J'ai trouvé le mur. Encore un instant."; note = "Continue à montrer le sol et les côtés : plus j'en vois, moins j'invente."; } else if (depuis > 25 && !this.distances) { if (this.texte !== "sans") { this.texte = "sans"; h.dire("Ce téléphone ne mesure pas les distances : tenu à la main, il ne peut pas trouver le mur.", { "*Le poser à la place": () => h.poser(), "Attendre encore": () => { this.debut = this.t; this.texte = null; }, Quitter: () => this.S.end() }, "Posé contre quelque chose et bien immobile, il n'en a pas besoin."); } return; }
      else if (this.perdu) note = "Je ne reconnais plus la pièce : reviens vers un endroit déjà montré."; else if (vite > 0.9) note = "Plus doucement."; else if (depuis > 4 && pas < 0.25) note = "Fais un pas de côté sans cesser de filmer : c'est ce qui me donne les distances."; else if (depuis > 6 && this.bas > -0.35) note = "Montre aussi le sol, devant le mur."; else if (depuis > 9 && s?.piece && !s.piece.g) note = "Montre le côté gauche du mur."; else if (depuis > 9 && s?.piece && !s.piece.d) note = "Montre le côté droit du mur."; else note = "Tiens le téléphone debout, bien face à la pièce.";
    }
    // une consigne reste au moins deux secondes, sinon on ne la lit pas
    const cle = texte + "|" + note; if (cle !== this.texte && (this.texte === null || !this.texte.startsWith(texte + "|") || t - this.ditA > 2)) { this.texte = cle; this.ditA = t; h.dire(texte, {}, note); } if (x !== null) { this.avance = Math.max(this.avance, x); h.progres(this.avance); }
  }
  /** Pour le panneau « Mesures ». */
  details() { const s = this.dernier; return `suivi : ${this.perdu ? "perdu" : s ? s.nombre + " repères" : "—"}, ${this.ms ? Math.round(this.ms) + " ms" : ""}\nreconnaissance : ${this.msNoms ? Math.round(this.msNoms) + " ms" : "—"}\nimage : ${this.couche ? Math.round(this.couche.framebufferWidth * (this.finesse ?? 1)) + " × " + Math.round(this.couche.framebufferHeight * (this.finesse ?? 1)) : ""}`; }

  redessiner() {}
  fermer() { this.fini = true; document.body.classList.remove("ra"); document.body.removeEventListener("beforexrselect", this.garde); this.cerveau?.terminate(); this.macon?.terminate(); this.nommeur?.terminate(); this.S?.end().catch(() => {}); }
}
