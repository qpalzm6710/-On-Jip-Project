# Railway 이전 순서

1. Railway에서 demo/live 서비스 2개를 만들고 저장소 루트를 사용한다. 앱 코드는 바꾸지 않는다.
   `vercel.json`과 `api/index.py`는 삭제해도 로컬·일반 서버 실행에 영향을 주지 않는다.
2. 각 서비스에 env.md의 동일 환경변수를 설정한다. APP_MODE, 별도 DB, SESSION_SECRET을
   유지하면 기존 참여 코드·DB 기록이 이어진다. 새 도메인에는 기존 브라우저 쿠키가 전달되지 않으므로
   팀 비밀번호와 참여 코드를 다시 입력한다. SERVE_STATIC=true, APP_ENV=production을 유지한다.
3. 빌드는 `uv sync --locked --no-dev`와 `cd apps/web && npm ci && npm run build`를 실행한다.
   시작은 Procfile을 사용하거나
   `uv run --no-dev uvicorn --app-dir services/api --factory app.main:create_app --host 0.0.0.0 --port $PORT --no-proxy-headers`
   로 한다. `$PORT` 확장은 서비스의 셸에서 수행한다.
4. DB를 유지한다면 기존 Postgres로 연결한다. 옮긴다면 쓰기를 일시 중단하고 `pg_dump`/`pg_restore`로
   각 DB를 따로 복원한다. 접속 정보는 안전한 환경변수/자격 증명 파일로 주고 명령줄·로그에 남기지 않는다.
   백업 복원 검증 후 새 DATABASE_URL을 적용하고 `uv run python scripts/migrate.py`를 실행한다.
5. 임시 도메인에서 /start, /home, /api/v1/meta, robots, 팀 접근, 담당자·가구 로그인과
   과거 추천·응답 기록을 검증한다. FORWARDED_HOPS를 실제 프록시 체인에 맞춘다.
6. 도메인/DNS를 새 서비스로 전환하고 HTTPS와 Secure 쿠키를 확인한다. 기존 Vercel은
   되돌리기 기간 동안 보존하되 두 배포에 동시에 쓰기가 들어가지 않게 한다.
7. 새 서비스가 안정화되고 백업 복원이 확인된 뒤 Vercel 도메인 연결을 해제하고 두 프로젝트를 정리한다.
   DB를 먼저 삭제하지 않는다. 장애 시 DNS/도메인을 기존 배포로 돌리고 동일 스키마와 데이터 호환을 확인한다.

마이그레이션은 앱 시작과 분리되어 있다. 롤백은 먼저 이전 코드 배포로 수행하고, DB downgrade는
데이터 손실·이전 코드 호환을 검토한 후에만 별도 결정한다. 플랫폼 전용 저장소나 예약 작업은 사용하지 않는다.
