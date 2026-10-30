r"""Issue many participation codes at once and write printable notices (one card per code).

Usage (bash; PowerShell: $env:APP_MODE="live"; uv run python ...):
    APP_MODE=live uv run python scripts/issue_codes.py --count 20 --url https://example.org

Reads APP_MODE, DATABASE_URL and SESSION_SECRET from the environment (or .env), like the server,
so the codes work only on the server that shares that DB and secret. The schema must already
exist (run scripts/migrate.py first). Codes are written only to the notice file
(default notices/, git-ignored) and never printed; give that file to whoever prints the notices
and delete it afterwards. The admin screen lists the new codes as "등록 전".
"""

import argparse
import html
import sys
from datetime import UTC, datetime, timedelta, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "services" / "api"))

from app import participation  # noqa: E402
from app.db.session import create_database  # noqa: E402
from app.settings import SettingsError, load_settings  # noqa: E402
from sqlalchemy import inspect  # noqa: E402

MAX_COUNT = 500
KST = timezone(timedelta(hours=9))  # Asia/Seoul, no DST (as in the providers)

PAGE = """<!doctype html>
<html lang="ko"><head><meta charset="utf-8">
<title>온집 참여 코드 안내문</title>
<style>
@page {{ size: A4; margin: 12mm; }}
* {{ box-sizing: border-box; }}
body {{ margin: 0; font-family: "Pretendard", "Apple SD Gothic Neo", "Malgun Gothic", sans-serif;
  color: #1a1f24; background: #fff; word-break: keep-all; }}
.grid {{ display: grid; grid-template-columns: 1fr 1fr; gap: 8mm; }}
.card {{ border: 1px dashed #9aa3ab; border-radius: 4mm; padding: 7mm; break-inside: avoid;
  min-height: 120mm; display: flex; flex-direction: column; gap: 3mm; }}
.card h1 {{ font-size: 15pt; margin: 0; }}
.lead {{ font-size: 11pt; margin: 0; line-height: 1.5; }}
.code {{ font: 700 28pt/1.2 ui-monospace, "Consolas", monospace; letter-spacing: 4mm;
  text-align: center; padding: 4mm 0; margin: 2mm 0;
  border: 1.5px solid #1a1f24; border-radius: 3mm; }}
ol {{ margin: 0; padding-left: 5mm; font-size: 11pt; line-height: 1.6; }}
.url {{ font-weight: 700; word-break: break-all; }}
.note {{ font-size: 9.5pt; color: #4a535b; margin: 0; line-height: 1.5; margin-top: auto; }}
.meta {{ font-size: 8pt; color: #77808a; margin: 0; }}
</style></head>
<body><main class="grid">
{cards}
</main></body></html>
"""

CARD = """<section class="card">
  <h1>온집 참여 안내</h1>
  <p class="lead">우리 집 창문 환기와 냉난방을 돕는 온집에 참여해 주셔서 고맙습니다.</p>
  <div class="code" aria-label="참여 코드">{code}</div>
  <ol>
    <li>휴대폰으로 {url_line}에 들어가요.</li>
    <li>위의 참여 코드 6자리를 넣고 <b>들어가기</b>를 눌러요.</li>
    <li>처음이면 동네와 집 정보를 4단계로 알려 주세요.</li>
  </ol>
  <p class="note">이 코드는 우리 집 한 곳에만 쓸 수 있어요. 가족 휴대폰에서도 같은 코드로 들어가면
  기록이 이어져요. 코드를 잃어버리면 담당자에게 알려 주세요. 다른 사람에게 보여 주지 마세요.</p>
  <p class="meta">{mode} · {issued}</p>
</section>"""


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--count", type=int, required=True, help=f"how many codes (1-{MAX_COUNT})")
    ap.add_argument("--url", default="", help="site address printed on each notice")
    ap.add_argument("--out", type=Path, help="notice file (default notices/onjip-codes-*.html)")
    args = ap.parse_args()
    if not 1 <= args.count <= MAX_COUNT:
        print(f"--count must be between 1 and {MAX_COUNT}. Nothing was issued.")
        return 2
    try:
        settings = load_settings()
    except SettingsError as e:
        print(f"Settings error: {e}. Nothing was issued.")
        return 2
    if settings.session_secret is None or not settings.session_secret.get_secret_value():
        print("SESSION_SECRET is required. Nothing was issued.")
        return 2

    now = datetime.now(UTC)
    mode = settings.app_mode.value
    out = args.out or ROOT / "notices" / f"onjip-codes-{mode}-{now:%Y%m%dT%H%M%SZ}.html"
    if out.exists():
        print(f"{out} already exists. Nothing was issued.")
        return 2

    engine, session_factory = create_database(settings.database_url)
    try:
        if not inspect(engine).has_table("participation_codes"):
            print("The database has no participation_codes table. Run scripts/migrate.py first.")
            return 2
        codes = []
        with session_factory() as db:
            for _ in range(args.count):
                codes.append(participation.issue(db, settings, now)[1])
            out.parent.mkdir(parents=True, exist_ok=True)
            out.write_text(render(codes, args.url, mode, now), encoding="utf-8")
            db.commit()  # only after the notices are safely on disk
    finally:
        engine.dispose()
    print(f"Issued {len(codes)} {mode} codes. Notices: {out}")
    print("Print the file, then delete it. Codes cannot be shown again.")
    return 0


def render(codes, url, mode, now):
    issued = now.astimezone(KST).strftime("%Y-%m-%d 발급")
    url_line = f'<span class="url">{html.escape(url)}</span>' if url else "안내받은 주소"
    cards = "\n".join(
        CARD.format(code=html.escape(code), url_line=url_line, mode=mode, issued=issued)
        for code in codes
    )
    return PAGE.format(cards=cards)


if __name__ == "__main__":
    raise SystemExit(main())
