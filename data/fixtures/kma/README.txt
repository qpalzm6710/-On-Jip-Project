Synthetic fixtures, not captured live responses. No credentials are stored here.
ncst.json: guide 261019 request/response field table and XML example (20210628 0600,
nx=55 ny=127) translated to a JSON envelope; T1H/REH/PTY/WSD values are synthetic.
key_inactive.xml: portal authentication envelope from WP2 requirements, code 30
confirmed in guide 261019 error table. Real envelope verification is pending a key.
Guide confirms hourly availability at :10, missing values >=900 or <=-900,
units Celsius/percent/code/m/s, and PTY codes 0..7 (including shower=4).
The guide mixes API Hub/authKey and portal/serviceKey. Portal endpoint checked at
https://www.data.go.kr/data/15084084/openapi.do on 2026-10-26.
TODO: real portal JSON/XML validation, activation status, and guide-unstated physical
temperature/wind upper bounds. Do not infer deployment key activation from fixtures.

fcst.json — 초단기예보(getUltraSrtFcst) 합성 예시 (D-032). 기술문서 261019 의 응답 항목명
(baseDate, baseTime, category, fcstDate, fcstTime, fcstValue, nx, ny)으로 만든 것이며
실제 응답을 받아 적은 것이 아니다. 실제 키로 한 번 호출해 대조해야 한다.

fcst_apihub_20261116_partial.json — 초단기예보 실제 응답의 일부 (D-044). 팀원이 기상청 API허브
(apihub.kma.go.kr, authKey)로 2026-11-16 nx 60·ny 121을 호출하고 화면 캡처에서 옮겨 적은 것이다.
요청 base_time=2230, 응답 baseTime=2200. RN1은 "강수없음" 글자, SKY·LGT·UUU·VVV 포함, VVV 0400 이후는 잘렸다.
필드 이름이 fcst.json 과 같다. 서버가 부르는 공공데이터포털 주소로 받은 응답은 아니다. 인증키는 없다.
