// Programmes de la carte graphique. Repère de la pièce : x à droite, y en haut, z vers la personne ;
// l'ancien mur est en z = 0, le mur poussé en z = -recul.
// Surfaces : 0 mur du fond, 1 sol, 2 plafond, 3 côté gauche, 4 côté droit.

export const TETE = `#version 300 es
precision highp float; precision highp int; precision highp sampler2D; precision highp sampler2DArray;
in vec2 vUV; in vec3 vRayon;
uniform mat4 uVP; uniform vec3 uOeil; uniform vec4 uPiece;   // L, H, profondeur relevée, prolongement
uniform vec3 uTour, uGlisse; uniform vec2 uLecture;           // la caméra tourne et se déplace pendant que son capteur lit l'image : du haut vers le bas, ou d'un côté à l'autre si on tient le téléphone debout
vec3 oeil, regard;                                            // d'où part le regard de ce point de l'image, et vers où
void viser() { float t = dot(uLecture, 0.5 - vUV); regard = vRayon - t * cross(uTour, vRayon); oeil = uOeil - t * uGlisse; }
#define lu(t, p) textureLod(t, p, 0.0)      // lecture directe : sans finesse à estimer, la carte saute vraiment les branches inutiles
vec3 lin(vec3 c) { return pow(max(c, 0.0), vec3(2.2)); }
vec3 gam(vec3 c) { return pow(max(c, 0.0), vec3(1.0 / 2.2)); }
float mx(vec3 v) { return max(v.x, max(v.y, v.z)); }
vec3 projeter(vec3 P) {
  vec4 c = uVP * vec4(P, 1.0); if (dot(uTour, uTour) + dot(uGlisse, uGlisse) > 0.0) { vec3 d = cross(uTour, P - uOeil) + uGlisse; for (int i = 0; i < 2; i++) c = uVP * vec4(P - 0.5 * dot(uLecture, clamp(c.xy / max(c.w, 1e-4), -1.5, 1.5)) * d, 1.0); }
  return vec3(c.xy / max(c.w, 1e-4) * 0.5 + 0.5, c.w);
}
bool dedans(vec2 q, float b) { return q.x > b && q.y > b && q.x < 1.0 - b && q.y < 1.0 - b; }

// Distance (le long de l'axe de la caméra) jusqu'à la boîte dont le fond est en zf.
float boite(vec3 o, vec3 r, float zf, out int f) {
  float t = 1e4, s; f = -1;
  if (r.z < -1e-5) { t = (zf - o.z) / r.z; f = 0; }
  if (r.y < -1e-5) { s = -o.y / r.y; if (s > 0.0 && s < t) { t = s; f = 1; } }
  if (r.y > 1e-5) { s = (uPiece.y - o.y) / r.y; if (s > 0.0 && s < t) { t = s; f = 2; } }
  if (r.x < -1e-5) { s = -o.x / r.x; if (s > 0.0 && s < t) { t = s; f = 3; } }
  if (r.x > 1e-5) { s = (uPiece.x - o.x) / r.x; if (s > 0.0 && s < t) { t = s; f = 4; } }
  return t;
}
vec3 normale(int f) { return f == 0 ? vec3(0, 0, 1) : f == 1 ? vec3(0, 1, 0) : f == 2 ? vec3(0, -1, 0) : f == 3 ? vec3(1, 0, 0) : vec3(-1, 0, 0); }
vec2 uvReleve(int f, vec3 P) {
  float z = P.z / uPiece.z;
  return f == 0 ? P.xy / uPiece.xy : f < 3 ? vec2(P.x / uPiece.x, z) : vec2(z, P.y / uPiece.y);
}
vec2 uvDetail(int f, vec3 P) {
  float z = (P.z + uPiece.w) / (uPiece.z + uPiece.w);
  return f == 0 ? P.xy / uPiece.xy : f < 3 ? vec2(P.x / uPiece.x, z) : vec2(z, P.y / uPiece.y);
}
float hache(vec3 p) { p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
`;

export const PLAQUE = `
uniform sampler2DArray uDetail, uOmbre;
uniform sampler2D uGainI, uGainB;
vec3 detail(int f, vec3 P, vec3 Px, vec3 Py) {
  vec2 a = uvDetail(f, P); vec3 d = textureGrad(uDetail, vec3(a, float(f)), uvDetail(f, P + Px) - a, uvDetail(f, P + Py) - a).rgb; return d * d * 4.0;
}
// Couleur propre d'une surface d'origine, telle que relevée.
vec3 plaque(int f, vec3 P, vec3 Px, vec3 Py) { return detail(f, P, Px, Py) * lu(uOmbre, vec3(uvReleve(f, P), float(f))).rgb; }
// Rapport entre la lumière du moment et celle du relevé (exposition, nuage, lampe allumée).
vec3 gain(vec2 q) {
  vec4 i = textureLod(uGainI, q, 2.5), b = textureLod(uGainB, q, 2.5), I = textureLod(uGainI, vec2(0.5), 8.0), B = textureLod(uGainB, vec2(0.5), 8.0);
  return clamp((i.rgb + 0.05 * I.rgb + 1e-5) / (b.rgb + 0.05 * B.rgb + 1e-5), 0.2, 5.0);
}
// Déplacement sur la surface quand on avance d'un point à l'écran.
uniform vec3 uRx, uRy; uniform vec2 uPas;
void ecarts(int f, vec3 r, float t, out vec3 Px, out vec3 Py) {
  vec3 n = normale(f), dx = uRx * uPas.x, dy = uRy * uPas.y; float d = dot(n, r);
  Px = t * (dx - r * dot(n, dx) / d); Py = t * (dy - r * dot(n, dy) / d);
}
`;

export const PROFONDEUR = TETE + `
uniform sampler2D uBrut; uniform mat4 uUVProf; uniform vec2 uDimProf; uniform float uEchelle; out vec4 sortie;
float lire(ivec2 p) { vec4 v = texelFetch(uBrut, clamp(p, ivec2(0), ivec2(uDimProf) - 1), 0); return (v.r + v.g * 256.0) * 255.0 * uEchelle; }
void main() {
  vec2 st = (uUVProf * vec4(vUV.x, 1.0 - vUV.y, 0.0, 1.0)).xy * uDimProf - 0.5; ivec2 i = ivec2(floor(st)); vec2 f = fract(st);
  float s = 0.0, z = 0.0, a = 1e3, b = 0.0;
  for (int k = 0; k < 4; k++) { ivec2 o = ivec2(k & 1, k >> 1); float d = lire(i + o), w = (o.x == 1 ? f.x : 1.0 - f.x) * (o.y == 1 ? f.y : 1.0 - f.y); if (d > 0.05) { s += w; z += w * d; } }
  for (int y = -2; y <= 2; y++) for (int x = -2; x <= 2; x++) { if (abs(x) + abs(y) > 3) continue; float d = lire(ivec2(round(st)) + ivec2(x, y)); if (d > 0.05) { a = min(a, d); b = max(b, d); } }
  z = s > 0.0 ? z / s : 50.0; sortie = vec4(z, min(a, z), max(b, z), s);
}`;

// Distance des objets, pour l'eau. Le téléphone la mesure grossièrement et ses bords bavent sur ce qu'il y a derrière. On garde donc
// le contour trouvé dans l'image et on ne moyenne que des points de l'objet, de même couleur et loin d'un bord ; l'inverse de la distance
// varie comme un plan sur une surface plate, d'où l'ajustement d'un petit plan. Puis on fait la moyenne avec les images précédentes,
// replacées dans la vue actuelle : la ligne d'eau ne tremble pas sur les meubles et ne déborde pas autour d'eux.
export const APAISER = TETE + `
uniform sampler2D uProf, uBasse, uAlpha, uAvant; uniform mat4 uVPa; out vec4 sortie;
void main() {
  vec4 z = texture(uProf, vUV); vec3 I = texture(uBasse, vUV).rgb; vec2 e = 1.0 / vec2(textureSize(uProf, 0));
  float s = 1e-4, y0 = 1e-4 / z.r; vec2 so = vec2(0.0), sy = vec2(0.0); vec3 oo = vec3(0.0);
  for (int j = -2; j <= 2; j++) for (int i = -2; i <= 2; i++) {
    vec2 o = vec2(i, j) * 1.7, u = vUV + o * e; vec4 v = texture(uProf, u); vec3 d = texture(uBasse, u).rgb - I; float a = texture(uAlpha, u).r, b = (v.b - v.g) / (0.12 * v.r); b = exp(-b * b); float y = 1.0 / max(mix(v.r, v.g, 0.6 * (1.0 - b)), 0.1);      // b : loin d'un bord, mesure sûre ; près d'un bord, plutôt la distance de l'objet que celle de ce qui est derrière
    float w = exp(-dot(o, o) * 0.07) * (0.05 + exp(-dot(d, d) / 0.02)) * (0.0004 + a * a) * (0.002 + b); s += w; y0 += w * y; so += w * o; sy += w * y * o; oo += w * vec3(o * o, o.x * o.y);
  }
  float y = y0 / s; vec2 c0 = so / s, g = sy / s - c0 * y; vec3 C = oo / s - vec3(c0 * c0, c0.x * c0.y); C.xy += 0.6; float D = C.x * C.y - C.z * C.z;      // petit plan, retenu quand les points manquent
  y -= dot(vec2(C.y * g.x - C.z * g.y, C.x * g.y - C.z * g.x) / D, c0); float m = clamp(1.0 / max(y, 0.02), 0.8 * z.g, 1.1 * z.b);
  vec4 c = uVPa * vec4(uOeil + vRayon * m, 1.0); vec2 q = c.xy / c.w * 0.5 + 0.5;
  if (c.w > 0.2 && all(greaterThan(q, vec2(0.004))) && all(lessThan(q, vec2(0.996)))) { float v = texture(uAvant, q).r, d = v - c.w; m += v > 0.05 ? 0.9 * (1.0 - smoothstep(0.04, 0.09, abs(d) / c.w)) * d : 0.0; }
  sortie = vec4(m, m, z.b, z.a);
}`;

// Où y a-t-il un objet, en gros ? Une case vaut huit points de large et déborde d'une case : l'eau sait d'un coup d'œil où chercher.
export const PRESENCE = TETE + `
uniform sampler2D uAlpha; uniform vec2 uPasB; out vec4 sortie;
void main() { float m = 0.0; for (int j = -3; j <= 3; j++) for (int i = -3; i <= 3; i++) m = max(m, lu(uAlpha, vUV + vec2(i, j) * 3.7 * uPasB).g); sortie = vec4(m); }`;

export const REDUIRE = TETE + `
uniform sampler2D uImage; uniform vec2 uPasImage; out vec4 sortie;
void main() { vec2 d = uPasImage; sortie = 0.25 * (texture(uImage, vUV + d * vec2(-1, -1)) + texture(uImage, vUV + d * vec2(1, -1)) + texture(uImage, vUV + d * vec2(-1, 1)) + texture(uImage, vUV + d * vec2(1, 1))); }`;

// Exposition pendant le relevé : rapport entre l'image du moment et ce qui est déjà relevé.
export const EXPOSITION = TETE + `
uniform sampler2D uBasse, uProf; uniform sampler2DArray uEtatA; layout(location=0) out vec4 s0; layout(location=1) out vec4 s1;
void main() {
  s0 = s1 = vec4(0.0); int f; float Z = boite(uOeil, vRayon, 0.0, f); vec3 P = uOeil + vRayon * Z; if (f < 0 || P.z > uPiece.z) return;
  vec4 A = texture(uEtatA, vec3(uvReleve(f, P), float(f))); if (A.a < 0.3) return; if (abs(Z - texture(uProf, vUV).r) / Z > 0.06) return;
  vec3 I = lin(texture(uBasse, vUV).rgb), d = log((I + 0.02) / (A.rgb + 0.02)); d -= (d.r + d.g + d.b) / 3.0; float w = exp(-dot(d, d) / 0.05) * (1.0 - smoothstep(0.75, 0.95, mx(I)));
  s0 = vec4(I * w, w); s1 = vec4(A.rgb * w, w);
}`;

// Relevé : chaque point d'une surface va chercher sa couleur dans l'image, si rien ne le cache.
// Il retient deux couleurs candidates et leur poids ; la plus souvent vue l'emporte. Une feuille, un pied de lampe
// ou un passant changent de place d'une image à l'autre : ils perdent.
export const RELEVER = TETE + `
uniform int uFace; uniform sampler2D uImage, uProf, uExpI, uExpB; uniform sampler2DArray uEtatA, uEtatB;
layout(location=0) out vec4 s0; layout(location=1) out vec4 s1;
void main() {
  vec3 P = uFace == 0 ? vec3(vUV * uPiece.xy, 0.0) : uFace < 3 ? vec3(vUV.x * uPiece.x, uFace == 1 ? 0.0 : uPiece.y, vUV.y * uPiece.z) : vec3(uFace == 3 ? 0.0 : uPiece.x, vUV.y * uPiece.y, vUV.x * uPiece.z);
  vec3 q = projeter(P); bool hors = q.z < 0.25 || !dedans(q.xy, 0.012);
#ifdef REJET
  if (hors) discard; vec4 z = texture(uProf, q.xy); float e = (q.z - z.r) / q.z;
  vec3 I = lin(texture(uImage, q.xy).rgb); float r = smoothstep(0.06, 0.10, e);
  // la distance bave sur le mur au ras d'un meuble : la couleur du meuble ne se prend qu'à l'intérieur, sinon l'ombre du mur passerait pour lui
  float n = r * (0.002 + smoothstep(0.03, 0.06, (q.z - z.b) / q.z)); s0 = vec4(I * n, n); s1 = vec4(1.0, clamp(e, -0.1, 0.3), clamp(q.z - z.r, -0.25, 1.0), r);   // le relief moyen, sur toutes les vues, est bien plus sûr que chaque vue
#else
  ivec3 k = ivec3(gl_FragCoord.xy, uFace); vec4 A = texelFetch(uEtatA, k, 0), B = texelFetch(uEtatB, k, 0); s0 = A; s1 = B; if (hors) return;
  vec4 z = texture(uProf, q.xy); float e = (q.z - z.r) / q.z, bord = (q.z - z.g) / q.z;
  float a = (1.0 - smoothstep(0.045, 0.075, e)) * (1.0 - 0.97 * smoothstep(0.05, 0.09, bord));
  vec3 v = P - uOeil; float w = a * clamp(abs(dot(normalize(v), normale(uFace))) * 3.0, 0.05, 1.0) * min(1.0, 3.0 / q.z); if (w < 0.002) return;
  vec3 x = textureLod(uExpI, vec2(0.5), 8.0).rgb, y = textureLod(uExpB, vec2(0.5), 8.0).rgb, I = lin(texture(uImage, q.xy).rgb) / clamp((x + 1e-4) / (y + 1e-4), 0.25, 4.0);
  vec3 dA = log((I + 0.02) / (A.rgb + 0.02)), dB = log((I + 0.02) / (B.rgb + 0.02));
  if (A.a < 1e-3 || dot(dA, dA) < 0.05) { A.rgb += (I - A.rgb) * w / (A.a + w); A.a = min(A.a + w, 40.0); }
  else if (B.a < 1e-3 || dot(dB, dB) < 0.05) { B.rgb += (I - B.rgb) * w / (B.a + w); B.a = min(B.a + w, 40.0); }
  else { B.a -= w; if (B.a < 0.0) B = vec4(I, w); }
  s0 = B.a > A.a ? B : A; s1 = B.a > A.a ? A : B;
#endif
}`;

export const RESOUDRE = TETE + `
uniform sampler2DArray uSomme, uTotal, uAutre; uniform int uFace; uniform bool uRelief; out vec4 sortie;
void main() {
  vec4 s = texture(uSomme, vec3(vUV, float(uFace))); vec3 b = vec3(hache(vec3(gl_FragCoord.xy, 1.0)), hache(vec3(gl_FragCoord.xy, 2.0)), hache(vec3(gl_FragCoord.xy, 3.0))) - 0.5;
#ifdef REJET
  vec4 t = texture(uTotal, vec3(vUV, float(uFace))); sortie = uRelief ? vec4(t.g / max(t.r, 1e-4) * 2.5 + 0.25, t.b / max(t.r, 1e-4) * 0.8 + 0.2, s.a / max(t.r, 1e-4), 1.0) : vec4(gam(s.rgb / max(s.a, 1e-4)), t.r > 0.0 ? t.a / t.r : 0.0);
#else
  sortie = vec4(gam(s.rgb) + b / 255.0, s.a > 0.01 ? 0.5 + 0.5 * s.a / (s.a + texture(uAutre, vec3(vUV, float(uFace))).a) : 0.0);   // 1 : toujours la même couleur ; 0.75 : une autre aussi souvent
#endif
}`;

// Silhouettes : ce point montre-t-il un objet (1) ou une surface de la pièce (0) ?
export const SILHOUETTE = TETE + PLAQUE + `
uniform sampler2D uBasse, uProf, uVoile, uFixe; uniform sampler2DArray uEtatA, uEtatB; out vec4 sortie;
// Voit-on bien, à cet endroit, la pièce telle qu'elle a été relevée ? (Hors de l'image, on ne sait pas : l'autre côté du coin décide.)
float propre(int f, vec3 Q, vec3 G) {
  vec3 q = projeter(Q); if (q.z < 0.1 || !dedans(q.xy, 0.0)) return 1.0; vec3 d = textureLod(uDetail, vec3(uvDetail(f, Q), float(f)), 3.0).rgb;
  return 1.0 - smoothstep(0.25, 0.5, length(log(lin(texture(uBasse, q.xy).rgb) + 0.025) - log(d * d * 4.0 * texture(uOmbre, vec3(uvReleve(f, Q), float(f))).rgb * G + 0.025)));
}
void main() {
  vec3 I = lin(texture(uBasse, vUV).rgb), r = vRayon; int f; float Z = boite(uOeil, r, 0.0, f); vec3 P = uOeil + r * Z;
  if (f < 0 || P.z > uPiece.z) { vec4 z = texture(uProf, vUV); float e = f < 0 ? 1.0 : smoothstep(0.05, 0.10, (Z - z.r) / Z); sortie = vec4(e, 0.5, 0.0, 1.0); return; }
  vec3 Px, Py; ecarts(f, r, Z, Px, Py);
  vec4 z = texture(uProf, vUV); float devant = smoothstep(0.05, 0.10, (Z - z.r) / Z), sur = smoothstep(0.05, 0.10, (Z - z.b) / Z);
  // la couleur du point tient-elle entre les couleurs de la surface propre alentour ? (tolère flou et décalage)
  vec3 G = gain(vUV), bas = vec3(9.0), haut = vec3(-9.0), J = log(I + 0.025), Jt = J - (J.r + J.g + J.b) / 3.0; float teinte = 9.0;
  for (int j = -2; j <= 2; j++) for (int i = -2; i <= 2; i++) {
    if (abs(i) + abs(j) > 2) continue; vec3 rk = r + float(i) * uRx * uPas.x + float(j) * uRy * uPas.y, Qx, Qy; int g; float t = boite(uOeil, rk, 0.0, g); ecarts(g, rk, t, Qx, Qy);
    vec3 b = log(plaque(g, uOeil + rk * t, 0.6 * Qx, 0.6 * Qy) * G + 0.025); bas = min(bas, b); haut = max(haut, b); teinte = min(teinte, length(Jt - b + (b.r + b.g + b.b) / 3.0));
  }
  // au ras d'un coin de la pièce, un joint sombre est normal
  vec3 e = vec3(min(P.x, uPiece.x - P.x), min(P.y, uPiece.y - P.y), P.z); float coin = 0.9 * (1.0 - devant) * (1.0 - smoothstep(0.015, 0.05, f == 0 ? min(e.x, e.y) : f < 3 ? min(e.x, e.z) : min(e.y, e.z)));
  vec3 m = 0.5 * (haut - bas) + 0.015 + 0.5 * coin, D = J - clamp(J, bas - coin - m, haut + m); float doute = smoothstep(0.1, 0.3, length(J - clamp(J, bas - m + 0.5 * coin, haut + m)) - length(D));
  float l = (D.r + D.g + D.b) / 3.0, c = length(D - l), ecart = length(D);
  // à l'ombre, une surface garde les proportions de ses couleurs ; pour une teinte vive et sombre (porte bleue), l'écart ci-dessus les exagère
  vec3 N = max(exp(0.5 * (bas + haut)) - 0.025, 1e-3); float part = clamp(dot(I, N) / dot(N, N), 0.25, 1.1), reste = 1.73 * length(I - part * N) / (part * length(N) + 0.03); c = min(c, reste); teinte = min(teinte, reste);
  float vu = texture(uDetail, vec3(uvDetail(f, P), float(f))).a;
  // une ombre portée assombrit sans changer la teinte : elle appartient à la surface
  float couleur = max(max(smoothstep(0.10, 0.20, c), smoothstep(0.75, 1.10, -l)), smoothstep(0.35, 0.70, l));
  couleur = max(couleur, smoothstep(mix(0.35, 0.18, devant), mix(0.6, 0.36, devant), teinte) * smoothstep(0.02, 0.05, mx(I)) * max(devant, 1.0 - vu));      // teinte étrangère à tout ce qui entoure ce point, et quelque chose devant
  // autre couleur souvent relevée au même endroit (fente de porte, tranche de livre) : c'est encore la surface,
  // sauf là où quelque chose est passé devant pendant le relevé
  vec4 o = f == 0 ? texture(uVoile, P.xy / uPiece.xy) : vec4(0.0);
  vec4 s = texture(uEtatB, vec3(uvReleve(f, P), float(f))); float w = s.a / (s.a + texture(uEtatA, vec3(uvReleve(f, P), float(f))).a + 0.01); D = log(s.rgb * G + 0.025) - J;
  couleur *= 1.0 - (f == 0 ? vu * (1.0 - smoothstep(0.1, 0.3, o.a)) : smoothstep(0.3, 0.4, P.z)) * smoothstep(0.15, 0.3, w) * exp(-dot(D, D) / 0.15);
  couleur = max(couleur, 0.95 * devant * smoothstep(0.15, 0.35, ecart));
  // endroit jamais vu : le mur est supposé. Si l'on connaît la couleur du meuble qui le cachait, la plus ressemblante des deux l'emporte
  // (une ombre reste du mur) ; sinon tout écart compte, sauf un simple surcroît de lumière.
  vec3 dO = log(lin(o.rgb) * G + 0.025) - J; float lo = (dO.r + dO.g + dO.b) / 3.0;
  float duel = smoothstep(-0.05, 0.07, length(vec2(c * 1.6, l * (l < 0.0 ? 0.45 : 0.6))) - length(vec2(length(dO - lo) * 1.6, lo * 0.6)) + 0.02);
  float connue = smoothstep(0.4, 0.9, o.a), ecarte = l > 0.0 ? max(smoothstep(0.05, 0.11, c), smoothstep(0.25, 0.5, l)) : mix(max(smoothstep(0.05, 0.11, c), smoothstep(0.35, 0.7, -l)), smoothstep(0.04, 0.10, ecart), max(connue, devant));      // aucun meuble connu devant : c'est une ombre
  couleur = max(couleur, (1.0 - vu) * max(mix(ecarte, min(ecarte, duel), connue), 0.75 * devant * smoothstep(0.015, 0.06, ecart) * mix(1.0, smoothstep(0.0, 0.4, duel), connue)));
  // meuble de la couleur du mur supposé, devant lui : la couleur ne dit rien, les voisins de même couleur trancheront
  float jumeau = (1.0 - vu) * connue * (1.0 - smoothstep(0.10, 0.28, length(vec2(length(dO - lo) * 1.6, lo * 0.45)))) * (1.0 - smoothstep(0.1, 0.3, ecart)); couleur = max(couleur, mix(0.45, 0.7, devant) * jumeau);
  // sol jamais vu, et la distance y met quelque chose : la couleur supposée ne prouve rien, là aussi les voisins trancheront
  float ignore = f == 1 ? (1.0 - vu) * devant * (1.0 - sur) * (1.0 - smoothstep(0.1, 0.3, ecart)) : 0.0; couleur = max(couleur, 0.5 * ignore);
  // la fente de l'ancien coin, en haut et sur les côtés, vue d'une surface ou de l'autre : plus sombre qu'elles, et rien devant
  float vieux = f == 1 ? 0.0 : 1.0 - (f == 0 ? smoothstep(0.05, 0.10, min(e.x, uPiece.y - P.y)) : smoothstep(0.05, 0.12, P.z - texture(uOmbre, vec3(uvReleve(f, P), float(f))).a));
  // la distance, grossière, déborde des meubles voisins : si l'on voit bien la pièce de part et d'autre du coin, il n'y a rien devant
  if (vieux > 0.0 && devant > 0.0) {
    int g = f == 0 ? (uPiece.y - P.y < e.x ? 2 : P.x < 0.5 * uPiece.x ? 3 : 4) : f; vec3 Q = g == 2 ? vec3(P.x, uPiece.y, 0.0) : vec3(g == 3 ? 0.0 : uPiece.x, P.y, 0.0), M = g == 2 ? vec3(0.0, -0.15, 0.0) : vec3(g == 3 ? 0.15 : -0.15, 0.0, 0.0);
    vieux *= max(1.0 - devant, (1.0 - sur) * propre(0, Q + M, G) * propre(g, vec3(Q.xy, 0.15 + texture(uOmbre, vec3(uvReleve(g, Q), float(g))).a), G));
  }
  couleur *= 1.0 - vieux * smoothstep(0.2, 0.5, -l);
  // loin devant l'ancien mur, rien ne change : cette zone ne doit pas influencer les contours utiles
  float a = max(sur, couleur);
  // climatiseur, étagère, radiateur : fixés au mur, ils partent avec lui ; seul ce qui passe nettement devant reste
  // un trait fin bien plus sombre, ou plus clair, que tout ce qu'on a relevé sur le mur autour n'est pas une fissure : c'est un pied de lampe, une feuille
  float hors = 0.0;
  if (f == 0) {
    vec4 x = texture(uFixe, P.xy / uPiece.xy); float fixe = smoothstep(0.25, 0.6, x.r); a = mix(a, smoothstep(0.03, 0.07, (Z - z.b) / Z - x.g * 0.3), fixe);
    const vec3 Y = vec3(0.3, 0.6, 0.1); float s4 = 4.0 * dot(texture(uOmbre, vec3(uvReleve(f, P), 0.0)).rgb * G, Y), y = log(dot(I, Y) + 0.025); hors = (1.0 - fixe) * max(smoothstep(0.7, 1.2, log(s4 * x.b * x.b + 0.025) - y), smoothstep(0.7, 1.2, y - log(s4 * x.a * x.a + 0.025)));
  }
  float sure = mix(0.25, 1.0, max(sur, abs(couleur - 0.5) * 2.0)) * (f > 0 ? 1.0 - 0.95 * smoothstep(0.2, 0.3, P.z) : 1.0) * (1.0 - 0.9 * max(max(doute, ignore), 1.05 * jumeau * (1.0 - sur)));   // joint ou pied de lampe ? les voisins de même couleur trancheront
  sortie = vec4(a, sure, f == 0 ? max(max(devant, hors * (1.0 - vieux)), smoothstep(0.1, 0.3, o.a)) : 1.0 - vieux, 1.0);      // troisième valeur : attend-on quelque chose devant ici ?
}`;

// Lissage qui suit les contours de l'image (trois passes de plus en plus larges).
export const CONTOUR = TETE + `
uniform sampler2D uAlpha, uBasse; uniform float uEcart; uniform vec2 uPasB; out vec4 sortie;
void main() {
  vec3 I = texture(uBasse, vUV).rgb; vec4 c = texture(uAlpha, vUV); float s = 0.0, a = 0.0, g = 0.0;
#ifndef TACHES
  // loin de tout contour, rien à affiner
  { float b = c.r, h = c.r; for (int k = 0; k < 8; k++) { float t = float(k) * 0.7854, v = texture(uAlpha, vUV + vec2(cos(t), sin(t)) * uEcart * uPasB * (k % 2 == 0 ? 2.0 : 2.8)).r; b = min(b, v); h = max(h, v); } if (h - b < 0.004) { sortie = c; return; } }
#endif
  for (int y = -2; y <= 2; y++) for (int x = -2; x <= 2; x++) {
    vec2 o = vec2(x, y); vec4 v = texture(uAlpha, vUV + o * uEcart * uPasB); vec3 d = texture(uBasse, vUV + o * uEcart * uPasB).rgb - I;
    float w = exp(-dot(o, o) / 4.0 - dot(d, d) / 0.0045) * v.g; s += w; a += w * v.r; g += w * v.g;
  }
  a /= s;
#ifdef TACHES
  // un point isolé (clou, reflet, bruit) n'est pas un objet : rien d'autre autour de lui
  float m = 0.0, n = 0.0; for (int k = 0; k < 12; k++) { float t = float(k) * 0.5236; vec2 o = vec2(cos(t), sin(t)) * uPasB; float p = texture(uAlpha, vUV + o * 3.2).r; m = max(m, p); n += (p + texture(uAlpha, vUV + o * 5.5).r) / 24.0; } a *= smoothstep(0.3, 0.6, m) * mix(smoothstep(0.2, 0.42, n), 1.0, c.b);
  // un trait fin sur le mur, là où rien n'est attendu devant (fissure, fente de porte, câble), n'est pas un objet
  float fin = 0.0; for (int k = 0; k < 4; k++) { float t = float(k) * 0.7854; vec2 o = vec2(cos(t), sin(t)) * uPasB * 2.3; fin = max(fin, 1.0 - max(texture(uAlpha, vUV + o).r, texture(uAlpha, vUV - o).r)); } a *= mix(1.0 - smoothstep(0.55, 0.85, fin), 1.0, c.b);
#endif
  sortie = vec4(a, clamp(g / s, 0.02, 1.0), c.b, c.a);
}`;

export const ELARGIR = TETE + `
#ifdef FIXE
const float LARGE = 3.4;
#else
const float LARGE = 2.4;
#endif
uniform sampler2D uAlpha; uniform vec2 uPasB; out vec4 sortie;
void main() {
  vec4 c = texture(uAlpha, vUV); float m = c.r, n = c.r, u = pow(1.0 - c.r, 4.0), o = u * c.a; u += 1e-3;
  for (int k = 0; k < 12; k++) { float t = float(k) * 0.5236; vec4 v = texture(uAlpha, vUV + vec2(cos(t), sin(t)) * uPasB * (k % 2 == 0 ? LARGE : 1.2)); m = max(m, v.r); n = min(n, v.r); float w = pow(1.0 - v.r, 4.0) * (k % 2 == 0 ? 0.6 : 1.0); u += w; o += w * v.a; }
#ifdef FIXE
  // un petit trou entouré de tous côtés par la personne est un défaut (vêtement de la couleur du mur)
  float p = 1.0, r = 1.0; for (int k = 0; k < 8; k++) { float t = float(k) * 0.7854; vec2 d = vec2(cos(t), sin(t)) * uPasB; p = min(p, texture(uAlpha, vUV + d * 4.0).r); r = min(r, texture(uAlpha, vUV + d * 7.5).r); }
  float plein = smoothstep(0.45, 0.8, max(p, r)); c.r = max(c.r, plein); n = max(n, plein);
#endif
  sortie = vec4(c.r, m, n, o / u);         // dernier : l'ombre portée, lue seulement hors de l'objet
}`;

export const GAIN = TETE + PLAQUE + `
uniform sampler2D uBasse, uAlpha; layout(location=0) out vec4 s0; layout(location=1) out vec4 s1;
void main() {
  int f; float Z = boite(uOeil, vRayon, 0.0, f); vec3 P = uOeil + vRayon * Z; if (f < 0 || P.z > uPiece.z) { s0 = s1 = vec4(0.0); return; }
  vec3 Px, Py; ecarts(f, vRayon, Z, Px, Py); vec3 I = lin(texture(uBasse, vUV).rgb), B = plaque(f, P, Px, Py), d = log((I + 0.02) / (B * gain(vUV) + 0.02));
  float w = (1.0 - texture(uAlpha, vUV).g) * texture(uDetail, vec3(uvDetail(f, P), float(f))).a * exp(-dot(d, d) / 0.12) * (1.0 - smoothstep(0.75, 0.95, mx(I)));
  s0 = vec4(I * w, w); s1 = vec4(B * w, w);
}`;

export const LUMIERE = `
uniform sampler2DArray uLum; uniform float uRecul, uFondu; uniform vec3 uK;   // uK : deux couches de lumière et leur mélange
// Lumière due au recul. Tables : 0 mur poussé, 1 à 4 partie ajoutée, 5 à 8 partie d'origine ; uBase : avant le recul.
uniform sampler2DArray uBase; uniform vec3 uNiveau[5];
vec3 table(vec2 a, float c) { vec3 l1 = lu(uLum, vec3(a, uK.y * 9.0 + c)).rgb; return uK.x < 0.0 ? l1 : mix(lu(uLum, vec3(a, uK.x * 9.0 + c)).rgb, l1, uK.z); }
vec2 serre(vec2 a) { return acos(1.0 - 2.0 * clamp(a, 0.0, 1.0)) / 3.14159265; }
vec2 place(int f, vec3 P) { vec2 t = serre(P.xy / uPiece.xy); if (f == 0) return t; float w = P.z < 0.0 ? asin(clamp(-P.z / uRecul, 0.0, 1.0)) * 0.63661977 : sqrt(clamp(P.z / uPiece.z, 0.0, 1.0)); return f < 3 ? vec2(t.x, w) : vec2(w, t.y); }
// Écart local entre la lumière mesurée et le modèle : halo d'une lampe, ombre d'un meuble.
vec3 ecart(int f, vec3 P) { return clamp(lu(uOmbre, vec3(uvReleve(f, P), float(f))).rgb / lu(uBase, vec3(place(f, P), float(f))).rgb, 0.25, 4.0); }
const float COIN = 0.15;       // plus près de l'ancien mur, le relevé montre l'ombre du coin, qui n'existe plus
#ifdef FIXE
// Webcam : trop peu de la pièce est visible pour en calculer les reflets. On déplace la lumière mesurée au lieu de la recalculer :
// l'ombre du coin suit le mur, le fond s'assombrit un peu avec la distance. uCoupe : le cadre passe devant les meubles (1), il n'y a pas de coin.
uniform float uCoupe; const float PRES = 0.25;
float baisse() { return mix(1.0, clamp(dot(table(vec2(0.5), 0.0), vec3(0.3, 0.6, 0.1)), 0.45, 1.05), 0.6 * uFondu); }
vec3 mesuree(int f, vec3 P, float z) { return lu(uOmbre, vec3(uvReleve(f, vec3(P.xy, z)), float(f))).rgb; }
// L'ombre d'un coin est légère. Un écart plus fort est autre chose (montant de porte, renfoncement) : on n'y touche pas.
vec3 coin(int f, vec3 P, float z) {
  if (uCoupe > 0.5 || z > PRES) return vec3(1.0); vec3 l = log(mesuree(f, P, max(z, 0.01)) / mesuree(f, P, PRES)); float d = max(max(abs(l.r), abs(l.g)), abs(l.b)); return exp(l * (1.0 - smoothstep(0.25, 0.5, d)));
}
vec3 lumiere(int f, vec3 P) { return mix(vec3(1.0), 1.0 / coin(f, P, P.z), uFondu); }
vec3 lumiereMur(vec3 P) { return vec3(baisse()); }
// La partie ajoutée prend sa couleur juste après la trace de la coupe (ombre des meubles, flou de l'image).
float bord(int f, vec3 P) { return max(0.07, lu(uOmbre, vec3(uvReleve(f, vec3(P.xy, 0.0)), float(f))).a + 0.05); }
vec3 ajout(int f, vec3 P) { float b = bord(f, P); return P.z > b ? mesuree(f, P, max(P.z, 0.02)) * lumiere(f, P) : mesuree(f, P, b) / coin(f, P, b) * mix(1.0, baisse(), smoothstep(0.0, 1.0, -P.z / uRecul)) * coin(f, P, P.z + uRecul); }
#else
vec3 lumiere(int f, vec3 P) {  // surface d'origine : ce que devient l'image filmée
  vec3 l = table(place(f, P), float(f + 4)); if (P.z < COIN) l *= clamp(ecart(f, vec3(P.xy, COIN)) / ecart(f, P), 0.8, 1.5); return mix(vec3(1.0), l, uFondu);
}
vec3 lumiereMur(vec3 P) { vec3 e = ecart(0, vec3(P.xy, 0.0)); float p = 1.0 + uRecul / 0.35; return mix(vec3(1.0), table(place(0, P), 0.0) * (uNiveau[0] + (e - uNiveau[0]) / (p * p)) / e, uFondu); }
vec3 ajout(int f, vec3 P) {      // couleur unie de la partie ajoutée ; l'ombre d'un meuble y meurt plus vite qu'un halo
  vec3 e = ecart(f, vec3(P.xy, COIN)), d = max(e, 0.6 * uNiveau[f]) - uNiveau[f], p = 1.0 - min(P.z, 0.0) / mix(vec3(0.15), vec3(0.35), step(0.0, d)); vec2 a = place(f, P); float w = f < 3 ? a.y : a.x; vec3 l = table(a, float(f));
  // la première case de la table est déjà loin quand le mur recule beaucoup : tout près de l'ancien coin, on part de la lumière du vrai côté
  if (w < 0.05 && P.z <= 0.0) { vec2 b = place(f, vec3(P.xy, 0.0)); l = mix(lu(uBase, vec3(b, float(f))).rgb * table(b, float(f + 4)), l, w / 0.05); }
  return l * (uNiveau[f] + d / (p * p));
}
#endif
// Un meuble reçoit la lumière des quatre surfaces qui l'entourent, surtout des plus proches.
vec3 lumiereObjet(vec3 P) {
  P.z = max(P.z, 0.0); vec4 d = 1.0 / (vec4(P.y, uPiece.y - P.y, P.x, uPiece.x - P.x) + 0.4);
  return mix(vec3(1.0), (d.x * table(place(1, P), 5.0) + d.y * table(place(2, P), 6.0) + d.z * table(place(3, P), 7.0) + d.w * table(place(4, P), 8.0)) / dot(d, vec4(1.0)), uFondu);
}
`;

export const GRAIN = `
uniform float uGrain, uTemps;
vec3 grain(vec3 c) { vec2 p = gl_FragCoord.xy; float a = 0.0, b = 0.0; for (int k = 0; k < 3; k++) { a += hache(vec3(floor(p), uTemps + float(k) * 7.1)); b += hache(vec3(floor(p * 0.5) + 300.0, uTemps + float(k) * 3.3)); } return c + ((a - 1.5) * 1.4 + (b - 1.5)) * uGrain * (1.25 - 0.6 * c); }`;

export const MUR = TETE + PLAQUE + LUMIERE + GRAIN + `
uniform sampler2D uImage, uBasse, uAlpha, uProf; uniform float uMarge; uniform vec2 uPasB, uPasImage; out vec4 sortie;

// Contour final au point près : on choisit, parmi les cases voisines, celles qui ont la couleur de ce point.
vec3 alphaFin(vec2 q, vec3 I) {
  vec2 m = textureLod(uAlpha, q, 0.0).gb; if (m.x < 0.004) return vec3(0.0, m); if (m.y > 0.996) return vec3(1.0, m);      // loin de tout bord : rien à chercher
  vec2 p = q / uPasB - 0.5, b = floor(p), f = p - b; float s = 1e-5, a = 0.0;
  for (int j = -1; j <= 2; j++) for (int i = -1; i <= 2; i++) {
    vec2 o = vec2(i, j), c = (b + o + 0.5) * uPasB, e = o - f; vec3 d = textureLod(uBasse, c, 0.0).rgb - I;
    float w = exp(-dot(e, e) * 0.7 - dot(d, d) / 0.004); s += w; a += w * textureLod(uAlpha, c, 0.0).r;
  }
#ifdef FIXE
  // contour net : rien ne change ; contour flou (vêtement de la couleur du mur) : on le prend vers l'intérieur, plutôt que d'emporter un liseré de mur
  return vec3(smoothstep(0.42, 0.97, a / s), m);
#else
  return vec3(smoothstep(0.12, 0.82, a / s), m);
#endif
}
#ifdef FIXE
// Webcam : uAttendu, la pièce vide telle qu'on devrait la voir d'ici (en logarithme) ; uMemoire, le mur tel qu'on l'a vu la dernière fois que rien ne le cachait.
uniform sampler2D uAttendu, uMemoire; uniform vec4 uToile; uniform float uAvance;
vec3 attendu(vec2 q) { return max(exp(textureLod(uAttendu, q, 0.0).rgb) - 0.02, 0.0); }
// p : un point du cadre ; la mémoire est posée plus loin, sur le vrai mur, là où aboutit le regard qui passe par p
vec4 memoire(vec2 p) { p = uOeil.xy + (p - uOeil.xy) * (uOeil.z + uAvance) / max(uOeil.z, 0.05); vec4 m = textureLod(uMemoire, (p - uToile.xy) / uToile.zw, 0.0); return vec4(m.rgb / max(m.a, 1e-3), smoothstep(0.02, 0.5, m.a)); }
#endif
// Au bord, le point mélange l'objet et l'ancien fond B. B est connu, la couleur de l'objet se lit juste à côté :
// la part de l'objet s'en déduit, bien plus finement que par la profondeur.
float partObjet(vec2 q, vec3 I, inout vec3 B, float su, float t, float net, out vec3 couleur) {
  vec3 F = vec3(0.0), M = vec3(0.0); float s = 1e-4, n = 1e-4, large = 0.75; vec2 seuil = vec2(0.01, 0.05);
#ifdef FIXE
  vec3 G = gain(q); large = 0.9; seuil = vec2(0.01, 0.06);
#endif
  for (int k = 0; k < 12; k++) {
    float u = float(k) * 0.5236; vec2 o = q + vec2(cos(u), sin(u)) * uPasB * (k % 2 == 0 ? 2.0 : 3.4); float w = textureLod(uAlpha, o, 0.0).r, m = 1.0 - w; w *= w * w; vec3 x = lin(textureLod(uBasse, o, 0.0).rgb); m *= m * m; M += m * x; n += m;
#ifdef FIXE
    // un voisin qui a la couleur du fond, à cet endroit, n'apprend rien sur la personne
    vec3 b = attendu(o) * G, e = x - b; w *= 0.02 + 0.98 * smoothstep(0.004, 0.04, dot(e, e) / (dot(b, b) + 0.02));
#endif
    F += w * x; s += w;
  }
  B = mix(B, clamp(M / n, 0.6 * B, 1.6 * B), (1.0 - su) * smoothstep(0.5, 2.0, n));      // mur supposé, jamais vu : sa vraie couleur est juste à côté
  couleur = F / s; F = couleur - B; float c = dot(F, F), v = clamp(dot(I - B, F) / (c + 1e-5), 0.0, 1.0);
  return mix(t, clamp(v, t - large, t + large), net * smoothstep(0.3, 1.0, s) * smoothstep(seuil.x, seuil.y, c / (dot(B, B) + 0.03)));
}
// Couleur d'un point de la pièce agrandie.
vec3 neuf(int f, vec3 P, vec3 Px, vec3 Py, out float direct) {
  direct = 0.0;
  if (f == 0) {
    vec3 A = vec3(P.xy, 0.0), q = projeter(A), qx = projeter(A + vec3(Px.xy, 0.0)) - q, qy = projeter(A + vec3(Py.xy, 0.0)) - q;
    vec3 B = plaque(0, A, Px, Py) * gain(clamp(q.xy, 0.02, 0.98)), I = vec3(0.0);
#ifdef FIXE
    // l'image du moment partout où elle montre ce point du mur ; derrière quelqu'un ou hors du champ, la dernière fois qu'on l'a vu ; jamais vu : la surface complétée
    vec2 m = min(q.xy, 1.0 - q.xy); direct = q.z < 0.1 ? 0.0 : smoothstep(0.0, 0.012, min(m.x, m.y)); if (direct > 0.0) direct *= 1.0 - smoothstep(0.10, 0.45, lu(uAlpha, q.xy).g);
    if (direct < 1.0) { vec3 G = gain(clamp(q.xy, 0.02, 0.98)); for (int k = 0; k < 4; k++) { vec4 M = memoire(P.xy + (k == 0 ? -0.125 * Px.xy - 0.375 * Py.xy : k == 1 ? 0.375 * Px.xy - 0.125 * Py.xy : k == 2 ? 0.125 * Px.xy + 0.375 * Py.xy : -0.375 * Px.xy + 0.125 * Py.xy)); I += 0.25 * mix(B, M.rgb * G, M.a); } B = I; I = vec3(0.0); if (direct <= 0.0) return B * lumiereMur(P); }
    for (int k = 0; k < 4; k++) { vec2 o = k == 0 ? vec2(-0.125, -0.375) : k == 1 ? vec2(0.375, -0.125) : k == 2 ? vec2(0.125, 0.375) : vec2(-0.375, 0.125); I += lin(lu(uImage, q.xy + o.x * qx.xy + o.y * qy.xy).rgb) * 0.25; }
    return mix(B, I, direct) * lumiereMur(P);
#endif
    for (int k = 0; k < 4; k++) { vec2 o = k == 0 ? vec2(-0.125, -0.375) : k == 1 ? vec2(0.375, -0.125) : k == 2 ? vec2(0.125, 0.375) : vec2(-0.375, 0.125); I += lin(lu(uImage, q.xy + o.x * qx.xy + o.y * qy.xy).rgb) * 0.25; }
    vec2 b = min(q.xy, 1.0 - q.xy), c = min(P.xy, uPiece.xy - P.xy); direct = smoothstep(0.0, 0.01, min(b.x, b.y)) * smoothstep(0.01, 0.035, min(c.x, c.y)) * (1.0 - smoothstep(0.10, 0.45, lu(uAlpha, q.xy).g));
    // Un bout de mur que le relevé n'a pas vu, tout contre un meuble : son ombre y est encore. Même teinte, mais plus sombre : on garde le mur sans ombre.
    if (direct > 0.0) { float vu = textureLod(uDetail, vec3(uvDetail(0, A), 0.0), 3.0).a; if (vu < 0.99) { vec3 d = log((I + 0.01) / (B + 0.01)); float g = (d.r + d.g + d.b) / 3.0; direct *= 1.0 - (1.0 - vu) * smoothstep(0.03, 0.12, -g) * (1.0 - smoothstep(0.06, 0.14, mx(abs(d - g)) - 0.2 * abs(g))); } }
    return mix(B, I, direct) * lumiereMur(P);
  }
  vec2 q = projeter(vec3(P.xy, max(P.z, uMarge * 2.0))).xy; vec3 G = gain(clamp(q, 0.02, 0.98)) * detail(f, P, Px, Py);
#ifdef FIXE
  return G * ajout(f, P);
#endif
  return P.z < 0.0 ? G * ajout(f, P) : G * lu(uBase, vec3(place(f, P), float(f))).rgb * ecart(f, vec3(P.xy, max(P.z, COIN))) * mix(vec3(1.0), table(place(f, P), float(f + 4)), uFondu);
}

// Sur le sol, le plafond et les côtés, l'image du moment commence après la trace laissée par l'ancien coin (mesurée au relevé).
float vraie(int f, vec3 P) {
  if (f == 0) return 0.0; if (P.z > 0.3) return 1.0;
  float m = max(uMarge, lu(uOmbre, vec3(uvReleve(f, vec3(P.xy, 0.0)), float(f))).a); return smoothstep(m, m + 1.4 * uMarge, P.z);
}
// Ce point est-il à cheval sur deux surfaces ? On compare la distance à l'arête la plus proche à la taille d'un point d'écran.
bool cheval(int f, vec3 P, vec3 Px, vec3 Py, float zf) {
  vec3 e = 0.5 * (abs(Px) + abs(Py)), d = vec3(min(P.xy, uPiece.xy - P.xy), P.z - zf); bvec3 b = lessThan(d, e); return f == 0 ? b.x || b.y : f < 3 ? b.x || b.z : b.y || b.z;
}
// Image finale, ou bien scène en lumière linéaire avec sa distance, quand l'eau vient par-dessus.
void rendre(vec3 c, float d) {
#ifdef SCENE
  sortie = vec4(lin(c), d);
#else
  sortie = vec4(c, 1.0);
#endif
}
void main() {
  viser(); vec3 g = lu(uImage, vUV).rgb, r = regard; int f0, f1; float Z0 = boite(oeil, r, 0.0, f0); vec3 P0 = oeil + r * Z0;
#ifdef FIXE
  float Zo = Z0; if (uRecul < 1e-3 || f0 < 0) { sortie = vec4(g, 1.0); return; }
#else
  vec4 zp = lu(uProf, vUV); float Zo = min(mix(zp.r, zp.g, 0.5), Z0);      // distance mesurée de l'objet, s'il y en a un
  if (uRecul < 1e-3 || f0 < 0) { rendre(g, f0 >= 0 && alphaFin(vUV, g).x < 0.5 ? Z0 : Zo); return; }
#endif
  float garde = vraie(f0, P0), Z1 = boite(oeil, r, -uRecul, f1);
  // arête : un point à cheval sur deux surfaces montre un peu des deux, sinon la ligne fait un escalier
  vec3 Ax, Ay, P1 = oeil + r * Z1, Bx, By; ecarts(f0, r, Z0, Ax, Ay); ecarts(f1, r, Z1, Bx, By); bool arete = f1 >= 0 && (cheval(f0, P0, Ax, Ay, 0.0) || cheval(f1, P1, Bx, By, -uRecul));
#ifdef FIXE
  if (garde > 0.999 && !arete && (uCoupe > 0.5 || P0.z > PRES)) { sortie = vec4(g, 1.0); return; }      // la vraie image, telle quelle
#endif
#ifndef FIXE
  // plafond et côtés, près de l'ancien mur : un trait bien plus sombre que la surface relevée est encore la fente du coin, un peu décalée par le suivi
  if (f0 > 1 && garde > 0.0 && P0.z < 0.3) { vec3 l = log((lin(g) + 0.02) / (plaque(f0, P0, Ax, Ay) * gain(vUV) + 0.02)); garde *= 1.0 - smoothstep(0.2, 0.4, -(l.r + l.g + l.b) / 3.0) * (1.0 - smoothstep(0.2, 0.3, P0.z)); }
#endif
  vec3 I = lin(g), a = alphaFin(vUV, g); float t = a.x; vec3 B = vec3(0.0); float connu = 0.0, su = 1.0; vec4 dedans_ = vec4(0.0);
#ifdef FIXE
  if (a.y > 0.004 && a.z < 0.996) { B = attendu(vUV); if (f0 == 0) { vec4 M = memoire(P0.xy); B = mix(B, M.rgb, M.a); } B *= gain(vUV); connu = 1.0; }
#else
  if (a.y > 0.004 && a.z < 0.996) { B = plaque(f0, P0, Ax, Ay) * gain(vUV); su = textureLod(uDetail, vec3(uvDetail(f0, P0), float(f0)), 1.0).a; connu = max(0.85, su); }
#endif
  if (a.y > 0.02 && a.z < 0.98) { vec3 X; t = partObjet(vUV, I, B, su, t, connu * smoothstep(0.35, 0.8, a.y - a.z), X); dedans_ = vec4(X, smoothstep(0.35, 0.8, a.y - a.z)); }
  // meuble : la même image, dans la lumière de la pièce agrandie
#ifdef FIXE
  vec3 Lo = vec3(1.0);         // tout près de la caméra, loin du mur
#else
  vec3 Lo = t > 0.01 ? lumiereObjet(oeil + r * min(zp.r, Z0)) : vec3(1.0);
#endif
  if (garde > 0.999 && !arete) { rendre(gam(I * mix(lumiere(f0, P0), Lo, t)), t > 0.5 ? Zo : Z0); return; }
  float direct = 1.0; vec3 C = vec3(0.0);
#ifdef FIXE
  float voile = 1.5 * lu(uAlpha, vUV).a; voile = exp(-voile * smoothstep(0.04, 0.16, voile));      // l'ombre de quelqu'un tombait sur l'ancien mur : elle tombe maintenant sur ce qu'il y a derrière
#else
  const float voile = 1.0;
#endif
  if (t > 0.9995) {                                                          // plein milieu d'un meuble : ce qu'il cache ne se voit pas
  } else if (!arete) {
    C = neuf(f1, P1, Bx, By, direct) * voile;
    // raccord avec le vrai sol (et les vrais côtés) sur quelques centimètres
    if (garde > 0.0) { C = mix(C, I * lumiere(f0, P0), garde); direct = max(direct, garde); }
  } else {
    direct = 0.0;
    for (int k = 0; k < 4; k++) {
      vec2 o = k == 0 ? vec2(-0.125, -0.375) : k == 1 ? vec2(0.375, -0.125) : k == 2 ? vec2(0.125, 0.375) : vec2(-0.375, 0.125); vec3 pas = r + 1.3 * (o.x * uPas.x * uRx + o.y * uPas.y * uRy);
      int a0, a1; float z0 = boite(oeil, pas, 0.0, a0), z1 = boite(oeil, pas, -uRecul, a1), d = 0.0; vec3 p0 = oeil + pas * z0, p1 = oeil + pas * z1, X = vec3(0.0); float g = vraie(a0, p0);
      if (g < 0.999) { ecarts(a1, pas, z1, Bx, By); X = neuf(a1, p1, Bx, By, d) * voile; } C += 0.25 * mix(X, I * lumiere(a0, p0), g); direct += 0.25 * max(d, g);
    }
  }
  // bord des objets : on retire l'ancien fond, connu, avant de poser le nouveau
  vec3 F = max(I - (1.0 - t) * B, 0.0);
  t = smoothstep(0.03, 0.97, t); F = mix(I * t, min(F, I), connu * smoothstep(0.0, 0.15, t) * smoothstep(0.0, 0.15, 1.0 - t));
#ifdef FIXE
  // la frange garde un reste de l'ancien mur (netteté forcée et couleurs baveuses de la webcam) : elle reprend la couleur lue juste à l'intérieur
  { vec3 x = dedans_.rgb; F = mix(F, t * clamp(F / max(t, 0.05), x * 0.6 - 0.01, x * 1.5 + 0.02), dedans_.a * (1.0 - smoothstep(0.85, 1.0, t))); }
#endif
  vec3 o = gam(F * Lo + (1.0 - t) * C); o = grain(o) * (1.0 - direct) * (1.0 - t) + o * (1.0 - (1.0 - direct) * (1.0 - t));
  rendre(o, t > 0.5 ? Zo : Z1);
}`;

export const COPIE = TETE + `uniform sampler2D uT; out vec4 sortie; void main() { sortie = vec4(texture(uT, vUV).rgb, 1.0); }`;
