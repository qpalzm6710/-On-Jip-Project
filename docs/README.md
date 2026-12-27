# 시온(Si°N) 문서 안내

문서가 많아서, 무엇이 최종본이고 무엇이 작업 기록인지 여기서 나눈다.
작업 기록은 [DECISIONS](DECISIONS.md)가 경로로 인용하고 있어 자리를 옮기지 않았다.
서비스 이름을 바꾸기 전(2026-11-25 이전)에 쓴 문서에는 '온집(On-Jip)'이라고 적혀 있다. 같은 서비스다.

## 1. 최종 결과물 — 먼저 볼 것

| 위치 | 내용 |
| --- | --- |
| [final/경기연구원_최종_발표자료.html](final/경기연구원_최종_발표자료.html) | 최종 발표자료 21장. 내려받아 브라우저로 연다 |
| [final/시온_DEMO_시연영상.mp4](final/시온_DEMO_시연영상.mp4) | 시연 영상 (1분 17초) |
| [final/sion-demo-qr-white.svg](final/sion-demo-qr-white.svg), [final/sion-demo-qr.svg](final/sion-demo-qr.svg) | 시연 서버 QR (흰 배경 / 투명 배경) |
| [demo/시연영상_스토리보드.md](demo/시연영상_스토리보드.md) | 시연 재생 페이지의 장면 구성과, 실제 화면·시연용 연출의 구분 |

## 2. 지금의 서비스를 설명하는 문서

| 위치 | 내용 |
| --- | --- |
| [spec/](spec/README.md) | 기능 명세 F-001~F-013. 명세와 코드가 다르면 코드가 기준이다 |
| [openapi_p0.json](openapi_p0.json) | 내부 API 계약. 서버 코드에서 생성하며 CI가 일치를 확인한다 |
| [DECISIONS.md](DECISIONS.md) | 결정 기록 D-001~D-094. 기준값을 정하거나 바꾼 이유가 여기 있다 |
| [analysis/환기기준_근거와_효과_2026-11-24.md](analysis/환기기준_근거와_효과_2026-11-24.md) | 환기 기준의 근거와, 2025년 여름 수원 실측 기상에 규칙을 적용해 본 결과 |
| [deploy/env.md](deploy/env.md), [deploy/operations.md](deploy/operations.md) | 배포 환경변수, 운영 절차 |
| [HANDOFF.md](HANDOFF.md) | 마지막 작업 상태, 확인하지 못한 것, 남은 일 |

## 3. 기획 자료

| 위치 | 내용 |
| --- | --- |
| [온집(On-Jip) 기획 워크시트 1·2·3 최종본](<온집(On-Jip) 기획 워크시트 1·2·3 최종본 (확정 방향성 반영).pdf>) | 2026-10-29 확정 방향. 4단계 기준의 출발점 |
| [경기연구원팀 14개 질문 답변서](<경기연구원팀 14개 질문 답변서 (확정 방향성 반영 최종본).pdf>) | 확정 방향에 대한 질문과 답 |
| [On-Jip_전체프로젝트_설계서_v1.3.md](On-Jip_전체프로젝트_설계서_v1.3.md) | 초기 전체 설계. 이후 달라진 부분은 DECISIONS가 우선한다 |

## 4. 작업 기록 — 과정을 확인할 때만

당시 시점의 기록이라 지금 상태와 다른 내용이 있다.

| 위치 | 내용 |
| --- | --- |
| [STATUS.md](STATUS.md) | P0 완료 체크리스트 (2026-10-26 ~ 11-17). 시험 건수 등은 그 시점 값이다 |
| [design/](design) | Figma 기준 화면, 구현 비교, 화면 캡처, 화면 검토 기록 |
| [qa/](qa) | 2026-10-26 QA 결과와 재점검 목록 |
| [deploy/progress.md](deploy/progress.md), [deploy/reports/](deploy/reports), [deploy/railway-later.md](deploy/railway-later.md) | 배포 작업 경과, Railway 이전 검토 |
| [backend-requests_2026-12-05.md](backend-requests_2026-12-05.md) | 화면 쪽에서 서버에 요청한 항목 (D-087~D-093으로 반영) |
| [archive/](archive) | 이전 판 인수인계 문서 |
| [vendor/](vendor) | 기상청·에어코리아 기술문서, 경기기후플랫폼 확인 내용 |
