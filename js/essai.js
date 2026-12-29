// Pièce d'essai : un salon calculé d'avance, filmé par un faux téléphone tenu à la main.
// Elle fournit exactement ce que fournit un vrai téléphone : une image avec du grain, une position
// un peu fausse et une carte de profondeur grossière. Elle sert aussi de référence pour les mesures.
import { mul, invRigide, pose, projection } from "./maths.js";

export const SOMMET = `#version 300 es
layout(location=0) in vec3 aP; layout(location=1) in vec3 aN; layout(location=2) in float aM; layout(location=3) in vec2 aU;
uniform mat4 uVP; uniform vec4 uMiroir;
out vec3 vP; out vec3 vN; out vec2 vU; flat out int vM;
void main() { vP = aP; vN = aN; vU = aU; vM = int(aM + 0.5); vec3 p = aP * uMiroir.xyz; gl_Position = uVP * vec4(p, 1.0); }`;

const COULEURS = `
uniform sampler2D uLum, uCoul, uCarreaux;
vec3 L(vec3 c) { return pow(c, vec3(2.2)); }
float hache(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float bruit(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hache(i), hache(i + vec2(1, 0)), f.x), mix(hache(i + vec2(0, 1)), hache(i + vec2(1, 1)), f.x), f.y); }`;

// Usure d'une vraie maison. q : position sur le mur en mètres ; f : quel mur.
const USURE = `
float fbm(vec2 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 5; i++) { s += a * bruit(p); p = p * 2.03 + 17.3; a *= 0.5; } return s; }
vec3 vieuxMur(vec2 q, float f) {
  vec2 g = q + f * 13.7; vec3 c = L(vec3(212, 208, 184) / 255.0) * (0.955 + 0.09 * fbm(g * 1.1) + 0.02 * bruit(g * 24.0) + 0.012 * bruit(g * 160.0));
  // salissures du bas, frottements à hauteur de dossier
  c *= mix(vec3(1.0), vec3(0.74, 0.69, 0.60), smoothstep(0.55, 0.0, q.y + 0.35 * fbm(g * 3.0)) * 0.75);
  c *= 1.0 - 0.13 * smoothstep(0.05, 0.0, abs(q.y - 0.86 - 0.02 * bruit(g * 3.0))) * smoothstep(0.55, 0.75, bruit(g * vec2(3.0, 9.0)));
  // humidité sous le plafond : auréole brune et cœur gris
  vec2 h = vec2(q.x - (f < 0.5 ? 3.35 : 1.0), (q.y - 2.62) * 1.5); float r = length(h) + 0.22 * (fbm(g * 2.6) - 0.5);
  c *= mix(vec3(1.0), vec3(0.80, 0.70, 0.52), smoothstep(0.07, 0.0, abs(r - 0.47)) * 0.65) * mix(vec3(1.0), vec3(0.86, 0.85, 0.80), smoothstep(0.46, 0.36, r));
  c = mix(c, vec3(0.42, 0.40, 0.35), smoothstep(0.60, 0.66, fbm(g * 7.0)) * smoothstep(0.34, 0.24, r));      // peinture tombée
  if (f < 0.5) {
    // reprise d'enduit plus claire, fissures parties du plafond
    vec2 k = abs(q - vec2(1.95, 1.52)) - vec2(0.20, 0.13); float b = max(k.x, k.y) + 0.05 * (fbm(q * 9.0) - 0.5); c = mix(c, vec3(0.70, 0.69, 0.64), 0.8 * smoothstep(0.012, -0.02, b));
    float x = 0.30 + 0.16 * (fbm(vec2(q.y * 1.7, 3.0)) - 0.5) + 0.03 * (bruit(vec2(q.y * 26.0, 1.0)) - 0.5), e = 0.0028 * smoothstep(1.2, 2.5, q.y); c *= 1.0 - 0.72 * smoothstep(e + 0.0015, e * 0.4, abs(q.x - x)) * step(1.25, q.y);
    float y = 1.98 + 0.12 * (fbm(vec2(q.x * 2.2, 8.0)) - 0.5) + 0.02 * (bruit(vec2(q.x * 30.0, 5.0)) - 0.5); c *= 1.0 - 0.60 * smoothstep(0.0036, 0.0006, abs(q.y - y)) * step(0.38, q.x) * step(q.x, 0.98);
    for (int i = 0; i < 5; i++) { vec2 t = vec2(0.5 + 0.61 * float(i), 1.35 + 0.33 * fract(float(i) * 0.618)); c = mix(c, vec3(0.10), smoothstep(0.006, 0.003, length(q - t))); }      // vieux trous de cheville
  }
  return c;
}`;

const SCENE = `#version 300 es
precision highp float;
in vec3 vP; in vec3 vN; in vec2 vU; flat in int vM;
uniform vec3 uOeil; uniform sampler2D uReflet; uniform vec2 uTaille; uniform float uMiroirActif, uVieux;
out vec4 sortie;
${COULEURS}
${USURE}
void main() {
  vec3 l = pow(texture(uLum, vU).rgb, vec3(3.0)) * 9.0, c;
  vec3 v = normalize(uOeil - vP);
  if (vM == 1) {
    vec4 t = texture(uCarreaux, vP.xz / (uVieux > 0.5 ? 1.5 : 1.8)); vec3 b = L(t.rgb);
    if (uVieux > 0.5) { b *= 0.90 + 0.22 * fbm(vP.xz * 1.6); b *= mix(vec3(1.0), vec3(0.62, 0.56, 0.48), smoothstep(0.60, 0.72, fbm(vP.xz * 2.7 + 31.0)) * 0.55); t.a *= 0.45; }
    c = b * l;
    if (uMiroirActif > 0.5) {
      float f = 0.04 + 0.96 * pow(1.0 - clamp(v.y, 0.0, 1.0), 5.0);
      vec2 e = gl_FragCoord.xy / uTaille;
      vec3 r = textureLod(uReflet, e, 2.2).rgb * 0.6 + textureLod(uReflet, e, 3.6).rgb * 0.4;
      c = mix(c, r, f * 0.75 * t.a);
    }
  } else if (vM == 2) {
    vec2 q = abs(vN.z) > 0.5 ? vP.xy : vP.zy;
    c = uVieux > 0.5 ? vieuxMur(q, abs(vN.z) > 0.5 ? 0.0 : vP.x < 1.0 ? 1.0 : 2.0) * l : L(vec3(226, 220, 208) / 255.0) * (0.985 + 0.02 * bruit(q * 7.0) + 0.012 * bruit(q * 60.0)) * l;
  } else if (vM == 3) c = uVieux > 0.5 ? L(vec3(226, 224, 214) / 255.0) * (0.95 + 0.10 * fbm(vP.xz * 1.3 + 5.0)) * l : L(vec3(236, 234, 228) / 255.0) * l;
  else if (vM == 4) c = L(vec3(255, 206, 140) / 255.0) * (2.1 + 0.9 * smoothstep(1.62, 1.36, vP.y));
  else if (vM == 5) c = L(vec3(214, 230, 255) / 255.0) * 9.0;
  else {
    c = L(texture(uCoul, vec2(vU.x * 2.0, vU.y)).rgb) * l;
    if (vM == 6) { vec3 n = normalize(vN); n *= sign(dot(n, v)); c += 0.05 * l * pow(1.0 - abs(dot(n, v)), 3.0); }
  }
  sortie = vec4(c, 1.0);
}`;

// Quatre carreaux sur quatre, tous différents : un grès beige veiné et poli, joints mats.
const CARREAUX = `#version 300 es
precision highp float;
in vec2 vUV; in vec3 vRayon; out vec4 sortie;
float hache(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float bruit(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hache(i), hache(i + vec2(1, 0)), f.x), mix(hache(i + vec2(0, 1)), hache(i + vec2(1, 1)), f.x), f.y); }
float fbm(vec2 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 6; i++) { s += a * bruit(p); p = p * 2.03 + 17.3; a *= 0.5; } return s; }
void main() {
  vec2 g = vUV * 4.0, k = floor(g), f = fract(g);
  float h = hache(k + 3.7);
  vec2 q = (h > 0.5 ? f.yx : f) * 3.2 + k * 19.0;
  float n = fbm(q + 1.7 * fbm(q * 1.3 + 5.0));
  float veine = smoothstep(0.035, 0.0, abs(fbm(q * 0.8 + 9.0) - 0.5)) * 0.16;
  vec3 c = vec3(202, 185, 159) / 255.0;
  c *= 0.90 + 0.22 * n + 0.05 * (hache(k * 7.1) - 0.5);
  c = mix(c, vec3(0.60, 0.50, 0.40), veine);
  vec2 d = min(f, 1.0 - f) * 0.45;            // mètres jusqu'au joint
  float j = smoothstep(0.0014, 0.0030, min(d.x, d.y));
  c = mix(vec3(0.56, 0.51, 0.45), c, j);
  sortie = vec4(c, j);
}`;

const CAPTEUR = `#version 300 es
precision highp float;
in vec2 vUV; in vec3 vRayon; out vec4 sortie;
uniform sampler2D uScene; uniform float uExpo, uGrain, uTemps; uniform vec2 uTaille;
float hache(vec3 p) { p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
vec3 grain(vec2 p, float t) { vec3 s = vec3(-1.5); for (int i = 0; i < 3; i++) s += vec3(hache(vec3(p, t + float(i) * 7.1)), hache(vec3(p + 91.7, t + float(i) * 3.3)), hache(vec3(p + 47.3, t + float(i) * 5.7))); return s * 2.0; }
void main() {
  vec3 c = texture(uScene, vUV).rgb * uExpo;
  c = mix(c, 1.0 - 0.4 * exp(-(c - 0.6) / 0.4), step(0.6, c));
  vec2 v = vUV - 0.5; c *= 1.0 - 0.16 * dot(v, v);
  c = pow(max(c, 0.0), vec3(1.0 / 2.2));
  vec2 p = gl_FragCoord.xy;
  vec3 g = 0.7 * grain(floor(p), uTemps) + 0.5 * grain(floor(p * 0.5) + 300.0, uTemps);
  sortie = vec4(c + g * uGrain / 255.0 * (1.25 - 0.6 * c), 1.0);
}`;

const PROF = `#version 300 es
precision highp float;
in vec3 vP; in vec3 vN; in vec2 vU; flat in int vM; uniform vec4 uAxe; out vec4 sortie;
void main() { sortie = vec4(dot(uAxe.xyz, vP) + uAxe.w, 0.0, 0.0, 1.0); }`;

// Défauts d'une profondeur de téléphone : contours qui bavent, erreur lente de quelques pour cent.
const PROF_BRUIT = `#version 300 es
precision highp float;
in vec2 vUV; in vec3 vRayon; out vec4 sortie;
uniform sampler2D uZ; uniform float uTemps, uErreur; uniform vec2 uTaille;
float hache(vec3 p) { p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
float lisse(vec3 p) { vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); float s = 0.0;
  for (int k = 0; k < 8; k++) { vec3 o = vec3(k & 1, (k >> 1) & 1, k >> 2); vec3 w = mix(1.0 - f, f, o); s += w.x * w.y * w.z * hache(i + o); } return s; }
void main() {
  vec2 p = gl_FragCoord.xy; float t = uTemps * 0.7;
  vec2 d = (vec2(lisse(vec3(p / 5.0, t)), lisse(vec3(p / 5.0 + 40.0, t + 9.0))) - 0.5) * 3.4 * uErreur;
  float s = 0.0;
  for (int i = -1; i <= 1; i++) for (int j = -1; j <= 1; j++) s += texture(uZ, (p + d + vec2(i, j) * 0.8 * uErreur) / uTaille).r;
  s /= 9.0;
  float e = (lisse(vec3(p / 14.0, t * 0.6)) - 0.5) * 0.075 + (lisse(vec3(p / 3.5, t * 1.7)) - 0.5) * 0.03;
  float mm = floor(clamp(s * (1.0 + e * uErreur) * 1000.0, 1.0, 65000.0));
  sortie = vec4(mod(mm, 256.0), floor(mm / 256.0), 0.0, 255.0) / 255.0;
}`;

// Granito : éclats de marbre dans un ciment gris, carreaux de 25 cm, certains remplacés, joints sales.
const GRANITO = `#version 300 es
precision highp float;
in vec2 vUV; in vec3 vRayon; out vec4 sortie;
float hache(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
void main() {
  vec2 g = vUV * 6.0, k = floor(g), f = fract(g); vec3 c = vec3(0.60, 0.575, 0.515) * (0.93 + 0.14 * hache(k * 3.7 + 1.0)); float ton = hache(k + 9.2);
  for (int e = 0; e < 3; e++) {                 // éclats de trois tailles
    vec2 p = f * (e == 0 ? 11.0 : e == 1 ? 21.0 : 38.0) + k * 31.0 + float(e) * 7.0, i = floor(p); float d = 9.0; vec2 m = i;
    for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { vec2 o = i + vec2(x, y); float r = length(p - o - 0.15 - 0.7 * vec2(hache(o), hache(o + 51.0))) / (0.25 + 0.35 * hache(o + 17.0)); if (r < d) { d = r; m = o; } }
    float h = hache(m + 77.0); vec3 t = h < 0.35 ? vec3(0.78, 0.75, 0.68) : h < 0.6 ? vec3(0.34, 0.32, 0.30) : h < 0.8 ? vec3(0.52, 0.36, 0.29) : vec3(0.63, 0.60, 0.52); c = mix(c, t * (0.95 + 0.1 * ton), smoothstep(1.0, 0.8, d) * 0.85);
  }
  if (ton > 0.93) c *= vec3(1.12, 1.08, 1.0);
  vec2 d = min(f, 1.0 - f) * 0.25; float j = smoothstep(0.0009, 0.0022, min(d.x, d.y)); sortie = vec4(mix(vec3(0.33, 0.30, 0.26), c, j), j);
}`;

export class PieceEssai {
  constructor(G, larg = 1280, haut = 720) {
    this.G = G; this.l = larg; this.h = haut;
    const { gl } = G;
    this.pScene = G.programme(SCENE, SOMMET);
    this.pProf = G.programme(PROF, SOMMET);
    this.pCapteur = G.programme(CAPTEUR);
    this.pBruit = G.programme(PROF_BRUIT);
    // image linéaire, crénelage réduit par quatre échantillons par point
    this.ms = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, this.ms);
    const couleur = gl.createRenderbuffer(), z = gl.createRenderbuffer(), n = Math.min(4, gl.getParameter(gl.MAX_SAMPLES));
    gl.bindRenderbuffer(gl.RENDERBUFFER, couleur); gl.renderbufferStorageMultisample(gl.RENDERBUFFER, n, gl.RGBA16F, larg, haut);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, couleur);
    gl.bindRenderbuffer(gl.RENDERBUFFER, z); gl.renderbufferStorageMultisample(gl.RENDERBUFFER, n, gl.DEPTH_COMPONENT24, larg, haut);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, z);
    this.net = G.rendu(larg, haut, "rgba16f");
    this.reflet = G.rendu(larg >> 1, haut >> 1, "rgba16f", { z: true, mips: true });
    this.image = G.rendu(larg, haut, "rgba8");
    this.z = G.rendu(160, 90, G.flottant ? "rgba32f" : "rgba16f", { z: true, lisse: false });
    this.prof = G.rendu(160, 90, "rgba8", { lisse: false });
    this.expo = 0.60; this.grain = 1.6; this.erreur = 1; this.champ = (65 * Math.PI) / 180;
    this.proj = projection(this.champ, larg / haut);
    this.derive = [0, 0, 0, 0, 0]; this.graine = 5;
  }

  async charger(base, commun = base) {
    const { G } = this, { gl } = G;
    const bin = async (n) => (await fetch(n)).arrayBuffer();
    const img = async (n) => createImageBitmap(await (await fetch(n)).blob(), { imageOrientation: "flipY", colorSpaceConversion: "none", premultiplyAlpha: "none" });
    const [s, i, info, lum, coul] = await Promise.all([bin(base + "/sommets.bin"), bin(base + "/indices.bin"), fetch(base + "/piece.json").then((r) => r.json()), img(base + "/lumiere.png"), img(commun + "/couleurs.webp")]);
    this.info = info;
    this.vao = gl.createVertexArray(); gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, s, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, i, gl.STATIC_DRAW);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 20, 0); gl.vertexAttribPointer(1, 3, gl.BYTE, true, 20, 12);
    gl.vertexAttribPointer(2, 1, gl.UNSIGNED_BYTE, false, 20, 15); gl.vertexAttribPointer(3, 2, gl.UNSIGNED_SHORT, true, 20, 16);
    for (let k = 0; k < 4; k++) gl.enableVertexAttribArray(k);
    gl.bindVertexArray(null);
    this.nIndices = info.indices;
    const envoi = (b, o) => { const t = G.texture(b.width, b.height, "rgba8", o); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, b); if (o?.mips) gl.generateMipmap(gl.TEXTURE_2D); b.close(); return t; };
    this.tLum = envoi(lum); this.tCoul = envoi(coul, { mips: true });
    this.tCarreaux = G.rendu(1024, 1024, "rgba8", { mips: true, repete: true });
    G.passe(G.programme(info.style === "ordinaire" ? GRANITO : CARREAUX), {}, this.tCarreaux); G.mips(this.tCarreaux);
    return this;
  }

  dessiner(prog, valeurs) {
    const { gl } = this.G;
    this.G.regler(prog, { uLum: this.tLum, uCoul: this.tCoul, uCarreaux: this.tCarreaux, uVieux: this.info.style === "ordinaire" ? 1 : 0, ...valeurs });
    gl.bindVertexArray(this.vao); gl.enable(gl.DEPTH_TEST);
    gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.drawElements(gl.TRIANGLES, this.nIndices, gl.UNSIGNED_SHORT, 0);
    gl.disable(gl.DEPTH_TEST); gl.bindVertexArray(null);
  }

  /** Prend une image depuis la pose donnée (caméra → pièce) ; t en secondes. */
  filmer(P, t = 0) {
    const { G } = this, { gl } = G, V = invRigide(P), VP = mul(this.proj, V), oeil = [P[12], P[13], P[14]];
    G.cible(this.reflet);
    this.dessiner(this.pScene, { uVP: VP, uMiroir: [1, -1, 1, 0], uOeil: [oeil[0], -oeil[1], oeil[2]], uTaille: [1, 1], uMiroirActif: 0, uReflet: this.tCoul });
    G.mips(this.reflet);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.ms); gl.viewport(0, 0, this.l, this.h);
    this.dessiner(this.pScene, { uVP: VP, uMiroir: [1, 1, 1, 0], uOeil: oeil, uTaille: [this.l, this.h], uMiroirActif: 1, uReflet: this.reflet });
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.ms); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, this.net.fbo);
    gl.blitFramebuffer(0, 0, this.l, this.h, 0, 0, this.l, this.h, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    G.passe(this.pCapteur, { uScene: this.net, uExpo: this.expo, uGrain: this.grain, uTemps: (t * 60) % 1000, uTaille: [this.l, this.h] }, this.image);
    G.cible(this.z);
    this.dessiner(this.pProf, { uVP: VP, uMiroir: [1, 1, 1, 0], uAxe: [-V[2], -V[6], -V[10], -V[14]] });
    G.passe(this.pBruit, { uZ: this.z, uTemps: t, uErreur: this.erreur, uTaille: [160, 90] }, this.prof);
    const mesuree = this.erreurPose ? this.fausser(P, t) : P;
    return {
      tex: this.image, l: this.l, h: this.h, vue: invRigide(mesuree), proj: this.proj, t,
      profondeur: { tex: this.prof, l: 160, h: 90, echelle: 0.001, uv: [1, 0, 0, 0, 0, -1, 0, 0, 0, 0, 1, 0, 0, 1, 0, 1] },
    };
  }

  /** Le suivi d'un téléphone dérive lentement : quelques millimètres et quelques centièmes de degré. */
  fausser(P, t) {
    const s = (f, p) => Math.sin(t * f + p), e = this.erreurPose;
    const d = [s(0.9, 1) + 0.4 * s(2.3, 4), s(0.7, 2) + 0.4 * s(1.9, 5), s(1.1, 3) + 0.4 * s(2.7, 6)].map((v) => v * 0.004 * e);
    const a = pose([0, 0, 0], s(0.6, 7) * 0.0009 * e, s(0.8, 8) * 0.0009 * e, s(0.5, 9) * 0.0007 * e);
    const Q = mul(P, a); Q[12] = P[12] + d[0]; Q[13] = P[13] + d[1]; Q[14] = P[14] + d[2];
    return Q;
  }

  /** Petits mouvements d'une main qui tient un téléphone. */
  static main(t, force = 1) {
    const s = (f, p) => Math.sin(t * f * 6.283 + p);
    return {
      pos: [0.010 * s(0.31, 0) + 0.004 * s(1.13, 1), 0.007 * s(0.27, 2) + 0.003 * s(1.37, 3), 0.008 * s(0.23, 4)].map((v) => v * force),
      ang: [0.0060 * s(0.37, 5) + 0.0016 * s(1.9, 6), 0.0050 * s(0.29, 7) + 0.0014 * s(2.1, 8), 0.0045 * s(0.21, 9)].map((v) => v * force),
    };
  }
}

export { pose };
