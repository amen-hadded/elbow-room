// Où est la caméra, sur l'image même que l'on va dessiner ? L'image réduite et en gris descend de la carte graphique, le repérage y retrouve la pièce
// (reperage.js), et la carte de la pièce s'ajuste en arrière-plan (carte.js) : elle rend sa réponse quelques images plus tard, sans jamais faire attendre.
import { TETE } from "./nuanceurs.js";
import { Reperage, angle, centre, composer, depuisVue, porter, relatif, tourner, versVue } from "./reperage.js";
import { instantane, reprendre } from "./carte.js";

// Quatre points de l'image par case, en gris.
export const GRIS = TETE + `
uniform sampler2D uT; out vec4 sortie; float g(int x) { return dot(texelFetch(uT, ivec2(x, int(gl_FragCoord.y)), 0).rgb, vec3(0.3, 0.6, 0.1)); }
void main() { int x = int(gl_FragCoord.x) * 4; sortie = vec4(g(x), g(x + 1), g(x + 2), g(x + 3)); }`;

const LOG = Float32Array.from({ length: 256 }, (_, i) => Math.log((i / 255) ** 2.2 + 0.03)), transposer = (R, v) => porter([R[0], R[3], R[6], R[1], R[4], R[7], R[2], R[5], R[8]], v);

export class Suivi {
  constructor(G, prog, basse) { this.G = G; this.prog = prog; this.l = basse.l; this.h = basse.h; this.cible = G.rendu(Math.ceil(basse.l / 4), basse.h, "rgba8", { lisse: false }); this.octets = new Uint8Array(4 * this.cible.l * this.cible.h); this.hier = new Uint8Array(this.octets.length); this.ms = 0; this.perdu = 0; this.bouge = 0; this.vitesse = 0; this.R = null; }

  /** Rend faux si c'est, au point près, la même image que la fois d'avant : certaines webcams en répètent. */
  mesurer(tex) {
    [this.octets, this.hier] = [this.hier, this.octets]; const { G, l, h, octets, hier, cible } = this, { gl } = G, I = this.R.vues.n[0].I; G.passe(this.prog, { uT: tex }, cible); gl.readPixels(0, 0, cible.l, h, gl.RGBA, gl.UNSIGNED_BYTE, octets);
    let k = 0; while (k < octets.length && octets[k] === hier[k]) k++; if (k === octets.length) return false;
    for (let y = 0, k = 0; y < h; y++) for (let x = 0, o = 4 * cible.l * y; x < l; x++, k++, o++) I[k] = LOG[octets[o]]; return true;
  }

  /** La pièce vide, vue de sa première place, sert de modèle. faces : les plans de la pièce. */
  retenir(fond, cam, faces) {
    this.fermer(); this.cam = cam; const { l, h } = this, f = (cam.proj[0] * l) / 2, R = (this.R = new Reperage(l, h, { f, k: 0, faces })); this.ouvert = Promise.resolve();
    this.octets.fill(0); this.mesurer(fond); R.vues.reduire(); R.pose = depuisVue(cam.vue); R.retenir(R.vues, R.pose, { premiere: true }); R.premiereVue(); this.lisse = R.pose; this.perdu = 0; this.bouge = 0; this.vitesse = 0;
    this.envoyees = new Set(); this.occupe = false; const w = (this.ouvrier = new Worker(new URL("./carte.js", import.meta.url), { type: "module", name: "carte" })); w.postMessage({ debut: { l, h, f, k: 0, faces } });
    w.onmessage = (e) => { this.occupe = false; this.msCarte = e.data.ms; if (this.R === R) reprendre(R.cles, e.data.etat); }; w.onerror = (e) => { console.error("carte :", e.message); this.ouvrier = null; };
  }
  /** La carte reçoit les photos nouvelles et l'état du suivi, dès qu'elle a fini le tour d'avant. */
  confier() {
    const { R } = this; if (!this.ouvrier || this.occupe || R.cles.length < 2) return; const photos = R.cles.filter((K) => !this.envoyees.has(K.numero)); for (const K of photos) this.envoyees.add(K.numero); this.occupe = true; this.ouvrier.postMessage({ photos, etat: instantane(R.cles), lecture: R.lecture, murs: R.murs });
  }

  /** Où est la caméra sur cette image ? { vue, proj, oeil, tour, glisse } ; tour et glisse : son mouvement, dans la pièce, pendant que le capteur lit l'image. */
  suivre(tex, options) {
    const t0 = performance.now(), { R } = this; if (!this.mesurer(tex)) return this.place(); const p = R.suivre(options); this.perdu = R.perdu;
    // immobile, on lisse la mesure pour que rien ne frémisse ; en mouvement, on la suit sans retard
    const d = relatif(this.lisse, p), a = angle(d.R), e = Math.hypot(...a) + Math.hypot(...d.t) / this.cam.oeil[2], k = 0.06 + 0.94 * Math.min(1, (e / 4e-4) ** 2); this.lisse = k > 0.999 ? p : composer({ R: tourner(a.map((v) => k * v)), t: d.t.map((v) => k * v) }, this.lisse);
    const r = relatif(R.cles[0].pose, this.lisse); this.bouge = Math.min(1, Math.hypot(...angle(r.R)) / 0.003 + Math.hypot(...r.t) / 0.01); this.vitesse = R.f * (Math.hypot(...R.va.slice(0, 3)) + Math.hypot(...R.va.slice(3)) / this.cam.oeil[2]);
    this.confier(); this.ms += 0.1 * (performance.now() - t0 - this.ms); return this.place();
  }
  place() { const { lisse: p, R, cam } = this, l = R.lecture; return { vue: versVue(p), proj: cam.proj, oeil: centre(p), tour: transposer(p.R, R.va.slice(0, 3)).map((v) => v * l), glisse: transposer(p.R, R.va.slice(3)).map((v) => v * l) }; }
  fermer() { this.ouvrier?.terminate(); this.ouvrier = null; }
}
