"""Pousse-murs : sert la page à cet ordinateur, et à ton téléphone quand tu le demandes.

    python serveur.py [--port 8801] [--sans-navigateur]

http://localhost:8801 ne répond qu'à cet ordinateur. Un téléphone n'ouvre sa caméra que depuis une adresse chiffrée (https) :
elle n'est ouverte, sur ton Wi-Fi seulement, qu'au moment où tu cliques sur « Avec mon téléphone ».
Aucune image n'est envoyée : le téléphone reçoit la page, et calcule tout lui-même.
"""
import argparse, datetime, http.server, ipaddress, json, os, shutil, socket, ssl, subprocess, sys, threading, urllib.parse, urllib.request, webbrowser
from pathlib import Path

ICI = Path(__file__).resolve().parent
FICHIERS, DOSSIERS = ("index.html", "style.css"), ("js", "essai")              # rien d'autre ne sort de ce dossier
TYPES = {".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json", ".png": "image/png", ".webp": "image/webp", ".bin": "application/octet-stream"}


class Page(http.server.SimpleHTTPRequestHandler):
    protocol_version, timeout, local = "HTTP/1.1", 30, True

    def __init__(self, *a, **k): super().__init__(*a, directory=str(ICI), **k)
    def log_message(self, *a): pass
    def guess_type(self, chemin): return TYPES.get(Path(chemin).suffix.lower(), "application/octet-stream")
    def end_headers(self):
        self.send_header("Cache-Control", "no-cache"); self.send_header("X-Content-Type-Options", "nosniff"); super().end_headers()

    def json(self, objet, code=200):
        d = json.dumps(objet).encode(); self.send_response(code); self.send_header("Content-Type", "application/json"); self.send_header("Content-Length", str(len(d))); self.end_headers(); self.wfile.write(d)

    def ici(self):
        """La demande vient-elle bien d'une page de cet ordinateur ?"""
        hote = (self.headers.get("Host") or "").rsplit(":", 1)[0]; origine = self.headers.get("Origin")
        return self.local and hote in ("localhost", "127.0.0.1") and (origine is None or origine == "http://" + self.headers["Host"])

    def send_head(self):
        """Seulement les fichiers de la page : on juge le vrai chemin, une fois l'adresse décodée."""
        demande = urllib.parse.unquote(self.path.split("?")[0].split("#")[0]).lstrip("/") or "index.html"
        try: vrai = (ICI / demande).resolve(); parts = vrai.relative_to(ICI).parts
        except (OSError, ValueError): parts = ()
        permis = parts and ":" not in demande and "\\" not in demande and vrai.is_file() and vrai.suffix.lower() in TYPES and (parts[0] in DOSSIERS if len(parts) > 1 else parts[0] in FICHIERS)
        if not permis: self.send_error(404); return None
        self.path = "/" + urllib.parse.quote("/".join(parts)); return super().send_head()

    def do_GET(self):
        if self.path == "/etat" and self.ici(): self.json({"appli": "pousse-murs"})
        else: super().do_GET()

    def do_POST(self):
        self.rfile.read(min(int(self.headers.get("Content-Length") or 0), 4096))
        if self.path != "/telephone" or not self.ici(): self.send_error(404); return
        try: self.json(ouvrir_telephone(self.server.port_telephone))
        except Exception as e: self.json({"erreur": str(e)}, 500)


class PageTelephone(Page): local = False


# ---------- Téléphone : adresse sur le Wi-Fi, certificat, code à scanner ----------

VIRTUELLES = ("192.168.56.", "192.168.99.", "192.168.122.")              # VirtualBox, Docker, libvirt : aucun téléphone ne passe par là

def adresses():
    """Adresses de cet ordinateur sur le réseau local, en commençant par celle qui mène à Internet : le Wi-Fi."""
    trouvees, principale = [], None
    try:
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s: s.connect(("192.0.2.1", 9)); principale = s.getsockname()[0]; trouvees.append(principale)      # rien n'est envoyé
    except OSError: pass
    try: trouvees += [a[4][0] for a in socket.getaddrinfo(socket.gethostname(), None, socket.AF_INET)]
    except OSError: pass
    return [a for a in dict.fromkeys(trouvees) if ipaddress.ip_address(a).is_private and not a.startswith(("127.", "169.254.")) and (a == principale or not a.startswith(VIRTUELLES))]


def certificat(ips):
    """Certificat fabriqué ici, pour cet ordinateur seulement ; gardé hors du dossier du projet."""
    d = Path(os.environ.get("LOCALAPPDATA") or Path.home() / ".local/share") / "Pousse-murs"; d.mkdir(parents=True, exist_ok=True)
    cle, cert, pour = d / "cle.pem", d / "certificat.pem", d / "pour.json"; demain = datetime.datetime.now() + datetime.timedelta(days=30)
    try:
        p = json.loads(pour.read_text())
        if cle.exists() and cert.exists() and set(ips) <= set(p["ips"]) and datetime.datetime.fromisoformat(p["fin"]) > demain: return cert, cle
    except (OSError, ValueError, KeyError): pass
    fin = datetime.datetime.now() + datetime.timedelta(days=390)
    try:
        from cryptography import x509
        from cryptography.hazmat.primitives import hashes, serialization as ser
        from cryptography.hazmat.primitives.asymmetric import ec
        k = ec.generate_private_key(ec.SECP256R1()); nom = x509.Name([x509.NameAttribute(x509.NameOID.COMMON_NAME, "Pousse-murs")]); utc = datetime.timezone.utc
        c = (x509.CertificateBuilder().subject_name(nom).issuer_name(nom).public_key(k.public_key()).serial_number(x509.random_serial_number())
             .not_valid_before(datetime.datetime.now(utc) - datetime.timedelta(days=1)).not_valid_after(datetime.datetime.now(utc) + datetime.timedelta(days=390))
             .add_extension(x509.SubjectAlternativeName([x509.DNSName("localhost"), *(x509.IPAddress(ipaddress.ip_address(i)) for i in ips)]), False)
             .add_extension(x509.BasicConstraints(ca=False, path_length=None), True).sign(k, hashes.SHA256()))
        cle.write_bytes(k.private_bytes(ser.Encoding.PEM, ser.PrivateFormat.PKCS8, ser.NoEncryption())); cert.write_bytes(c.public_bytes(ser.Encoding.PEM))
    except ImportError:
        outil = shutil.which("openssl") or next((p for p in (r"C:\Program Files\Git\usr\bin\openssl.exe", r"C:\Program Files\Git\mingw64\bin\openssl.exe") if Path(p).exists()), None)
        if not outil: raise RuntimeError("Il manque de quoi fabriquer un certificat. Dans un terminal : pip install cryptography")
        subprocess.run([outil, "req", "-x509", "-newkey", "ec", "-pkeyopt", "ec_paramgen_curve:prime256v1", "-nodes", "-days", "390", "-subj", "/CN=Pousse-murs", "-addext", "subjectAltName=DNS:localhost," + ",".join("IP:" + i for i in ips), "-keyout", str(cle), "-out", str(cert)], check=True, capture_output=True)
    pour.write_text(json.dumps({"ips": ips, "fin": fin.isoformat()})); return cert, cle


telephone, verrou = {}, threading.Lock()

def ouvrir_telephone(port):
    with verrou:
        ips = adresses()
        if not ips: raise RuntimeError("Cet ordinateur n'est sur aucun réseau. Connecte-le au même Wi-Fi que le téléphone, puis réessaie.")
        if not telephone:
            ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER); ctx.load_cert_chain(*certificat(ips)); s = http.server.ThreadingHTTPServer(("0.0.0.0", port), PageTelephone)
            s.daemon_threads = True; s.socket = ctx.wrap_socket(s.socket, server_side=True, do_handshake_on_connect=False); s.handle_error = lambda *a: None
            threading.Thread(target=s.serve_forever, daemon=True).start(); telephone["serveur"] = s; print(f"  Téléphone : https://{ips[0]}:{port}")
        urls = [f"https://{i}:{port}" for i in ips]
        try:
            import qrcode
            q = qrcode.QRCode(border=0, error_correction=qrcode.constants.ERROR_CORRECT_M); q.add_data(urls[0]); q.make(fit=True); code = ["".join("1" if c else "0" for c in l) for l in q.get_matrix()]
        except ImportError: code = None
        return {"adresses": urls, "code": code}


def main():
    a = argparse.ArgumentParser(description="Pousse-murs"); a.add_argument("--port", type=int, default=8801); a.add_argument("--sans-navigateur", action="store_true"); o = a.parse_args(); url = f"http://localhost:{o.port}"
    try: s = http.server.ThreadingHTTPServer(("127.0.0.1", o.port), Page) if libre(o.port) else None
    except OSError: s = None
    if s is None:
        try: deja = json.loads(urllib.request.urlopen(f"http://127.0.0.1:{o.port}/etat", timeout=2).read()).get("appli") == "pousse-murs"
        except Exception: deja = False
        if deja:
            print("Pousse-murs tourne déjà.")
            if not o.sans_navigateur: webbrowser.open(url)
            return 0
        print(f"Le port {o.port} est pris par un autre programme. Essaie : python serveur.py --port {o.port + 10}"); return 1
    s.daemon_threads = True; s.port_telephone = o.port + 1; s.handle_error = lambda *a: None
    print(f"\n  Pousse-murs : {url}\n  Laisse cette fenêtre ouverte tant que tu joues. Ferme-la pour tout arrêter.\n", flush=True)
    if not o.sans_navigateur: threading.Timer(0.3, webbrowser.open, (url,)).start()
    try: s.serve_forever()
    except KeyboardInterrupt: pass
    return 0


def libre(port):
    """Sous Windows, deux programmes peuvent écouter le même port sans erreur : on vérifie d'abord que personne ne répond."""
    with socket.socket() as s: s.settimeout(0.3); return s.connect_ex(("127.0.0.1", port)) != 0


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8", errors="replace"); sys.exit(main())
