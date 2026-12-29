// Webcam, ou téléphone sans mesure de distance. On filme quelques secondes la pièce vide ; ensuite la caméra peut bouger : le suivi dit d'où elle regarde
// (suivi.js), on en déduit ce que la pièce vide montrerait de là, et tout ce qui en diffère est devant, et reste devant le mur poussé.
import { identite, mul } from "./maths.js";
import { Moteur } from "./moteur.js";
import { piece } from "./cadre.js";
import { Suivi, GRIS } from "./suivi.js";
import { angle, relatif, versVue } from "./reperage.js";
import { courbure, lentille } from "./optique.js";
import * as N from "./nuanceurs.js";

const GX = 32, GY = 18;                                       // cases où l'on retient ce que chaque photo montre de sûr

// L'objectif courbe les lignes droites (optique.js) : on remet chaque point à sa place, sans rien perdre en netteté (Catmull-Rom).
const DROIT = N.TETE + `
uniform sampler2D uT; uniform vec3 uLentille; out vec4 sortie;
void main() {
  vec2 e = vec2(1.0, uLentille.y), q = (2.0 * vUV - 1.0) * e * uLentille.z, T = vec2(textureSize(uT, 0)), s = (0.5 + 0.5 * q * (1.0 + uLentille.x * dot(q, q)) / e) * T, c = floor(s - 0.5) + 0.5, f = s - c;
  vec2 w0 = f * (-0.5 + f * (1.0 - 0.5 * f)), w1 = 1.0 + f * f * (1.5 * f - 2.5), w2 = f * (0.5 + f * (2.0 - 1.5 * f)), w3 = f * f * (0.5 * f - 0.5), w = w1 + w2, m = (c + w2 / w) / T, a = (c - 1.0) / T, b = (c + 2.0) / T; float h = w.x * w0.y, g = w0.x * w.y, o = w.x * w.y, d = w3.x * w.y, v = w.x * w3.y;
  sortie = max((lu(uT, vec2(m.x, a.y)) * h + lu(uT, vec2(a.x, m.y)) * g + lu(uT, m) * o + lu(uT, vec2(b.x, m.y)) * d + lu(uT, vec2(m.x, b.y)) * v) / (h + g + o + d + v), 0.0);
}`;

const FOND = `
uniform sampler2D uAttendu, uConnu, uGainI, uGainB; uniform vec2 uPasB; uniform float uEclat;      // uEclat : ce que la lumière a changé depuis la mesure de uGain ; la pièce vide telle qu'on devrait la voir d'ici, en logarithme (alpha : bruit) ; uConnu : 0 là où on ne sait pas
vec3 gain(vec2 q) {
  vec4 i = textureLod(uGainI, q, 2.5), b = textureLod(uGainB, q, 2.5), I = textureLod(uGainI, vec2(0.5), 8.0), B = textureLod(uGainB, vec2(0.5), 8.0);
  return clamp(uEclat * (i.rgb + 0.05 * I.rgb + 1e-6) / (b.rgb + 0.05 * B.rgb + 1e-6), 0.2, 5.0);
}
vec3 ramener(vec3 l, vec3 G) { return min(log(max(exp(l) - 0.02, 0.0) / G + 0.02), 0.0198); }      // une couleur de l'image, dans la lumière des photos
vec3 plafond(vec3 G) { return log(1.0 / G + 0.02); }                                                  // la plus claire que la caméra sache montrer en ce moment
`;

// Les photos : la pièce vide, puis d'autres vues prises en route, en logarithme et dans la lumière de la première.
// alpha : bruit (0,012 pour ce qui ne bouge sûrement pas) ; −0,35 : le bord de quelqu'un, ou une simple supposition ; en dessous : quelqu'un, et depuis quand (−0,5 − instant, en secondes).
const PHOTOS = `
uniform sampler2D uP0, uP1, uP2; uniform mat4 uVPk[3]; uniform vec3 uCouches; uniform float uAvance, uFlou; uniform vec3 uRx, uRy, uAges;
bool sur(int k, float a) { return a > -0.2 && (a < 0.016 || uAges[k] > 1.0); }        // vu au même endroit depuis assez longtemps pour ne pas être quelqu'un
vec4 photo(int k, vec2 q, float lod) { return k == 0 ? textureLod(uP0, q, lod) : k == 1 ? textureLod(uP1, q, lod) : textureLod(uP2, q, lod); }
// Où la photo k montrerait-elle ce point de la boîte ? q : sa place ; A : ce qu'y devient un pas d'un point à l'écran.
bool situer(int k, vec3 P, vec3 Px, vec3 Py, out vec2 q, out mat2 A) {
  vec4 c = uVPk[k] * vec4(P, 1.0), x = uVPk[k] * vec4(P + Px, 1.0), y = uVPk[k] * vec4(P + Py, 1.0); q = vec2(-9.0); A = mat2(0.0); if (min(c.w, min(x.w, y.w)) < 0.05) return false;
  q = c.xy / c.w * 0.5 + 0.5; A = mat2(x.xy / x.w * 0.5 + 0.5 - q, y.xy / y.w * 0.5 + 0.5 - q); return true;
}
void pasEcran(int f, float t, out vec3 Px, out vec3 Py) { vec3 n = normale(f), dx = uRx * 2.0 * uPasB.x, dy = uRy * 2.0 * uPasB.y; float d = dot(n, regard); d = d < 0.0 ? min(d, -0.03) : max(d, 0.03); Px = t * (dx - regard * dot(n, dx) / d); Py = t * (dy - regard * dot(n, dy) / d); }
float finesse(mat2 A) { return clamp(0.5 * log2(abs(determinant(A)) / (uPasB.x * uPasB.y) + 1e-6), -1.0, 3.0); }
bool horsPhoto(vec2 q) { return min(min(q.x, q.y), min(1.0 - q.x, 1.0 - q.y)) < 0.002; }
// Le chemin que ce point suit dans la photo k quand sa distance change : p inverse de la distance, entre deux bornes.
vec2 lieu(vec4 a, vec4 b, float p) { vec4 c = a + p * b; return c.xy / max(c.w, 0.02) * 0.5 + 0.5; }
void chemin(int k, float Z, out vec4 a, out vec4 b, out vec2 p) { a = uVPk[k] * vec4(regard, 0.0); b = uVPk[k] * vec4(oeil, 1.0); float p0 = 1.0 / Z; p = vec2(0.75 * p0, max(1.5 * p0, min(4.0 * p0, 4.0 / (oeil.z + uAvance)))); if (b.w < 0.0) p.y = min(p.y, max(p.x, -0.8 * a.w / b.w)); }
`;
// Un point de la pièce n'est pas toujours sur la boîte : meuble, chaise, rideau. On cherche donc chaque petit carré de l'image dans les photos.
// Le décalage trouvé à l'image précédente sert de départ ; s'il ne va plus, on refait tout le chemin que le carré suivrait si sa distance changeait
// (un bloc de l'image sur trois à la fois). Rend, pour chaque photo, le décalage par rapport à la boîte.
const CHERCHER = N.TETE + FOND + PHOTOS + `
uniform sampler2D uLogI, uCas0, uCas1, uRegion; uniform mat4 uVPa; uniform vec3 uCouchesA; uniform float uTic; layout(location=0) out vec4 s0; layout(location=1) out vec4 s1; vec3 J[16], haut; float dessin;
const int CROIX[8] = int[8](1, 2, 4, 7, 8, 11, 13, 14);
void lire(float lod, float e, vec3 g) { vec3 m = vec3(0.0); float s = 0.0; for (int k = 0; k < 16; k++) { J[k] = ramener(textureLod(uLogI, vUV + (vec2(k & 3, k >> 2) - 1.5) * e * uPasB, lod).rgb, g); m += J[k]; s += dot(J[k], J[k]); } dessin = max(s - dot(m, m) / 16.0, 0.0) / 16.0; }
float ecartA(int o, vec2 q, mat2 A, float lod, float e) {
  vec3 m = vec3(0.0); float s = 0.0, n = 0.0;
  for (int k = 0; k < 16; k++) { vec2 x = q + A * ((vec2(k & 3, k >> 2) - 1.5) * e); vec4 c = photo(o, x, lod); if (horsPhoto(x)) continue; vec3 d = clamp(J[k] - min(c.rgb, haut), -0.7, 0.7); m += d; s += dot(d, d); n += 1.0; }
  return n < 9.0 ? 9.0 : (s - 0.6 * dot(m, m) / n) / n;
}
float ecartB(int o, vec2 q, mat2 A, float lod, float e) {      // la moitié des points : assez pour dégrossir
  vec3 m = vec3(0.0); float s = 0.0, n = 0.0;
  for (int i = 0; i < 8; i++) { int k = CROIX[i]; vec2 x = q + A * ((vec2(k & 3, k >> 2) - 1.5) * e); vec4 c = photo(o, x, lod); if (horsPhoto(x)) continue; vec3 d = clamp(J[k] - min(c.rgb, haut), -0.7, 0.7); m += d; s += dot(d, d); n += 1.0; }
  return n < 5.0 ? 9.0 : (s - 0.6 * dot(m, m) / n) / n;
}
void main() {
  viser(); s0 = s1 = vec4(9.0); int f; float Z = boite(oeil, regard, -uAvance, f); if (f < 0) return; vec3 P = oeil + regard * Z, Px, Py, g = gain(vUV); haut = plafond(g); pasEcran(f, Z, Px, Py);
  ivec2 T = textureSize(uCas0, 0), ici = ivec2(gl_FragCoord.xy); vec4 h = uVPa * vec4(P, 1.0); vec2 ha = h.xy / max(h.w, 0.05) * 0.5 + 0.5; ivec2 ca = clamp(ivec2(ha * vec2(T)), ivec2(0), T - 1), cb = clamp(ca + ivec2(int(uTic) % 3 - 1, int(uTic / 3.0) % 3 - 1), ivec2(0), T - 1);
  bool tour = int(mod(float(ici.x >> 3) + 2.0 * float(ici.y >> 3) + uTic, 3.0)) == 0; { vec4 g = texture(uRegion, vUV); if (g.g > 0.1 && g.r < 0.95) tour = true; } float lod = uFlou, e = 1.8 * exp2(lod); lire(lod, e, g); float seuil = 1.2e-3 + 0.12 * dessin;
  for (int k = 0; k < 3; k++) {
    float couche = uCouches[k]; vec2 q0; mat2 A; if (couche < 0.0 || !situer(k, P, Px, Py, q0, A)) continue; float fin = finesse(A);
    // départs : sur la boîte, et ce qu'on avait trouvé à l'image d'avant
    vec2 mq = q0; float m = ecartA(k, q0, A, lod + fin, e); int j = couche == uCouchesA.x ? 0 : couche == uCouchesA.y ? 1 : couche == uCouchesA.z ? 2 : -1; bool suivi = false;
    if (m > 6e-4 + 0.02 * dessin) {
      if (j >= 0) for (int i = 0; i < 2; i++) { ivec2 c = i == 0 ? ca : cb; vec4 a = texelFetch(uCas0, c, 0); vec2 d = j == 0 ? a.xy : j == 1 ? a.zw : texelFetch(uCas1, c, 0).xy; if (d.x > 5.0 || dot(d / uPasB, d / uPasB) < 0.01) continue; float v = ecartA(k, q0 + d, A, lod + fin, e); if (v < m) { m = v; mq = q0 + d; } }
      vec2 c0 = mq; float pas = 0.6 * exp2(lod); for (int i = 0; i < 4; i++) { vec2 q = c0 + (i == 0 ? vec2(pas, 0.0) : i == 1 ? vec2(-pas, 0.0) : i == 2 ? vec2(0.0, pas) : vec2(0.0, -pas)) * uPasB; float v = ecartA(k, q, A, lod + fin, e) + 1e-5; if (v < m) { m = v; mq = q; } }
      if (m > seuil && (tour || j < 0)) {
        vec4 a, b; vec2 p; chemin(k, Z, a, b, p); vec2 trajet = (lieu(a, b, p.y) - lieu(a, b, p.x)) / uPasB; float L = min(length(trajet), 160.0); if (L > 0.8) {
          float n = clamp(ceil(L / 2.5), 1.0, k == 0 ? 9.0 : 18.0), d = L / n, l = max(max(1.0, uFlou), log2(max(d, 1.0) / 1.25)), E = exp2(l), M = 9.0; vec2 Q = q0; lire(l, E, g);
          for (float i = 0.5; i < n; i += 1.0) { vec2 q = lieu(a, b, mix(p.x, p.y, i / n)); float v = ecartB(k, q, A, l + fin, E); if (v < M) { M = v; Q = q; } }
          vec2 u = normalize(trajet), w = vec2(-u.y, u.x); float t = 1.2; d *= 0.5;
          for (int i = 0; i < 2; i++) { l = max(l - 1.0, lod); E = max(1.8, exp2(l)); lire(l, E, g); vec2 o = Q; M = ecartA(k, o, A, l + fin, E); for (int n = 0; n < 4; n++) { vec2 q = o + (n == 0 ? u * d : n == 1 ? -u * d : n == 2 ? w * t : -w * t) * uPasB; float v = ecartA(k, q, A, l + fin, E) + 1e-5; if (v < M) { M = v; Q = q; } } d *= 0.5; t *= 0.6; }
          lire(lod, e, g); M = ecartA(k, Q, A, lod + fin, e); if (M < m) { m = M; mq = Q; }
        }
      }
    }
    vec2 r = m > 8.0 ? vec2(9.0) : mq - q0; if (k == 0) s0.xy = r; else if (k == 1) s0.zw = r; else s1.xy = r; if (m < seuil && sur(k, photo(k, mq, lod).a)) break;      // la photo la plus proche suffit presque toujours, si elle est sûre à cet endroit
  }
}`;
// La pièce vide telle qu'on devrait la voir d'ici. Chaque point choisit, parmi les décalages trouvés autour de lui, celui qui lui va le mieux.
// Sortie s1 : ce qu'on sait de cet endroit (0 : rien) ; couleur supposée ; retrouvé (0,4 : à peu près ; 1 : tel quel) ; et, si c'est une chose déjà prise pour quelqu'un, depuis quand (−1 : jamais vu).
const ATTENDU = N.TETE + FOND + PHOTOS + `
uniform sampler2D uLogI, uCas0, uCas1, uRegion, uTas; uniform vec3 uPoids; uniform float uInstant; layout(location=0) out vec4 s0; layout(location=1) out vec4 s1;
void main() {
  viser(); s0 = vec4(0.0, 0.0, 0.0, 0.02); s1 = vec4(0.0); int f; float Z = boite(oeil, regard, -uAvance, f); if (f < 0) return; vec3 P = oeil + regard * Z, Px, Py, g = gain(vUV), haut = plafond(g), I[5]; pasEcran(f, Z, Px, Py);
  float e = 1.5 * exp2(uFlou); for (int k = 0; k < 5; k++) I[k] = ramener(textureLod(uLogI, vUV + (k == 0 ? vec2(0.0) : vec2(k & 1, (k - 1) >> 1) * 2.0 - 1.0) * e * uPasB, uFlou).rgb, g);
  vec3 mo = (I[0] + I[1] + I[2] + I[3] + I[4]) / 5.0; float dessin = 0.0; for (int k = 0; k < 5; k++) { vec3 d = I[k] - mo; dessin += 0.2 * dot(d, d); } float net = 1.5e-3 + 0.04 * dessin;      // un tissu à motifs, vu d'un peu ailleurs, n'est jamais identique au point près
  vec3 I2 = ramener(textureLod(uLogI, vUV, uFlou + 2.0).rgb, g); float gros = 1e3;
  ivec2 T = textureSize(uCas0, 0), c0 = ivec2(floor(vUV * vec2(T) - 0.5)); float m = 1e3, md = 1e3, mn = 1e3, ne = 0.0, preuve = 0.0, sure = 0.0, sait = 0.0; vec4 mieux = vec4(0.0), autre = vec4(0.0), recent = vec4(0.0);
  for (int k = 0; k < 3; k++) {
    float couche = uCouches[k]; vec2 q0; mat2 A; if (couche < 0.0 || m < net || !situer(k, P, Px, Py, q0, A)) continue; float lod = uFlou + max(finesse(A), 0.0); vec2 D[5]; D[4] = vec2(0.0);
    for (int j = 0; j < 4; j++) { ivec2 c = clamp(c0 + ivec2(j & 1, j >> 1), ivec2(0), T - 1); vec4 a = texelFetch(uCas0, c, 0); D[j] = k == 0 ? a.xy : k == 1 ? a.zw : texelFetch(uCas1, c, 0).xy; }
    for (int j = 0; j < 5; j++) {
      if (D[j].x > 5.0) continue; bool deja = false; for (int i = 0; i < j; i++) { vec2 d = (D[i] - D[j]) / uPasB; if (dot(d, d) < 0.04) deja = true; } if (deja && j < 4) continue;
      vec2 q = q0 + D[j]; if (horsPhoto(q)) continue; vec4 c = photo(k, q, lod); bool doute = c.a < -0.2, certain = sur(k, c.a);
      if (j == 4 && certain && sait < 0.5) { autre = c; sait = 1.0; } if (deja) continue;
      vec3 d = I[0] - min(c.rgb, haut), mp = c.rgb; float s = 2.0 * min(dot(d, d), 0.5), n = 2.0, dp = dot(c.rgb, c.rgb); for (int i = 1; i < 5; i++) { vec2 x = q + A * ((vec2(i & 1, (i - 1) >> 1) * 2.0 - 1.0) * e); vec4 v = photo(k, x, lod); d = I[i] - min(v.rgb, haut); s += min(dot(d, d), 0.5); n += 1.0; mp += v.rgb; dp += dot(v.rgb, v.rgb); }
      // vu de plus loin : même couleur moyenne, et un dessin aussi marqué
      if (certain) { d = I2 - min(photo(k, q, lod + 2.0).rgb, haut); dp = max(dp / 5.0 - dot(mp, mp) / 25.0, 0.0); if (max(dp, dessin) < 6e-3 + 4.0 * min(dp, dessin)) gros = min(gros, dot(d, d) + 4e-4 * float(k)); }
      s = s / n + (j == 4 ? 2e-4 : 0.0) + 4e-4 * float(k); if (doute) { if (s < md) { md = s; ne = -c.a; } } else if (!certain) { if (s < mn) { mn = s; recent = c; } } else if (s < m) { m = s; mieux = c; }
    }
  }
  // Retrouvé à un endroit sûr d'une photo : c'est la pièce. Introuvable alors qu'une photo prise tout près montrait tout le chemin où ce point pouvait être : c'est quelqu'un.
  // Retrouvé là où l'on croyait déjà voir quelqu'un : c'est encore lui, sauf si plus rien ne bouge autour depuis deux secondes et qu'aucune photo proche ne le contredit. Sinon, on ne sait pas.
  bool pareil = m < net || gros < 2e-3 + 0.04 * dessin, la = pareil || m < 6e-3 + 0.25 * dessin, meme = !la && md < 6e-3 + 0.15 * dessin && md < 0.4 * min(m, mn), bord = meme && ne < 0.45, neuf = min(m, mn) > 6e-3 + 0.25 * dessin; if (bord) meme = false;
  if (!la) for (int k = 0; k < 3; k++) {      // le témoignage d'une photo : prise tout près, elle montrait tout le chemin, et personne n'y passait
    vec2 q; mat2 A; if (uCouches[k] < 0.0 || uPoids[k] < 0.5 || !situer(k, P, Px, Py, q, A) || horsPhoto(q)) continue; vec4 a, b; vec2 p; chemin(k, Z, a, b, p); p.y = min(p.y, 2.4 / Z); vec2 x = lieu(a, b, p.x), y = lieu(a, b, p.y); if (horsPhoto(x) || horsPhoto(y)) continue;
    float l = clamp(log2(length((y - x) / uPasB) / 3.0), 1.0, 4.0), bas = photo(k, q, 1.0).a, haut = bas; for (int i = 0; i < 4; i++) { float v = photo(k, lieu(a, b, mix(p.x, p.y, (float(i) + 0.5) * 0.25)), l).a; bas = min(bas, v); haut = max(haut, v); }
    if (bas > 0.0) { preuve = 1.0; if (sur(k, haut)) sure = 1.0; }
  }
  // déjà là sur les dernières photos, mais absent des plus anciennes : un meuble que la caméra découvre, ou quelqu'un qui bouge ? Autour de quelqu'un qui bouge, bien des points ne se retrouvent nulle part.
  bool contre = (neuf ? preuve : sure) >= 0.5; if (contre && !la && !meme && !neuf) { float j = 0.0; for (int k = 0; k < 9; k++) j += texture(uTas, vUV + (vec2(k % 3, k / 3) - 1.0) * 9.0 * uPasB).g / 9.0; contre = j > 0.08; }
  if (meme && preuve < 0.5 && uInstant - ne > 2.0 && texture(uRegion, vUV).b > 0.98) { s1 = vec4(1.0, 0.0, 0.8, 0.0); return; } if (!la && !meme && (bord || !contre)) { if (!neuf && !bord) { s0.rgb = recent.rgb; s1.g = 1.0; } s1.a = neuf ? -1.0 : bord ? -0.5 : 0.0; return; }
  s0 = la ? vec4(mieux.rgb, max(mieux.a, 0.004)) : vec4(autre.rgb * sait, max(autre.a, 0.004)); s1 = vec4(1.0, la ? 0.0 : sait, pareil ? 1.0 : la ? 0.4 : 0.0, meme ? ne : neuf ? -1.0 : 0.0);
}`;
// Une nouvelle photo : l'image du moment, dans la lumière de la première. Là où il y a quelqu'un, elle garde tout, mais marqué comme douteux.
const PHOTO = N.TETE + FOND + `
uniform sampler2D uBasse, uAlpha; uniform float uInstant; out vec4 sortie;
void main() {
  vec3 I = lin(texture(uBasse, vUV).rgb); vec4 k0 = texelFetch(uConnu, ivec2(gl_FragCoord.xy), 0); float a = 0.0, ne = k0.a, b = k0.b; float dedans = 1.0; for (int k = 0; k < 9; k++) { vec2 o = vec2(k % 3 - 1, k / 3 - 1) * uPasB; a = max(a, texture(uAlpha, vUV + o * 3.0).r); dedans = min(dedans, texture(uAlpha, vUV + o * 1.6).r); }
  sortie = vec4(log(I / gain(vUV) + 0.02), a > 0.25 ? (dedans > 0.6 && k0.r > 0.5 && b < 0.1 ? -(ne > 0.0 ? ne : uInstant) : -0.35) : mx(I) > 0.97 ? 0.15 : b > 0.9 || abs(b - 0.4) < 0.1 ? 0.012 : 0.02);
}`;
// La même en tout petit, pour le processeur : où cette photo montre-t-elle quelqu'un, ou du nouveau ?
const DOUTES = N.TETE + `uniform sampler2D uT; out vec4 sortie; void main() { float m = 0.0, n = 0.0; for (int k = 0; k < 16; k++) { float a = textureLod(uT, vUV + (vec2(k & 3, k >> 2) - 1.5) * 0.25 / vec2(${GX}.0, ${GY}.0), 0.0).a; if (a < -0.2) m += 0.0625; else if (a > 0.016 && a < 0.1) n += 0.0625; } sortie = vec4(m, n, 0.0, 1.0); }`;
// Mémoire du mur : chaque endroit garde l'aspect qu'il avait la dernière fois que rien ne le cachait, ramené à la lumière de la première photo.
const MEMOIRE = N.TETE + `
uniform sampler2D uImage, uAlpha, uGainI, uGainB, uConnu; uniform float uPart, uAvance; uniform vec4 uToile; uniform bool uNeuve; out vec4 sortie;
void main() {
  vec3 q = projeter(vec3(uToile.xy + vUV * uToile.zw, -uAvance)); vec2 m = min(q.xy, 1.0 - q.xy); float a = q.z < 0.1 ? 0.0 : uPart * smoothstep(0.004, 0.03, min(m.x, m.y)); if (a > 0.0 && !uNeuve) a *= 1.0 - smoothstep(0.0, 0.08, textureLod(uAlpha, q.xy, 0.0).g) ; if (a > 0.0 && !uNeuve) { float k = texelFetch(uConnu, ivec2(q.xy * vec2(textureSize(uConnu, 0))), 0).b; if (k < 0.35 || (k > 0.6 && k < 0.95)) a *= 0.04; } if (a <= 0.004) discard;
  vec3 I = lin(textureLod(uImage, q.xy, 0.0).rgb); if (!uNeuve) { vec4 i = textureLod(uGainI, q.xy, 2.5), b = textureLod(uGainB, q.xy, 2.5), J = textureLod(uGainI, vec2(0.5), 8.0), B = textureLod(uGainB, vec2(0.5), 8.0); I /= clamp((i.rgb + 0.05 * J.rgb + 1e-5) / (b.rgb + 0.05 * B.rgb + 1e-5), 0.2, 5.0); }
  sortie = vec4(I * a, a);
}`;
const BOITE = N.TETE + `out vec4 sortie; void main() { int f; float Z = boite(uOeil, vRayon, 0.0, f); sortie = vec4(Z, Z, Z, 1.0); }`;

// Fond : la couleur la plus souvent vue à chaque point. Quelqu'un qui passe pendant l'apprentissage ne s'y imprime pas.
const APPRENDRE = N.TETE + `
uniform sampler2D uImage, uA, uB; layout(location=0) out vec4 s0; layout(location=1) out vec4 s1;
void main() {
  ivec2 k = ivec2(gl_FragCoord.xy); vec4 A = texelFetch(uA, k, 0), B = texelFetch(uB, k, 0); vec3 I = texture(uImage, vUV).rgb;
  if (A.a < 0.5 || mx(abs(I - A.rgb)) < 0.07) A = vec4(A.rgb + (I - A.rgb) / (A.a + 1.0), min(A.a + 1.0, 250.0));
  else if (B.a < 0.5 || mx(abs(I - B.rgb)) < 0.07) B = vec4(B.rgb + (I - B.rgb) / (B.a + 1.0), min(B.a + 1.0, 250.0));
  else if ((B.a -= 1.0) < 0.5) B = vec4(I, 1.0);
  s0 = B.a > A.a ? B : A; s1 = B.a > A.a ? A : B;
}`;
const RETENIR = N.TETE + `uniform sampler2D uA, uB; out vec4 sortie; void main() { ivec2 k = ivec2(gl_FragCoord.xy); vec4 A = texelFetch(uA, k, 0), B = texelFetch(uB, k, 0); sortie = vec4(A.rgb, B.a / max(A.a + B.a, 1.0)); }`;

// Bruit de la caméra : écart entre deux images de suite, là où rien ne bouge.
const BRUIT = N.TETE + `
uniform sampler2D uBasse, uBasseAvant; out vec4 sortie;
void main() { vec3 d = abs(log(lin(texture(uBasse, vUV).rgb) + 0.02) - log(lin(texture(uBasseAvant, vUV).rgb) + 0.02)); float m = (d.r + d.g + d.b) / 3.0; sortie = vec4(min(m, 0.3), 1.0, 0.0, 1.0); }`;
const FONDB = N.TETE + `
uniform sampler2D uImage, uBruitS; uniform vec2 uPasImage, uPasB; out vec4 sortie;
void main() {
  vec2 d = uPasImage, n = vec2(0.0); for (int j = -2; j <= 2; j++) for (int i = -2; i <= 2; i++) n += texture(uBruitS, vUV + vec2(i, j) * uPasB * 2.0).rg;
  sortie = vec4(0.25 * (textureLod(uImage, vUV + d * vec2(-1, -1), 0.0) + textureLod(uImage, vUV + d * vec2(1, -1), 0.0) + textureLod(uImage, vUV + d * vec2(-1, 1), 0.0) + textureLod(uImage, vUV + d * vec2(1, 1), 0.0)).rgb,      // niveau 0 : le même calcul que pour l'image du moment
    n.x / max(n.y, 1.0) * 0.89);
}`;

// Image et fond en logarithme : une ombre ou un réglage de la caméra y deviennent une simple soustraction.
const LOGS = N.TETE + `uniform sampler2D uT; out vec4 sortie; void main() { vec4 c = texelFetch(uT, ivec2(gl_FragCoord.xy), 0); sortie = vec4(log(lin(c.rgb) + 0.02), c.a); }`;

// Quelle ombre expliquerait l'écart D entre l'image et le fond F ? Rend sa profondeur o ; reste : ce qu'une ombre n'explique pas.
// Dans une ombre, la lumière a rebondi sur les murs et les meubles : la couleur propre de la surface y paraît plus vive, jamais plus fade.
const OMBRE = `
float ombre(vec3 D, vec3 F, out vec3 reste, out float vive) {
  vec3 k = F / (F + 0.02), v = log(F + 0.02), e, j; float o = clamp(-dot(k, D) / dot(k, k), -2.0, 4.0);
  for (int i = 0; i < 2; i++) { e = F * exp(-o); j = -e / (e + 0.02); o = clamp(o + dot(D - log((e + 0.02) / (F + 0.02)), j) / (dot(j, j) + 1e-4), -2.0, 4.0); }
  reste = D - log((F * exp(-o) + 0.02) / (F + 0.02)); v -= (v.r + v.g + v.b) / 3.0; vive = length(v); v /= max(vive, 1e-3);
  reste -= v * clamp(dot(reste, v), 0.0, 0.17 * max(o, 0.0)) * smoothstep(0.06, 0.2, vive); return o;
}
`;

// Ce point montre-t-il le fond ? On compare un petit carré de l'image au fond, à un point près : une webcam tremble quand on tape au clavier.
// Une ombre assombrit sans changer la teinte ni le dessin : elle reste du fond.
const PERSONNE = N.TETE + FOND + OMBRE + `
uniform sampler2D uLogI; uniform float uBouge, uProfond, uBruyant, uFlou; out vec4 sortie;      // uBouge : la caméra n'est plus tout à fait à sa place ; uProfond : ombres habituelles de la pièce ; uBruyant : bruit de maintenant, 1 = celui d'une bonne webcam
float bruit(float y) { y = max(y, 0.02); return 0.0242 * pow(y, 1.2) / (pow(y, 2.2) + 0.02); }        // celui de la compression d'une webcam, bien plus visible dans les zones sombres
void main() {
  vec4 trouve = textureLod(uConnu, vUV, 0.0); float connu = trouve.r; if (connu < 0.01) { sortie = vec4(0.0, 0.08, 0.0, 0.0); return; } if (trouve.b > 0.7) { sortie = vec4(0.0, 1.0, 1.0, 0.0); return; } if (trouve.a > 0.0) { sortie = vec4(1.0, 1.0, 0.0, 0.0); return; } vec4 L = textureLod(uAttendu, vUV, 0.0); vec2 pasF = uPasB * exp2(uFlou); vec3 F0 = exp(L.rgb) - 0.02, F = clamp(F0 * gain(vUV), 0.0, 1.0), G = log((F + 0.02) / (F0 + 0.02)), D = vec3(0.0), gi = D, w = vec3(0.3, 0.6, 0.1);
  float E = 0.0, Et = 0.0, mo = 0.0, v = 0.0, r = 0.0, rt = 0.0; vec3 Dt = D; int S = 4;
  for (int k = 0; k < 9; k++) {
    vec2 o = vec2(k % 3 - 1, k / 3 - 1) * pasF; vec3 b = textureLod(uAttendu, vUV + o, 0.0).rgb, i = textureLod(uLogI, vUV + o, uFlou).rgb, d = i - G - b; if (k == 4) gi = exp(i) - 0.02; D += d / 9.0; E += dot(d, d); d -= (d.r + d.g + d.b) / 3.0; Dt += d / 9.0; Et += dot(d, d); float y = (b.r + b.g + b.b) / 3.0; mo += y / 9.0; v += y * y / 9.0;
  }
  v = sqrt(max(v - mo * mo, 0.0));
  float n = max(L.a, max(bruit(pow(max(dot(F, w), 0.0), 0.4545)), bruit(pow(max(dot(gi, w), 0.0), 0.4545))));
  bool autre = E > 27.0 * (0.012 + 0.8 * n) * (0.012 + 0.8 * n);                        // sinon le fond est là, à sa place : inutile de chercher
  if (autre && length(D) > 0.25 + 3.0 * v) { r = max(sqrt(max(E / 9.0 - dot(D, D), 0.0)) - v, 0.0); rt = max(sqrt(max(Et / 9.0 - dot(Dt, Dt), 0.0)) - 0.5 * v, 0.0); }        // bien trop loin du fond pour qu'un petit décalage l'explique
  else if (autre) {
    vec3 J[9], B[25]; for (int k = 0; k < 9; k++) J[k] = textureLod(uLogI, vUV + vec2(k % 3 - 1, k / 3 - 1) * pasF, uFlou).rgb - G; for (int k = 0; k < 25; k++) B[k] = textureLod(uAttendu, vUV + vec2(k % 5 - 2, k / 5 - 2) * pasF, 0.0).rgb;
    if (v > 0.03) {
      for (int s = 0; s < 9; s++) { if (s == 4) continue; vec3 m = vec3(0.0); float e = 0.004; for (int k = 0; k < 9; k++) { vec3 d = J[k] - B[(k / 3 + s / 3) * 5 + k % 3 + s % 3]; m += d; e += dot(d, d); } if (e < E) { E = e; D = m / 9.0; S = s; } }
      if (S != 4) { mo = v = 0.0; for (int k = 0; k < 9; k++) { vec3 b = B[(k / 3 + S / 3) * 5 + k % 3 + S % 3]; float y = (b.r + b.g + b.b) / 3.0; mo += y / 9.0; v += y * y / 9.0; } v = sqrt(max(v - mo * mo, 0.0)); }
    }
    // même écart, en tolérant une fraction de point de décalage : chaque point de l'image doit tenir entre ses voisins du fond ; rt : le même, sans la clarté
    for (int k = 0; k < 9; k++) {
      vec3 a, b, x = J[k] - D; if (v > 0.03) { a = vec3(9.0); b = vec3(-9.0); for (int i = 0; i < 9; i++) { vec3 c = B[(k / 3 + i / 3) * 5 + k % 3 + i % 3]; a = min(a, c); b = max(b, c); } } else a = b = B[(k / 3 + 1) * 5 + k % 3 + 1];
      x -= clamp(x, a, b); r += dot(x, x) / 9.0; x -= (x.r + x.g + x.b) / 3.0; rt += dot(x, x) / 9.0;
    }
    r = sqrt(r); rt = sqrt(rt);
  }
  // o : profondeur d'ombre, c : teinte qu'une ombre n'explique pas, r : dessin que le fond n'explique pas ; n : bruit ; v : dessin du fond
  vec3 R; float vive, o = ombre(D, F, R, vive), c = length(R * min(vec3(1.0), (0.03 + n) / (0.02 * mx(F) / (F + 0.02) + 1e-4))), op = max(o, 0.0), l = (D.r + D.g + D.b) / 3.0, brut = sqrt(max(E / 9.0 - dot(D, D), 0.0));
  vec3 g = log((textureLod(uGainI, vec2(0.5), 8.0).rgb + 1e-4) / (textureLod(uGainB, vec2(0.5), 8.0).rgb + 1e-4) * uEclat); float regle = smoothstep(0.04, 0.2, length(g));      // la caméra change ses réglages : une couleur vive bouge plus que les autres
  float nm = n * uBruyant + 0.02 * (uBruyant - 1.0) + (0.1 + 0.2 * uBouge + 0.2 * smoothstep(0.05, 0.3, op)) * v + 0.09 * vive * max(regle, uBouge);
  // une ombre certaine : une surface colorée qui s'assombrit en gardant exactement sa teinte, ou un dessin qui se voit encore ; sur du blanc uni, rien ne le prouve
  float dessin = smoothstep(0.05, 0.12, v) * (1.0 - smoothstep(0.5, 0.8, (brut - n) / v)), juste = exp(-pow(c / (0.05 + 0.8 * nm + 0.04 * op), 2.0)), signe = max(smoothstep(0.12, 0.35, vive), dessin) * juste;
  float noir = mix(smoothstep(uProfond + 0.12, uProfond + 0.45, o), smoothstep(1.0, 1.35, o), signe);
  float couleur = max(max(smoothstep(0.025 + (0.9 + 0.5 * uBouge) * nm + 0.05 * op, 0.07 + (1.1 + 0.7 * uBouge) * nm + 0.08 * op, c), noir), max(smoothstep(0.1 + nm, 0.25 + 1.5 * nm, -o), smoothstep(0.08, 0.2, mix(r, rt, signe * smoothstep(0.05, 0.15, op)) - 1.4 * n)));
  // preuves que c'est bien le fond : son dessin se voit, sa couleur est exactement la bonne, ou c'est une ombre certaine
  float exact = exp(-c * c / pow(0.03 + 0.8 * nm, 2.0) - l * l / pow(0.05 + 0.8 * nm, 2.0)), fond = max(max(dessin, 0.85 * exact), 0.8 * signe * smoothstep(0.08, 0.2, op)) * (1.0 - couleur);
  couleur *= connu; fond *= connu; sortie = vec4(couleur, clamp(max(couleur * 2.0 - 1.0, fond), 0.08, 1.0), fond, connu * min(op * smoothstep(0.7, 1.6, op / (0.05 + 1.5 * nm)) * smoothstep(0.01, 0.04, dot(F - gi, w)) / 1.5, 1.0));      // une ombre plus faible que le bruit, ou sur un objet déjà noir, n'est pas à reporter
}`;

// Un endroit dont aucune photo ne dit rien : il va avec ce qui lui ressemble tout près, dans cette image et dans la précédente.
const PROLONGER = N.TETE + `
uniform sampler2D uAlpha, uConnu, uLogI, uLogA, uPasse; uniform vec2 uPasB; out vec4 sortie;
float parent(vec3 a, vec3 b) { vec3 d = a - b; float l = (d.r + d.g + d.b) / 3.0; d -= l; return exp(-60.0 * dot(d, d) - 12.0 * l * l); }      // même teinte, et presque la même clarté
bool dedans(vec2 q) { return min(min(q.x, q.y), min(1.0 - q.x, 1.0 - q.y)) > 0.0; }
void main() {
  sortie = texture(uAlpha, vUV); vec4 c = texture(uConnu, vUV); if (c.r > 0.01) return; vec3 I = textureLod(uLogI, vUV, 1.0).rgb; float n = c.a < 0.0 ? 0.0 : 0.6, s = 0.0, g = 0.5 * n;      // vu sur une photo récente, sans personne : plutôt la pièce
  for (int k = 0; k < 28; k++) {
    float t = float(k) * 2.39996, d = 0.6 * float(k); vec2 u = vec2(cos(t), sin(t)) * uPasB, q = vUV + u * d; if (dedans(q)) { vec4 p = texture(uPasse, q); float w = parent(textureLod(uLogA, q, 1.0).rgb, I) * exp(-d * d / 150.0) * smoothstep(0.08, 0.3, p.g); s += w * p.r; n += w; g += w * p.g; }      // ce qu'on ne savait déjà pas avant ne prouve rien
    d = 2.0 + 1.3 * float(k); q = vUV + u * d; if (dedans(q) && texture(uConnu, q).r > 0.01) { float w = parent(textureLod(uLogI, q, 1.0).rgb, I) * exp(-d * d / 700.0); if (w < 0.02) continue; float v = texture(uAlpha, q).r; if (abs(v - texture(uAlpha, q + u * 5.0).r) > 0.3) continue; s += w * v; n += w; g += w; }
  }
  float appui = smoothstep(0.1, 0.5, n); sortie = vec4(n > 0.0 ? smoothstep(0.3, 0.7, s / n) * appui : 0.0, n > 0.0 ? 0.9 * appui * g / n : 0.0, 0.0, 0.0);      // une supposition s'use : au bout d'une demi-seconde sans rien pour la confirmer, elle tombe
}`;
// Un vêtement de la couleur du mur laisse un trou : entouré de tous côtés par la personne, il en fait partie, sauf si le fond s'y voit vraiment.
const MAXI = N.TETE + `uniform sampler2D uAlpha; uniform bool uBrut; out vec4 sortie; void main() { ivec2 t = textureSize(uAlpha, 0), k = ivec2(gl_FragCoord.xy) * 4; float m = 0.0; for (int i = 0; i < 16; i++) { vec4 v = texelFetch(uAlpha, min(k + ivec2(i & 3, i >> 2), t - 1), 0); m = max(m, uBrut ? smoothstep(0.35, 0.7, v.r) * smoothstep(0.2, 0.5, v.g) : v.r); } sortie = vec4(m, m, m, 1.0); }`;
const ENTOURE = N.TETE + `
uniform sampler2D uM1, uM2; uniform vec2 uPasB; out vec4 sortie;
void main() {
  float s = 0.0, n = 0.0;
  for (int k = 0; k < 16; k++) {
    float t = (float(k) + 0.5) * 0.3927, m = 0.0; vec2 d = vec2(cos(t), sin(t)) * uPasB; bool bas = false;
    for (int i = 0; i < 6; i++) { vec2 q = vUV + d * (3.0 + 4.0 * float(i)); if (q.y < 0.0) { bas = true; break; } m = max(m, texture(uM1, q).r); }
    for (int i = 0; i < 10 && !bas && m < 0.6; i++) { vec2 q = vUV + d * (30.0 + 14.0 * float(i)); if (q.y < 0.0) { bas = true; break; } m = max(m, texture(uM2, q).r); }
    if (bas && m < 0.6) continue; s += m; n += 1.0;          // en bas de l'image, le corps continue : on n'en tire rien
  }
  sortie = vec4(n > 6.0 ? s / n : 0.0, 0.0, 0.0, 1.0);
}`;
const TASSER = N.TETE + `uniform sampler2D uAlpha, uConnu; out vec4 sortie; void main() { ivec2 t = textureSize(uAlpha, 0), k = ivec2(gl_FragCoord.xy) * 4; float m = 0.0, j = 0.0; for (int i = 0; i < 16; i++) { ivec2 q = min(k + ivec2(i & 3, i >> 2), t - 1); vec4 v = texelFetch(uAlpha, q, 0); float a = smoothstep(0.35, 0.75, v.r) * smoothstep(0.15, 0.5, v.g) / 16.0; m += a; if (texelFetch(uConnu, q, 0).a < -0.8) j += 0.0625; } sortie = vec4(m, j, 0.0, 1.0); }`;
const GRAINES = N.TETE + `
uniform sampler2D uAlpha, uPasse; uniform vec2 uPasB; out vec4 sortie;
void main() {
  vec2 m = vec2(0.0); float n = 0.0; for (int k = 0; k < 36; k++) { vec2 q = vUV + (vec2(k % 6, k / 6) - 2.5) * 8.0 * uPasB; if (min(min(q.x, q.y), min(1.0 - q.x, 1.0 - q.y)) < 0.0) continue; m += texture(uAlpha, q).rg; n += 1.0; } m /= max(n, 1.0); vec4 p = texture(uPasse, vUV); float j = m.y; for (int k = 0; k < 8; k++) { float t = float(k) * 0.7854; j = max(j, texture(uAlpha, vUV + vec2(cos(t), sin(t)) * 60.0 * uPasB).g); }
  sortie = vec4(smoothstep(0.36 - 0.14 * p.g, 0.62 - 0.2 * p.g, m.x), m.x, clamp(p.b + (j < 0.08 ? 4.25 : j < 0.2 ? -8.0 : -80.0) / 255.0, 0.0, 1.0), 1.0);      // b : depuis combien de temps plus rien de nouveau n'apparaît ici (deux secondes en tout)
}`;
const REGION = N.TETE + `
uniform sampler2D uAlpha; uniform vec2 uPasB; out vec4 sortie;
void main() { float m = texture(uAlpha, vUV).r; for (int k = 0; k < 24; k++) { float t = float(k) * 0.7854, d = k < 8 ? 12.0 : k < 16 ? 24.0 : 38.0; m = max(m, texture(uAlpha, vUV + vec2(cos(t), sin(t)) * d * uPasB).r * (k < 16 ? 1.0 : 0.85)); } sortie = vec4(texture(uAlpha, vUV).r, m, texture(uAlpha, vUV).b, 1.0); }`;
const COMBLER = N.TETE + `
uniform sampler2D uAlpha, uEnclos, uRegion; uniform vec2 uPasB; uniform float uBouge, uMobile; out vec4 sortie;
void main() {
  vec4 c = texture(uAlpha, vUV); float m = 0.0; for (int k = 0; k < 12; k++) { float t = float(k) * 0.5236; m += texture(uAlpha, vUV + vec2(cos(t), sin(t)) * uPasB * (k % 2 == 0 ? 3.4 : 6.0)).r / 12.0; }
  float a = c.r * smoothstep(0.06 + 0.16 * uBouge, 0.2 + 0.25 * uBouge, m), f = smoothstep(0.74, 0.9, texture(uEnclos, vUV).r) * (1.0 - c.b);      // un point seul est du bruit
  f = max(f, smoothstep(0.72, 0.9, m));                                                              // un petit trou au milieu de quelqu'un aussi
  float la = mix(1.0, smoothstep(0.15, 0.5, texture(uRegion, vUV).g), uMobile);
  sortie = vec4(max(a, f) * la, max(c.g, 0.6 * f), c.b, c.a * la);
}`;

// Là où l'image n'a pas bougé, le contour ne doit pas bouger non plus. Là où elle bouge, on ne traîne rien.
const STABLE = N.TETE + `
uniform sampler2D uAlpha, uPasse, uBasse, uBasseAvant, uAttendu; uniform vec2 uPasB; out vec4 sortie;
void main() {
  vec4 c = texture(uAlpha, vUV); float d = 0.0, n = texture(uAttendu, vUV).a; for (int k = 0; k < 9; k++) { vec2 q = vUV + vec2(k % 3 - 1, k / 3 - 1) * uPasB * 1.5; vec3 e = abs(texture(uBasse, q).rgb - texture(uBasseAvant, q).rgb); d += (e.r + e.g + e.b) / 27.0; }
  float b = c.r, h = c.r; for (int k = 0; k < 4; k++) { float v = texture(uAlpha, vUV + (vec2(k & 1, k >> 1) * 2.0 - 1.0) * 2.8 * uPasB).r; b = min(b, v); h = max(h, v); } c.g *= 1.0 - smoothstep(0.2, 0.6, h - b);      // sur un contour, les couleurs se mélangent : l'image suivante n'en tirera rien
  sortie = vec4(mix(c.r, texture(uPasse, vUV).r, 0.75 * (1.0 - smoothstep(0.008 + 0.35 * n, 0.02 + 0.8 * n, d))), c.gba);
}`;

const GAIN = N.TETE + FOND + `
uniform sampler2D uBasse, uAlpha, uSur; layout(location=0) out vec4 s0; layout(location=1) out vec4 s1;
void main() {
  vec3 I = lin(texture(uBasse, vUV).rgb), B = max(exp(textureLod(uAttendu, vUV, 0.0).rgb) - 0.02, 0.0), d = log((I + 0.02) / (B * gain(vUV) + 0.02));
  // le dessin du fond, reconnu malgré la lumière, rattrape un changement brusque (lampe allumée, exposition)
  float w = (1.0 - texture(uAlpha, vUV).g) * (exp(-dot(d, d) / 0.12) + 0.5 * smoothstep(0.3, 0.8, texture(uSur, vUV).b)) + 0.002; { vec4 k = texelFetch(uConnu, ivec2(vUV * vec2(textureSize(uConnu, 0))), 0); w *= k.a > 0.0 ? 0.0 : k.r > 0.5 ? k.r : 0.3 * k.g; } w *= 1.0 - smoothstep(0.75, 0.95, mx(I));
  // plus rien de connu dans l'image : la lumière garde sa dernière valeur
  vec3 a = textureLod(uGainI, vec2(0.5), 8.0).rgb, b = textureLod(uGainB, vec2(0.5), 8.0).rgb; s0 = vec4(I * w + 6e-4 * clamp(uEclat * (a + 1e-6) / (b + 1e-6), 0.2, 5.0), w); s1 = vec4(B * w + 6e-4, w);
}`;

// Deux cases par image : ce qui bouge et la part de l'image occupée par quelqu'un ; puis la profondeur des ombres franches de la pièce, lue sur ses surfaces colorées.
const RESUME = N.TETE + FOND + OMBRE + `
uniform sampler2D uBasse, uBasseAvant, uAlpha, uLogI; uniform bool uOmbres; out vec4 sortie;
void main() {
  float m = 0.0, a = 0.0, b = 0.0, nb = 0.0; bool deux = gl_FragCoord.x > 1.0; if (deux && !uOmbres) { sortie = vec4(0.0); return; }
  for (int j = 0; j < 21; j++) for (int i = 0; i < 36; i++) {
    vec2 q = (vec2(i, j) + 0.5) / vec2(36, 21);
    float h = textureLod(uAlpha, q, 0.0).r; if (!deux) { m += smoothstep(0.03, 0.07, mx(abs(textureLod(uBasse, q, 0.0).rgb - textureLod(uBasseAvant, q, 0.0).rgb))) / 756.0 * 4.0; a += h / 756.0; if (!uOmbres) continue; }
    if (h > 0.05 || textureLod(uConnu, q, 0.0).r < 0.9) continue; vec4 L4 = textureLod(uAttendu, q, 0.0); vec3 L = L4.rgb, I = textureLod(uLogI, q, 0.0).rgb;
    if (!deux) { vec3 F = exp(L) - 0.02, d = I - L - log((F * gain(q) + 0.02) / (F + 0.02)); d -= (d.r + d.g + d.b) / 3.0; b += min(length(d) / (0.02 + L4.a), 3.0); nb += 1.0; continue; }
    if (dot(L - I, vec3(1.0)) < 0.35) continue; vec3 F = max((exp(L) - 0.02) * gain(q), 0.0), R; float vive, o = ombre(I - log(F + 0.02), F, R, vive);
    float w = smoothstep(0.2, 0.35, o) * (1.0 - smoothstep(1.0, 1.3, o)) * smoothstep(0.12, 0.3, vive) * exp(-dot(R, R) / 0.0081) * o * o; m += w * o; a += w;
  }
  sortie = deux ? vec4(m / max(a, 1e-4) / 1.5, min(a / 5.0, 1.0), 0.0, 1.0) : vec4(min(m, 1.0), a, nb > 60.0 ? b / nb / 3.0 : 0.0, 1.0);
}`;

const PHOTOTHEQUE = 32, RIEN = [0, 0, 0], OMBRES = 0.28, BRUIT_BON = 0.6;         // profondeur des ombres d'une pièce quand on n'en a encore vu aucune ; bruit de couleur d'une bonne webcam, en part de celui qu'on a prévu

export class Fixe extends Moteur {
  constructor(G, o = {}) {
    super(G, o); const { l, h } = this.basse, q = (v, k) => Math.ceil(v / k);
    this.basseAvant = G.rendu(l, h, "rgba8"); this.fondB = G.rendu(l, h, "rgba16f"); this.bruit = G.rendu(l, h, "rgba16f"); this.stable = [0, 1].map(() => G.rendu(l, h, "rgba8"));
    this.m1 = G.rendu(q(l, 4), q(h, 4), "rgba8"); this.m2 = G.rendu(q(l, 16), q(h, 16), "rgba8"); this.tourB = G.rendu(q(l, 4), q(h, 4), "rgba8"); this.un = G.rendu(2, 1, "rgba8", { lisse: false }); [this.logI, this.logA] = [0, 1].map(() => G.rendu(l, h, "rgba16f", { mips: true })); this.logB = G.rendu(l, h, "rgba16f"); this.vide = G.rendu(l, h, ["rgba16f", "rgba16f"]);
    this.cases = [0, 1].map(() => G.rendu(q(l, 4), q(h, 4), ["rgba16f", "rgba16f"], { lisse: false })); this.tas = G.rendu(q(l, 4), q(h, 4), "rgba8"); this.graines = G.rendu(q(l, 8), q(h, 8), "rgba8"); this.region = [0, 1].map(() => G.rendu(q(l, 8), q(h, 8), "rgba8"));
    this.photos = []; this.libres = []; this.petitD = G.rendu(GX, GY, "rgba8", { lisse: false });
    this.agite = 1; this.occupe = 0; this.profond = OMBRES; this.bruyant = 1.2; this.marge = 0.012; this.cam = null; this.suivi = new Suivi(G, this.p.gris, this.basse);
  }

  programmes(f) {
    return {
      reduire: f(N.REDUIRE), exposition: f(N.EXPOSITION), relever: f(N.RELEVER), resoudre: f(N.RESOUDRE), boite: f(BOITE), contour: f(N.CONTOUR), elargir: f(N.ELARGIR, "#define FIXE\n"), mur: f(N.MUR, "#define FIXE\n"),
      apprendre: f(APPRENDRE), retenir: f(RETENIR), bruit: f(BRUIT), fondB: f(FONDB), logs: f(LOGS), personne: f(PERSONNE), prolonger: f(PROLONGER), maxi: f(MAXI), entoure: f(ENTOURE), combler: f(COMBLER), stable: f(STABLE), gain: f(GAIN), resume: f(RESUME), copie: f(N.COPIE), gris: f(GRIS), chercher: f(CHERCHER), attendu: f(ATTENDU), photo: f(PHOTO), doutes: f(DOUTES), memoire: f(MEMOIRE), droit: f(DROIT), tasser: f(TASSER), graines: f(GRAINES), region: f(REGION),
    };
  }
  verserEau() { return { but: 0, niveau: 0, mouille: 0, avancer() {} }; }

  /** Le cadre posé par l'utilisateur ; voir cadre.js. */
  cadrer(orientation, bords, o) { const c = piece(orientation, bords, o); if (!c) return null; this.deplus.uCoupe = c.avance > 0.12 ? 1 : 0; return (this.cam = c); }

  /** Oublie le fond ; à appeler avant une nouvelle série d'images de la pièce vide. */
  oublier(l, h) {
    const { G } = this; this.pret = false; this.lentille = null; this.images = 0; this.profond = OMBRES; this.bruyant = 1.2; G.effacer(this.bruit);
    this.essais ||= [0, 1].map(() => G.rendu(l, h, ["rgba32f", "rgba32f"], { lisse: false })); this.fond ||= G.rendu(l, h, "rgba16f", { mips: true });
    for (const e of this.essais) { const { gl } = G; gl.bindFramebuffer(gl.FRAMEBUFFER, e.fbo); gl.clearBufferfv(gl.COLOR, 0, [0, 0, 0, 0]); gl.clearBufferfv(gl.COLOR, 1, [0, 0, 0, 0]); }
  }

  preparerImage(im, c) { if (im.reduite) return; [this.basse, this.basseAvant] = [this.basseAvant, this.basse]; this.G.passe(this.p.reduire, { ...c, uImage: im.tex, uPasImage: [0.25 / this.basse.l, 0.25 / this.basse.h] }, this.basse); }

  /** Avant l'apprentissage : la pièce est-elle calme ? Met à jour `agite` (0 à 1) un peu après, sans attendre la carte. */
  veiller(im) { this.preparerImage(im, {}); this.resumer(); }
  resumer(s) {
    if (this.lit) return; this.lit = true; this.G.passe(this.p.resume, { uBasse: this.basse, uBasseAvant: this.basseAvant, uAlpha: this.alpha, uOmbres: !!s, ...s }, this.un);
    this.lire(this.un, 2, 1).then((d) => { this.agite = d[0] / 255; this.occupe = d[1] / 255; if (d[2]) { this.bruitVu = (d[2] / 255) * 3; this.bruyant += (Math.max(1, Math.min(2.5, this.bruitVu / BRUIT_BON)) - this.bruyant) * 0.15; } this.profond += ((d[4] / 255) * 1.5 - this.profond) * 0.2 * (d[5] / 255); this.lit = false; }, () => (this.lit = false));
  }

  /** Une image de la pièce vide. */
  apprendre(im) {
    const { G, p } = this, { gl } = G, [a, b] = this.essais; this.veiller(im);
    G.passe(p.apprendre, { uImage: im.tex, uA: a.texs[0], uB: a.texs[1] }, b); this.essais.reverse();
    if (this.images++) { gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); G.passe(p.bruit, { uBasse: this.basse, uBasseAvant: this.basseAvant }, this.bruit); gl.disable(gl.BLEND); }
  }

  /** Le fond et le cadre font une pièce, que le « worker » prolonge derrière le mur. À refaire quand le cadre change ; le fond reste. */
  async finir() {
    const { G, p, cam } = this, { l, h } = this.fond;
    this.definirPiece({ M: identite(), L: cam.L, H: cam.H, zs: Math.max(0.6, Math.min(3, cam.oeil[2] - 0.3)) }); this.tour = 0;
    const im = { tex: this.fond, l, h, vue: cam.vue, proj: cam.proj }; G.passe(p.boite, this.communs(im), this.prof); this.relever(im, 5);
    // la mémoire du mur est posée sur le vrai mur, et déborde du cadre : de côté, on voit un peu plus loin
    const b = 0.12 * cam.L, t = (this.toile = [-b, -b, cam.L + 2 * b, cam.H + 2 * b]), M = 1536, dim = [M, Math.max(64, Math.min(2048, Math.round((M * t[3]) / t[2])))]; if (this.memoire?.h !== dim[1]) { G.liberer(this.memoire); this.memoire = G.rendu(...dim, "rgba16f"); } G.effacer(this.memoire);
    this.deplus = { ...this.deplus, uAvance: cam.avance, uToile: t }; G.passe(p.memoire, { ...this.communs(im), ...this.deplus, uImage: this.fond, uAlpha: this.alpha, uConnu: this.vide.texs[1], uGainI: this.gains[0].texs[0], uGainB: this.gains[0].texs[1], uPart: 1, uNeuve: true }, this.memoire); this.libres.push(...this.photos.map((f) => f.T)); this.photos = [];
    this.deplus = { ...this.deplus, uAttendu: this.vide.texs[0], uMemoire: this.memoire }; for (const g of this.gains) this.neutre(g); G.effacer(this.alpha); this.personne(); this.absent = 0; this.lumGain = 0;
    this.place = null; this.suivi.retenir(this.fondB, cam, this.plans()); this.photographier(null); return this.completer();
  }
  /** Oublie où l'on croyait voir quelqu'un. */
  personne() { for (const t of [...this.stable, ...this.region, this.tas]) this.G.effacer(t); this.avantCas = null; }
  /** Ce qui sépare deux places de la caméra : déplacement, en parts de la distance du mur, et rotation. */
  separe(a, b) { const { R, t } = relatif(a, b); return Math.hypot(...t) / this.cam.oeil[2] + 0.6 * Math.hypot(...angle(R)); }
  /** Garde l'image du moment comme référence, sans les gens, dès que la caméra s'est assez écartée des autres. s : réglages de l'image ; null : la pièce vide. */
  photographier(s) {
    const { G, p, photos } = this, ici = this.suivi.lisse, { l, h } = this.basse; if (s) { const E = photos.map((f) => this.separe(f.pose, ici)), e = Math.min(...E), v = this.suivi.vitesse, i = E.indexOf(e), f = photos[i]; if (v > (e > 0.07 ? 9 : 4)) return; if (e < 0.022) { if (!i || this.secondes() - f.date < 1 || f.doute.reduce((a, b) => a + b, 0) < 2.5 * GX * GY) return; this.libres.push(photos.splice(i, 1)[0].T); } }
    if (photos.length >= PHOTOTHEQUE) this.libres.push(photos.splice(this.superflue(), 1)[0].T);
    const T = this.libres.pop() || G.rendu(l, h, "rgba16f", { mips: true }), f = { T, pose: ici, date: this.secondes(), doute: s ? photos.at(-1).doute : new Uint8Array(GX * GY), numero: (this.numero = (this.numero || 0) + 1) }; if (s) G.passe(p.photo, { ...s, uInstant: this.instant() }, T); else G.passe(p.logs, { uT: this.fondB }, T); G.mips(T); photos.push(f);
    if (s) { G.passe(p.doutes, { uT: T }, this.petitD); this.lire(this.petitD, GX, GY).then((d) => { [f.doute, f.neuf] = [0, 1].map((k) => Uint8Array.from({ length: GX * GY }, (_, i) => d[4 * i + k])); }, () => {}); }
  }
  /** La photo dont on se passe le mieux : chaque endroit de la pièce qu'elle montre sûrement, une autre le montre aussi, prise presque du même point. */
  superflue() {
    const { photos, cam } = this, { L, H, avance } = cam, z = cam.oeil[2]; if (this.reperesDe !== cam) { this.reperesDe = cam; const P = (this.reperes = []); for (let i = 0; i < 8; i++) for (let j = 0; j < 5; j++) P.push([((i + 0.5) * L) / 8, ((j + 0.5) * H) / 5, -avance]); for (let i = 0; i < 5; i++) for (let j = 0; j < 4; j++) { const p = -avance + (j + 0.5) * 0.2 * (z + avance), u = (i + 0.5) / 5; P.push([u * L, 0, p], [u * L, H, p], [0, u * H, p], [L, u * H, p]); } }
    const V = photos.map((f) => { const M = (f.vp ||= mul(cam.proj, versVue(f.pose))); return this.reperes.map(([X, Y, Z]) => { const q = M[3] * X + M[7] * Y + M[11] * Z + M[15], x = 0.5 + (0.5 * (M[0] * X + M[4] * Y + M[8] * Z + M[12])) / q, y = 0.5 + (0.5 * (M[1] * X + M[5] * Y + M[9] * Z + M[13])) / q; return q > 0.05 && x > 0.02 && y > 0.02 && x < 0.98 && y < 0.98 && f.doute[((y * GY) | 0) * GX + ((x * GX) | 0)] < 60; }); });
    let m = Infinity, pire = 1; for (let i = 1; i < photos.length - 3; i++) { const E = photos.map((f) => this.separe(photos[i].pose, f.pose)); let s = 0; for (let p = 0; p < this.reperes.length; p++) if (V[i][p]) { let e = 0.4; for (let j = 0; j < photos.length; j++) if (j !== i && V[j][p] && E[j] < e) e = E[j]; s += e; } if (s < m) { m = s; pire = i; } } return pire;
  }
  /** Secondes écoulées, telles que les photos les retiennent. */
  instant() { return 0.5 + (this.secondes() % 600); }
  secondes() { return performance.now() / 1000; }
  /** Trois photos : la plus proche d'ici, puis celles qui montrent à coup sûr ce que les autres cachent ou ne voient pas. */
  proches(c) {
    const { photos, cam } = this, ici = this.suivi.lisse, n = 16 * 9, P = new Float32Array(3 * n), o = c.uOeil, D = cam.oeil[2];
    for (let i = 0; i < n; i++) { const u = ((i % 16) + 0.5) / 8 - 1, v = (((i / 16) | 0) + 0.5) / 4.5 - 1, d = [0, 1, 2].map((k) => c.uR0[k] + u * c.uRx[k] + v * c.uRy[k]); let t = d[2] < -1e-5 ? (-cam.avance - o[2]) / d[2] : 99; for (const [k, m] of [[0, cam.L], [1, cam.H]]) { const s = d[k] > 1e-5 ? (m - o[k]) / d[k] : d[k] < -1e-5 ? -o[k] / d[k] : 99; if (s > 0 && s < t) t = s; } for (let k = 0; k < 3; k++) P[3 * i + k] = o[k] + t * d[k]; }
    const l = []; for (const f of photos) {
      const { R, t } = relatif(f.pose, ici), g = Math.hypot(...t) / D, e = g + 0.6 * Math.hypot(...angle(R)); if (e > 1.2) continue; const M = (f.vp ||= mul(cam.proj, versVue(f.pose))), w = 1 / (1 + (e / 0.3) ** 2), v = new Float32Array(n), jeune = f.neuf && this.secondes() - f.date < 1;
      for (let i = 0, j = 0; i < n; i++, j += 3) { const X = P[j], Y = P[j + 1], Z = P[j + 2], q = M[3] * X + M[7] * Y + M[11] * Z + M[15]; if (q < 0.05) continue; const x = 0.5 + (0.5 * (M[0] * X + M[4] * Y + M[8] * Z + M[12])) / q, y = 0.5 + (0.5 * (M[1] * X + M[5] * Y + M[9] * Z + M[13])) / q; if (x < 0.02 || y < 0.02 || x > 0.98 || y > 0.98) continue; const c = ((y * GY) | 0) * GX + ((x * GX) | 0); v[i] = w * (1 - f.doute[c] / 255) * (jeune ? 1 - (0.6 * f.neuf[c]) / 255 : 1); } l.push({ f, e, g, v });
    }
    const vu = new Float32Array(n), choix = [], avant = this.choix || []; while (choix.length < 3 && l.length) {
      let m = -9, q = 0; l.forEach((x, k) => { let s; if (!choix.length) s = -x.e + (x.f === avant[0] ? 0.012 : 0); else { s = (avant.includes(x.f) ? 0.03 * n : 0) + (0.02 * n) / (1 + x.e / 0.05); for (let i = 0; i < n; i++) if (x.v[i] > vu[i]) s += x.v[i] - vu[i]; } if (s > m) { m = s; q = k; } });
      const [x] = l.splice(q, 1); choix.push(x); for (let i = 0; i < n; i++) vu[i] = Math.max(vu[i], x.v[i]);
    }
    // une fois choisies, la deuxième et la troisième gardent leur rang d'une image à l'autre
    if (choix[2] && (choix[1].f === avant[2] || choix[2].f === avant[1])) [choix[1], choix[2]] = [choix[2], choix[1]];
    this.choix = choix.map((x) => x.f); const T = [0, 1, 2].map((i) => (choix[i]?.f || photos[0]).T), vp = [0, 1, 2].flatMap((i) => choix[i]?.f.vp || new Array(16).fill(0)); return { uP0: T[0], uP1: T[1], uP2: T[2], uVPk: vp, uCouches: [0, 1, 2].map((i) => choix[i]?.f.numero ?? -1), uPoids: [0, 1, 2].map((i) => (choix[i] ? Math.max(0, Math.min(1, (0.12 - choix[i].g) / 0.06)) : 0)), uAges: [0, 1, 2].map((i) => (choix[i] ? (choix[i].f === photos[0] ? 999 : this.secondes() - choix[i].f.date) : 0)) };
  }
  /** Les plans de la pièce, pour le suivi : le vrai mur, derrière le cadre s'il a été avancé, puis le sol, le plafond et les côtés. */
  plans() { const { cam } = this; return [[0, 0, 1, -cam.avance], [0, 1, 0, 0], [0, 1, 0, cam.H], [1, 0, 0, 0], [1, 0, 0, cam.L], [0, 0, 1, cam.oeil[2] + 1.5]]; }
  /** Ce que la caméra fait pendant qu'elle lit l'image s'ajoute aux réglages communs. */
  communs(im) { return { ...super.communs(im), uTour: im.tour || RIEN, uGlisse: im.glisse || RIEN, uLecture: this.basse.h > this.basse.l ? [1, 0] : [0, 1] }; }
  /** La pièce vide en petit, première ligne en haut, en gris et en couleurs, pour y lire les lignes droites. */
  async petite() {
    const { l, h } = this.basse, d = (this.G.passe(this.p.copie, { uT: this.fondB }, this.a[0]), await this.lire(this.a[0], l, h)), gris = new Float32Array(l * h), rgb = new Uint8Array(3 * l * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < l; x++) { const k = 4 * ((h - 1 - y) * l + x), m = y * l + x; for (let q = 0; q < 3; q++) rgb[3 * m + q] = d[k + q]; gris[m] = 0.3 * d[k] + 0.59 * d[k + 1] + 0.11 * d[k + 2]; } return { gris, rgb, l, h };
  }
  /** Images de la pièce vide terminées : fixe le fond, lignes droites redressées, et rend la mémoire de l'apprentissage. */
  async retenir() {
    const { G, p, basse } = this, [a] = this.essais; G.passe(p.retenir, { uA: a.texs[0], uB: a.texs[1] }, this.fond); G.mips(this.fond); this.optique = await this.objectif();
    if (this.optique.c) { this.lentille = lentille(this.optique.c, this.fond.h / this.fond.l); for (const [n, o] of [["fond", { mips: true }], ["bruit", {}]]) { const v = this[n], t = G.rendu(v.l, v.h, "rgba16f", o); G.passe(p.droit, { uT: v, uLentille: this.lentille }, t); G.liberer(v); this[n] = t; } G.mips(this.fond); }
    G.passe(p.fondB, { uImage: this.fond, uBruitS: this.bruit, uPasImage: [0.25 / basse.l, 0.25 / basse.h], uPasB: [1 / basse.l, 1 / basse.h] }, this.fondB); G.passe(p.logs, { uT: this.fondB }, this.logB); G.liberer(...this.essais); this.essais = null;
  }
  /** De combien l'objectif courbe les lignes droites de la pièce. */
  async objectif() {
    const { G, fond } = this, l = Math.min(960, fond.l), h = Math.round((l * fond.h) / fond.l), t = G.rendu(l, h, "rgba8"); G.passe(this.p.copie, { uT: fond }, t); const d = await this.lire(t, l, h), gris = new Float32Array(l * h); G.liberer(t);
    for (let y = 0; y < h; y++) for (let x = 0; x < l; x++) { const k = 4 * ((h - 1 - y) * l + x); gris[y * l + x] = 0.3 * d[k] + 0.59 * d[k + 1] + 0.11 * d[k + 2]; } return courbure(gris, l, h);
  }
  /** L'image de la caméra, telle qu'un objectif parfait l'aurait vue. Tout le reste travaille sur elle. */
  redresser(tex) { if (!this.lentille) return tex; const { G } = this; this.droite ||= G.rendu(tex.l, tex.h, "rgba8"); G.passe(this.p.droit, { uT: tex, uLentille: this.lentille }, this.droite); return this.droite; }

  /** Montre le fond, ou n'importe quelle image, sans rien changer. */
  montrer(t, cible, vp) { this.G.passe(this.p.copie, { uT: t }, cible, vp); }

  async recolter() {
    const faces = []; for (let f = 0; f < 5; f++) faces.push(await this.lire(this.resoudre(f), this.net.l, this.net.h));
    this.alleger(); const { reculs, T, TD, R, ze } = this.finesse; return { T, TD, R, faces, rejets: null, relief: null, second: null, L: this.L, H: this.H, zs: this.zs, ze, marge: 0.02, reculs, cadre: { avance: this.cam.avance, point: this.finesses() } };
  }

  /** Sur chaque surface, en 64 endroits le long de la coupe : profondeur (m) que couvre un point de l'image. */
  finesses() {
    const { cam, L, H, fond } = this, VP = mul(cam.proj, cam.vue), voir = (p) => { const v = [0, 1, 3].map((i) => VP[i] * p[0] + VP[4 + i] * p[1] + VP[8 + i] * p[2] + VP[12 + i]); return [(v[0] / v[2]) * 0.5 * fond.l, (v[1] / v[2]) * 0.5 * fond.h]; };
    return [0, 1, 2, 3, 4].map((f) => Array.from({ length: 64 }, (_, s) => { const t = (s + 0.5) / 64, P = (z) => (f < 3 ? [t * L, f === 2 ? H : 0, z] : [f === 4 ? L : 0, t * H, z]), a = voir(P(0)), b = voir(P(0.05)); return f ? Math.min(0.06, 0.05 / Math.max(0.1, Math.hypot(a[0] - b[0], a[1] - b[1]))) : 0; }));
  }

  analyser(im, c) {
    // perdue depuis longtemps, la caméra montre la vraie pièce : rien à calculer. De retour, elle voit d'ailleurs : ce qu'on croyait devant ne vaut plus rien
    const absent = this.absent; this.absent = this.suivi.perdu; if (this.absent > 20) return; if (!this.absent && absent > 4) this.personne();
    const neuve = this.suivi.R.lumiere, eclat = Math.exp(neuve - this.lumGain);
    [this.logI, this.logA] = [this.logA, this.logI]; const { G, p, basse, a, cam } = this, { gl } = G, g = this.gains[this.gi], n = this.gains[1 - this.gi], s = { uBasse: basse, uBasseAvant: this.basseAvant, uAttendu: this.vide.texs[0], uConnu: this.vide.texs[1], uGainI: g.texs[0], uGainB: g.texs[1], uLogI: this.logI, uPasB: [1 / basse.l, 1 / basse.h], uEclat: eclat };
    const { bouge, vitesse, perdu } = this.suivi, flou = Math.min(3, Math.max(0, Math.log2(Math.max(1, vitesse) / 3))), k = { ...c, ...s, ...this.proches(c), uAvance: cam.avance, uFlou: flou, uInstant: this.instant() }, mobile = Math.min(1, bouge * 1.5);
    G.passe(p.logs, { uT: basse }, this.logI); G.mips(this.logI); const [neuf, vieux] = this.cases, av = this.avantCas; this.tic = ((this.tic || 0) + 1) % 9000;
    G.passe(p.chercher, { ...k, uCas0: vieux.texs[0], uCas1: vieux.texs[1], uRegion: this.region[1], uVPa: av?.vp || c.uVP, uCouchesA: av?.couches || [-1, -1, -1], uTic: this.tic }, neuf); this.avantCas = { vp: c.uVP, couches: k.uCouches }; this.cases.reverse(); G.passe(p.attendu, { ...k, uCas0: neuf.texs[0], uCas1: neuf.texs[1], uRegion: this.region[1], uTas: this.tas }, this.vide);
    G.passe(p.personne, { ...s, uFlou: flou, uBouge: bouge, uProfond: this.profond, uBruyant: this.bruyant }, a[1]); G.passe(p.prolonger, { ...s, uLogA: this.logA, uAlpha: a[1], uPasse: this.stable[1] }, a[0]); G.passe(p.maxi, { uAlpha: a[0], uBrut: true }, this.m1); G.passe(p.maxi, { uAlpha: this.m1, uBrut: false }, this.m2);
    G.passe(p.tasser, { ...s, uAlpha: a[0] }, this.tas); G.passe(p.graines, { ...s, uAlpha: this.tas, uPasse: this.region[1] }, this.graines); G.passe(p.region, { ...s, uAlpha: this.graines }, this.region[0]); this.region.reverse();
    G.passe(p.entoure, { ...s, uM1: this.m1, uM2: this.m2 }, this.tourB); G.passe(p.combler, { ...s, uAlpha: a[0], uEnclos: this.tourB, uRegion: this.region[1], uBouge: bouge, uMobile: mobile }, a[1]);
    G.passe(p.contour, { ...s, uAlpha: a[1], uEcart: 2 }, a[0]); G.passe(p.contour, { ...s, uAlpha: a[0], uEcart: 1 }, a[1]);
    G.passe(p.stable, { ...s, uAlpha: a[1], uPasse: this.stable[1] }, this.stable[0]); this.stable.reverse();
    G.passe(p.elargir, { ...s, uAlpha: this.stable[1] }, this.alpha);
    // place incertaine, ou tout juste retrouvée, sans savoir encore à quelle vitesse la caméra bouge : cette image n'apprend rien, la suivante repartira de la dernière qui était sûre
    if (perdu || absent) { for (const t of [this.cases, this.region, this.stable]) t.reverse(); this.avantCas = av; [this.logI, this.logA] = [this.logA, this.logI]; return; }
    G.passe(p.gain, { ...s, uAlpha: this.alpha, uSur: a[1] }, n); n.texs.forEach((t) => G.mips(t)); this.gi = 1 - this.gi; this.lumGain = neuve; this.resumer(s);
    this.photographier({ ...s, uAlpha: this.alpha, uGainI: n.texs[0], uGainB: n.texs[1], uEclat: 1 });      // une image floue n'efface pas le souvenir net qu'on a du mur
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); G.passe(p.memoire, { ...c, ...this.deplus, uImage: im.tex, uAlpha: this.alpha, uConnu: s.uConnu, uGainI: n.texs[0], uGainB: n.texs[1], uPart: (0.12 + 0.6 * Math.min(1, vitesse / 2)) * Math.min(1, (4 / vitesse) ** 2), uNeuve: false }, this.memoire); gl.disable(gl.BLEND);
  }

  /** Depuis combien d'images ne sait-on plus où l'on est ? */
  get perdue() { return this.suivi.perdu; }
  /** im : { tex, l, h, t } ; d'où la caméra regarde se mesure sur cette image même. */
  rendre(im, cible, o) {
    const { cam } = this; if (!this.pret) return super.rendre({ ...im, vue: cam?.vue || identite(), proj: cam?.proj || identite() }, cible, o);
    if (im.neuve !== false) { this.preparerImage(im, {}); this.place = this.suivi.suivre(this.basse); }
    return super.rendre({ ...im, reduite: true, ...(this.place || cam) }, cible, o);
  }
}
