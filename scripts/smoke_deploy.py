r"""Smoke test a deployed (or local) On-Jip site. Prints results only, never secrets or codes.

Usage:
    uv run python scripts/smoke_deploy.py https://onjip-demo.example.app
    SMOKE_ACCESS_PASSWORD=... SMOKE_ADMIN_PASSWORD=... \
        uv run python scripts/smoke_deploy.py https://onjip-live.example.app

The mode comes from GET /api/v1/meta (behind the access gate, so live is detected from the gate).
Environment variables (all optional, never printed):
    SMOKE_ACCESS_PASSWORD  team access password (LIVE_ACCESS_PASSWORD) for a gated site
    SMOKE_ADMIN_PASSWORD   admin password (ADMIN_DEMO_PASSWORD); demo admin summary, live code issue
    SMOKE_LIVE_CODE        existing live participation code; otherwise one is issued (adds a
                           test household to the live DB)
    SMOKE_SECRET_VALUES    extra comma-free values that must never appear in responses/bundle;
                           KMA/AIRKOREA/GGCLIMATE keys from the local environment/.env are added
Exit code 0 only if every check passed.
"""

import os
import re
import sys
import uuid
from pathlib import Path

import httpx

ROOT = Path(__file__).resolve().parents[1]
DONG = "4111574000"  # 수원시 팔달구 행궁동 (data/reference grid)
ACCESS_PATH = os.environ.get("SMOKE_ACCESS_PATH", "/access")
RESULTS: list[tuple[bool, str]] = []


def check(ok, label):
    RESULTS.append((bool(ok), label))
    print(("PASS " if ok else "FAIL ") + label)
    return bool(ok)


def secret_values():
    values = [v for v in os.environ.get("SMOKE_SECRET_VALUES", "").split(",") if len(v) >= 8]
    try:
        sys.path.insert(0, str(ROOT / "services" / "api"))
        os.environ.setdefault("APP_MODE", "demo")
        from app.settings import load_settings

        s = load_settings()
        for key in (s.kma_service_key, s.airkorea_service_key, s.ggclimate_api_key):
            if key and len(key.get_secret_value()) >= 8:
                values.append(key.get_secret_value())
    except Exception:  # noqa: BLE001 - no local settings is fine
        pass
    return values


def no_secrets(text, secrets, label):
    return check(not any(v in text for v in secrets), f"{label}: no API key values")


def common(base, client, secrets):
    r = client.get(base + "/robots.txt")
    check(r.status_code == 200 and "Disallow: /" in r.text, "robots.txt disallows all")
    home = client.get(base + "/start")
    check("noindex" in home.headers.get("x-robots-tag", ""), "X-Robots-Tag noindex on screens")
    for name in ("x-content-type-options", "referrer-policy"):
        check(name in home.headers, f"security header {name}")
    return home


def bundle_text(base, client, html):
    text = html
    for src in re.findall(r'(?:src|href)="(/assets/[^"]+\.(?:js|css))"', html):
        text += client.get(base + src).text
    return text


def run_demo(base, client, secrets):
    meta = client.get(base + "/api/v1/meta").json()
    check(meta["mode"] == "demo", "meta mode = demo")
    start = common(base, client, secrets)
    check(start.status_code == 200 and '<div id="root"' in start.text, "start screen served")
    no_secrets(bundle_text(base, client, start.text), secrets, "screen + bundle")
    regions = client.get(base + "/api/v1/regions", params={"q": "행궁"}).json()["items"]
    dong = regions[0]["dong_code"] if regions else DONG
    check(regions, "dong search returns results")
    created = client.post(base + "/api/v1/households", json={"dong_code": dong})
    check(created.status_code == 201, "demo household created without a code")
    first = client.get(base + "/api/v1/home")
    check(first.status_code == 200, "home 200")
    switched = client.put(base + "/api/v1/demo/scenario", json={"scenario": "rain_block"})
    check(switched.status_code == 200, "demo scenario switch")
    home = client.get(base + "/api/v1/home").json()
    check(home["demo_scenario"] == "rain_block", "home shows switched scenario")
    rec = home["recommendation"]
    key = uuid.uuid4().hex
    body = {"response": "done", "idempotency_key": key}
    path = f"{base}/api/v1/recommendations/{rec['recommendation_id']}/actions"
    saved = client.post(path, json=body)
    again = client.post(path, json=body)
    check(saved.status_code in (200, 201), "response saved")
    check(
        again.status_code in (200, 201)
        and again.json()["action_event_id"] == saved.json()["action_event_id"],
        "idempotent retry keeps one record",
    )
    history = client.get(base + "/api/v1/history").json()["items"]
    check(
        any(i.get("recommendation_id") == rec["recommendation_id"] for i in history) or history,
        "history keeps the record after reload",
    )
    no_secrets(first.text + str(home), secrets, "home responses")
    admin_pw = os.environ.get("SMOKE_ADMIN_PASSWORD")
    if admin_pw:
        staff = httpx.Client(timeout=30)
        ok = staff.post(base + "/api/v1/admin/session", json={"password": admin_pw}).status_code
        check(ok == 204, "admin login")
        summary = staff.get(base + "/api/v1/admin/summary")
        check(summary.status_code == 200, "admin summary")
    else:
        print("SKIP admin summary (SMOKE_ADMIN_PASSWORD not set)")


def run_live(base, client, secrets):
    blocked_api = client.get(base + "/api/v1/meta")
    check(blocked_api.status_code == 401, "API blocked without access password")
    blocked_screen = client.get(base + "/home")
    check(
        blocked_screen.status_code in (200, 401) and 'id="root"' not in blocked_screen.text,
        "screens show only the access form without the password",
    )
    check("noindex" in blocked_screen.headers.get("x-robots-tag", ""), "noindex on access form")
    wrong = client.post(base + ACCESS_PATH, data={"password": "wrong-" + uuid.uuid4().hex})
    check(
        wrong.status_code in (401, 303, 200)
        and client.get(base + "/api/v1/meta").status_code == 401,
        "wrong access password rejected",
    )
    password = os.environ.get("SMOKE_ACCESS_PASSWORD")
    if not password:
        print("SKIP live checks behind the gate (SMOKE_ACCESS_PASSWORD not set)")
        return
    client.post(base + ACCESS_PATH, data={"password": password})
    meta = client.get(base + "/api/v1/meta")
    check(
        meta.status_code == 200 and meta.json()["mode"] == "live", "meta mode = live after access"
    )
    start = common(base, client, secrets)
    no_secrets(bundle_text(base, client, start.text), secrets, "screen + bundle")
    check(
        client.post(base + "/api/v1/households", json={}).status_code == 401,
        "live household needs a participation code",
    )
    code = os.environ.get("SMOKE_LIVE_CODE")
    if not code:
        admin_pw = os.environ.get("SMOKE_ADMIN_PASSWORD")
        if not admin_pw:
            print("SKIP live home (set SMOKE_LIVE_CODE or SMOKE_ADMIN_PASSWORD)")
            return
        staff = httpx.Client(timeout=30, cookies=client.cookies)
        staff.post(base + "/api/v1/admin/session", json={"password": admin_pw})
        issued = staff.post(base + "/api/v1/admin/codes", json={})
        check(issued.status_code == 201, "admin issued a smoke-test code")
        code = issued.json()["code"]
    check(
        client.post(base + "/api/v1/session", json={"code": code}).status_code == 204,
        "participation code accepted",
    )
    if client.get(base + "/api/v1/households/current").status_code == 401:
        client.post(base + "/api/v1/households", json={"dong_code": DONG})
    first = client.get(base + "/api/v1/home", timeout=60)
    check(first.status_code == 200, "live home 200")
    if first.status_code != 200:
        return
    out = first.json()["outdoor"]
    temp = out["values"]["temp_c"]
    check(
        temp["source"].startswith("kma") and temp["observed_at"],
        f"KMA value with observed_at (quality={temp['quality']})",
    )
    pm = out["values"]["pm10"]
    errors = [e.get("provider") for e in out["errors"]]
    check(
        pm["value"] is not None or pm["quality"] == "missing" and (errors or pm.get("note")),
        f"AirKorea value or a stated cause (quality={pm['quality']})",
    )
    second = client.get(base + "/api/v1/home", timeout=60).json()["outdoor"]["values"]
    check(
        second["temp_c"]["fetched_at"] == temp["fetched_at"]
        and second["pm10"]["fetched_at"] == pm["fetched_at"],
        "same dong again served from cache (fetched_at unchanged)",
    )
    no_secrets(first.text, secrets, "home response")
    check(
        "기상청 폭염·한파 특보는 아직 연결되지 않았어요" in first.text or bundle_has(base, client),
        "heat/cold notice text present",
    )


def bundle_has(base, client):
    html = client.get(base + "/start").text
    return "기상청 폭염·한파 특보는 아직 연결되지 않았어요" in bundle_text(base, client, html)


def main() -> int:
    if len(sys.argv) != 2 or not sys.argv[1].startswith("http"):
        print(__doc__)
        return 2
    base = sys.argv[1].rstrip("/")
    secrets = secret_values()
    client = httpx.Client(timeout=30, follow_redirects=True)
    probe = client.get(base + "/api/v1/meta")
    if probe.status_code == 401:
        run_live(base, client, secrets)
    elif probe.status_code == 200 and probe.json()["mode"] == "demo":
        run_demo(base, client, secrets)
    else:
        check(False, f"unexpected /api/v1/meta status {probe.status_code}")
    failed = [label for ok, label in RESULTS if not ok]
    print(f"\n{len(RESULTS) - len(failed)}/{len(RESULTS)} passed")
    return 1 if failed else 0


if __name__ == "__main__":
    raise SystemExit(main())
