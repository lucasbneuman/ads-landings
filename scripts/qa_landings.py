#!/usr/bin/env python3
"""QA de produccion de las landings pull.

Uso:
    python3 scripts/qa_landings.py
    python3 scripts/qa_landings.py --base https://staging.example.com
"""

from __future__ import annotations

import argparse
import sys
import urllib.error
import urllib.request

PIXEL_META = 'name="meta-pixel-id" content="2155506275839653"'
PIXEL_TIKTOK = 'name="tiktok-pixel-id" content="DCBI9HBC77UC7299CPSG"'
ASSET_VERSION = "?v=20261207"
BOOKING = "meet.brevo.com/lucas-benites/consultoria-gratuita?embed=true"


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


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--base", default="https://promo.lucasbenites.com")
    args = parser.parse_args()
    base = args.base.rstrip("/")
    failures: list[str] = []

    def check(name: str, condition: bool, detail: str = "") -> None:
        print(("PASS " if condition else "FAIL ") + name + (f" ({detail})" if detail and not condition else ""))
        if not condition:
            failures.append(name)

    for page in ("taller", "desarrollo", "privacidad"):
        status, _, html = fetch(f"{base}/{page}/")
        check(f"{page} 200", status == 200, str(status))
        if page in ("taller", "desarrollo"):
            check(f"{page} meta pixel", PIXEL_META in html)
            check(f"{page} tiktok pixel", PIXEL_TIKTOK in html)
            check(f"{page} assets versionados", ASSET_VERSION in html)
            if page == "desarrollo":
                check(f"{page} consentimiento", 'name="privacy_consent"' in html and 'name="marketing_consent"' in html)
            else:
                check(f"{page} consentimiento", 'name="marketing_consent"' in html)
        if page == "desarrollo":
            check("desarrollo formulario-filtro", 'name="process"' in html)
            check("desarrollo booking", BOOKING in html)
        if page == "privacidad":
            check("privacidad revocar consentimiento", 'id="consent-revoke"' in html)

    status, location = fetch_no_redirect(f"{base}/consultoria/")
    check("consultoria redirect", status in (301, 302) and location.endswith("/desarrollo/"), f"{status} {location}")

    status, _, _ = fetch(f"{base}/healthz")
    check("healthz 200", status == 200, str(status))

    print(f"\n{len(failures)} fallas")
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(main())
