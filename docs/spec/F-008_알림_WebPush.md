# [F-008] 알림 (Web Push)

| 항목 | 내용 |
| --- | --- |
| 기능 ID | F-008 |
| 우선순위 | P1 |
| 상태 | 초안 |
| 작성자 | FE: 오서영 · BE: 이현지 (초안: Claude) |
| 관련 자료 | [D-031](../DECISIONS.md), [D-039](../DECISIONS.md), [D-033](../DECISIONS.md), [D-024](../DECISIONS.md), `docs/deploy/env.md` '알림(Web Push) 켜기' |
| 최종 수정일 | 2026-11-17 |

## 1. 개요

- 목적: 창문을 열기 좋은 때는 짧다. 앱을 열지 않아도 '지금 할 일'이 바뀌면 알려 준다. 같은 안내를 되풀이하지 않아 알림을 끄지 않게 한다.
- 대상 사용자: 가구 세션이 있고 이 기기에서 알림을 켠 거주자.
- 포함 범위:
  - 구독 관리: 설정 조회, 구독 등록, 해지, 시험 알림.
  - 내부 tick(`POST /api/v1/internal/tick`): GitHub Actions가 15분마다 부르고, 서버가 가구별로 알릴지 정한다.
  - 권고 알림: 행동이 바뀔 때만 보낸다. 하루 상한, 방해 금지 시간, [4단계] 안전 예외.
  - 생활 카드 알림(D-039): `living_push_cards`의 카드를 카드별 하루 한 번.
  - 아이폰·아이패드의 '홈 화면에 추가' 안내.
- 제외 범위:
  - 기상청 폭염·한파 특보 전달. 알림은 온집의 권고이며 특보가 아니다(AGENTS.md 7).
  - 난방(`USE_HEATING`) 알림. 동절기는 Phase 2다.
  - 알림에서 바로 답하는 버튼, 예보 기반 미리 알림, 수신·열람률 화면(D-031 "하지 않은 것").
  - 금액·포인트를 알림에 싣는 것.

## 2. 사용자 시나리오

### 2.1 사용자 스토리

- 거주자는 할 일이 바뀌었을 때 놓치지 않기 위해 이 기기에서 알림을 켤 수 있다.
- 거주자는 알림이 오는지 확인하기 위해 시험 알림을 보낼 수 있다.
- 거주자는 알림이 필요 없으면 이 기기에서 알림을 끌 수 있다.

### 2.2 기본 흐름

1. '우리 집' → '알림' 줄을 누른다 → 알림 시트가 열린다. 화면은 `GET /push/config`로 켤 수 있는지와 하루 상한·밤 시간을 받는다.
2. '알림 켜기'를 누른다 → 브라우저가 권한을 묻고, 허용하면 `/sw.js`를 등록하고 공개 키로 구독한다 → 구독 정보를 `POST /push/subscriptions`로 보낸다 → "알림을 켰어요."
3. '시험 알림 보내기'를 누른다 → `POST /push/test` → 이 가구의 모든 기기로 "온집 알림이 켜졌어요"를 보낸다 → "시험 알림을 보냈어요. 곧 도착해요."
4. GitHub Actions가 15분마다 tick을 부른다 → 서버는 구독이 있는 가구를 오래 안 본 순서로 살펴, 권고 행동이 기준점과 다르면 알린다.
5. 알림을 누르면 서비스 워커가 `/home`을 연다(이 사이트 안의 경로만 연다). 답은 홈에서 한다.
6. '알림 끄기'를 누른다 → 브라우저 구독을 지우고 `POST /push/unsubscribe` → "알림을 껐어요."

### 2.3 예외 흐름

| 번호 | 발생 조건 | 시스템 동작 | 사용자에게 보이는 결과 |
| --- | --- | --- | --- |
| E-1 | VAPID 세 값 중 하나라도 없음 | `enabled: false`, 구독·시험은 503 | 줄 요약 "준비 중", "알림 기능을 준비하고 있어요." |
| E-2 | 아이폰·아이패드 Safari 탭(홈 화면 추가 전) | 브라우저에 알림 기능이 없음 | "홈 화면에 추가하면 알림을 받을 수 있어요." + 추가 방법 안내 |
| E-3 | 브라우저가 알림을 지원하지 않음 | 켜기 버튼 없음 | "이 브라우저에서는 알림을 쓸 수 없어요." |
| E-4 | 권한 거절 | 서버에 보내지 않음 | "브라우저 설정에서 이 사이트의 알림을 허용한 뒤 다시 열어 주세요." |
| E-5 | 허용하지 않은 푸시 서비스 주소 | 422 | "처리하지 못했어요. 잠시 뒤에 다시 시도해 주세요." |
| E-6 | 구독이 화면 제한 시간(`PushSheet`의 `SUBSCRIBE_TIMEOUT_MS`) 안에 끝나지 않음 | 화면이 기다림을 끊는다 | 위와 같은 실패 문구 |
| E-7 | 시험 알림이 어느 기기에도 닿지 않음(`delivered: 0`) | 200 | 실패 문구 |
| E-8 | 방해 금지 시간·하루 상한에 걸림 | 보내지 않고 기준점을 그대로 둔다 | 알림 없음. 아침·다음 날에도 여전히 다르면 그때 알린다 |
| E-9 | 푸시 서비스가 404·410(없는 구독)으로 답함 | 그 구독을 지운다 | — |
| E-10 | 모든 기기 전송 실패 | 기준점을 옮기지 않는다 | 다음 tick에서 다시 판단 |
| E-11 | tick 비밀값 불일치·미설정 | 404 | (사람에게 보이지 않음) |

## 3. 화면 명세 (FE 초안)

### 3.1 화면 목록

| 화면 ID | 화면명 | 경로(URL) | 진입 조건 |
| --- | --- | --- | --- |
| S-01 | 우리 집의 '알림' 줄 (`SettingsPage`) | `/settings` | 가구 세션 |
| S-02 | 알림 시트 (`PushSheet`) | `/settings` 위 시트 | '알림' 줄을 누름 |

### 3.2 화면 요소와 동작

| 요소 | 유형 | 입력 규칙·검증 | 동작 | 호출 API |
| --- | --- | --- | --- | --- |
| '알림' 줄 요약 | 텍스트 | 상태별 `ko.push.summary` (확인하고 있어요/준비 중/쓸 수 없어요/홈 화면에 추가하면…/막혀 있어요/꺼짐/켜짐) | 누르면 시트 | `GET /push/config` |
| 안내문 | 텍스트 | `enabled`일 때만 | `ko.push.lead(daily_cap, quiet_start, quiet_end)`. 숫자는 서버 값으로 채운다 | — |
| 안전·특보 안내 | 텍스트 | `enabled`일 때만 | "집 안이 위험할 만큼 더울 때는 밤에도 알려 드려요." / "기상청 폭염·한파 특보를 전하는 알림은 아니에요." | — |
| '알림 켜기' | 버튼 | 상태 `off`일 때 | 권한 요청 → 구독 → 서버 등록 | `POST /push/subscriptions` |
| '알림 끄기' | 버튼 | 상태 `on`일 때 | 브라우저 구독 해지 → 서버 해지 | `POST /push/unsubscribe` |
| '시험 알림 보내기' | 버튼 | 상태 `on`일 때 | `delivered`가 0이면 실패로 보인다 | `POST /push/test` |
| 상태 다시 맞추기 | 자동 | 권한 `granted`이고 기기에 구독이 있음 | 시트를 열 때마다 구독을 서버에 다시 등록해 어긋남을 고친다 | `POST /push/subscriptions` |

### 3.3 화면 상태

| 상태 | 표시 내용 |
| --- | --- |
| 로딩 | "알림 상태를 확인하고 있어요." |
| 데이터 없음 | 꺼짐: "이 기기는 알림이 꺼져 있어요." / 준비 안 됨: "알림 기능을 준비하고 있어요." |
| 오류 | `/push/config` 실패는 '준비 중'으로 본다. 켜기·끄기·시험 실패는 "처리하지 못했어요. 잠시 뒤에 다시 시도해 주세요." |
| 권한 없음 | 브라우저 권한 거절: "브라우저에서 알림이 막혀 있어요." 세션 없음 401은 공통 처리 |

## 4. API 명세 (FE·BE 합의)

### 4.1 엔드포인트 목록

| 메서드 | 경로 | 설명 | 인증 |
| --- | --- | --- | --- |
| GET | `/api/v1/push/config` | 켤 수 있는지, 공개 키, 기기 수, 발송 기준 | 필요 (가구 세션) |
| POST | `/api/v1/push/subscriptions` | 이 브라우저의 구독 등록·갱신 | 필요 |
| POST | `/api/v1/push/unsubscribe` | 이 가구에서 구독 하나 지우기 | 필요 |
| POST | `/api/v1/push/test` | 이 가구 기기로 시험 알림 | 필요 |
| POST | `/api/v1/internal/tick` | 알림 판단·발송. OpenAPI에 없음 | 필요 (`X-Tick-Secret` 헤더, 쿠키 아님) |

공통: live에서 팀 접근 게이트가 켜져 있으면 쿠키 없는 `/api/*`는 401 `AUTH_REQUIRED`다. tick 경로만 게이트를 지나간다.

### 4.2 GET /api/v1/push/config

요청

| 위치 | 필드 | 타입 | 필수 | 제약 | 설명 |
| --- | --- | --- | --- | --- | --- |
| — | — | — | — | — | 요청 값 없음 |

성공 응답: 200 (`PushConfigOut`)

```json
{
  "enabled": true,
  "public_key": "BExampleBase64UrlPublicKey...",
  "subscription_count": 1,
  "daily_cap": 2,
  "quiet_start": "22:30",
  "quiet_end": "07:00"
}
```

`enabled`가 false면 `public_key`는 null이다. 비밀 키는 내려가지 않는다. `daily_cap`·`quiet_*`는 `config/notify_v1.yaml` 값이다.

오류 응답

| HTTP 상태 | 오류 코드 | 발생 조건 | 화면 처리 |
| --- | --- | --- | --- |
| 401 | `AUTH_REQUIRED` | 가구 세션 없음·만료 | 상태 '준비 중' |

### 4.2 POST /api/v1/push/subscriptions

요청 (`PushSubscriptionIn`, 브라우저 `PushSubscription.toJSON()` 그대로. 그 밖의 필드는 버린다)

| 위치 | 필드 | 타입 | 필수 | 제약 | 설명 |
| --- | --- | --- | --- | --- | --- |
| body | `endpoint` | string | Y | 1~2048자, https, `allowed_push_hosts`의 호스트 | 구독 주소. 전송 권한이므로 응답·로그에 싣지 않는다 |
| body | `keys.p256dh` | string | Y | 1~256자 | 브라우저 공개 키 |
| body | `keys.auth` | string | Y | 1~64자 | 인증 비밀 |

성공 응답: 201 (`PushSubscriptionOut`). 같은 주소로 다시 보내도 201이다.

```json
{
  "subscribed": true,
  "subscription_count": 2
}
```

오류 응답

| HTTP 상태 | 오류 코드 | 발생 조건 | 화면 처리 |
| --- | --- | --- | --- |
| 401 | `AUTH_REQUIRED` | 가구 세션 없음 | 실패 문구 |
| 422 | `VALIDATION_ERROR` | 허용하지 않은 푸시 서비스 주소("이 브라우저의 알림 주소는 사용할 수 없어요."), 본문 형식 오류 | 실패 문구 |
| 503 | `PROVIDER_UNAVAILABLE` | VAPID 설정 없음("알림 기능이 아직 준비되지 않았어요.") | 실패 문구 |

### 4.2 POST /api/v1/push/unsubscribe

요청 (`PushUnsubscribeIn`)

| 위치 | 필드 | 타입 | 필수 | 제약 | 설명 |
| --- | --- | --- | --- | --- | --- |
| body | `endpoint` | string | Y | 1~2048자 | 지울 구독 주소 |

성공 응답: 200 (`PushSubscriptionOut`). 없는 주소여도 같은 결과다(주소 존재 여부를 알려 주지 않는다).

```json
{
  "subscribed": false,
  "subscription_count": 1
}
```

오류 응답

| HTTP 상태 | 오류 코드 | 발생 조건 | 화면 처리 |
| --- | --- | --- | --- |
| 401 | `AUTH_REQUIRED` | 가구 세션 없음 | 실패 문구 |
| 422 | `VALIDATION_ERROR` | 본문 형식 오류 | 실패 문구 |

### 4.2 POST /api/v1/push/test

요청

| 위치 | 필드 | 타입 | 필수 | 제약 | 설명 |
| --- | --- | --- | --- | --- | --- |
| — | — | — | — | — | 본문 없음. 권고 내용은 싣지 않는다 |

성공 응답: 200 (`PushTestOut`)

```json
{
  "delivered": 1
}
```

오류 응답

| HTTP 상태 | 오류 코드 | 발생 조건 | 화면 처리 |
| --- | --- | --- | --- |
| 401 | `AUTH_REQUIRED` | 가구 세션 없음 | 실패 문구 |
| 503 | `PROVIDER_UNAVAILABLE` | VAPID 설정 없음 | 실패 문구 |

### 4.2 POST /api/v1/internal/tick

브라우저용이 아니다. `.github/workflows/notify-tick.yml`이 `*/15 * * * *`로 live·demo 배포를 각각 부른다. 수동 실행(`workflow_dispatch`)도 된다.

요청

| 위치 | 필드 | 타입 | 필수 | 제약 | 설명 |
| --- | --- | --- | --- | --- | --- |
| header | `X-Tick-Secret` | string | Y | 서버 `TICK_SECRET`과 상수 시간 비교 | 스케줄러 비밀값 |

성공 응답: 200 (응답 모델 없음, 건수 집계뿐. 가구·기기 정보 없음)

```json
{
  "checked": 3,
  "sent": 1,
  "remaining": 0,
  "outcomes": {"first_seen": 1, "same_action": 1, "transition": 1},
  "notify_version": "notify-v1.1-2026-11-14"
}
```

VAPID 설정이 없으면 `{"checked": 0, "sent": 0, "remaining": 0, "outcomes": {}, "push_enabled": false}`다. `sent`는 `transition`·`safety`·`living` 합이다.

오류 응답

| HTTP 상태 | 오류 코드 | 발생 조건 | 화면 처리 |
| --- | --- | --- | --- |
| 404 | `NOT_FOUND` | 헤더가 틀리거나 `TICK_SECRET` 미설정("경로를 찾을 수 없습니다.") | 워크플로가 실패로 끝난다 |

## 5. 데이터 명세 (BE 초안)

### 5.1 엔터티

마이그레이션 0008.

| 테이블 | 컬럼 | 타입 | 제약 | 설명 |
| --- | --- | --- | --- | --- |
| `push_subscriptions` | `id` | String(40) | PK | uuid |
| `push_subscriptions` | `household_id` | String(40) | FK `households.id`, NOT NULL, index | 구독한 가구 |
| `push_subscriptions` | `mode` | String(8) | NOT NULL, index | demo / live |
| `push_subscriptions` | `endpoint` | String(2048) | NOT NULL, UNIQUE | 구독 주소. 로그 금지 |
| `push_subscriptions` | `p256dh`, `auth` | String(256), String(64) | NOT NULL | 암호화 키 |
| `push_subscriptions` | `created_at` | DateTime(tz) | NOT NULL | 기기 상한 초과 시 오래된 것부터 지운다 |
| `push_subscriptions` | `checked_at` | DateTime(tz) | NULL, index | tick이 마지막으로 이 가구를 본 시각 |
| `notification_events` | `id` | String(40) | PK | uuid |
| `notification_events` | `household_id` | String(40) | FK, NOT NULL | 가구. 인덱스 (`household_id`, `created_at`) |
| `notification_events` | `mode` | String(8) | NOT NULL, index | |
| `notification_events` | `recommendation_id` | String(40) | FK `recommendations.id`, NULL | 알린 권고. 생활 카드·조용한 기준점은 NULL일 수 있다 |
| `notification_events` | `action_code` | String(32) | NOT NULL | 권고 행동 코드, 생활 카드는 카드 코드 |
| `notification_events` | `kind` | String(8) | NOT NULL | `sent` / `safety` / `silent` / `living` |
| `notification_events` | `reason` | String(24) | NOT NULL | 판단 사유(`transition`, `safety`, `first_seen` 등) |
| `notification_events` | `delivered` | Integer | NOT NULL, 기본 0 | 전달 성공 기기 수 |
| `notification_events` | `notify_version` | String(64) | NOT NULL | 판단에 쓴 `notify_version` |
| `notification_events` | `created_at` | DateTime(tz) | NOT NULL | |

### 5.2 비즈니스 규칙

기준값은 모두 `config/notify_v1.yaml`(`NOTIFY_PATH`)에 있고 코드에 숫자가 없다. 설계 판단이며 시범 운영으로 조정한다.

- BR-1 기준점: 가구의 가장 최근 `sent`·`safety`·`silent` 행의 `action_code`가 '이 가구가 아는 행동'이다. `living` 행은 기준점이 아니다(D-039).
- BR-2 판단 순서(`notify.decide`): 기준점 없음 → 보내지 않고 기준점만 잡음(`first_seen`). 행동이 같음 → 보내지 않음(`same_action`). 다만 지금 권고가 안전 사유를 갖고 기준점의 권고는 안전 단계가 아니었으면 행동이 같아도 다음으로 넘어간다(D-095: [3단계] 냉방 → [4단계] 위험). `outcome`이 advice가 아니거나 `notify_actions`에 없음 → 조용히 기준점 이동(`not_actionable`). 이미 앱에서 답함 → 조용히 이동(`answered`). 안전 사유 → BR-4. 방해 금지 시간 → 보류(`quiet_hours`). 하루 상한 → 보류(`daily_cap`). 그 밖 → 보냄(`transition`).
- BR-3 보류는 기준점을 옮기지 않는다. 그래야 아침이나 다음 날에도 여전히 달라져 있으면 알린다. 전 기기 전송 실패도 옮기지 않는다(`send_failed`).
- BR-4 안전 예외: `reason_codes`에 `safety_reason_codes`가 있으면 방해 금지 시간과 하루 상한을 무시한다. 같은 행동을 `safety_repeat_min` 안에는 다시 보내지 않는다(`safety_repeat`). 안전 알림은 하루 상한에 세지 않는다.
- BR-5 하루 상한: 한국 날짜 0시 이후 `sent`·`living` 건수가 `daily_cap` 이상이면 보내지 않는다. 방해 금지 시간은 `quiet_start`~`quiet_end`(한국 시간, 자정을 넘을 수 있음).
- BR-6 생활 카드(D-039): 권고 알림을 보내지 않은 tick에서만 본다. 지금 나가는 카드 중 `living_push_cards`에 있고 오늘 아직 알리지 않은 카드 하나를, 설정에 적은 순서대로 고른다. 하루 상한·방해 금지 시간을 권고 알림과 함께 쓴다. 안전 예외는 없다.
- BR-7 tick은 권고를 저장하지 않고 평가한다. 실제로 알릴 때만 권고를 저장한다(앱을 열지 않은 가구에 '보여 준 적 없는 권고'가 쌓이지 않게). GET /home과 같은 `resolve_recommendation`을 쓴다.
- BR-8 tick은 구독이 있는 가구만, `checked_at`이 오래된 순으로 본다. `tick_budget_s`를 넘기면 나머지는 `remaining`으로 다음 tick에 넘긴다. 한 가구의 실패가 다른 가구를 막지 않는다.
- BR-9 알림 내용은 권고(또는 카드)의 제목·본문 그대로다. demo 배포는 제목 앞에 `[시연] `을 붙인다. 전달 유효 시간은 `ttl_s`다.
- BR-10 구독: 허용 호스트(`allowed_push_hosts`)의 https 주소만 받는다. 같은 주소를 다른 가구가 등록하면 그 가구로 옮긴다. 가구당 `max_subscriptions_per_household`를 넘으면 가장 오래된 구독을 지운다. 서버는 리다이렉트를 따라가지 않는다.
- BR-11 환경변수(이름만): `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`(세 값이 모두 있어야 켜짐), `TICK_SECRET`(없으면 tick 닫힘), `NOTIFY_PATH`. GitHub Secrets: `ONJIP_LIVE_URL`, `ONJIP_LIVE_TICK_SECRET`, `ONJIP_DEMO_URL`, `ONJIP_DEMO_TICK_SECRET`.
- BR-12 아이폰·아이패드는 홈 화면에 추가한 뒤에만 알림을 받는다(D-031, iOS 16.4 이상). 화면은 이 경우를 `needs-install`로 보고 방법을 안내한다.

### 5.3 권한

| 행위 | 비로그인 | 로그인 사용자 | 작성자 본인 | 관리자 |
| --- | --- | --- | --- | --- |
| 알림 설정 조회 | 불가(401) | 가능 (자기 가구 기기 수) | 가능 | 불가 |
| 구독 등록 | 불가 | 가능 (자기 가구로 등록) | 가능 | 불가 |
| 구독 해지 | 불가 | 자기 가구 구독만 | 가능 | 불가 |
| 시험 알림 | 불가 | 자기 가구 기기로만 | 가능 | 불가 |
| tick 호출 | 불가 | 불가 | — | 담당자 세션으로도 불가. `X-Tick-Secret`을 가진 스케줄러만 (비밀값이 틀리면 404) |

## 6. 비기능 요구사항

- 성능: tick 한 번은 `tick_budget_s` 안에서 끝낸다(서버리스 실행 시간 제한). GitHub 예약 실행은 수 분~수십 분 늦을 수 있고 60일 무활동이면 꺼진다.
- 보안·개인정보: `VAPID_PRIVATE_KEY`·`TICK_SECRET`은 서버 환경변수로만 읽고 로그에서 가린다. 브라우저에는 공개 키만 간다. 구독 주소는 응답·로그·화면에 싣지 않는다. 서비스 워커는 응답을 캐시하지 않고, 이 사이트 안의 경로만 연다.
- 로그: 전송 실패는 상태 코드나 예외 종류만 남긴다(`web push failed status=`, `tick failed for one household type=`). 구독 주소·키는 남기지 않는다.

## 7. 수용 기준

- [ ] AC-1: 알림을 막 켠 가구의 첫 tick은 보내지 않고 기준점만 잡으며, 권고를 저장하지 않는다. (test_push.py)
- [ ] AC-2: 권고 행동이 바뀌면 한 번만 보내고, 같은 행동이 이어지면 다시 보내지 않는다. (test_push.py, test_notify.py)
- [ ] AC-3: 방해 금지 시간에 바뀐 행동은 보내지 않고, 아침 tick에 여전히 다르면 보낸다. (test_push.py)
- [ ] AC-4: 하루 상한을 채우면 그날은 더 보내지 않고, 다음 날 다시 보낸다. (test_push.py)
- [ ] AC-5: [4단계] 안전 알림은 밤에도 나가고 하루 상한에 세지 않는다. (test_push.py)
- [ ] AC-6: `X-Tick-Secret`이 틀리거나 없으면 tick은 404이고, tick만 팀 게이트를 지나간다. (test_push.py)
- [ ] AC-7: 생활 카드 알림은 카드별 하루 한 번이고 방해 금지 시간을 따른다. (test_mvp_public_info.py)
- [ ] AC-8: 권한을 거절하면 서버에 구독을 보내지 않고 허용 방법을 알려 준다. (push.test.tsx)

## 8. 미결 사항

| 번호 | 질문 | 담당 | 기한 |
| --- | --- | --- | --- |
| Q-1 | 실제 기기(안드로이드 Chrome, 홈 화면에 추가한 아이폰)까지 알림이 도착하는지 배포 후 '시험 알림'으로 확인해야 한다(D-031 확인하지 못함) | BE 미정 | 미정 |
| Q-2 | `pywebpush` 추가로 늘어난 Vercel 함수 용량이 한도 안인지 배포로 확인(D-031) | BE 미정 | 미정 |
| Q-3 | 현장 실증 전에 GitHub Actions 대신 쓸 스케줄러(정시성·60일 무활동 중지 문제) | PM 미정 | 미정 |
| Q-4 | 홈 `safety_benefit`은 시연 특보 사유(`DEMO_HEAT_ALERT` 등)도 안전으로 보지만, 알림의 `safety_reason_codes`는 `HEAT_RISK_GUARDRAIL`만 있다. demo 특보 시연에서 안전 알림을 낼지 | BE 미정 | 미정 |
| Q-5 | `NotificationEvent` 클래스 주석의 `kind` 목록에 `living`이 빠져 있다(코드는 `living`을 쓴다). 주석 정리 | BE 미정 | 미정 |
| Q-6 | `daily_cap`·`quiet_start`·`quiet_end`·`safety_repeat_min`·`ttl_s` 값은 연구 근거가 아니라 설계 판단이다(notify_v1.yaml 머리말). 시범 운영 뒤 조정 | PM 미정 | 미정 |

## 9. 변경 이력

| 날짜 | 변경 내용 | 작성자 |
| --- | --- | --- |
| 2026-11-15 | 최초 작성 (main 기준 코드에서 작성) | Claude |
| 2026-11-17 | 담당자 지정 (FE 오서영, BE 이현지), 우선순위 확정 | Claude |
| 2026-12-07 | D-095: 행동 코드가 같아도 안전 단계로 올라가면 안전 알림을 보낸다(BR-2) | Claude |
