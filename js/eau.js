// L'eau qui monte dans la pièce : ondes, transparence, reflets, trace mouillée sur les murs.
// Elle se pose sur la scène déjà calculée (couleur et distance de chaque point), dans la même image.
import { TETE, PLAQUE, LUMIERE, GRAIN } from "./nuanceurs.js";

const DEVANT = 1.5;                                            // mètres d'eau simulés au-delà de la zone relevée
const PLAN = `
uniform vec2 uBassin;                                          // z le plus loin, longueur du bassin
vec2 uvOnde(vec2 p) { return vec2(p.x / uPiece.x, (p.y - uBassin.x) / uBassin.y); }`;

// Ondes à la surface : hauteur, vitesse, présence d'un objet. Une jambe qui avance, un doigt, l'eau qui monte les créent.
const ONDES = TETE + PLAN + `
uniform sampler2D uEtat, uScene; uniform float uEau, uRecul, uRemous, uTemps, uObjets; uniform vec4 uGouttes[6]; out vec4 sortie;
void main() {
  ivec2 k = ivec2(gl_FragCoord.xy), n = textureSize(uEtat, 0), bas = ivec2(0, int((-uRecul - uBassin.x) / uBassin.y * float(n.y))), haut = n - 1;
  vec4 s = texelFetch(uEtat, k, 0); vec2 p = vec2(vUV.x * uPiece.x, uBassin.x + vUV.y * uBassin.y);
  if (k.y < bas.y) { sortie = vec4(0.0); return; }
  float v = 0.25 * (texelFetch(uEtat, clamp(k + ivec2(1, 0), bas, haut), 0).r + texelFetch(uEtat, clamp(k - ivec2(1, 0), bas, haut), 0).r + texelFetch(uEtat, clamp(k + ivec2(0, 1), bas, haut), 0).r + texelFetch(uEtat, clamp(k - ivec2(0, 1), bas, haut), 0).r) - s.r;
  s.g = (s.g + v * 0.62) * 0.992; s.r = (s.r + s.g) * 0.9995;
  for (int i = 0; i < 6; i++) { vec4 g = uGouttes[i]; if (g.w == 0.0) continue; float d = length(p - g.xy) / g.z; s.r -= g.w * (1.0 - 1.6 * d * d) * exp(-d * d * 1.6); }
  // objet qui traverse la surface à cet endroit
  vec3 q = projeter(vec3(p.x, uEau, p.y)); float o = s.b;
  if (uObjets > 0.5 && q.z > 0.3 && dedans(q.xy, 0.01)) { float e = q.z - texture(uScene, q.xy).a; o += (smoothstep(0.03, 0.09, e) * (1.0 - smoothstep(0.35, 0.5, e)) - o) * 0.18; }
  float saut = o - s.b; s.r += clamp(saut * step(0.02, abs(saut)), -0.2, 0.2) * 0.012; s.g *= 1.0 - 0.5 * o; s.b = o;
  // l'eau qui monte vite est agitée
  if (uRemous > 0.0) { float a = hache(vec3(floor(vec2(k) / 7.0), floor(uTemps * 11.0))); s.r += uRemous * (a > 0.985 ? 1.0 : 0.0) * (hache(vec3(vec2(k), uTemps)) - 0.35) * 0.004; }
  sortie = vec4(clamp(s.rg, -0.05, 0.05), s.b, v);
}`;

const EAU = TETE + PLAQUE + LUMIERE + GRAIN + PLAN + `
uniform vec3 uR0; uniform sampler2D uScene, uOndes, uPresence; uniform float uEau, uMouille, uAgite, uTrouble; uniform vec3 uFond, uClarte; uniform vec2 uPasB; out vec4 sortie;

vec3 rayon(vec2 q) { return uR0 + (2.0 * q.x - 1.0) * uRx + (2.0 * q.y - 1.0) * uRy; }
// Petites rides, toujours présentes, sans motif qui se répète.
vec2 rides(vec2 p, float t, int n) {
  p += 0.09 * sin(p.yx * vec2(3.1, 2.7) + vec2(0.21, -0.17) * t); vec2 s = vec2(0.0); float a = 1.0, k = 9.0, th = 0.6;
  for (int i = 0; i < n; i++) { vec2 d = vec2(cos(th), sin(th)); s += d * a * cos(dot(p, d) * k + t * sqrt(9.8 * k) * 0.55 + float(i) * 1.7); a *= 0.86; k *= 1.42; th += 2.399; }
  return s;
}
vec2 pente(vec2 p, float d) {
  vec2 q = uvOnde(p), e = 1.0 / vec2(textureSize(uOndes, 0)), m = vec2(uPiece.x, uBassin.y) * e;
  vec2 g = vec2(lu(uOndes, q + vec2(e.x, 0)).r - lu(uOndes, q - vec2(e.x, 0)).r, lu(uOndes, q + vec2(0, e.y)).r - lu(uOndes, q - vec2(0, e.y)).r) / (2.0 * m);
  return (g + rides(p, uTemps / 60.0, 7) * uAgite) / (1.0 + 0.10 * d);            // au loin, les rides se fondent
}
vec3 eclat(vec3 c) { float m = mx(c); return c * (1.0 + 5.0 * pow(smoothstep(0.72, 1.0, m), 2.0)); }   // la caméra écrête les lampes : on leur rend leur force

// Ce que montre une surface de la pièce hors de l'image, d'après le relevé.
vec3 relevee(int f, vec3 P, float flou) {
  float loin = flou < 1.0 ? 0.0 : smoothstep(uPiece.z, uPiece.z + 1.0, P.z); if (f < 0 || loin >= 1.0) return uFond; if (P.z > uPiece.z) P.z = max(0.3, 2.0 * uPiece.z - P.z);      // hors du relevé, près de nous : la même matière, retournée
  vec3 d = textureLod(uDetail, vec3(uvDetail(f, P), float(f)), flou).rgb, S = lu(uOmbre, vec3(uvReleve(f, P), float(f))).rgb, c; d = d * d * 4.0;
  if (f == 0) c = d * S * lumiereMur(P); else c = P.z < 0.0 ? d * ajout(f, P) : d * S * lumiere(f, P);
  return mix(c, uFond, loin) * gain(vec2(0.5));
}
// Le rayon touche-t-il vraiment ce qu'on voit à cet endroit, ou passe-t-il derrière ? On lit les quatre points réels : au bord d'un
// objet, leur moyenne inventerait une surface entre lui et ce qui est derrière.
bool touche(vec3 u, float tol) {
  ivec2 n = textureSize(uScene, 0) - 1, p = ivec2(floor(u.xy * vec2(n + 1) - 0.5)); float a = 1e3, b = 0.0;
  for (int k = 0; k < 4; k++) { float d = texelFetch(uScene, clamp(p + ivec2(k & 1, k >> 1), ivec2(0), n), 0).a; a = min(a, d); b = max(b, d); }
  return b - a < 0.02 + 0.012 * u.z && abs(u.z - 0.5 * (a + b)) < tol;
}
// n : finesse de la recherche. Vue d'en haut, l'eau ne reflète presque rien : inutile d'y chercher les meubles.
vec3 reflet(vec3 W, vec3 d, float h, int n) {
  int f; float tb = boite(W, d, -uRecul, f), fin = min(tb, 7.0), a = 0.0, b = 0.0, avant = 0.0; vec4 r = vec4(0.0);
  for (int i = 1; i <= n; i++) {                                               // meubles : on suit le rayon dans l'image
    b = fin * pow((float(i) - h) / float(n), 1.8); vec3 q = projeter(W + d * b); if (q.z < 0.15 || !dedans(q.xy, 0.0)) break;
    float e = q.z - lu(uScene, q.xy).a;
    float seuil = 0.03 + 0.01 * q.z;
    if (e > seuil && e < 0.6 && avant <= seuil) {
      float x = a, y = b; for (int j = 0; j < 5; j++) { float m = 0.5 * (x + y); vec3 u = projeter(W + d * m); if (u.z - lu(uScene, u.xy).a > seuil) y = m; else x = m; }
      vec3 u = projeter(W + d * y); if (touche(u, seuil + 0.05)) { vec2 g = min(u.xy, 1.0 - u.xy); r = vec4(lu(uScene, u.xy).rgb, smoothstep(0.0, 0.05, min(g.x, g.y))); break; }
    }
    a = b; avant = e;
  }
  vec3 Q = W + d * tb, q = projeter(Q), c = vec3(0.0); vec2 g = min(q.xy, 1.0 - q.xy); float v = f < 0 || q.z < 0.15 ? 0.0 : smoothstep(0.0, 0.08, min(g.x, g.y));
  if (v > 0.0) { vec4 s = lu(uScene, q.xy); v *= 1.0 - smoothstep(0.02, 0.05, abs(s.a - q.z) / q.z); c = s.rgb; }
  if (v < 1.0) c = mix(relevee(f, Q, 2.0), c, v);
  return eclat(mix(c, r.rgb, r.a));
}

// Ce qu'on voit à travers l'eau : on suit le rayon plié dans l'image jusqu'à ce qu'il touche un meuble, le sol ou un mur.
// Un endroit caché par un objet se lit dans la pièce relevée : rien ne se déchire. L : longueur parcourue sous l'eau.
vec3 fond(vec3 W, vec3 d, out float L) {
  int f; float tb = boite(W, d, -uRecul, f), fin = min(tb, 7.0), a = 0.0, b = 0.0, avant = 0.0;
  // aucun meuble entre ici et le fond : on y va tout droit. Un trait droit dans la pièce est droit dans l'image : on lit la carte des objets le long de ce trait.
  vec3 bout = projeter(W + d * fin); vec2 trait = bout.xy - vUV; float cases = length(trait * vec2(textureSize(uPresence, 0))) / 1.6, gene = bout.z < 0.15 || cases > 16.0 ? 1.0 : 0.0;
  for (float i = 0.0; i < cases + 1.0 && gene < 0.3; i++) gene = max(gene, lu(uPresence, vUV + trait * min(1.0, i / max(cases, 1e-3))).r);
  if (gene >= 0.3) for (int i = 1; i <= 12; i++) {
    b = fin * pow(float(i) / 12.0, 1.25); vec3 q = projeter(W + d * b); if (q.z < 0.15 || !dedans(q.xy, 0.0)) break;
    float e = q.z - lu(uScene, q.xy).a, seuil = 0.012 + 0.004 * q.z;
    if (e > seuil && e < 0.45 && avant <= seuil) {
      float x = a, y = b; for (int j = 0; j < 6; j++) { float m = 0.5 * (x + y); vec3 u = projeter(W + d * m); if (u.z - lu(uScene, u.xy).a > seuil) y = m; else x = m; }
      vec3 u = projeter(W + d * y); vec4 s = lu(uScene, u.xy);
      if (touche(u, seuil + 0.03) && uOeil.y + rayon(u.xy).y * s.a < uEau + 0.003) { L = y; return s.rgb; }      // sinon il passe derrière un objet, ou l'objet est hors de l'eau
    }
    a = b; avant = e;
  }
  L = fin; vec3 Q = W + d * fin, q = projeter(Q); vec2 g = min(q.xy, 1.0 - q.xy); float v = q.z < 0.15 ? 0.0 : smoothstep(0.0, 0.03, min(g.x, g.y)); vec3 c = vec3(0.0);
  if (v > 0.0) {
    vec4 s = lu(uScene, q.xy); v *= 1.0 - smoothstep(0.02, 0.04, abs(s.a - q.z) / q.z); c = s.rgb;
    // au ras d'un meuble, son bord et le sol se mélangent dans l'image : on prend le sol relevé
    if (gene > 0.0) for (int k = 0; k < 8 && v > 0.0; k++) { float t = float(k) * 0.7854; v *= smoothstep(0.86, 0.92, lu(uScene, q.xy + vec2(cos(t), sin(t)) * (k % 2 == 0 ? 6.0 : 3.0) * uPasB).a / q.z); }
  }
  return v < 1.0 ? mix(relevee(f, Q, 0.4), c, v) : c;
}

void main() {
  vec4 s = lu(uScene, vUV); vec3 r = vRayon, P = uOeil + r * s.a, c = s.rgb; float pt = s.a * length(uRy) * uPas.y;      // un point d'écran, en mètres
  // trace mouillée : l'eau est montée jusque-là ; bord irrégulier, plus sombre et plus profond de teinte
  float bord = 0.0022 * sin(P.x * 21.0 + P.z * 17.0) + 0.0012 * sin(P.x * 58.0 - P.z * 43.0) + 0.006, sec = P.y - (uMouille + bord), m = 1.0 - smoothstep(-0.006 - pt, 0.008 + pt, sec);
  if (m > 0.0) { float g = dot(c, vec3(0.3, 0.6, 0.1)); vec3 w = max(mix(vec3(g), c, 1.14), 0.0) * 0.76; c = mix(c, w, m * step(1e-3, uMouille)); }
  if (r.y < -1e-4 && uEau > 0.0) {
    float t = (uEau - uOeil.y) / r.y; vec3 W = uOeil + r * t; W.x = clamp(W.x, 0.002, uPiece.x - 0.002); W.z = max(W.z, 0.002 - uRecul);      // à la ligne d'eau, un demi-point peut tomber derrière le mur
    float u = lu(uOndes, uvOnde(W.xz)).r, prof = uEau + u - P.y, dedans_ = smoothstep(-0.8 * pt, 0.8 * pt, prof);
    if (dedans_ > 0.0) {
      vec3 d = normalize(r); float loin = t * length(r); vec2 g = pente(W.xz, loin); vec3 n = normalize(vec3(-g.x, 1.0, -g.y));
      // sous l'eau : le rayon plie en entrant ; on cherche le point du fond qu'il touche vraiment
      float L; vec3 b = fond(W, refract(d, n, 0.75), L), rr = refract(d, n, 0.75); float D = max(-rr.y * L, 0.0);
      // lumière : absorbée en descendant et en remontant ; l'eau trouble renvoie la sienne
      vec3 sa = mix(vec3(0.34, 0.075, 0.05), vec3(1.6, 2.2, 3.6), uTrouble), sd = mix(vec3(0.022, 0.030, 0.030), vec3(5.5, 5.2, 4.6), uTrouble), x = sa + sd, T = exp(-x * L - sa * D * 0.9);
      vec3 Pf = W + rr * L; float lap = lu(uOndes, uvOnde(Pf.xz)).a; vec2 rf2 = rides(Pf.xz * 1.35, uTemps / 60.0, 4);
      float foyer = 1.0 + clamp(-lap * 260.0 * D + 0.20 * min(D, 0.5) * uAgite * 110.0 * (rf2.x * rf2.y), -0.35, 0.9) * exp(-L * 1.5);
      vec3 E = (W.z < 0.0 ? ajout(1, vec3(W.x, 0.0, W.z)) : lu(uOmbre, vec3(uvReleve(1, W), 1.0)).rgb * lumiere(1, vec3(W.x, 0.0, W.z))) / uClarte * gain(clamp(vUV, 0.02, 0.98));
      vec3 dessous = b * foyer * T + 0.42 * E * (sd / x) * (1.0 - exp(-x * L));
      // reflets : presque rien vu d'en haut, presque tout au ras de l'eau
      float fr = 0.02 + 0.98 * pow(1.0 - clamp(dot(-d, n), 0.0, 1.0), 5.0); vec3 rf = reflect(d, n); rf.y = max(abs(rf.y), 0.012);
      vec3 e = mix(dessous, reflet(W, rf, hache(vec3(gl_FragCoord.xy, uTemps)), fr < 0.035 ? 0 : fr < 0.12 ? 10 : 18), fr);
      // l'eau remonte un peu contre ce qu'elle touche : un filet sombre puis clair
      e *= 1.0 - 0.38 * exp(-max(prof, 0.0) / (0.005 + pt)) ; c = mix(c, e, dedans_);
    }
  }
  sortie = vec4(mix(gam(c), grain(gam(c)), smoothstep(0.0, 0.01, uEau) * 0.6 * step(P.y, uEau)), 1.0);
}`;

export class Eau {
  constructor(G) {
    this.G = G; this.pOndes = G.programme(ONDES); this.pEau = G.programme(EAU);
    this.niveau = 0; this.but = 0; this.mouille = 0; this.trouble = 0; this.vitesse = 0; this.gouttes = []; this.reste = 0; this.agite = 0.003; this.tour = 0;
  }

  /** Bassin aux dimensions de la pièce : cases d'environ deux centimètres. */
  bassin(L, zs, ze) {
    const { G } = this, lg = zs + ze + DEVANT, w = 256, h = Math.max(64, Math.round((lg / L) * w / 8) * 8);
    if (this.etats && this.etats[0].h === h) return; if (this.etats) G.liberer(...this.etats);
    this.etats = [0, 1].map(() => G.rendu(w, h, "rgba16f")); this.etats.forEach((e) => G.effacer(e)); this.long = lg; this.fond = -ze;
  }

  goutte(x, z, force = 0.012, rayon = 0.05) { if (this.gouttes.length < 6) this.gouttes.push([x, z, rayon, force]); }

  /** Avance la montée de l'eau et les ondes. dt en secondes. */
  avancer(dt, c, scene, recul) {
    const { G } = this, avant = this.niveau; dt = Math.min(0.1, Math.max(0, dt));
    // montée souple : accélère, ralentit, ne dépasse pas
    const v = Math.max(-0.45, Math.min(0.45, (this.but - this.niveau) * 2.6)); this.vitesse += (v - this.vitesse) * Math.min(1, dt * 5); this.niveau = Math.max(0, this.niveau + this.vitesse * dt); if (Math.abs(this.but - this.niveau) < 0.0005 && Math.abs(this.vitesse) < 0.002) { this.niveau = this.but; this.vitesse = 0; }
    this.mouille = Math.max(this.niveau, this.mouille - dt * 0.004 * (this.mouille > this.niveau + 0.01 ? 1 : 0)); if (this.niveau <= 0) this.mouille = Math.max(0, this.mouille - dt * 0.02);
    const remous = Math.min(1, Math.abs(this.niveau - avant) / Math.max(1e-3, dt) / 0.25); this.agite += ((0.0028 + 0.010 * remous) - this.agite) * Math.min(1, dt * (remous > 0.1 ? 3 : 0.6));
    if (this.niveau <= 0) return;
    this.reste += dt * 60; let n = Math.min(3, Math.floor(this.reste)); this.reste = Math.min(1, this.reste - n);
    for (; n > 0; n--) {
      const g = this.gouttes.splice(0, 6), t = new Float32Array(24); g.forEach((x, i) => t.set(x, 4 * i)); this.tour++;
      G.passe(this.pOndes, { ...c, uEtat: this.etats[0], uScene: scene, uObjets: this.tour > 2 ? 1 : 0, uEau: this.niveau, uRecul: recul, uRemous: remous, uTemps: this.tour / 60, uGouttes: t, uBassin: [this.fond, this.long] }, this.etats[1]);
      this.etats.reverse();
    }
  }

  dessiner(v, cible, vp) {
    this.G.passe(this.pEau, { ...v, uOndes: this.etats[0], uEau: this.niveau, uMouille: this.mouille, uAgite: this.agite, uTrouble: this.trouble, uBassin: [this.fond, this.long] }, cible, vp);
  }
}
