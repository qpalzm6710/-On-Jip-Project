# 배포 진행 기록 (Vercel: onjip-demo / onjip-live)

기준: docs/On-Jip_전체프로젝트_설계서_v1.3.md 6.5·15·21절, AGENTS.md. 비밀값은 이 파일에 적지 않는다.

| 시각 (KST) | 단계 | 상태 | 메모 |
| --- | --- | --- | --- |
| 2026-10-26 | 착수 | 진행 | 작업 3갈래로 나눔: A DB(Postgres), B 캐시·한도 DB 이동, C Vercel 구조·접근 제한·보안. 코디네이터: 진행 기록, 스모크, 배포 |
| 2026-10-26 | Vercel 로그인 | 완료 | 계정 확인(Hobby 요금제: Vercel 비밀번호 보호 없음 → 앱 수준 접근 제한만). 작업자 지시문이 제출되지 않아 Enter로 재시작 |
| 2026-10-26 | 작업자 A·B·C | 완료 | 전체 pytest 317, Postgres16 317, 화면 88, lint·build 통과. DECISIONS D-020~D-022 |
| 2026-10-26 | Vercel 프로젝트 | 완료 | onjip-demo, onjip-live 생성. 저장소 루트는 onjip-demo에 연결(.vercel, git 제외) |
| 2026-10-26 | 업로드 필터 | 완료 | `.vercelignore` 추가: 없으면 CLI가 `.env`(실제 키)를 업로드함. 로컬 `.pytest_cache` 권한 문제로 CLI가 저장소를 직접 못 읽어, 필터를 적용한 깨끗한 사본에서 배포 |
| 2026-10-26 | demo 미리보기 빌드 | 완료 | npm 빌드·Python 설치·함수 업로드 성공(미리보기는 Vercel 로그인 보호로 함수 동작은 운영 배포에서 확인). 빈 CDN 출력 오류 → robots.txt만 둠 |
| 2026-10-26 | 환경변수·DB | 대기 | 사용자: Neon DB 2개 연결, `vercel env add` |
| 2026-10-26 | 환경변수 | 완료 | 두 프로젝트 Production에 등록(값은 기록하지 않음). live에 기상청·에어코리아 키 |
| 2026-10-26 | 마이그레이션 | 완료 | demo·live DB 각각 base → 0005, 서로 다른 DB 확인(해시 비교) |
| 2026-10-26 | 운영 배포 | 완료 | 운영(live) 주소는 https://onjip-live-nu.vercel.app 이다(시작 화면 `/start`, `-nu` 가 붙는다). 처음 적혀 있던 `onjip-demo.vercel.app`·`onjip-live.vercel.app` 은 시온 서비스 주소가 아니다(2026-12-05 정정) |
| 2026-10-26 | 스모크 | 통과 | demo 18/18(담당자 포함), live 19/19(접근 차단·기상청 valid·에어코리아 valid·캐시 재사용). live DB에 스모크용 가구 1곳 생김 |
