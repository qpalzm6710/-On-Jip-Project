# 변수·텍스트 스타일 (get_variable_defs 20:2 + 각 노드 응답)

Figma 웹 코드 이름은 `--text-strong`처럼 v3 접두사 없이 나온다(컬렉션 `Onjip Theme v3`). 구현은 프롬프트대로 `--v3-…`.

| 변수 | 값 |
|---|---|
| status/caution | #b45309 |
| status/caution-soft | #fef3e2 (21:242 배지) |
| text/strong | #1c1c1e |
| text/body | #3c3f45 |
| text/sub | #646973 |
| text/on-dark | #ffffff |
| bg/surface | #ffffff |
| bg/muted | #f4f5f7 |
| line/default | #e6e8ec |
| line/strong | #d3d6dc |
| action/primary | #1c1c1e |
| accent/dot | #e5484d |
| brand/navy | #13235e (19:20 글자) |
| radius sm/md/lg/full | 12 / 16 / 24 / 999 (xl 28은 시트 위 모서리 값으로만 나옴) |
| sky-top / sky-bottom | #4a78bc / #0d1a4a (19:2 그라데이션, 변수 연결 없이 값) |
| 반투명 상자 | rgba(20,26,51,0.5) + blur 10px, 모서리 18 |
| 시트 뒤 | rgba(13,26,74,0.45) |
| 하단 메뉴 그림자 | 0 -4 20 rgba(13,20,51,0.08) |
| 창문 불빛 | rgba(255,210,122,0.85~0.9), 5×7 또는 6×8, 모서리 1 |

텍스트 스타일 (Noto Sans KR): Display 36/700/1.2/-2%, Title 28/700/1.3/-1.5%, Heading 20/700/1.35/-1%, Subhead 17/500/1.4/-0.5%, Body 16/400/1.55/-0.3%, Body Medium 16/500/1.55, Caption 14/400/1.45/-0.2%, Button 17/500/1.3/-0.3%.
(Figma letterSpacing 값은 % 단위. 프롬프트 표의 em 값과 같음.)
