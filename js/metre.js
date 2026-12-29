// Les deux instruments : le mètre ruban, qui dit de combien le mur a reculé, et l'échelle de crue, qui dit où en est l'eau.
const JAUNE = "#f5c400", NOIR = "#141414", ROUGE = "#c4161c", POLICE = "Bahnschrift, 'DIN Alternate', 'Roboto Condensed', 'Arial Narrow', sans-serif";
export const metres = (v, n = 2) => v.toFixed(n).replace(".", ",") + " m";

class Instrument {
  constructor(toile, { max, changer, lacher }) {
    Object.assign(this, { toile, max, changer, lacher, valeur: 0 }); this.x = toile.getContext("2d");
    const ou = (e) => { const r = toile.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
    toile.addEventListener("pointerdown", (e) => { toile.setPointerCapture(e.pointerId); this.tenu = true; this.decalage = this.position(...ou(e)) - this.valeur; if (Math.abs(this.decalage) > 0.35 * this.pas()) this.decalage = 0; this.bouger(this.position(...ou(e)) - this.decalage); });
    toile.addEventListener("pointermove", (e) => { if (this.tenu) this.bouger(this.position(...ou(e)) - this.decalage); });
    for (const n of ["pointerup", "pointercancel"]) toile.addEventListener(n, () => { if (this.tenu) { this.tenu = false; this.lacher?.(); } });
    new ResizeObserver(() => this.tailler()).observe(toile);
  }
  pas() { return 0.5; }
  bouger(v) { this.changer(Math.max(0, Math.min(this.max, v))); }
  tailler() { const d = devicePixelRatio || 1, { clientWidth: l, clientHeight: h } = this.toile; if (!l) return; this.toile.width = Math.round(l * d); this.toile.height = Math.round(h * d); this.x.setTransform(d, 0, 0, d, 0, 0); this.l = l; this.h = h; this.trace = null; this.montrer(this.valeur); }
  montrer(v, autre) { this.valeur = v; this.autre = autre; const cle = Math.round(v * 1000) + "|" + Math.round((autre || 0) * 1000); if (!this.l || cle === this.trace) return; this.trace = cle; this.x.clearRect(0, 0, this.l, this.h); this.dessiner(v, autre); }
}

/** Le ruban sort du boîtier quand on tire le crochet. Le zéro est au crochet, comme sur un vrai mètre : on lit la longueur à la sortie du boîtier. */
export class Metre extends Instrument {
  get bouche() { return 78; }
  get echelle() { return (this.l - this.bouche - 26) / this.max; }
  position(x) { return (x - this.bouche - 6) / this.echelle; }
  dessiner(v) {
    const { x, bouche: b, echelle: e, h } = this, haut = h - 46, ep = 34, fin = b + v * e;
    x.save(); x.beginPath(); x.rect(b, 0, this.l, h); x.clip();
    x.fillStyle = JAUNE; x.fillRect(b, haut, v * e, ep); x.fillStyle = "rgba(0,0,0,.13)"; x.fillRect(b, haut + ep - 3, v * e, 3); x.fillStyle = "rgba(255,255,255,.28)"; x.fillRect(b, haut, v * e, 2);
    x.fillStyle = NOIR; x.textAlign = "center"; x.textBaseline = "alphabetic"; const fins = e > 230, n = Math.ceil(v * 100), tous = [10, 20, 50].find((p) => p * e >= 1900) || 100;      // un chiffre tous les 10, 20 ou 50 cm : ce qui tient sans se toucher
    for (let c = 1; c <= n; c++) {
      const X = b + (v - c / 100) * e; if (X < b - 20) break; const dix = c % 10 === 0, cinq = c % 5 === 0; if (!dix && !fins && !(cinq && e > 90)) continue;
      if (c % 100 === 0) { x.fillStyle = ROUGE; x.fillRect(X - 13, haut + 9, 26, 17); x.fillStyle = "#fff"; x.font = "700 13px " + POLICE; x.fillText(c / 100 + "m", X, haut + 22.5); x.fillStyle = NOIR; x.fillRect(X - 0.6, haut, 1.2, 9); x.fillRect(X - 0.6, haut + ep - 8, 1.2, 8); continue; }
      x.fillRect(X - 0.5, haut, 1, dix ? 10 : cinq ? 7 : 4); x.fillRect(X - 0.5, haut + ep - (dix ? 8 : cinq ? 6 : 4), 1, dix ? 8 : cinq ? 6 : 4);
      if (c % tous === 0 && Math.min(c % 100, 100 - (c % 100)) * e >= 2000) { x.font = "600 13px " + POLICE; x.fillText(c % 100, X, haut + 22.5); }
    }
    x.restore();
    // crochet
    x.fillStyle = "#d9d9d6"; x.fillRect(fin, haut - 3, 7, ep + 13); x.fillStyle = "#8e8e8a"; x.fillRect(fin + 5, haut - 3, 2, ep + 13); x.fillStyle = "#5c5c58"; for (const y of [8, 25]) { x.beginPath(); x.arc(fin + 2.8, haut + y, 1.5, 0, 7); x.fill(); }
    // boîtier
    x.fillStyle = NOIR; x.beginPath(); x.roundRect(0, h - 62, b, 58, [13, 4, 4, 13]); x.fill(); x.fillStyle = JAUNE; x.fillRect(7, h - 40, b - 14, 26); x.fillStyle = NOIR; x.textAlign = "center"; x.font = "700 20px " + POLICE; x.fillText(v.toFixed(2).replace(".", ","), b / 2, h - 20); x.fillStyle = JAUNE; x.font = "600 10px " + POLICE; x.fillText("MÈTRES", b / 2, h - 46);
  }
}

/** Échelle de crue émaillée, comme au bord d'un canal. valeur : niveau voulu ; autre : niveau de l'eau en ce moment. */
export class Crue extends Instrument {
  position(_, y) { return ((this.h - 14 - y) / (this.h - 28)) * this.max; }
  dessiner(v, eau = 0) {
    const { x, h, l } = this, e = (h - 28) / this.max, X = l - 46, Y = (m) => h - 14 - m * e;
    x.fillStyle = "#f4f2ea"; x.fillRect(X, 8, 40, h - 16); x.strokeStyle = "rgba(0,0,0,.55)"; x.lineWidth = 1; x.strokeRect(X + 0.5, 8.5, 39, h - 17);
    x.textAlign = "right"; x.textBaseline = "alphabetic";
    for (let c = 0; c < Math.round(this.max * 100); c += 2) { const d = Math.floor(c / 10), pair = d % 2 === 0; if (c % 4 === 0 || c % 10 === 8) { x.fillStyle = d % 10 === 9 ? ROUGE : NOIR; x.fillRect(pair ? X + 3 : X + 11, Y(c / 100) - 0.02 * e, 8, 0.02 * e); } }
    for (let d = 1; d <= Math.round(this.max * 10); d++) { const y = Y(d / 10); x.fillStyle = d % 10 ? NOIR : ROUGE; x.fillRect(X + 3, y - 0.5, 16, 1); if (y > 20) { x.font = `700 ${d % 10 ? 13 : 16}px ` + POLICE; x.fillText(d % 10 ? d : d / 10 + "m", X + 37, y + 12); } }
    if (eau > 0) { x.fillStyle = "rgba(38,92,104,.42)"; x.fillRect(X, Y(eau), 40, Y(0) + 6 - Y(eau)); x.fillStyle = "rgba(255,255,255,.75)"; x.fillRect(X, Y(eau), 40, 1.5); }
    const y = Y(v); x.fillStyle = ROUGE; x.beginPath(); x.moveTo(X - 2, y); x.lineTo(X - 20, y - 10); x.lineTo(X - 20, y + 10); x.closePath(); x.fill(); x.fillStyle = NOIR; x.fillRect(X - 62, y - 11, 42, 22); x.fillStyle = "#f4f2ea"; x.textAlign = "center"; x.font = "700 14px " + POLICE; x.fillText(v.toFixed(2).replace(".", ","), X - 41, y + 5);
  }
}
