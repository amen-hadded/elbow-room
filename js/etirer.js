// Étire la pièce, en direct. On coupe la pièce par un plan, juste devant les meubles du mur du fond. Tout ce qui est derrière recule d'un bloc :
// c'est l'image du moment, simplement redessinée plus loin. Rien à détourer, rien à inventer sur le mur, et pas de retard possible.
// Entre les deux, un bout de pièce neuf : les murs et le plafond prolongent ce qu'on voit au ras de la coupe, le sol recopie le vrai sol.
// Repère : x à droite, y en haut depuis le sol, z vers la personne ; la coupe est en z = 0, le bloc poussé en z = -recul.
import { invRigide, mul } from "./maths.js";
import { FL, FZ, Z0, Z1 } from "./flancs.js";
import { PERSONNE } from "./noms.js";

const ENTREE = `#version 300 es
precision highp float; precision highp sampler2D; precision highp sampler3D;
in vec2 vUV; in vec3 vRayon;
`, COMMUN = `
uniform mat4 uVP; uniform vec3 uOeil; uniform vec4 uBoite; uniform vec2 uForme;      // boîte : gauche, droite, hauteur, recul
#define lu(t, p) textureLod(t, p, 0.0)
vec3 projeter(vec3 P) { vec4 c = uVP * vec4(P, 1.0); return vec3(c.xy / max(c.w, 1e-3) * 0.5 + 0.5, c.w); }
float marge(vec2 e) { vec2 b = min(e, 1.0 - e) * uForme; return min(b.x, b.y); }      // distance au bord de l'image, en largeurs d'image
vec2 dansBoite(vec2 q) { return vec2((q.x - uBoite.x) / (uBoite.y - uBoite.x), q.y / uBoite.z); }
float vig(vec2 p) { vec2 d = (p * 2.0 - 1.0) * uForme / length(uForme); float r = dot(d, d); return exp(r * (0.157 * r - 0.279)); }      // les coins d'une image sont plus sombres que son milieu
float hache(vec2 p) { vec3 a = fract(vec3(p.xyx) * 0.1031); a += dot(a, a.yzx + 33.33); return fract((a.x + a.y) * a.z); }
`, TETE = ENTREE + "out vec4 sortie;" + COMMUN;
// La mémoire du bloc est une vue prise d'une place de référence. Le bloc n'est pas plat (le bureau est devant le mur) : d'ailleurs, chaque chose se décale selon son retrait.
// Derrière la coupe, la pièce continue en boîte : au ras du sol, d'un côté ou du plafond, le retrait se calcule. Ailleurs, un meuble l'arrête plus tôt.
const RELIEF = `uniform sampler2D uRelief; uniform vec3 uOeil0; uniform float uFond;
float retrait(vec2 q) { vec2 k = (q - uOeil0.xy) / uOeil0.z, s = step(0.0, k), b = (mix(vec2(uBoite.x, 0.0), uBoite.yz, s) - q) / (k + (2.0 * s - 1.0) * 1e-4); return clamp(min(lu(uRelief, clamp(dansBoite(q), 0.0, 1.0)).r, min(b.x, b.y)), 0.0, uFond); }
vec2 derriere(vec2 q) { vec2 X = q, k = (q - uOeil.xy) / max(uOeil.z, 0.2); for (int i = 0; i < 4; i++) X = q + (k - (X - uOeil0.xy) / uOeil0.z) * retrait(X); return X; }
vec3 vrai(vec2 q) { float r = retrait(q); return vec3(q + (q - uOeil0.xy) / uOeil0.z * r, -r); }
`;
// La mémoire garde des sommes de couleurs et leur poids : une case vue du coin de l'œil n'est pas une case sombre.
const MEMOIRE = `vec4 su(sampler2D t, vec2 p) { vec4 m = lu(t, p); return vec4(m.rgb / max(m.a, 0.004), m.a); }
`;
const GAIN = `uniform sampler2D uVif, uSu;
vec3 gain() { vec4 a = textureLod(uVif, vec2(0.5), 9.0), b = textureLod(uSu, vec2(0.5), 9.0); return a.a > 0.004 ? clamp((a.rgb + 0.004) / (b.rgb + 0.004), 0.4, 2.5) : vec3(1.0); }
`;
// La même comparaison, mais près d'un endroit donné du bloc : la peinture ne renvoie pas la lumière pareil partout.
const PRES = `uniform sampler2D uVif, uSu;
vec3 pres(vec2 d, vec3 g) { vec4 a = vec4(0.0), b = vec4(0.0); float w = 1.0; for (float n = 1.0; n < 5.5; n++) { a += w * textureLod(uVif, d, n); b += w * textureLod(uSu, d, n); w *= 0.22; } return clamp((a.rgb + 0.002 * g) / (b.rgb + 0.002), 0.7 * g, 1.4 * g); }
`;
// Ce que les distances du téléphone, additionnées pendant qu'on balaie, ont trouvé de solide devant la coupe : un lit, une chaise.
const SOLIDE = `uniform sampler3D uSolide; uniform vec3 uCases; uniform vec2 uVol; uniform bool uObjets;      // cases : profondeur couverte, marge de chaque côté, hauteur couverte
float solide(vec3 P, float n) { return textureLod(uSolide, vec3((P.x - uVol.x) / uVol.y, P.y / uCases.z, P.z / uCases.x), n).r; }
float cache(vec3 de, float n) { float m = 0.0; vec3 v = uOeil - de; float k = min(1.0, max(0.0, uCases.x - de.z) / max(v.z, 0.01)) * (1.0 - 0.3 / max(length(v), 0.31)); for (float i = 0.5; i < n; i++) m = max(m, solide(de + v * k * i / n, 0.0)); return m; }
`;

// Une personne, une main : le téléphone ne mesure pas leur distance. On les reconnaît (nommer.js), quelques fois par seconde ; uNoms.r dit de combien l'avis « personne »
// l'emporte sur les autres, case par case, pour une image d'il y a un instant. Ce que la mémoire connaît du mur dit alors, au point près et sans retard, où elles sont.
const GENS = `uniform sampler2D uNoms; uniform sampler3D uPeau; uniform mat4 uNomsVP; uniform float uGens;
float gens(vec3 d) { if (uGens < 0.5) return -9.0; vec4 c = uNomsVP * vec4(uOeil + 1.6 * normalize(d), 1.0); if (c.w < 0.1) return -9.0; vec2 e = c.xy / c.w * 0.5 + 0.5; return lu(uNoms, clamp(e, 0.0, 1.0)).r - 40.0 * max(0.0, -marge(e)); }
// la couleur de ce point est-elle celle de la personne (3) ou celle de ce qui l'entoure (−3) ?
float peau(vec2 p) { return 6.07 * (textureLod(uPeau, textureLod(uDemi, p, 1.0).rgb * 0.9375 + 0.03125, 0.0).r - 0.502); }
// de combien l'image du moment diffère de ce que la mémoire attend ici, à deux ou trois centimètres près ; −1 si elle n'en sait rien. Dans le noir, rien ne diffère vraiment.
float ecart(vec2 q, vec2 p, float n, vec3 g) {
  vec2 X = derriere(q); vec3 c = log(textureLod(uDemi, p, n * 0.7).rgb / vig(p) / g + 0.06); float e = 9.0; for (int i = 0; i < 9; i++) { vec4 M = textureLod(uBloc, clamp(dansBoite(X + 0.025 * vec2(i % 3 - 1, i / 3 - 1)), 0.0, 1.0), n); if (M.a < 0.12) continue; vec3 d = abs(c - log(M.rgb / M.a + 0.06)); e = min(e, max(d.r, max(d.g, d.b))); } return e > 8.0 ? -1.0 : e;
}
`;

const DEMI = TETE + `uniform sampler2D uImage; void main() { sortie = vec4(texture(uImage, vUV).rgb, 1.0); }`;

// Devant la coupe, premier avis : r, d'après les solides et les personnes ; g, avec quelle assurance. À moins de quinze centimètres d'un bord, les distances du
// téléphone ne savent pas ; ce que la mémoire connaît du bloc aide à trancher.
const INDICES = TETE + RELIEF + GAIN + SOLIDE + `uniform sampler2D uDemi, uBloc; uniform vec3 uRx, uRy;
` + GENS + `
void main() {
  sortie = vec4(0.0, 1.0, 0.0, 1.0); if (vRayon.z > -1e-3) return; float zc = -uOeil.z / vRayon.z; vec3 q = uOeil + zc * vRayon; if (q.x < uBoite.x - 0.15 || q.x > uBoite.y + 0.15 || q.y < -0.15 || q.y > uBoite.z + 0.1) return;
  float L = -6.0, m = gens(vRayon), pres = m; if (uGens > 0.5) for (int i = 0; i < 12; i++) { float a = 0.5236 * float(i), r = i % 2 == 0 ? 0.11 : 0.2; pres = max(pres, gens(vRayon + length(vRayon) * r * (cos(a) * normalize(uRx) + sin(a) * normalize(uRy)))); } if (uObjets) { float s = 0.0, t = 0.0; vec3 v = uOeil - q; float k = min(1.0, uCases.x / max(v.z, 0.01)) * (1.0 - 0.3 / max(length(v), 0.31)); for (float i = 0.5; i < 30.0; i++) { vec3 p = q + v * k * i / 30.0; s = max(s, solide(p, 0.0)); t = max(t, solide(p, 1.0)); } L = (2.0 * smoothstep(0.4, 0.6, s) - 1.0) * (t < 0.08 || t > 0.92 ? 6.0 : 0.4); }
  float seul = L < -4.0 ? 1.0 : 0.0; if (L < 5.0 && (L > -5.0 || pres > -1.0)) { float pr = smoothstep(-1.0, 0.5, pres), e = ecart(q.xy, vUV, 2.5, gain()), t = pr * 1.2 * peau(vUV); L = max(max(L, min(m, 5.0)), mix(-6.0, -1.2, pr)); if (e >= 0.0) L += clamp(min(24.0 * (e - 0.26), 11.0) + t, -3.0, mix(L > 0.0 ? 0.6 : 0.0, pres > 0.0 ? 11.0 : 0.0, pr)); else L += t; }
  float r = 1.0 / (1.0 + exp(-1.4 * L)); sortie = vec4(r, abs(L) > 4.0 ? 1.0 : 0.02 + 0.5 * pow(abs(2.0 * r - 1.0), 3.0), seul, 1.0);
}`;
// Là où on ne sait pas, on demande de proche en proche à ceux qui savent et qui ont la même couleur.
const AVIS = TETE + `uniform sampler2D uDemi, uAvis; uniform vec2 uPas; uniform float uRayon; uniform bool uPremier;
void main() {
  ivec2 k = ivec2(gl_FragCoord.xy); vec4 m0 = texelFetch(uAvis, k, 0);
  // un trait mince qui diffère de la mémoire, sans rien autour, c'est le bord d'une étagère mal superposé, pas un doigt
  if (uPremier && m0.b > 0.5 && m0.r > 0.3) { float q = 0.0; ivec2 fin = textureSize(uAvis, 0) - 1; for (int i = 0; i < 25; i++) q += texelFetch(uAvis, clamp(k + ivec2(i % 5 - 2, i / 5 - 2), ivec2(0), fin), 0).r; if (q < 10.5) m0 = vec4(0.2, 0.05, 0.0, 1.0); }
  sortie = m0; if (m0.g > 0.95) return; vec3 c = textureLod(uDemi, vUV, 2.0).rgb; float s = 0.0, w = 0.0;
  for (int i = 0; i < 18; i++) { float r = uRayon * sqrt((float(i) + 0.6) / 18.0), a = 2.39996 * float(i); vec2 e = vUV + r * vec2(cos(a), sin(a)) * uPas; vec4 m = lu(uAvis, e); vec3 d = textureLod(uDemi, e, 2.0).rgb - c; float p = m.g * exp(-dot(d, d) * 300.0); s += p * m.r; w += p; }
  if (w > 0.03) { float q = s / w; sortie = vec4(mix(m0.r, q, smoothstep(0.03, 0.5, w)), clamp(w * 0.4 * abs(2.0 * q - 1.0), 0.02, 0.85), 0.0, 1.0); }
}`;
// Second avis : chaque point écoute ses voisins de la même couleur. Le contour suit alors les vrais bords de l'image, bien plus fins que les cases.
// r : devant ; g : l'image n'est pas celle que la mémoire attend ; b : une personne, ou tout près d'elle.
const DEVANT = TETE + RELIEF + GAIN + `uniform sampler2D uDemi, uIndices, uBloc; uniform vec2 uPas; uniform bool uMasque;
` + GENS + `
float contour() {
  if (!uMasque) return 0.0; vec4 m0 = lu(uIndices, vUV); if (m0.g > 0.9) { float t = 0.0; for (int i = 0; i < 4; i++) t += abs(lu(uIndices, vUV + 11.0 * uPas * vec2(i < 2 ? -1.0 : 1.0, i % 2 == 0 ? -1.0 : 1.0)).r - m0.r); if (t < 0.02) return m0.r; }
  vec3 c = textureLod(uDemi, vUV, 1.0).rgb; float s = 0.0, w = 1e-4; for (int i = 0; i < 24; i++) { float r = 2.9 * sqrt(float(i) + 0.3), a = 2.39996 * float(i); vec2 e = vUV + r * vec2(cos(a), sin(a)) * uPas; vec4 m = lu(uIndices, e); vec3 d = textureLod(uDemi, e, 1.0).rgb - c; float p = m.g * exp(-dot(d, d) * 260.0 - 0.006 * r * r); s += p * m.r; w += p; }
  return smoothstep(0.35, 0.65, mix(m0.r, s / w, smoothstep(0.0, 0.02, w)));
}
void main() {
  float m = gens(vRayon); if (uGens > 0.5) for (int i = 0; i < 4; i++) m = max(m, gens(vRayon + length(vRayon) * (i < 2 ? vec3(i == 0 ? 0.08 : -0.08, 0.0, 0.0) : vec3(0.0, i == 2 ? 0.08 : -0.08, 0.0))));
  sortie = vec4(contour(), 0.0, smoothstep(-3.0, -2.0, m), 1.0); if (vRayon.z > -1e-3) return; vec2 q = uOeil.xy - uOeil.z / vRayon.z * vRayon.xy; if (q.x < uBoite.x || q.x > uBoite.y || q.y < 0.0 || q.y > uBoite.z) return;
  sortie.g = smoothstep(0.22, 0.6, ecart(q, vUV, 2.0, gain()));
}`;

// Au ras de la coupe, tout autour (sol, droite, plafond, gauche) : ce qu'on voit en ce moment, comparé à ce que la mémoire attend. Un reflet, une ombre qui passe
// se prolongent alors sur les murs neufs ; un objet, d'une autre couleur, ne compte pas.
const RAPPORT = ENTREE + `layout(location = 0) out vec4 vif; layout(location = 1) out vec4 su_;
` + COMMUN + GAIN + `uniform sampler2D uDemi, uDevant, uProfil, uSol, uAvantVif, uAvantSu; uniform float uPart, uZs;
vec3 bord(int r, float s) { return r == 0 ? vec3(mix(uBoite.x, uBoite.y, s), 0.0, 0.0) : r == 1 ? vec3(uBoite.y, s * uBoite.z, 0.0) : r == 2 ? vec3(mix(uBoite.x, uBoite.y, s), uBoite.z, 0.0) : vec3(uBoite.x, s * uBoite.z, 0.0); }
void main() {
  int r = int(gl_FragCoord.y); vec3 a = bord(r, vUV.x), g = gain(); vec4 L = vec4(0.0), R = vec4(0.0);
  for (int i = 0; i < 5; i++) {
    float z = 0.01 + 0.03 * float(i); vec3 p = projeter(a + vec3(0.0, 0.0, z)); if (p.z < 0.2) continue; float v = smoothstep(0.0, 0.04, marge(p.xy)); if (v < 0.01) continue; v *= 1.0 - lu(uDevant, p.xy).r; vec4 m = r == 0 ? lu(uSol, vec2(vUV.x, z / uZs)) : vec4(lu(uProfil, vec2(vUV.x, (float(r) + 0.5) / 4.0)).rgb, 1.0); if (m.a < 0.2) continue; m.rgb /= m.a;
    vec3 c = textureLod(uDemi, p.xy, 2.0).rgb / vig(p.xy) / g, d = log((c + 0.01) / (m.rgb + 0.01)); v *= smoothstep(0.25, 0.1, max(abs(d.r - d.g), abs(d.b - d.g))) * smoothstep(0.7, 0.35, abs(d.g)); L += v * vec4(c, 1.0); R += v * vec4(m.rgb, 1.0);
  }
  ivec2 k = ivec2(gl_FragCoord.xy); float q = uPart * (L.a > 0.3 ? 1.0 : 0.2); vif = mix(texelFetch(uAvantVif, k, 0), L, q); su_ = mix(texelFetch(uAvantSu, k, 0), R, q);
}`;
// Le résultat, lissé : à la coupe (rangées 0 à 3), et là où les surfaces neuves rejoignent le bloc poussé (4 à 7), pour qu'on ne voie pas la jointure.
const RAPPORTLISSE = TETE + PRES + `uniform sampler2D uL, uR, uBloc, uProfil;
vec3 proche(int r, vec2 d, vec3 v) { vec3 a = 0.4 * v, b = vec3(0.4); int n = textureSize(uL, 0).x, k = int(gl_FragCoord.x); for (int i = -14; i <= 14; i++) { int x = k + i; if (x < 0 || x >= n) continue; float p = exp(-float(i * i) / 60.0); a += p * texelFetch(uL, ivec2(x, r), 0).rgb; b += p * texelFetch(uR, ivec2(x, r), 0).rgb; } return clamp(a / b, 0.6, 1.6); }
vec3 loin(int r, vec3 a, vec3 v) {
  vec3 l = 0.4 * a; float q = 0.4; for (int i = -8; i <= 8; i++) {
    float s = vUV.x + 0.014 * float(i); if (s < 0.01 || s > 0.99) continue; vec4 m = textureLod(uBloc, r == 1 ? vec2(0.985, s) : r == 2 ? vec2(s, 0.985) : vec2(0.015, s), 3.0); if (m.a < 0.15) continue;
    vec3 k = m.rgb / m.a * v / (lu(uProfil, vec2(s, (float(r) + 0.5) / 4.0)).rgb + 0.003), e = abs(log(k / a + 0.001)); float w = exp(-float(i * i) / 30.0) * smoothstep(0.5, 0.25, max(e.r, max(e.g, e.b))); l += w * k; q += w; }
  return l / q;
}
void main() {
  vec4 A = textureLod(uVif, vec2(0.5), 9.0), B = textureLod(uSu, vec2(0.5), 9.0); vec3 g = A.a > 0.004 ? clamp((A.rgb + 0.004) / (B.rgb + 0.004), 0.4, 2.5) : vec3(1.0);
  int y = int(gl_FragCoord.y), r = y % 4; vec2 d = r == 1 ? vec2(0.98, vUV.x) : r == 2 ? vec2(vUV.x, 0.98) : vec2(0.02, vUV.x); vec3 v = r == 0 ? vec3(1.0) : pres(d, g) / g, a = proche(r, d, v); sortie = vec4(y < 4 || r == 0 ? a : loin(r, a, v), 1.0);
}`;

// Clarté du moment, comparée à celle de la mémoire : l'exposition du téléphone change sans cesse.
// Une mémoire en couleurs ordinaires, pour la relire hors de la carte graphique : 0 partout où l'on n'a rien vu.
// Les bords de la pièce ont bougé de quelques centimètres : chaque case d'une mémoire va chercher ce qu'elle doit maintenant montrer.
const DEPLACER = TETE + `uniform sampler2D uT; uniform vec4 uDe; uniform int uOu;      // uDe : l'ancienne boîte (gauche, droite, hauteur), et de combien le sol est monté
void main() { float x = (mix(uBoite.x, uBoite.y, vUV.x) - uDe.x) / (uDe.y - uDe.x), y = ((uOu == 0 ? vUV.y : vUV.x) * uBoite.z + uDe.w) / uDe.z; sortie = lu(uT, uOu == 0 ? vec2(x, y) : vec2(uOu == 1 || (vUV.y > 0.3334 && vUV.y < 0.6666) ? x : y, vUV.y)); }`;
const LISIBLE = TETE + `uniform sampler2D uT; void main() { vec4 m = texelFetch(uT, ivec2(gl_FragCoord.xy), 0); sortie = m.a > 0.12 ? vec4(m.rgb / m.a, 1.0) : vec4(0.0); }`;
const CLARTE = ENTREE + `layout(location = 0) out vec4 vif; layout(location = 1) out vec4 su_;
` + COMMUN + RELIEF + MEMOIRE + `uniform sampler2D uDemi, uDevant, uBloc;
void main() {
  vec2 q = vec2(mix(uBoite.x, uBoite.y, vUV.x), vUV.y * uBoite.z); vec3 p = projeter(vec3(q, 0.0)); vif = su_ = vec4(0.0); if (p.z < 0.2 || marge(p.xy) < 0.02) return;
  vec4 m = su(uBloc, clamp(dansBoite(derriere(q)), 0.0, 1.0)); vec3 c = textureLod(uDemi, p.xy, 2.0).rgb / vig(p.xy); float w = step(0.4, m.a) * step(lu(uDevant, p.xy).r, 0.3) * step(max(c.r, max(c.g, c.b)), 0.96), k = dot(c, vec3(0.33)) / (dot(m.rgb, vec3(0.33)) + 0.004); w *= smoothstep(0.35, 0.6, k) * smoothstep(2.8, 1.8, k); vif = vec4(c * w, w); su_ = vec4(m.rgb * w, w);
}`;

// Ce qu'on garde en mémoire du bloc (0), du sol (1) et des côtés (2), pour les endroits que la caméra ne montre pas en ce moment. Une image dont on a reconnu le
// contenu remplace l'ancienne, d'autant plus qu'elle est nette (uNet). Celle du moment (uNet = 0) ne remplit que les trous : une main pourrait s'y trouver.
const RETENIR = TETE + RELIEF + GAIN + SOLIDE + `uniform sampler2D uImage, uDevant, uCompte; uniform float uNet; uniform bool uSeul; uniform int uOu; uniform float uZs; uniform vec2 uZf;
void main() {
  vec3 P, n = vec3(0.0, 1.0, 0.0); if (uOu == 0) P = vrai(vec2(mix(uBoite.x, uBoite.y, vUV.x), vUV.y * uBoite.z)); else if (uOu == 1) P = vec3(mix(uBoite.x, uBoite.y, vUV.x), 0.0, vUV.y * uZs);
  else { float b = vUV.y * 3.0, z = mix(uZf.x, uZf.y, fract(b)); if (b < 1.0) { P = vec3(uBoite.y, vUV.x * uBoite.z, z); n = vec3(-1.0, 0.0, 0.0); } else if (b < 2.0) { P = vec3(mix(uBoite.x, uBoite.y, vUV.x), uBoite.z, z); n = vec3(0.0, -1.0, 0.0); } else { P = vec3(uBoite.x, vUV.x * uBoite.z, z); n = vec3(1.0, 0.0, 0.0); } }
  vec3 p = projeter(P); if (p.z < 0.25) discard; float b0 = marge(p.xy), v = smoothstep(0.0, 0.06, b0) * mix(0.3, 1.0, smoothstep(0.05, 0.3, b0)); if (v < 0.02) discard;      // le bord d'une image vire et blanchit : son milieu compte plus
  if (uOu > 0) v *= smoothstep(uOu == 1 ? 0.12 : 0.06, uOu == 1 ? 0.35 : 0.2, dot(uOeil - P, n) / length(P - uOeil));
  vec4 D = lu(uDevant, p.xy); if (D.b > 0.1) discard; if (uOu == 1) { if (uObjets && v > 0.0) v *= 1.0 - smoothstep(0.25, 0.45, cache(P + vec3(0.0, 0.12, 0.0), 14.0)); }
  else { vec2 e = 3.0 * vec2(1.0) / vec2(textureSize(uDevant, 0)); if (max(max(lu(uDevant, p.xy).r, lu(uDevant, p.xy + e).r), max(lu(uDevant, p.xy - e).r, lu(uDevant, p.xy + vec2(e.x, -e.y)).r)) > 0.15) discard; }
  if (v < 0.02) discard; float k = lu(uCompte, vUV).r * 255.0, a = v * max((uOu == 0 ? 0.85 : uOu == 1 ? 0.8 : 0.12) * uNet, 1.0 / (1.0 + k)); if (uNet == 0.0 && k > 0.5) discard; if (uOu == 0) { if (textureLod(uDevant, p.xy, 3.0).r > 0.06) discard; if (uSeul && k > 4.0) a *= 1.0 - 0.85 * D.g; } sortie = vec4(lu(uImage, p.xy).rgb / vig(p.xy) / gain() * a, a);
}`;

const SOMMET_FIN = `#version 300 es
precision highp float; precision highp sampler2D;
uniform vec3 uR0, uRx, uRy; uniform sampler2D uVif, uSu; out vec2 vUV; out vec3 vRayon; flat out vec3 vGain;
void main() {
  vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2) * 2.0 - 1.0; vUV = p * 0.5 + 0.5; vRayon = uR0 + p.x * uRx + p.y * uRy; gl_Position = vec4(p, 0.0, 1.0);
  vec4 a = textureLod(uVif, vec2(0.5), 9.0), b = textureLod(uSu, vec2(0.5), 9.0); vGain = a.a > 0.004 ? clamp((a.rgb + 0.004) / (b.rgb + 0.004), 0.4, 2.5) : vec3(1.0);
}`;
const FINAL = TETE + RELIEF + MEMOIRE + PRES + `flat in vec3 vGain; uniform sampler2D uImage, uDemi, uDevant, uBloc, uProfil, uLocal, uNeuf; uniform vec2 uPas, uPoint; uniform vec3 uNeufs; uniform float uFin, uGrain, uFondu; uniform bool uMasque; uniform sampler2D uNeufA, uTapis;
vec3 local(float r, float s) { return lu(uLocal, vec2(clamp(s, 0.01, 0.99), (r + 0.5) / 8.0)).rgb * vGain; }
// t : 0 à la coupe, 1 là où la surface neuve rejoint le bloc
vec3 peinture(float r, float s, float t) { return lu(uProfil, vec2(clamp(s, 0.002, 0.998), (r + 0.5) / 4.0)).rgb * mix(local(r, s), local(r + 4.0, s), t); }
// L'image du moment, plus petite à l'écran qu'elle n'a été filmée : quatre lectures, sinon les détails fins scintillent.
vec3 vive(vec2 p) {
  vec3 c; if (uFin < 0.25) return lu(uImage, p).rgb; vec2 e = uPoint * 0.36 * exp2(uFin); c = 0.25 * (lu(uImage, p + vec2(e.x, 0.4 * e.y)).rgb + lu(uImage, p + vec2(-0.4 * e.x, e.y)).rgb + lu(uImage, p - vec2(e.x, 0.4 * e.y)).rgb + lu(uImage, p + vec2(0.4 * e.x, -e.y)).rgb); return uFin < 1.2 ? c : mix(c, textureLod(uDemi, p, uFin - 1.0).rgb, smoothstep(1.2, 1.7, uFin));
}
float libre(vec2 p) { return uMasque ? 1.0 - smoothstep(0.1, 0.4, max(lu(uDevant, p).r, 1.6 * textureLod(uDevant, p, 2.0).r)) : 1.0; }      // un peu plus large que l'objet : son bord est mêlé au mur
vec3 bloc(vec2 q) {
  vec3 p = projeter(vec3(q, 0.0)); float vu = p.z > 0.1 ? smoothstep(0.004, 0.075, marge(p.xy)) : 0.0; if (vu > 0.0) vu *= libre(p.xy);
  vec3 c = vu > 0.0 ? vive(p.xy) / vig(p.xy) : vec3(0.0); if (vu > 0.995) return c; vec2 u = clamp(dansBoite(derriere(q)), 0.002, 0.998); vec4 m = textureLod(uBloc, u, max(0.0, uFin - 0.4)); float s = smoothstep(0.02, 0.2, m.a); vec3 a = m.rgb / max(m.a, 0.004);
  if (s < 0.99) { vec4 n = textureLod(uBloc, u, 3.0) + 0.15 * textureLod(uBloc, u, 5.0) + 0.02 * textureLod(uBloc, u, 7.0) + 0.002 * textureLod(uBloc, u, 9.0); a = mix(n.rgb / max(n.a, 1e-4), a, s); }      // jamais vu : la couleur d'à côté
  return mix(a * pres(dansBoite(q), vGain), c, vu);
}
vec3 neuf(float s, float z) { vec3 c = texture(uNeuf, vec2(s, z / uNeufs.y)).rgb; if (uFondu > 0.0) c = mix(c, textureLod(uNeufA, vec2(s, z / uNeufs.z), 1.0).rgb, uFondu); return c * local(0.0, s); }
// Le ras du sol, entre la coupe et les meubles : le sol neuf s'y fond dans le vrai, et recouvre le bout de tapis que la coupe a laissé là.
vec3 ras(vec2 q, vec3 c) {
  vec2 X = derriere(q); vec3 V = vrai(X); if (V.y > 0.02 || uNeufs.x < 0.5) return c; float s = (V.x - uBoite.x) / (uBoite.y - uBoite.x), z = -V.z; if (s < 0.0 || s > 1.0) return c; vec3 n = neuf(s, uBoite.w + z), d = abs(log((c + 0.02) / (n + 0.02)));
  float loin = lu(uRelief, vec2(s, 0.22 / uBoite.z)).r, w = (1.0 - smoothstep(0.2, 0.9, z / max(loin, 0.04))) * smoothstep(0.55, 0.3, max(d.r, max(d.g, d.b))); return mix(c, n, max(w, lu(uTapis, vec2(s, 0.5)).r * (1.0 - smoothstep(0.1, 0.16, z))) * smoothstep(0.02, 0.01, V.y));
}
void main() {
  if (vRayon.z > -1e-3) discard; float t0 = -uOeil.z / vRayon.z; vec2 q = uOeil.xy + t0 * vRayon.xy; float hors = max(uBoite.x - q.x, q.x - uBoite.y); if (hors > 0.13 || q.y < 0.0 || q.y > uBoite.z) discard;
  // devant la coupe : on ne touche à rien ; au bord, la couleur tranche plus finement que la petite image
  float f = uMasque ? lu(uDevant, vUV).r : 0.0; if (f > 0.97) discard;
  if (f > 0.03) { vec3 c = lu(uImage, vUV).rgb; float s = 0.0, w = 1e-4; for (int i = 0; i < 8; i++) { float a = 0.7854 * float(i); vec2 e = vUV + vec2(cos(a), sin(a)) * uPas * (i % 2 == 0 ? 1.4 : 2.8); vec3 d = textureLod(uDemi, e, 1.0).rgb - c; float p = exp(-dot(d, d) * 180.0); s += p * lu(uDevant, e).r; w += p; } f = smoothstep(0.3, 0.7, mix(f, s / w, smoothstep(0.02, 0.3, w))); }
  // un meuble qui touche le mur dépasse parfois la boîte de quelques centimètres : ce bout-là ne reste pas planté tout seul, le mur le recouvre
  if (hors > 0.0) {
    bool g = q.x < uBoite.x; float s = (uOeil.y + ((g ? uBoite.x : uBoite.y) - uOeil.x) / vRayon.x * vRayon.y) / uBoite.z; if (s < 0.0 || s > 1.0) discard; vec3 n = peinture(g ? 3.0 : 1.0, s, 0.0), d = abs(log((lu(uImage, vUV).rgb / vig(vUV) + 0.02) / (n + 0.02)));
    float w = smoothstep(0.1, 0.24, max(d.r, max(d.g, d.b))) * smoothstep(0.13, 0.09, hors) * smoothstep(0.02, 0.15, uBoite.w) * (1.0 - f); if (w < 0.01) discard; sortie = vec4(n * vig(vUV), 1.0) * w; return;
  }
  float t1 = -(uOeil.z + uBoite.w) / vRayon.z, tx = ((vRayon.x > 0.0 ? uBoite.y : uBoite.x) - uOeil.x) / (abs(vRayon.x) < 1e-5 ? 1e-5 : vRayon.x), ty = ((vRayon.y > 0.0 ? uBoite.z : 0.0) - uOeil.y) / (abs(vRayon.y) < 1e-5 ? -1e-5 : vRayon.y); vec3 c;
  if (t1 <= tx && t1 <= ty) { vec2 b = uOeil.xy + t1 * vRayon.xy; c = bloc(b); if (b.y < 0.35) c = ras(b, c); }
  else {
    vec3 P = uOeil + min(tx, ty) * vRayon; float z = -P.z, r = tx < ty ? (vRayon.x > 0.0 ? 1.0 : 3.0) : (vRayon.y > 0.0 ? 2.0 : 0.0), s = tx < ty ? P.y / uBoite.z : (P.x - uBoite.x) / (uBoite.y - uBoite.x);
    c = r < 0.5 && uNeufs.x > 0.0 ? neuf(s, z) : peinture(r, s, smoothstep(0.0, 1.0, z / max(uBoite.w, 0.05)));
    // tout contre la coupe, la surface neuve part de ce qu'on voit ; sauf si c'est un objet, qui s'arrête là
    vec3 e = projeter(vec3(P.xy, 0.0)); float vu = z < 0.12 && e.z > 0.1 ? smoothstep(0.004, 0.05, marge(e.xy)) * libre(e.xy) * (1.0 - smoothstep(0.0, r < 0.5 ? 0.07 : 0.12, z)) : 0.0;
    if (vu > 0.0) { vec3 L = lu(uImage, e.xy).rgb / vig(e.xy), d = abs(log((L + 0.02) / (c + 0.02))); vu *= 1.0 - smoothstep(0.14, 0.4, max(d.r, max(d.g, d.b))); c = mix(c, L, vu); }
    if (uGrain > 0.0) c += (hache(floor(gl_FragCoord.xy * 0.6) + uGrain * 61.0) + hache(gl_FragCoord.xy + uGrain * 37.0) - 1.0) * 0.022 * sqrt(max(dot(c, vec3(0.33)), 0.0)) * (1.0 - vu);
  }
  sortie = vec4(c * vig(vUV), 1.0) * (1.0 - f);
}`;

const COMPTE = [40, 48], RELIEFS = [32, 40], NR = 64, MM = 0.0035;

export class Etirer {
  /** l, h : taille des petites images de travail ; L, H : celle de l'image de la caméra. */
  constructor(G, { l, h, L, H }) {
    Object.assign(this, { G, l, h, L, H, juge: false }); const p = (this.p = {}); for (const [n, s] of Object.entries({ demi: DEMI, indices: INDICES, devant: DEVANT, avis: AVIS, rapport: RAPPORT, lisse: RAPPORTLISSE, clarte: CLARTE, retenir: RETENIR, lisible: LISIBLE, deplacer: DEPLACER })) p[n] = G.programme(s); p.fin = G.programme(FINAL, SOMMET_FIN);
    this.demi = G.rendu(2 * l, 2 * h, "rgba8", { mips: true }); this.avis = [0, 1].map(() => G.rendu(l >> 1, h >> 1, "rgba8")); this.devant = G.rendu(l, h, "rgba8", { mips: true }); this.noms = null; this.gens = false; this.clarte = G.rendu(24, 32, ["rgba16f", "rgba16f"], { mips: true }); this.rapports = [0, 1].map(() => G.rendu(NR, 4, ["rgba16f", "rgba16f"], { lisse: false })); this.local = G.rendu(NR, 8, "rgba16f"); this.profil = G.texture(FL, 4, "rgba16f"); this.flancs = G.rendu(FL, 3 * FZ, "rgba16f");
    this.relief = G.texture(...RELIEFS, "r16f"); this.comptes = [0, 1, 2].map(() => G.texture(...COMPTE, "r8")); this.tapis = G.texture(48, 1, "r8"); this.vide = G.volume(1, 1, 1, new Uint8Array(1)); this.neutre = G.volume(1, 1, 1, new Uint8Array([128])); this.peau = null; this.vide2 = G.texture(1, 1, "rgba8"); this.boite = null; this.n = 0;
  }

  /** La pièce trouvée : P = { X, Z, sol, xg, xd, z, H } dans le repère du suivi ; o : la place de la personne, là aussi. Ce qu'on savait d'une autre coupe est oublié, sauf le sol et les murs neufs, en attendant les prochains. */
  poser(P, o) {
    const { G } = this; this.piece = P; this.gens = false; this.oeil0 = [o[0] * P.X[0] + o[2] * P.X[2], o[1] - P.sol, Math.max(0.8, o[0] * P.Z[0] + o[2] * P.Z[2] - P.z)]; this.R = [P.X[0], 0, P.Z[0], 0, 0, 1, 0, 0, P.X[2], 0, P.Z[2], 0, 0, -P.sol, -P.z, 1]; const L = P.xd - P.xg; this.boite = [P.xg, P.xd, P.H]; this.zs = 2.4;
    G.liberer(this.bloc, this.sol); if (!this.murs) this.donner(this.profil, new Float32Array(FL * 16).fill(0.5)); const t = (a, b) => [Math.min(1400, Math.round(a / MM)), Math.min(1400, Math.round(b / MM))]; this.bloc = G.rendu(...t(L, P.H), "rgba16f", { mips: true }); this.sol = G.rendu(Math.min(900, Math.round(L / 0.005)), Math.round(this.zs / 0.005), "rgba16f");
    for (const c of [this.bloc, this.sol, this.flancs, ...this.rapports, this.clarte, this.devant]) G.effacer(c); G.effacer(this.local, [1, 1, 1, 1]); this.vues = [0, 1, 2].map(() => new Uint8Array(COMPTE[0] * COMPTE[1])); this.comptes.forEach((t, i) => this.donner(t, this.vues[i])); this.parts = [0, 0, 0]; this.poserRelief(new Float32Array(RELIEFS[0] * RELIEFS[1]).fill(0.3)); this.poserSolides(null);
  }
  /** On cherche un autre mur : plus rien ne sert. */
  oublier() { this.G.liberer(this.neuf, this.neufA); Object.assign(this, { neuf: null, neufA: null, fondu: 0, murs: null, but: null, boite: null, gens: false }); }
  /** La pièce se précise : mêmes surfaces, bords déplacés de quelques centimètres. Ce qu'on a retenu suit. */
  ajuster(P) {
    const { G, p } = this, a = this.boite, monte = P.sol - this.piece.sol, uDe = [...a, monte]; this.piece = P; this.boite = [P.xg, P.xd, P.H]; this.R[13] = -P.sol; this.oeil0[1] -= monte; const u = { uDe, uBoite: [...this.boite, 0], uVP: this.VP || new Array(16).fill(0), uOeil: [0, 0, 0], uForme: [1, 1] };
    ["bloc", "sol", "flancs"].forEach((n, uOu) => { const c = this[n], t = G.rendu(c.l, c.h, "rgba16f", { mips: c.mips }); G.passe(p.deplacer, { ...u, uT: c, uOu }, t); if (c.mips) G.mips(t.texs[0]); G.liberer(c); this[n] = t; });
    const [nx, ny] = RELIEFS, V = this.reliefV, W = new Float32Array(nx * ny); for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const x = Math.max(0, Math.min(nx - 1.001, (((P.xg + ((i + 0.5) / nx) * (P.xd - P.xg) - a[0]) / (a[1] - a[0])) * nx - 0.5))), y = Math.max(0, Math.min(ny - 1.001, (((((j + 0.5) / ny) * P.H + monte) / a[2]) * ny - 0.5))), k = Math.floor(y) * nx + Math.floor(x), u = x % 1, v = y % 1; W[j * nx + i] = (1 - v) * ((1 - u) * V[k] + u * V[k + 1]) + v * ((1 - u) * V[k + nx] + u * V[k + nx + 1]); } this.poserRelief(W);
  }
  donner(t, v) { const { gl } = this.G; gl.bindTexture(gl.TEXTURE_2D, t.tex); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, t.l, t.h, t.F.format, v instanceof Float32Array ? gl.FLOAT : gl.UNSIGNED_BYTE, v); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4); }
  /** Distance du mobilier et du mur derrière la coupe, case par case (de bas en haut). */
  poserRelief(v) { this.reliefV = v; this.donner(this.relief, v); }
  /** Solides devant la coupe : { nx, ny, nz, octets, prof, bord, haut } ou null s'il n'y a rien. */
  poserSolides(S) { this.G.liberer(this.solides); this.solides = S && this.G.volume(S.nx, S.ny, S.nz, S.octets); this.cases = S ? [S.prof, S.bord, S.haut] : [1, 0, 1]; const [g, d] = this.boite; this.vol = [g - this.cases[1], d - g + 2 * this.cases[1]]; }
  /** Ce qu'on a reconnu dans une image d'il y a un instant (voir noms.js), prise de A : caméra → repère du suivi ; ou null. */
  poserNoms(N, A, proj) {
    this.gens = false; if (!N || !this.boite) return; const { l, h, v } = N, M = new Float32Array(4 * l * h); let vu = false; for (let j = 0; j < h; j++) for (let i = 0; i < l; i++) { const o = 8 * ((h - 1 - j) * l + i); let a = -99; for (let k = 0; k < 8; k++) if (k !== PERSONNE && v[o + k] > a) a = v[o + k]; const m = v[o + PERSONNE] - a; M[4 * (j * l + i)] = m; if (m > 0.4) vu = true; } if (!vu) return;
    if (this.noms?.tex.l !== l || this.noms.tex.h !== h) { this.G.liberer(this.noms?.tex); this.noms = { tex: this.G.texture(l, h, "rgba16f") }; } this.donner(this.noms.tex, M); this.noms.VP = mul(proj, invRigide(mul(this.R, A))); this.gens = true; this.G.liberer(this.peau); this.peau = N.peau ? this.G.volume(16, 16, 16, N.peau) : null;
  }
  /** M : ce qu'on a reconnu au sol, colonne par colonne depuis la coupe (voir atelier.js). Là où un tapis arrive jusqu'à elle, son bout sera recouvert. */
  poserTapis(M) { const v = new Uint8Array(48), n = M?.n || 0; for (let i = 0; i < 48 && n; i++) { let t = 0; for (let k = -1; k <= 1; k++) for (let j = 0; j < 3; j++) t += M.sol[j * n + Math.max(0, Math.min(n - 1, i + k))] === 1; v[i] = t ? 255 : 0; } this.donner(this.tapis, v); }
  /** Couleurs du tour, prêtes à prolonger (voir flancs.js). On y vient en douceur si le mur est déjà poussé. */
  poserMurs(M) { this.but = M; if (!this.murs) { this.murs = Float32Array.from(M); this.donner(this.profil, this.murs); this.but = null; } }
  /** Sol neuf, de la coupe vers le fond : couleurs telles que la mémoire les connaît. Il remplace peu à peu l'ancien. */
  poserSol({ rgba, l, h, longueur }) { const { G } = this; G.liberer(this.neufA); this.neufA = this.neuf; this.longA = this.neufs?.[1]; if (!this.neufA && this.murs) { this.neufA = G.texture(FL, 1, "rgba8", { mips: true }); this.donner(this.neufA, Uint8Array.from(this.murs.subarray(0, 4 * FL), (v) => Math.max(0, Math.min(255, Math.round(255 * v))))); G.mips(this.neufA); this.longA = 1; } this.fondu = this.neufA ? 1 : 0; this.neuf = G.texture(l, h, "rgba8", { mips: true }); this.donner(this.neuf, rgba); G.mips(this.neuf); this.neufs = [1, longueur]; }

  /** L'image du moment, en plus petit : pour le suivi et pour tout ce qui n'a pas besoin de finesse. tex : image de la caméra, à l'endroit. */
  copier(tex) { this.image = tex; this.G.passe(this.p.demi, { uImage: tex }, this.demi); this.G.mips(this.demi.texs[0]); }

  /** A : caméra → repère du suivi. calme : l'image est nette et la position sûre. */
  suivre({ A, proj, calme }) { this.regarder(A, proj, calme); if (calme && this.boite) { this.tourne = (this.tourne || 0) + 1; if (this.juge) { if (this.tourne % 3 === 0) this.retenir(0, 0); } else this.retenir(this.tourne % 3, 0.35); } }
  /** Une image d'il y a un instant, dont on sait maintenant ce qu'elle montre (N, voir noms.js ; ou null). net : de 0,1, bougée, à 1. */
  apprendre({ tex, A, proj, N, net }) { if (!this.boite) return; this.copier(tex); this.poserNoms(N, A, proj); this.regarder(A, proj, true); for (const ou of [0, 1, 2]) this.retenir(ou, net); }
  regarder(A, proj, calme) {
    const { G, p, boite } = this; if (!boite) return; const B = mul(this.R, A), V = invRigide(B), VP = mul(proj, V), o = [B[12], B[13], B[14]], dir = (x, y, z) => [0, 1, 2].map((q) => B[q] * x + B[4 + q] * y + B[8 + q] * z);
    const u = (this.u = { uVP: VP, uOeil: o, uBoite: [...boite, 0], uForme: [1, this.h / this.l], uR0: dir(proj[8] / proj[0], proj[9] / proj[5], -1), uRx: dir(1 / proj[0], 0, 0), uRy: dir(0, 1 / proj[5], 0), uDemi: this.demi, uIndices: this.avis[0], uProfil: this.profil, uSol: this.sol, uLocal: this.local, uZs: this.zs, uZf: [Z0, Z1], uDevant: this.devant, uVif: this.clarte.texs[0], uSu: this.clarte.texs[1], uBloc: this.bloc, uRelief: this.relief, uOeil0: this.oeil0, uFond: Math.max(0.1, this.piece.z - this.piece.zf), uImage: this.image, uSolide: this.solides || this.vide, uCases: this.cases, uVol: this.vol, uObjets: !!this.solides, uMasque: !!this.solides || this.gens, uNoms: this.noms?.tex || this.vide2, uPeau: this.peau || this.neutre, uNomsVP: this.noms?.VP || VP, uGens: +this.gens }); this.vue = V; this.proj = proj; this.oeil = o; this.VP = VP;
    if (u.uMasque) { G.passe(p.indices, u, this.avis[0]); for (const uRayon of [14, 9, 6, 4]) { G.passe(p.avis, { ...u, uAvis: this.avis[0], uRayon, uPremier: uRayon === 14, uPas: [2 / this.l, 2 / this.h] }, this.avis[1]); this.avis.reverse(); } u.uIndices = this.avis[0]; } if (u.uMasque || calme) { G.passe(p.devant, { ...u, uPas: [1 / this.l, 1 / this.h] }, this.devant); G.mips(this.devant.texs[0]); }
    if (o[2] > 0.15) { G.passe(p.clarte, u, this.clarte); G.mips(this.clarte.texs[0]); G.mips(this.clarte.texs[1]); if (this.but) { let d = 0; for (let k = 0; k < this.murs.length; k++) { const e = this.but[k] - this.murs[k]; this.murs[k] += 0.08 * e; d = Math.max(d, Math.abs(e)); } this.donner(this.profil, this.murs); if (d < 0.004) this.but = null; } if (this.murs) { this.rapports.reverse(); const [a, b] = this.rapports; G.passe(p.rapport, { ...u, uAvantVif: b.texs[0], uAvantSu: b.texs[1], uPart: 0.2 }, a); G.passe(p.lisse, { ...u, uL: a.texs[0], uR: a.texs[1] }, this.local); } }
  }

  /** ou : le bloc (0), le sol (1) ou les côtés (2). */
  retenir(ou, uNet) {
    const { G, p, u } = this, { gl } = G, c = [this.bloc, this.sol, this.flancs][ou], V = this.vues[ou], t = this.comptes[ou]; if (!uNet && this.parts[ou] === 1) return; this.donner(t, V);
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); G.passe(p.retenir, { ...u, uOu: ou, uNet, uSeul: !this.juge, uCompte: t }, c); gl.disable(gl.BLEND); if (!uNet) return;
    // quelles cases viennent d'être vues ? la première vue compte entière, les suivantes de moins en moins
    const [nx, ny] = COMPTE, [g, d, H] = this.boite, VP = this.VP; let su = 0; for (let j = 0, k = 0; j < ny; j++) for (let i = 0; i < nx; i++, k++) {
      const a = (i + 0.5) / nx, b = (j + 0.5) / ny; let x = g + a * (d - g), y = 0, z = b * this.zs; if (ou === 0) { y = b * H; z = -0.2; } else if (ou === 2) { const q = Math.floor(3 * b); z = Z0 + (3 * b - q) * (Z1 - Z0); if (q === 1) y = H; else { x = q ? g : d; y = a * H; } }
      const w = VP[3] * x + VP[7] * y + VP[11] * z + VP[15]; if (w > 0.25 && Math.abs(VP[0] * x + VP[4] * y + VP[8] * z + VP[12]) < 0.86 * w && Math.abs(VP[1] * x + VP[5] * y + VP[9] * z + VP[13]) < 0.94 * w && V[k] < 250) V[k]++; if (V[k]) su++;
    }
    this.parts[ou] = su / (nx * ny); if (ou === 0) G.mips(this.bloc.texs[0]);
  }

  /** Copie d'une mémoire (sol ou côtés) en couleurs ordinaires, à relire puis à libérer. */
  lisible(c) { const r = this.G.rendu(c.l, c.h, "rgba8"); this.G.passe(this.p.lisible, { uT: c }, r); return r; }

  /** Dessine la pièce étirée par-dessus l'image du téléphone ; transparent là où rien ne change. */
  rendre(cible, { recul, vp }) {
    const { G, p, u, boite } = this; if (!boite || !u || recul < 0.002 || this.oeil[2] < 0.12) return false; const large = vp ? vp[2] : cible.l; this.n = (this.n + 1) % 64; if (this.fondu > 0) { this.fondu = Math.max(0, this.fondu - 0.03); if (!this.fondu) { G.liberer(this.neufA); this.neufA = null; } }
    G.passe(p.fin, { ...u, uBoite: [...boite, recul], uNeuf: this.neuf || this.profil, uNeufs: this.neuf ? [...this.neufs, this.longA || 1] : [0, 1, 1], uTapis: this.tapis, uNeufA: this.fondu > 0 ? this.neufA : this.profil, uFondu: this.fondu * this.fondu * (3 - 2 * this.fondu), uPas: [1 / this.l, 1 / this.h], uPoint: [1 / this.L, 1 / this.H], uFin: Math.log2(((this.oeil[2] + recul) / this.oeil[2]) * (this.L / large)), uGrain: 1 + this.n }, cible, vp); return true;
  }
}
