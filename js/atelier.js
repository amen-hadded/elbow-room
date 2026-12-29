// Fil séparé de l'affichage. Le téléphone en ouvre trois : l'un suit la pièce image après image, l'autre reconnaît ce qu'il y a dans les images, le dernier
// fabrique le sol et les murs neufs.
import { Cerveau } from "./cerveau.js";
import { solNeuf } from "./sol.js";
import { mursNeufs, FL, FZ, Z0, Z1 } from "./flancs.js";
import { Nommer } from "./nommer.js";
import { etendue, teinte, MUR, SOL, PLAFOND, TAPIS } from "./noms.js";

let K = null, N = null; const souvenir = [];      // tailles de carreaux déjà reconnues dans cette pièce
/** Le sol devant la coupe et les bandes de côté, vus de toutes les images nommées : 0 autre chose, 1 un tapis, 2 du sol nu ou de la peinture, 3 on ne sait pas. */
function masques(vues, P) {
  const large = P.xd - P.xg, coin = (x, y, z) => [P.X[0] * x + P.Z[0] * (P.z + z), P.sol + y, P.X[2] * x + P.Z[2] * (P.z + z)], X = (d) => P.X.map((q) => q * d), Z = (d) => P.Z.map((q) => q * d), n = 48, m = 20;
  const avis = (V, bons) => Uint8Array.from({ length: V.length / 8 }, (_, k) => { let t = 0; for (let q = 0; q < 8; q++) t += V[8 * k + q]; if (t < 0.5) return 3; let b = 0; for (const q of bons) b += V[8 * k + q]; return b > 0.45 * t ? 2 : V[8 * k + TAPIS] + b > 0.5 * t ? 1 : 0; });
  const cote = (x) => avis(etendue(vues, coin(x, 0, Z0), [0, P.H, 0], Z(Z1 - Z0), n, m), [MUR, PLAFOND, SOL]); return { n, m, sol: avis(etendue(vues, coin(P.xg, 0, 0), X(large), Z(2.4), n, n), [SOL]), cotes: [cote(P.xd), avis(etendue(vues, coin(P.xg, P.H, Z0), X(large), Z(Z1 - Z0), n, m), [PLAFOND, MUR]), cote(P.xg)] };
}
/** Efface d'une mémoire l × h ce que le masque refuse (moins que `bas`). */
function masquer(rgba, l, h, y0, M, n, m, bas) { let reste = 0; for (let y = 0; y < h; y++) for (let x = 0; x < l; x++) { const k = 4 * ((y + y0) * l + x) + 3; if (M[Math.floor((y * m) / h) * n + Math.floor((x * n) / l)] < bas) rgba[k] = 0; else if (rgba[k] > 50) reste++; } return reste / (l * h); }

self.onmessage = ({ data: m }) => {
  const t0 = performance.now(), dire = (o, l = []) => postMessage({ ...o, ms: performance.now() - t0 }, l);
  if (m.image) { K ||= new Cerveau(); const { id, epoque, t } = m.image, r = K.voir(m.image); dire({ suivi: { id, epoque, t, T: [...r.T], etat: r.etat, nombre: r.nombre, piece: r.piece || null, sur: r.sur || 0, pret: !!r.pret, cartes: K.R.cartes.length } }); }
  if (m.noms) K?.nommer(m.noms.id, m.noms);
  if (m.ouvre) fetch(new URL("./noms.bin", import.meta.url)).then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error("noms.bin : " + r.status)))).then((b) => Nommer.ouvrir(b)).then((n) => { N = n; dire({ nommeur: !!n }); }, (e) => { console.warn(e); dire({ nommeur: false }); });
  if (m.nomme && N) { const { id, rgba, l, h } = m.nomme, r = N.voir(rgba, l, h), peau = teinte(rgba, l, h, r); dire({ noms: { id, l: r.l, h: r.h, v: r.v, peau } }, [r.v.buffer, ...(peau ? [peau.buffer] : [])]); }
  if (m.releve) { const { piece, oeil, ids, numero } = m.releve; K.adoptee = piece; const S = K.volumes(piece, oeil), solides = S.devant(K.R.noms), relief = S.relief(); dire({ releve: { numero, piece, oeil, solides, relief, places: ids.map((i) => K.placeDe(i)), masques: K.R.noms.length > 5 ? masques(K.R.noms, piece) : null } }, [relief.buffer, ...(solides ? [solides.octets.buffer] : [])]); }
  if (m.masques) dire({ masques: K.R.noms.length > 5 ? masques(K.R.noms, m.masques) : null });
  if (m.fige) K.figer(m.fige);
  if (m.sol) { const { rgba, l, h, M } = m.sol; if (M) { const nu = rgba.slice(); if (masquer(nu, l, h, 0, M.sol, M.n, M.n, 2) > 0.03) m.sol.rgba = nu; else masquer(rgba, l, h, 0, M.sol, M.n, M.n, 1); } let r = null; try { r = solNeuf({ ...m.sol, souvenir }); } catch (e) { console.warn(e); } dire({ sol: r && { rgba: r.rgba, l: r.l, h: r.h, longueur: r.longueur, infos: r.infos } }, r ? [r.rgba.buffer] : []); }
  if (m.murs) { const { rgba, M } = m.murs; if (M) for (let b = 0; b < 3; b++) masquer(rgba, FL, FZ, b * FZ, M.cotes[b], M.n, M.m, 2); if (M && m.murs.sol) { const s = m.murs.sol, nu = s.rgba.slice(); if (masquer(nu, s.l, s.h, 0, M.sol, M.n, M.n, 2) > 0.03) m.murs.sol = { ...s, rgba: nu }; } const r = mursNeufs(m.murs); dire({ murs: r.M, infos: r.infos }, [r.M.buffer]); }
};
