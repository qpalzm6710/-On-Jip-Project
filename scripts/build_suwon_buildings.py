"""수원 장안구 건물 자료를 일조 계산용 압축 파일로 만든다 (DECISIONS D-038).

원본은 경기기후플랫폼 공개 WMS(`spggcee:TM_BLDG_INFO`)에서 류한서 님이 확보한
`suwon_buildings.geojson`(수원 전체 69,935동, 약 116MB)이다. 일조 계산에 필요한 값만 남긴다.

- 행정동: 장안구(행정동 코드 3101xxxx 중 31011로 시작하는 10개 동)만
- 도형: 멀티폴리곤 중 가장 큰 폴리곤의 바깥 고리, 좌표는 소수 6자리(약 0.1m)
- 높이: `bldg_hgt`가 0이거나 비어 있으면 null로 둔다(31.4%가 0). 0을 높이로 쓰지 않는다
- 층수, 사용승인 연도, 건물명은 있는 그대로

사용법:
    uv run python scripts/build_suwon_buildings.py <suwon_buildings.geojson> [출력 경로]
"""

import gzip
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DESTINATION = ROOT / "data" / "reference" / "suwon_jangan_buildings.json.gz"
JANGAN_PREFIX = "31011"
SOURCE_NOTE = {
    "source": "경기기후플랫폼 공개 WMS spggcee:TM_BLDG_INFO (수원시 건물)",
    "fetched_at": "2026-11-10",
    "loaded_at": "2025-09-30",
    "collected_by": "류한서",
    "note": "bldg_hgt 0은 높이 미상으로 바꿨다. WMS는 축척에 따라 도형을 단순화할 수 있다.",
}


def _ring_area(ring: list) -> float:
    # 경위도 그대로의 신발끈 면적. 같은 건물 안 폴리곤끼리 크기를 비교하는 데만 쓴다.
    return (
        abs(
            sum(
                x0 * y1 - x1 * y0
                for (x0, y0), (x1, y1) in zip(ring, ring[1:] + ring[:1], strict=True)
            )
        )
        / 2
    )


def _outer_ring(geometry: dict) -> list | None:
    if geometry["type"] == "Polygon":
        polygons = [geometry["coordinates"]]
    elif geometry["type"] == "MultiPolygon":
        polygons = geometry["coordinates"]
    else:
        return None
    rings = [p[0] for p in polygons if p and len(p[0]) >= 4]
    if not rings:
        return None
    ring = max(rings, key=_ring_area)
    if ring[0] == ring[-1]:
        ring = ring[:-1]
    return [[round(x, 6), round(y, 6)] for x, y in ring]


def _positive(value) -> float | None:
    if value is None:
        return None
    value = float(value)
    return value if value > 0 else None


def build(source: Path, destination: Path) -> int:
    data = json.loads(source.read_text(encoding="utf-8"))
    rows = []
    for feature in data["features"]:
        props = feature["properties"]
        adm_cd = props.get("adm_cd") or ""
        if not adm_cd.startswith(JANGAN_PREFIX):
            continue
        ring = _outer_ring(feature["geometry"])
        if ring is None:
            continue
        floors = props.get("grnd_nofl")
        approval = props.get("use_aprv_ymd")
        rows.append(
            [
                feature["id"],
                props.get("adm_nm"),
                _positive(props.get("bldg_hgt")),
                int(floors) if floors else None,
                int(approval[:4]) if approval and approval[:4].isdigit() else None,
                props.get("bldg_nm"),
                ring,
            ]
        )
    rows.sort(key=lambda r: r[0])
    payload = {
        **SOURCE_NOTE,
        "columns": ["id", "dong", "height_m", "floors", "approval_year", "name", "ring"],
        "buildings": rows,
    }
    raw = json.dumps(payload, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    # mtime=0 so the same source always gives byte-identical output (reviewable diffs).
    with gzip.GzipFile(destination, "wb", mtime=0) as out:
        out.write(raw)
    return len(rows)


if __name__ == "__main__":
    if len(sys.argv) < 2:
        raise SystemExit(__doc__)
    out = Path(sys.argv[2]) if len(sys.argv) > 2 else DESTINATION
    print(build(Path(sys.argv[1]), out))
