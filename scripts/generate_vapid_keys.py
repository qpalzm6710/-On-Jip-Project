"""Web Push(VAPID) 키 쌍과 tick 비밀값을 새로 만들어 출력한다 (DECISIONS D-031).

    uv run python scripts/generate_vapid_keys.py

출력한 값은 배포 환경의 환경변수에만 넣는다. 파일·커밋·채팅에 남기지 않는다.
live와 demo 배포는 서로 다른 키를 쓴다(이 스크립트를 두 번 실행한다).
키를 바꾸면 기존 구독은 모두 무효가 되어 주민이 알림을 다시 켜야 한다.
"""

import secrets
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "services" / "api"))

from app.notify import generate_vapid_keypair  # noqa: E402

public, private = generate_vapid_keypair()
print(f"VAPID_PUBLIC_KEY={public}")
print(f"VAPID_PRIVATE_KEY={private}")
print("VAPID_SUBJECT=mailto:<팀 연락 메일 주소로 바꿔 넣기>")
print(f"TICK_SECRET={secrets.token_urlsafe(32)}")
