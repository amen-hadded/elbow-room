// Pousse-murs : enchaînement des écrans, gestes, cadence des images.
import { GL } from "./gl.js";
import { Moteur } from "./moteur.js";
import { PieceEssai } from "./essai.js";
import { Fixe } from "./fixe.js";
import { Camera, raison } from "./camera.js";
import { Telephone, compatible } from "./telephone.js";
import { Cadreur } from "./cadreur.js";
import { Metre, Crue } from "./metre.js";
import { segments, orienter, proposer } from "./lignes.js";
import { cameraDe, saisir, tirer, completerBords } from "./cadre.js";
import { identite, pose } from "./maths.js";

const $ = (n) => document.getElementById(n), corps = document.body, scene = $("scene"), attendre = (ms) => new Promise((o) => setTimeout(o, ms)), prochaine = () => new Promise((o) => requestAnimationFrame(o));
const RECUL_MAX = 4, EAU_MAX = 1.6;

/* ---------- Ce qui est écrit à l'écran ---------- */

let etape = "charge"; const aller = (e) => { etape = e; corps.dataset.etape = e; };
const insecables = (t) => t.replace(/ ([:;?!»])/g, "\u00a0$1").replace(/« /g, "«\u00a0");      // jamais un « : » seul en début de ligne
/** Un texte et ses boutons : { "Libellé": action } ; un libellé qui commence par * est le bouton principal. */
function dire(texte, boutons = {}, note = "") {
  $("dire").textContent = insecables(texte); $("note").textContent = insecables(note); $("jauge").hidden = $("reglage").hidden = $("code").hidden = true;
  $("actions").replaceChildren(...Object.entries(boutons).map(([n, f]) => { const b = document.createElement("button"); b.textContent = n.replace("*", ""); if (n[0] === "*") b.className = "plein"; b.onclick = f; return b; }));
}
let suite = 0; const progres = (x) => { suite++; $("jauge").hidden = false; $("jauge").firstElementChild.style.width = 100 * x + "%"; };
function jauge(duree) { const j = $("jauge"), i = j.firstElementChild, t0 = performance.now(), n = ++suite; j.hidden = false; const f = () => { if (n !== suite) return; const x = (performance.now() - t0) / duree; i.style.width = 100 * (x < 0.8 ? x : 1 - 0.2 * Math.exp(-(x - 0.8) / 0.2)) + "%"; if (!j.hidden) requestAnimationFrame(f); }; f(); }
let son = null; function bip(f, d = 0.09, v = 0.12) { try { son ||= new AudioContext(); const o = son.createOscillator(), g = son.createGain(), t = son.currentTime; o.frequency.value = f; g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(1e-3, t + d); o.connect(g).connect(son.destination); o.start(t); o.stop(t + d); } catch {} }

/* ---------- Le mur : doigt, ruban, clavier, élan ---------- */

const jeu = {
  recul: 0, v: 0, but: null, raideur: 9, prise: null, eau: 0, touche: false,
  viser(r, raideur = 9) { this.but = Math.max(0, Math.min(RECUL_MAX, r)); this.raideur = raideur; },
  zero() { Object.assign(this, { recul: 0, v: 0, but: null, prise: null, eau: 0 }); },
  /** Rend vrai si le mur a bougé. */
  avancer(dt, cam) {
    const avant = this.recul; if (!dt) return false;
    if (this.prise) {
      const p = this.prise, d = [p.vers[0] - p.de[0], p.vers[1] - p.de[1]], libre = () => p.depuis + 1.7 * (d[0] * p.sens[0] + d[1] * p.sens[1]), n = Math.hypot(...d); let r = (cam && p.P && tirer(cam, p.P, p.vers)) ?? libre();
      if (r <= 0 && p.depuis < 0.02 && n > 0.03 && (!p.choisi || n < 0.15)) { p.P = null; p.choisi = true; p.sens = d.map((v) => v / n); r = libre(); }      // contre le mur, tirer dans n'importe quel sens le fait partir
      r = Math.min(r, p.depuis + 14 * n);      // tout près du point de fuite, un petit geste ferait un bond de plusieurs mètres
      this.recul = Math.max(0, Math.min(RECUL_MAX, r)); this.v += ((this.recul - avant) / dt - this.v) * (1 - Math.exp(-dt / 0.05));
    } else if (this.but !== null) {
      for (let n = Math.ceil(dt / 0.008), k = this.raideur, h = dt / n; n > 0; n--) { this.v += (k * k * (this.but - this.recul) - 2 * k * this.v) * h; this.recul += this.v * h; }
      if (Math.abs(this.but - this.recul) < 5e-4 && Math.abs(this.v) < 3e-3) { this.recul = this.but; this.but = null; this.v = 0; }
    } else if (this.v) { this.recul += this.v * dt; this.v *= Math.exp(-dt / 0.22); if (Math.abs(this.v) < 6e-3) this.v = 0; }
    if (this.recul <= 0 || this.recul >= RECUL_MAX) { this.recul = Math.max(0, Math.min(RECUL_MAX, this.recul)); if (this.but === null) this.v = 0; }
    return this.recul !== avant;
  },
};
const metre = new Metre($("metre"), { max: RECUL_MAX, changer: (v) => { agir(); Object.assign(jeu, { recul: v, v: 0, but: null }); } });
const crue = new Crue($("crue"), { max: EAU_MAX, changer: (v) => { agir(); jeu.eau = v < 0.015 ? 0 : v; } });
/** L'utilisateur agit : la démonstration s'arrête, l'aide disparaît. */
function agir() { jeu.touche = true; mode?.agir?.(); }

const ou = (e) => { const r = scene.getBoundingClientRect(), x = (e.clientX - r.left) / r.width; return [(scene.classList.contains("miroir") ? 1 - x : x) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2]; };
scene.addEventListener("pointerdown", (e) => {
  if (!mode?.pret || !["accueil", "joue"].includes(etape) || !e.isPrimary || e.button) return; const de = ou(e), cam = mode.cam, P = cam && saisir(cam, de, jeu.recul); scene.setPointerCapture(e.pointerId); scene.classList.add("tenu"); agir();
  Object.assign(jeu, { but: null, v: 0, prise: { P: P && tirer(cam, P, de) !== null ? P : null, de, vers: de, depuis: jeu.recul, sens: [0, 1] } });
});
scene.addEventListener("pointermove", (e) => { if (jeu.prise && e.isPrimary) jeu.prise.vers = ou(e); });
for (const n of ["pointerup", "pointercancel"]) scene.addEventListener(n, () => { if (!jeu.prise) return; jeu.prise = null; jeu.v = Math.max(-3, Math.min(3, Math.abs(jeu.v) > 0.12 ? jeu.v : 0)); scene.classList.remove("tenu"); });
addEventListener("wheel", (e) => { if (mode?.pret && ["accueil", "joue"].includes(etape)) { agir(); jeu.viser((jeu.but ?? jeu.recul) - e.deltaY * 0.0012); } }, { passive: true });
addEventListener("keydown", (e) => {
  if (e.ctrlKey || e.altKey || e.metaKey || !mode?.pret || !["accueil", "joue"].includes(etape)) return; const surEau = document.activeElement === $("crue"), pas = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1, PageUp: 5, PageDown: -5 }[e.key];
  if (pas) { agir(); if (surEau) jeu.eau = Math.max(0, Math.min(EAU_MAX, jeu.eau + 0.05 * pas)); else jeu.viser((jeu.but ?? jeu.recul) + 0.1 * pas); } else if (e.key === "0" || e.key === "Home") { agir(); jeu.viser(0, 6); jeu.eau = 0; } else if (e.key === " " && document.activeElement?.tagName !== "BUTTON") comparer = true; else if (e.key === "h" || e.key === "H") corps.classList.toggle("nu"); else return; e.preventDefault();
});
addEventListener("keyup", (e) => { if (e.key === " ") comparer = false; });
let comparer = false, dernierGeste = 0; for (const n of ["pointermove", "pointerdown", "keydown"]) addEventListener(n, () => { dernierGeste = performance.now(); corps.classList.remove("repos"); });

/* ---------- La toile : une neuve par mode, pour rendre toute la mémoire de la carte graphique en changeant ---------- */

let mode = null, G = null, ecran = null, attente = [], chrono = null; const mesure = { ms: 0, retard: null, images: 0, sautees: 0, debut: 0, ips: 0 };
function toile(l, h, xr = false) {
  if (G) { G.gl.getExtension("WEBGL_lose_context")?.loseContext(); G = null; } attente = []; const c = document.createElement("canvas"); c.id = "vue"; c.width = l; c.height = h; $("vue").replaceWith(c); document.documentElement.style.setProperty("--ar", l / h); corps.classList.toggle("large", l > h);
  const gl = c.getContext("webgl2", { antialias: false, alpha: false, depth: false, stencil: false, xrCompatible: xr }); if (!gl) throw new Error("Ce navigateur n'a pas WebGL 2. Essaie avec Chrome ou Edge à jour.");
  G = new GL(gl); if (!G.flottant) throw new Error("La carte graphique ne sait pas calculer en virgule flottante : l'appli ne peut pas tourner ici."); ecran = { fbo: null, l, h };
  const x = gl.getExtension("EXT_disjoint_timer_query_webgl2"); chrono = x && { x, libres: [], file: [] };
}
/** La carte a-t-elle encore du travail en retard ? Si oui, on saute l'image plutôt que de la mettre en file. */
function occupee() { const { gl } = G; attente = attente.filter((s) => { if (gl.clientWaitSync(s.f, 0, 0) === gl.TIMEOUT_EXPIRED) return true; gl.deleteSync(s.f); if (s.prise !== null) { const r = performance.now() - s.prise; if (r > 0 && r < 2000) mesure.retard = mesure.retard === null ? r : mesure.retard * 0.9 + r * 0.1; } return false; }); return attente.length > 1; }
function mesurer(prise, f) {
  const { gl } = G, c = chrono; let q = null;
  if (c) { while (c.file.length && gl.getQueryParameter(c.file[0], gl.QUERY_RESULT_AVAILABLE)) { const r = c.file.shift(), ns = gl.getQueryParameter(r, gl.QUERY_RESULT); if (!gl.getParameter(c.x.GPU_DISJOINT_EXT) && ns) mesure.ms = mesure.ms ? mesure.ms * 0.9 + ns * 1e-7 : ns * 1e-6; c.libres.push(r); } if (c.file.length < 4) { q = c.libres.pop() || gl.createQuery(); gl.beginQuery(c.x.TIME_ELAPSED_EXT, q); } }
  f(); if (q) { gl.endQuery(c.x.TIME_ELAPSED_EXT); c.file.push(q); } attente.push({ f: gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0), prise }); gl.flush(); mesure.images++;
}
setInterval(() => {
  const t = performance.now(); mesure.ips = Math.round((mesure.images * 1000) / (t - mesure.debut)); mesure.images = 0; mesure.debut = t; if ($("mesures").hidden) return;
  $("mesures").textContent = `${mesure.ips} images par seconde\ncalcul : ${mesure.ms ? mesure.ms.toFixed(1).replace(".", ",") + " ms par image" : "non mesuré par ce navigateur"}` + (mesure.retard !== null && mode instanceof Webcam ? `\nprise de vue → image prête : ${Math.round(mesure.retard)} ms` : "") + (mode?.F?.pret ? `\nrecalage de la caméra : ${mode.F.suivi.ms.toFixed(1).replace(".", ",")} ms` : "") + (mesure.sautees ? `\nimages sautées : ${mesure.sautees}` : "") + (mode?.details ? "\n" + mode.details() : "");
}, 700);

function outils(l) { $("outils").replaceChildren(...Object.entries(l).map(([n, f]) => { const b = document.createElement("button"); b.textContent = n; f(b); return b; })); }
const bouton = (f) => (b) => (b.onclick = f), tenir = (b) => { b.onpointerdown = (e) => { b.setPointerCapture(e.pointerId); comparer = true; }; b.onpointerup = b.onpointercancel = () => (comparer = false); }, outilMesures = (b) => { b.setAttribute("aria-pressed", !$("mesures").hidden); b.onclick = () => { $("mesures").hidden = !$("mesures").hidden; b.setAttribute("aria-pressed", !$("mesures").hidden); }; };
const enregistrer = (blob, ext) => { const a = document.createElement("a"), d = new Date(); a.href = URL.createObjectURL(blob); a.download = `pousse-murs-${d.toISOString().slice(0, 10)}-${d.toTimeString().slice(0, 8).replaceAll(":", "")}.${ext}`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 20000); };
/** Photo et vidéo montrent la pièce à l'endroit, même si l'écran fait miroir : les textes s'y lisent. */
function photo() { mode.redessiner(); $("vue").toBlob((b) => enregistrer(b, "png"), "image/png"); }
function filmer(b) {
  let m = null; b.onclick = () => {
    if (m) { m.stop(); return; } const type = ["video/mp4;codecs=avc1.42E01F", "video/webm;codecs=vp9", "video/webm"].find((t) => MediaRecorder.isTypeSupported(t)), bouts = [], flux = $("vue").captureStream(30); m = new MediaRecorder(flux, { mimeType: type, videoBitsPerSecond: 8e6 });
    m.ondataavailable = (e) => bouts.push(e.data); m.onstop = () => { m = null; b.textContent = "Filmer"; b.classList.remove("filme"); enregistrer(new Blob(bouts, { type }), type.includes("mp4") ? "mp4" : "webm"); }; m.start(); b.textContent = "Arrêter"; b.classList.add("filme");
  };
}

/* ---------- Pièce d'essai : tout se passe comme avec un téléphone qu'on promène, mais dans une pièce calculée ---------- */

class Essai {
  eau = true;
  async demarrer() {
    toile(1280, 720); const E = (this.E = new PieceEssai(G)); await E.charger("essai"); if (mode !== this) return; this.M = new Moteur(G, { l: 1280, h: 720 }); this.M.doux = true; this.visible = true; aller("accueil"); accueil();
    // relevé : cinquante vues prises en se déplaçant, comme on balaierait la pièce avec un téléphone
    this.M.definirPiece({ M: identite(), L: 4.6, H: 2.6, zs: 3 }); const chemin = (u) => { const w = 6.2832 * u, h = PieceEssai.main(u * 9); return pose([2.45 + 0.75 * Math.sin(w) + h.pos[0], 1.46 + 0.12 * Math.sin(2 * w) + h.pos[1], 4.35 - 0.35 * Math.cos(w) + h.pos[2]], 0.02 + 0.34 * Math.sin(2 * w + 0.6) + h.ang[0], -0.1 + 0.26 * Math.sin(3 * w) + h.ang[1], h.ang[2]); };
    for (let i = 0; i < 50; i++) { if (mode !== this) return; this.M.relever(E.filmer(chemin(i / 50), i / 30), 2); if (i % 4 === 3) await prochaine(); }
    await this.M.completer(); if (mode !== this) return; this.pret = true; corps.classList.add("mur", "eau"); this.depart = performance.now();
  }
  agir() { if (!this.vu) { this.vu = true; } }
  image(t, dt) {
    if (!this.visible || occupee()) return; const h = PieceEssai.main(t, 1.2), P = pose([2.55 + h.pos[0], 1.46 + h.pos[1], 4.75 + h.pos[2]], 0.045 + h.ang[0], -0.08 + h.ang[1], h.ang[2]);
    if (this.pret && !jeu.touche) { const s = ((performance.now() - this.depart) / 1000) % 15; jeu.viser(s < 0.8 ? 0 : s < 9 ? 2.2 : 0, 1.5); }      // tant que personne n'y touche, le mur bouge tout seul
    mesurer(null, () => { const im = this.E.filmer(P, t); this.cam = cameraDe(im.vue, im.proj, [P[12], P[13], P[14]]); jeu.avancer(dt, this.cam); this.M.eau.but = jeu.eau; this.M.rendre(im, ecran, { recul: comparer ? 0 : jeu.recul, dt }); }); crue.montrer(jeu.eau, this.M.eau.niveau);
  }
  redessiner() {}
  fermer() { this.M?.ouvrier?.terminate(); }
}
function accueil() {
  scene.classList.remove("miroir"); outils({}); const tel = matchMedia("(pointer: coarse)").matches, ici = ["localhost", "127.0.0.1"].includes(location.hostname), ouvrir = () => ouvrirCamera({ arriere: tel }), l = {};
  if (peutMarcher) { l["*Pousser un mur chez moi"] = hote.marcher; l["Depuis un seul endroit"] = ouvrir; } else l["*Ouvrir ma caméra"] = ouvrir; if (!tel && ici) l["Avec mon téléphone"] = montrerCode;
  dire("Attrape le mur du fond et pousse. La pièce s'agrandit dans l'image, au moment même où tu la filmes.", l, "Ici, c'est une pièce d'essai : tire le mètre jaune, ou le mur lui-même. Rien de ce que voit la caméra ne quitte cet appareil.");
}

/* ---------- Téléphone : l'ordinateur montre un code à scanner ; sur le téléphone, on marche dans la pièce agrandie ---------- */

let peutMarcher = false; const chezSoi = () => lancer(peutMarcher ? new Vitrine() : new Essai());
/** L'accueil du téléphone : deux images fixes. Calculer la pièce d'essai le ferait chauffer et attendre avant même d'avoir commencé. */
class Vitrine {
  demarrer() { aller("accueil"); corps.classList.add("vitrine"); outils({}); scene.classList.remove("miroir"); dire("Attrape le mur du fond et pousse. La pièce s'agrandit dans l'image, au moment même où tu la filmes.", { "*Pousser un mur chez moi": hote.marcher, "Voir la pièce d'essai": () => lancer(new Essai()) }, "Rien de ce que voit la caméra ne quitte ce téléphone."); }
  fermer() { corps.classList.remove("vitrine"); }
}
const hote = {
  jeu, dire, aller, outils: (l) => outils(Object.fromEntries(Object.entries(l).map(([n, f]) => [n, f === "tenir" ? tenir : f === "mesures" ? outilMesures : bouton(f)]))), bip, jauge, progres, toile, carte: () => ({ G }), poser: () => ouvrirCamera({ arriere: true }), marcher: () => lancer(new Telephone(hote)), retour: () => chezSoi(),
  actif: (m) => mode === m, comparer: () => comparer, montrer: (niveau) => { metre.montrer(jeu.recul); crue.montrer(jeu.eau, niveau); }, mesurer: (f) => { occupee(); mesurer(null, f); }, cadence: () => {},
};
async function montrerCode() {
  dire("Je prépare l'adresse pour le téléphone…"); let r; try { r = await (await fetch("/telephone", { method: "POST" })).json(); } catch { r = { erreur: "Lance l'appli avec « Lancer.bat » : c'est elle qui parle au téléphone." }; }
  if (r.erreur) { dire(r.erreur, { "*Réessayer": montrerCode, Retour: accueil }); return; }
  dire("Scanne ce code avec le téléphone, sur le même Wi-Fi.", { Retour: accueil }, "Chrome dira que la connexion n'est pas privée : c'est l'adresse de ton ordinateur. Touche « Paramètres avancés », puis « Continuer ». Si Windows demande la permission pour Python, accepte pour les réseaux privés.");
  const n = r.code?.length, c = $("code"); c.hidden = false; c.replaceChildren(); if (n) { const s = document.createElementNS("http://www.w3.org/2000/svg", "svg"), p = document.createElementNS("http://www.w3.org/2000/svg", "path"); s.setAttribute("viewBox", `-4 -4 ${n + 8} ${n + 8}`); p.setAttribute("d", r.code.flatMap((l, y) => [...l].map((v, x) => (v === "1" ? `M${x} ${y}h1v1h-1z` : ""))).join("")); s.append(p); c.append(s); }
  for (const a of r.adresses.slice(0, 3)) { const e = document.createElement("b"); e.textContent = a; c.append(e); }
}

/* ---------- Webcam, ou caméra du téléphone : elle apprend la pièce vide sans bouger, puis on la promène comme on veut ---------- */

async function ouvrirCamera(o = {}) {
  dire("Autorise la caméra dans la fenêtre du navigateur.", {}); let c; try { c = await Camera.ouvrir(o); } catch (e) { dire(raison(e), { "*Réessayer": () => ouvrirCamera(o), ...(o.appareil ? { "Une autre caméra": () => ouvrirCamera() } : {}), Retour: chezSoi }); return; }
  corps.classList.remove("mur", "eau"); jeu.zero(); lancer(new Webcam(c));
}

class Webcam {
  constructor(camera) { this.camera = camera; this.tient = 1; }
  /** De combien le mur recule à l'écran. */
  get recul() { const t = this.tient; return comparer ? 0 : jeu.recul * t * t * (3 - 2 * t); }
  /** La caméra telle qu'elle est en ce moment, pour que le doigt attrape le mur là où il se voit. */
  get cam() { const p = this.F?.place; return p ? cameraDe(p.vue, p.proj, p.oeil) : this.F?.cam; }
  demarrer() { aller("dehors"); dire("La caméra s'allume…"); this.camera.coupee = () => dire("La caméra s'est arrêtée.", { "*La rouvrir": () => ouvrirCamera({ appareil: this.camera.id }), Retour: chezSoi }); this.camera.ecouter((...a) => this.recevoir(...a)); }

  recevoir(source, l, h, prise) {
    if (mode !== this) return; if (!this.F || this.l !== l || this.h !== h) { if (this.F) { this.F.ouvrier?.terminate(); this.F.suivi.fermer(); this.pret = false; } this.l = l; this.h = h; toile(l, h); this.F = new Fixe(G, { l, h }); this.F.doux = true; this.tex = G.texture(l, h, "rgba8"); scene.classList.toggle("miroir", this.camera.miroir); this.inviter(); }
    if (occupee()) { mesure.sautees++; return; } const { gl } = G, t = performance.now();
    mesurer(prise, () => {
      gl.bindTexture(gl.TEXTURE_2D, this.tex.tex); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, source); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      const tex = this.F.redresser(this.tex); this.im = { tex, l, h, t: t / 1000 }; this.dernier = t;
      if (etape === "cadre") { this.F.montrer(this.F.fond, ecran); return; }
      if (this.apprend) this.F.apprendre(this.im); else if (!this.pret) this.F.veiller(this.im);
      if (this.pret && etape === "joue") this.F.rendre(this.im, ecran, { recul: this.recul }); else this.F.montrer(tex, ecran);
    });
    if (this.pret && etape === "joue") {
      const n = this.F.perdue; this.tient = Math.max(0, Math.min(1, this.tient + (n > 3 ? -0.2 : n ? 0 : 0.2)));      // vraiment perdu : le mur revient à sa place, en douceur, et repart dès qu'on se retrouve
      if (n > 75 && !this.prevenu) { this.prevenu = true; dire("Je ne reconnais plus la pièce. Montre-moi le mur du fond.", { "Refaire le fond": () => this.apprendre() }); } else if (!n && this.prevenu) { this.prevenu = false; dire(""); }
    }
  }
  /** Entre deux images de la caméra, le mur suit quand même le doigt. */
  image(t, dt) { if (!this.pret || etape !== "joue") return; const bouge = jeu.avancer(dt, this.cam); if (bouge && performance.now() - this.dernier > 9 && !attente.length) mesurer(null, () => this.redessiner()); }
  redessiner() { this.dernier = performance.now(); this.F.rendre({ ...this.im, neuve: false }, ecran, { recul: this.recul }); }

  async inviter() {
    this.tour = null; $("compte").textContent = ""; aller("dehors"); outils({}); const autres = (await Camera.liste()).filter((d) => d.deviceId !== this.camera.id), l = { "*Je sors": () => this.apprendre() }; if (autres.length) l["Autre caméra"] = () => ouvrirCamera({ appareil: autres[0].deviceId }); l.Retour = chezSoi;
    dire("Pose la caméra face au mur, avec ses coins dans l'image si c'est possible. Ensuite, sors du champ : elle doit voir la pièce vide pendant trois secondes.", l, "Un bip te dira quand revenir. Après, tu pourras bouger la caméra.");
  }

  async apprendre() {
    this.pret = false; this.prevenu = this.regle = false; corps.classList.remove("mur"); outils({}); jeu.zero(); aller("dehors"); dire("Sors du champ. Pour l'instant, la caméra reste posée.", { Annuler: () => this.inviter() }); const tour = (this.tour = {}), encore = () => mode === this && this.tour === tour && etape === "dehors";
    for (let n = 5; n > 0; n--) { $("compte").textContent = n; bip(440, 0.06); await attendre(1000); if (!encore()) { $("compte").textContent = ""; return; } } $("compte").textContent = "";
    dire("J'attends que plus rien ne bouge…"); for (let calme = 0, k = 0; k < 70 && calme < 9; k++) { await attendre(100); if (!encore()) return; calme = this.F.agite < 0.04 ? calme + 1 : 0; }
    dire("Je regarde la pièce vide. Reste dehors."); jauge(2800); this.F.oublier(this.l, this.h); this.apprend = true; const t0 = performance.now(); while (performance.now() - t0 < 2800 || (this.F.images < 24 && performance.now() - t0 < 9000)) { await attendre(50); if (!encore()) { this.apprend = false; return; } }
    this.apprend = false; bip(660, 0.12); await attendre(140); bip(990, 0.3); await this.F.retenir(); const { gris, rgb, l, h } = await this.F.petite(); this.o = orienter(segments(gris, l, h), l, h); Object.assign(this, proposer(this.o, rgb, l, h)); await this.construire();
  }

  async construire() {
    this.pret = false; aller("calcule"); dire("Tu peux revenir. Je construis ce qu'il y a derrière le mur…"); jauge(4600); const c = this.F.cadrer(this.o, completerBords(this.o, this.bords), { avance: this.avance }); if (!c) { this.cadrer("Ce cadre ne donne pas une pièce possible. Écarte les bords."); return; }
    try { await this.F.finir(); } catch (e) { dire("Le calcul a échoué : " + e.message, { "*Recommencer": () => this.apprendre() }); return; } if (mode !== this) return; this.pret = true; this.tient = 1; this.jouer();
  }
  jouer() {
    aller("joue"); corps.classList.add("mur"); jeu.zero();
    outils({ Cadre: bouton(() => this.cadrer()), "Refaire le fond": bouton(() => this.apprendre()), "Voir le vrai mur": tenir, Photo: bouton(photo), Filmer: filmer, Mesures: outilMesures, "Plein écran": bouton(() => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen())), Quitter: bouton(chezSoi) });
    dire("Attrape le mur du fond et pousse. Tu peux bouger la caméra : il reste à sa place.", {}, Object.values(this.bords).every((v) => v === null) ? "Les coins du mur se voient dans l'image ? Place-les avec « Cadre » : le vrai sol et les vrais côtés s'allongeront." : this.regle ? "" : "La coupe suit les arêtes que j'ai trouvées. Si elle traverse un meuble, corrige-la avec « Cadre ».");
  }
  agir() { if (etape === "joue" && !this.prevenu) dire(""); }

  cadrer(pourquoi) {
    aller("cadre"); corps.classList.remove("mur"); outils({}); const r = $("avance"), dit = () => { $("avanceDit").textContent = this.cadreur.avance ? "+ " + this.cadreur.avance.toFixed(2).replace(".", ",") + " m" : "contre le mur"; };
    this.cadreur ||= new Cadreur($("cadre"), () => ($("reglage").hidden = !this.cadreur.visible)); this.cadreur.ouvrir(this.o, this.bords, { l: this.l, h: this.h, miroir: this.camera.miroir, avance: this.avance }); this.F.montrer(this.F.fond, ecran);
    dire(pourquoi || "Tire chaque bord jusqu'au coin du mur du fond. Si un coin ne se voit pas, laisse le bord où il est.", { "*C'est bon": () => { Object.assign(this, { o: this.cadreur.o, bords: this.cadreur.bords, avance: this.cadreur.visible ? this.cadreur.avance : 0, regle: true }); this.construire(); }, Annuler: () => (this.pret ? this.jouer() : this.construire()) }, "La croix blanche est le point de fuite. Elle est déjà placée ; ne la bouge que si les lignes ne suivent pas la pièce.");
    r.value = this.avance; r.oninput = () => { this.cadreur.avance = +r.value; this.cadreur.dessiner(); dit(); }; dit(); $("reglage").hidden = !this.cadreur.visible;
  }
  fermer() { this.camera.fermer(); this.F?.ouvrier?.terminate(); this.F?.suivi.fermer(); $("compte").textContent = ""; }
}

/* ---------- Marche ---------- */

function lancer(m) { mode?.fermer?.(); mode = m; jeu.zero(); jeu.touche = false; corps.classList.remove("mur", "eau", "nu"); mesure.retard = null; mesure.ms = 0; mesure.sautees = 0; Promise.resolve(m.demarrer()).catch((e) => { console.error(e); if (mode === m) dire(e.message, { "*Recharger": () => location.reload() }); }); }
let avant = 0; function battre(t) {
  const dt = Math.min(0.1, (t - avant) / 1000); avant = t; mode?.image?.(t / 1000, dt); metre.montrer(jeu.recul); $("metre").setAttribute("aria-valuenow", jeu.recul.toFixed(2)); $("crue").setAttribute("aria-valuenow", jeu.eau.toFixed(2));
  if (etape === "joue" && t - dernierGeste > 3500 && !document.activeElement?.closest?.("#outils")) corps.classList.add("repos"); requestAnimationFrame(battre);
}
requestAnimationFrame(battre); compatible().then((v) => { peutMarcher = v && matchMedia("(pointer: coarse)").matches; chezSoi(); }); globalThis.pousseMurs = { jeu, get mode() { return mode; }, mesure };
