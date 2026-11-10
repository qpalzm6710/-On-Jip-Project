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
