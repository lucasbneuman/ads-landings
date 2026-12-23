#!/usr/bin/env python3
"""QA de produccion y local de las landings pull.

Uso:
    python3 scripts/qa_landings.py
    python3 scripts/qa_landings.py --base https://staging.example.com
    python3 scripts/qa_landings.py --local --root .
    python3 scripts/qa_landings.py --serve --root . --port 8088 --lead-log /tmp/leads.ndjson
"""

from __future__ import annotations

import argparse
import json
import re
import sys
import threading
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlparse

import urllib.error
import urllib.request

PIXEL_META = 'name="meta-pixel-id" content="2155506275839653"'
PIXEL_TIKTOK = 'name="tiktok-pixel-id" content="DCBI9HBC77UC7299CPSG"'
ASSET_VERSION = "?v=20261223"
BOOKING = "meet.brevo.com/lucas-benites/consultoria-gratuita?embed=true"

GUIDE_CONSENT_TEXT = (
    "Quiero que Lucas Benites use mi nombre, mi email, mis respuestas y el problema que "
    "describo para armar y enviarme esta guía personalizada. Entiendo que la guía se "
    "genera con asistencia de inteligencia artificial y que estos datos se usan solo "
    "para este fin. Ver política de privacidad."
)
MARKETING_CONSENT_TEXT = (
    "Quiero recibir por email los escritos de Lucas Benites y las novedades del taller "
    "Implementá IA (aproximadamente 2 veces por semana). Puedo darme de baja cuando quiera "
    "desde cualquier email. Ver política de privacidad."
)


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def fetch_no_redirect(url: str) -> tuple[int, str]:
    opener = urllib.request.build_opener(NoRedirect)
    try:
        with opener.open(urllib.request.Request(url, headers={"User-Agent": "LBIA-QA/1.0"}), timeout=20) as r:
            return r.status, r.headers.get("Location", "")
    except urllib.error.HTTPError as e:
        return e.code, e.headers.get("Location", "")


def fetch(url: str) -> tuple[int, str, str]:
    req = urllib.request.Request(url, headers={"User-Agent": "LBIA-QA/1.0"})
    try:
        with urllib.request.urlopen(req, timeout=20) as r:
            return r.status, r.geturl(), r.read().decode("utf-8", "replace")
    except urllib.error.HTTPError as e:
        return e.code, e.geturl(), e.read().decode("utf-8", "replace")


class QuietThreadingHTTPServer(ThreadingHTTPServer):
    daemon_threads = True
    allow_reuse_address = True


def make_local_server(root: Path, bind: str = "127.0.0.1", port: int = 0,
                      lead_log: Path | None = None) -> tuple[ThreadingHTTPServer, str]:
    root = root.resolve()
    counter = {"leads": 0}

    class Handler(SimpleHTTPRequestHandler):
        def __init__(self, *args, **kwargs):
            super().__init__(*args, directory=str(root), **kwargs)

        def log_message(self, fmt, *args):
            sys.stderr.write("local-preview %s - %s\n" % (self.address_string(), fmt % args))

        def _json(self, status: int, payload: dict) -> None:
            body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
            self.send_response(status)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Cache-Control", "no-store")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def do_GET(self):
            path = urlparse(self.path).path
            if path in ("/consultoria", "/consultoria/", "/consultoria/index.html"):
                self.send_response(301)
                self.send_header("Location", "/desarrollo/")
                self.end_headers()
                return
            if path == "/healthz":
                body = b"ok\n"
                self.send_response(200)
                self.send_header("Content-Type", "text/plain")
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)
                return
            if path in ("/", "/index.html"):
                self.send_response(302)
                self.send_header("Location", "https://lucasbenites.com")
                self.end_headers()
                return
            super().do_GET()

        def do_POST(self):
            path = urlparse(self.path).path
            if path != "/api/lead":
                self._json(404, {"ok": False, "error": "not found"})
                return
            length = int(self.headers.get("Content-Length") or "0")
            raw = self.rfile.read(min(length, 16384))
            try:
                payload = json.loads(raw or b"{}")
            except json.JSONDecodeError:
                self._json(400, {"ok": False, "error": "json invalido"})
                return
            counter["leads"] += 1
            if lead_log:
                lead_log.parent.mkdir(parents=True, exist_ok=True)
                with lead_log.open("a", encoding="utf-8") as handle:
                    handle.write(json.dumps(payload, ensure_ascii=False) + "\n")
            self._json(200, {
                "ok": True,
                "id": f"lead_qa_{counter['leads']:04d}",
                "duplicate": False,
                "product": payload.get("product", ""),
            })

    server = QuietThreadingHTTPServer((bind, port), Handler)
    host, real_port = server.server_address[:2]
    return server, f"http://{host}:{real_port}"


def _input_tag(html: str, name: str) -> str:
    match = re.search(r'<input\b[^>]*\bname="' + re.escape(name) + r'"[^>]*>', html)
    return match.group(0) if match else ""


def _textarea_tag(html: str, name: str) -> str:
    match = re.search(r'<textarea\b[^>]*\bname="' + re.escape(name) + r'"[^>]*>', html)
    return match.group(0) if match else ""


def _flat_text(html: str) -> str:
    return re.sub(r"\s+", " ", re.sub(r"<[^>]+>", "", html)).strip()


def run_checks(base: str) -> int:
    failures: list[str] = []

    def check(name: str, condition: bool, detail: str = "") -> None:
        print(("PASS " if condition else "FAIL ") + name + (f" ({detail})" if detail and not condition else ""))
        if not condition:
            failures.append(name)

    for page in ("taller", "desarrollo", "mapa-primer-paso", "privacidad"):
        status, _, html = fetch(f"{base}/{page}/")
        check(f"{page} 200", status == 200, str(status))
        if page in ("taller", "desarrollo", "mapa-primer-paso"):
            check(f"{page} meta pixel", PIXEL_META in html)
            check(f"{page} tiktok pixel", PIXEL_TIKTOK in html)
            check(f"{page} assets versionados", ASSET_VERSION in html)
            if page == "desarrollo":
                check(f"{page} consentimiento", 'name="privacy_consent"' in html and 'name="marketing_consent"' in html)
            elif page == "mapa-primer-paso":
                check(
                    f"{page} consentimiento",
                    'name="guide_consent"' in html and 'name="marketing_consent"' in html
                    and 'data-consent-version="v2"' in html
                    and 'data-consent-version="v1"' not in html,
                )
                guide_tag = _input_tag(html, "guide_consent")
                marketing_tag = _input_tag(html, "marketing_consent")
                check(
                    f"{page} consentimiento guía obligatorio y premarcado",
                    "required" in guide_tag and bool(re.search(r'\bchecked\b', guide_tag))
                    and 'data-consent-version="v2"' in guide_tag,
                )
                check(
                    f"{page} consentimiento marketing obligatorio sin premarcar",
                    "required" in marketing_tag
                    and not re.search(r'\bchecked\b', marketing_tag)
                    and 'data-consent-version="v2"' in marketing_tag,
                )
                flat = _flat_text(html)
                check(f"{page} texto consentimiento guía", GUIDE_CONSENT_TEXT in flat)
                check(f"{page} texto consentimiento marketing", MARKETING_CONSENT_TEXT in flat)
                problem_tag = _textarea_tag(html, "problema")
                maxlength_match = re.search(r'\bmaxlength="(\d+)"', problem_tag)
                maxlength = int(maxlength_match.group(1)) if maxlength_match else 0
                check(
                    f"{page} campo problema",
                    bool(problem_tag) and "required" in problem_tag and 600 <= maxlength <= 1000
                    and 'id="problema-hint"' in html,
                )
                check(f"{page} label problema", "Contame el problema principal que querés resolver" in flat)
                for field in ("name", "contact", "rubro", "proceso", "como_hoy", "personas", "herramientas", "objetivo_freno"):
                    check(f"{page} campo {field}", f'name="{field}"' in html)
                check(
                    f"{page} herramientas multi-select",
                    bool(re.search(r'<select\b[^>]*\bname="herramientas"[^>]*\bmultiple\b', html)),
                )
                check(f"{page} origen lead_magnet", 'data-lead-magnet="mapa-primer-paso"' in html and 'data-content-id="mapa-primer-paso"' in html)
                check(f"{page} botón envío", 'type="submit"' in html and "Quiero mi mapa de primer paso" in html)
                check(
                    f"{page} hero con formulario en primera pantalla",
                    'hero-magnet' in html and 'class="hero-form"' in html
                    and 'class="hero-side"' not in html and "<aside" not in html,
                )
                check(f"{page} sin cómo funciona ni sticky CTA", "Cómo funciona" not in flat and "sticky-cta" not in html)
            else:
                check(f"{page} consentimiento", 'name="marketing_consent"' in html)
                check(f"{page} enlace a mapa de primer paso", 'href="../mapa-primer-paso/"' in html)
        if page == "desarrollo":
            check("desarrollo formulario-filtro", 'name="process"' in html)
            check("desarrollo booking", BOOKING in html)
        if page == "privacidad":
            check("privacidad revocar consentimiento", 'id="consent-revoke"' in html)
            check("privacidad menciona mapa de primer paso", "Mapa de primer paso" in html)
            flat_priv = _flat_text(html)
            check(
                "privacidad menciona texto libre y consentimientos v2",
                "texto libre" in flat_priv and "problema principal" in flat_priv and "versión v2" in flat_priv,
            )

    status, _, landing_js = fetch(f"{base}/shared/landing.js")
    check(
        "landing.js details.problema",
        status == 200 and '"problema"' in landing_js and "DETAIL_FIELDS" in landing_js,
        str(status),
    )

    status, location = fetch_no_redirect(f"{base}/consultoria/")
    check("consultoria redirect", status in (301, 302) and location.endswith("/desarrollo/"), f"{status} {location}")

    status, _, _ = fetch(f"{base}/healthz")
    check("healthz 200", status == 200, str(status))

    print(f"\n{len(failures)} fallas")
    return 1 if failures else 0


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--base", default="https://promo.lucasbenites.com")
    parser.add_argument("--local", action="store_true")
    parser.add_argument("--serve", action="store_true")
    parser.add_argument("--root", default="")
    parser.add_argument("--bind", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=8088)
    parser.add_argument("--lead-log", default="")
    args = parser.parse_args()

    root = Path(args.root).expanduser().resolve() if args.root else Path(__file__).resolve().parents[1]
    lead_log = Path(args.lead_log).expanduser().resolve() if args.lead_log else None

    if args.serve:
        server, base = make_local_server(root, args.bind, args.port, lead_log)
        print(f"SIRVIENDO {base} root={root}", flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass
        finally:
            server.server_close()
        return 0

    if args.local:
        server, base = make_local_server(root, "127.0.0.1", 0, lead_log)
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            print(f"Base local: {base} root={root}")
            return run_checks(base)
        finally:
            server.shutdown()
            server.server_close()
            thread.join(timeout=2)

    return run_checks(args.base.rstrip("/"))


if __name__ == "__main__":
    sys.exit(main())
