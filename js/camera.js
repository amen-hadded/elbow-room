// La caméra de l'ordinateur (ou du téléphone posé), image par image, avec le moins d'attente possible.
// Chaque image part à la carte graphique dès son arrivée. Si la carte est en retard, on saute une image : on n'en met jamais en file.
export class Camera {
  static async ouvrir({ appareil, arriere = false } = {}) {
    if (!navigator.mediaDevices?.getUserMedia) throw new Error("adresse");
    const video = { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } };
    if (appareil) video.deviceId = { exact: appareil }; else video.facingMode = arriere ? "environment" : "user";
    const c = new Camera(); c.flux = await navigator.mediaDevices.getUserMedia({ video, audio: false }); c.piste = c.flux.getVideoTracks()[0];
    const r = c.piste.getSettings(); c.id = r.deviceId; c.miroir = r.facingMode !== "environment"; c.nom = c.piste.label; return c;
  }

  static async liste() { return (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === "videoinput"); }

  /** recevoir(source, largeur, hauteur, prise) ; prise : heure de la prise de vue, sur l'horloge de performance.now(), si le navigateur la donne. */
  ecouter(recevoir) {
    this.piste.addEventListener("ended", () => { if (!this.fini) this.coupee?.(); });
    if ("MediaStreamTrackProcessor" in window) {
      const lecteur = new MediaStreamTrackProcessor({ track: this.piste, maxBufferSize: 1 }).readable.getReader(); this.lecteur = lecteur;
      (async () => {
        for (;;) {
          const { value: v, done } = await lecteur.read(); if (done || this.fini) { v?.close(); return; }
          try { recevoir(v, v.displayWidth, v.displayHeight, v.metadata?.().captureTime ?? null); } finally { v.close(); }
        }
      })();
      return;
    }
    const v = (this.video = document.createElement("video")); v.muted = v.playsInline = true; v.srcObject = this.flux; v.play();
    const suite = (_, m) => { if (this.fini) return; if (v.videoWidth) recevoir(v, v.videoWidth, v.videoHeight, m?.captureTime ?? null); attendre(); }, attendre = () => (v.requestVideoFrameCallback ? v.requestVideoFrameCallback(suite) : requestAnimationFrame(suite)); attendre();
  }

  fermer() { this.fini = true; this.lecteur?.cancel().catch(() => {}); for (const p of this.flux.getTracks()) p.stop(); if (this.video) this.video.srcObject = null; }
}

/** Dit pourquoi la caméra ne s'ouvre pas, en clair. */
export function raison(e) {
  if (e.message === "adresse") return "Le navigateur n'ouvre la caméra que depuis une adresse sûre. Lance l'appli avec « Lancer.bat », puis ouvre http://localhost:8801.";
  return {
    NotAllowedError: "La caméra est refusée pour cette page. Clique sur l'icône à gauche de l'adresse, autorise la caméra, puis réessaie.",
    NotFoundError: "Aucune caméra trouvée. Branche une webcam, puis réessaie.",
    NotReadableError: "La caméra est prise par une autre application (appel vidéo, Appareil photo). Ferme-la, puis réessaie.",
    OverconstrainedError: "Cette caméra n'est plus branchée. Rebranche-la, ou prends-en une autre.",
  }[e.name] || "La caméra ne s'ouvre pas : " + e.message;
}
