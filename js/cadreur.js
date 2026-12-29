// Pose du cadre sur l'image de la pièce vide. La perspective est déjà trouvée ; il reste à dire où s'arrête le mur du fond.
// Un bord qu'on laisse au bord de l'image veut dire : « le coin ne se voit pas ».
import { versImage, pente, completerBords, fuite, viser, piece } from "./cadre.js";

const NS = "http://www.w3.org/2000/svg", el = (n, a = {}, dans) => { const e = document.createElementNS(NS, n); for (const k in a) e.setAttribute(k, a[k]); dans?.append(e); return e; };

export class Cadreur {
  constructor(svg, changer) {
    Object.assign(this, { svg, changer }); svg.addEventListener("pointerdown", (e) => this.prendre(e)); svg.addEventListener("pointermove", (e) => this.suivre(e)); for (const n of ["pointerup", "pointercancel"]) svg.addEventListener(n, () => this.lacher());
    this.fond = el("g", {}, svg); this.poignees = el("g", {}, svg);
  }

  /** o : orientation lue dans l'image ; bords : { g, d, b, h }, null pour un bord hors du champ. */
  ouvrir(o, bords, { l, h, miroir, avance = 0 }) { Object.assign(this, { o, bords: { ...bords }, l, h, miroir, avance }); this.svg.setAttribute("viewBox", `0 0 ${l} ${h}`); this.dessiner(); }
  get piece() { return piece(this.o, completerBords(this.o, this.bords), { avance: this.visible ? this.avance : 0 }); }
  get visible() { return Object.values(this.bords).some((v) => v !== null); }

  px([u, v]) { return [((u + 1) / 2) * this.l, ((1 - v) / 2) * this.h]; }
  ou(e) { const r = this.svg.getBoundingClientRect(), x = (e.clientX - r.left) / r.width; return [(this.miroir ? 1 - x : x) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2]; }
  get facteur() { const b = completerBords(this.o, this.bords), D = 2.7 / (b.h - b.b), a = this.visible ? Math.min(this.avance, 0.7 * D) : 0; return D / (D - a); }      // cadre avancé : il grandit autour du point de fuite

  dessiner() {
    const { o, l, h, fond, poignees } = this, k = this.facteur, B = completerBords(o, this.bords), b = { g: B.g * k, d: B.d * k, b: B.b * k, h: B.h * k }, u = l / 1280, P = (x, y) => this.px(versImage(o, x, y)); fond.replaceChildren(); poignees.replaceChildren();
    const coins = [["g", "b"], ["d", "b"], ["d", "h"], ["g", "h"]], pts = coins.map(([x, y]) => P(b[x], b[y])), trait = (d, c) => { el("path", { d, class: "dessous" }, fond); el("path", { d, class: c }, fond); };
    // les arêtes qui viennent vers nous
    coins.forEach(([x, y], i) => { let q = pts[i]; for (let m = 1.05; m < 14; m *= 1.12) { const X = b[x] * m, Y = b[y] * m, z = X * o.axes[0][2] + Y * o.axes[1][2] - o.axes[2][2]; if (z > -0.05) break; q = P(X, Y); } trait(`M${pts[i]}L${q}`, "arete"); });
    trait("M" + pts.join("L") + "Z", "mur");
    const F = this.px(fuite(o)), croix = 13 * u; trait(`M${F[0] - croix},${F[1]}H${F[0] + croix}M${F[0]},${F[1] - croix}V${F[1] + croix}`, "fuite"); el("circle", { cx: F[0], cy: F[1], r: 26 * u, class: "prise", "data-p": "f" }, poignees);
    // poignées : au milieu de la partie visible de chaque bord, ou au bord de l'image si le coin ne se voit pas
    const borne = (v, m) => Math.max(0, Math.min(m, v)), cy = borne((borne(pts[3][1], h) + borne(pts[0][1], h)) / 2, h), cx = borne((borne(pts[0][0], l) + borne(pts[1][0], l)) / 2, l);
    const sur = (i, j, axe, v) => { const [p, q] = [pts[i], pts[j]], t = (v - p[axe]) / (q[axe] - p[axe] || 1); return axe ? [p[0] + t * (q[0] - p[0]), v] : [v, p[1] + t * (q[1] - p[1])]; };
    for (const [c, i, j, axe] of [["g", 0, 3, 1], ["d", 1, 2, 1], ["b", 0, 1, 0], ["h", 3, 2, 0]]) {
      let q = sur(i, j, axe, axe ? cy : cx), dedans = this.bords[c] !== null && q[0] > 4 && q[0] < l - 4 && q[1] > 4 && q[1] < h - 4; if (!dedans) q = c === "g" ? [0, cy] : c === "d" ? [l, cy] : c === "b" ? [cx, h] : [cx, 0];
      const g = el("g", { class: "poignee" + (dedans ? "" : " bord") + (this.tient === c ? " tenue" : ""), "data-p": c, transform: `translate(${q})` }, poignees), [a, e] = axe ? [9 * u, 34 * u] : [34 * u, 9 * u]; el("rect", { x: -26 * u - a, y: -26 * u - e, width: 2 * (26 * u + a), height: 2 * (26 * u + e), class: "prise" }, g); el("rect", { x: -a, y: -e, width: 2 * a, height: 2 * e, class: "corps" }, g);
      if (!dedans) { const s = c === "g" || c === "b" ? 1 : -1, t = 11 * u, z = 24 * u; el("path", { d: axe ? `M${s * z},${-t}L${s * (z + t)},0L${s * z},${t}` : `M${-t},${-s * z}L0,${-s * (z + t)}L${t},${-s * z}`, class: "fleche" }, g); }
    }
    coins.forEach(([x, y], i) => { const [X, Y] = pts[i]; if (X < 6 || Y < 6 || X > l - 6 || Y > h - 6) return; const g = el("g", { class: "poignee coin", "data-p": x + y, transform: `translate(${X},${Y})` }, poignees); el("circle", { r: 30 * u, class: "prise" }, g); el("rect", { x: -8 * u, y: -8 * u, width: 16 * u, height: 16 * u, class: "corps" }, g); });
  }

  prendre(e) { const p = e.target.closest?.("[data-p]")?.dataset.p; if (!p) return; e.preventDefault(); this.svg.setPointerCapture(e.pointerId); this.tient = p; this.suivre(e); }
  lacher() { if (!this.tient) return; this.tient = null; this.dessiner(); this.changer?.(); }
  suivre(e) {
    if (!this.tient) return; const { o, l, h, bords } = this, [u, v] = this.ou(e), [X, Y] = this.px([u, v]), marge = 0.014 * l;
    if (this.tient === "f") { this.o = viser(o, Math.max(-1.3, Math.min(1.3, u)), Math.max(-1.3, Math.min(1.3, v))); this.dessiner(); return; }
    const s = pente(o, Math.max(-1, Math.min(1, u)), Math.max(-1, Math.min(1, v))); if (!s) return; const k = this.facteur, tol = (9 * l) / 1280 / ((l / 2) * o.focale);
    // le bord se colle à une ligne droite de l'image s'il en passe une tout près
    const coller = (x, axe) => { let m = x, d = tol; for (const t of o.traits || []) if (t.axe === axe) { const c = axe ? (t.a[0] + t.b[0]) / 2 : (t.a[1] + t.b[1]) / 2, e = Math.abs(c - x) / (0.6 + Math.min(1, 4 * t.l)); if (e < d) { d = e; m = c; } } return m; };
    for (const c of this.tient) {
      if (c === "g") bords.g = X < marge ? null : Math.min(coller(s[0], 1) / k, (bords.d ?? 9) - 0.1, -0.02); else if (c === "d") bords.d = X > l - marge ? null : Math.max(coller(s[0], 1) / k, (bords.g ?? -9) + 0.1, 0.02);
      else if (c === "b") bords.b = Y > h - marge ? null : Math.min(coller(s[1], 0) / k, -0.03); else bords.h = Y < marge ? null : Math.max(coller(s[1], 0) / k, 0.03);
    }
    this.dessiner();
  }
}
