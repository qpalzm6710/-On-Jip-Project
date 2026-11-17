"""D-042: 서버도 응답·입력 규칙을 지킨다 (화면만 막던 것을 서버에서도 막는다)."""

from datetime import timedelta

from test_qa_fixes import harness, home, indoor, register  # noqa: F401


def act(client, rec_id, key):
    body = {"response": "done", "idempotency_key": key}
    return client.post(f"/api/v1/recommendations/{rec_id}/actions", json=body)


def test_display_reading_rejects_humidity(harness):  # noqa: F811
    make, _, _ = harness
    client, _ = make()
    register(client)
    body = {"temperature_c": 27.0, "method": "display", "humidity_pct": 60.0}
    r = client.post("/api/v1/indoor-observations", json=body)
    assert r.status_code == 422
    assert r.json()["error"]["message"] == "룸콘·에어컨 표시값은 온도만 입력해 주세요."
    # 온도만 보내면 받는다. 온습도계는 종전대로 습도를 받는다.
    body.pop("humidity_pct")
    assert client.post("/api/v1/indoor-observations", json=body).status_code == 201
    indoor(client, 27.0, 60.0)


def test_actions_only_on_current_advice(harness):  # noqa: F811
    make, now, _ = harness
    client, _ = make()
    register(client)
    held = home(client)["recommendation"]
    assert held["outcome"] == "hold"
    assert act(client, held["recommendation_id"], "held-done-1").status_code == 409

    indoor(client, 28.5, None)
    first = home(client)["recommendation"]
    assert first["outcome"] == "advice"
    now[0] += timedelta(minutes=1)
    indoor(client, 30.5, None)  # 답하기 전에 권고가 바뀐다 → first는 superseded
    second = home(client)["recommendation"]
    assert second["recommendation_id"] != first["recommendation_id"]
    r = act(client, first["recommendation_id"], "first-done-1")
    assert r.status_code == 409
    assert (
        r.json()["error"]["message"] == "안내가 바뀌었어요. 화면을 새로 고친 뒤 다시 눌러 주세요."
    )

    ok = act(client, second["recommendation_id"], "second-done-1")
    again = act(client, second["recommendation_id"], "second-done-1")
    assert (ok.status_code, again.status_code) == (201, 200)
    assert again.json()["duplicate"] is True
