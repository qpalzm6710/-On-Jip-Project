"""D-077 담당자용 익명 체감 집계는 가구가 적은 묶음을 숨긴다."""

from datetime import timedelta
from uuid import uuid4

from app.db.models import ComfortFeedback
from fastapi.testclient import TestClient
from test_qa_fixes import harness, register  # noqa: F401


def seed(app, now, era, households, feeling="hot"):
    """가구를 API로 등록하고(준공연대 구간 입력), 체감 응답을 한 건씩 넣는다."""
    now = now[0] if isinstance(now, list) else now
    for _ in range(households):
        client = TestClient(app)
        hid = register(client, housing_type="apartment", built_era=era)["id"]
        with app.state.session_factory() as db:
            db.add(
                ComfortFeedback(
                    id=str(uuid4()), household_id=hid, mode="live", feeling=feeling,
                    idempotency_key=hid, created_at=now + timedelta(minutes=1),
                )
            )
            db.commit()


def test_insights_hide_groups_with_few_households(harness):  # noqa: F811
    make, now, password = harness
    client, app = make()
    assert client.get("/api/v1/admin/thermal-insights").status_code == 401
    seed(app, now, "A", 5)
    seed(app, now, "E", 2, feeling="ok")
    assert client.post("/api/v1/admin/session", json={"password": password}).status_code == 204
    body = client.get("/api/v1/admin/thermal-insights").json()
    assert body["min_households"] == 5 and body["suppressed_bucket_count"] == 1
    assert [(b["built_era"], b["household_count"], b["hot_rate"]) for b in body["buckets"]] == [
        ("A", 5, 1.0)
    ]
    assert body["total_comfort_count"] == 7
    text = str(body)
    assert "household_id" not in text and "id" not in body["buckets"][0]
