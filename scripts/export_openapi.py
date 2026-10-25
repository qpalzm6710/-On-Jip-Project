"""Export the P0 internal API contract to docs/openapi_p0.json."""

import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "services" / "api"))

from app.main import build_contract_app  # noqa: E402

out = ROOT / "docs" / "openapi_p0.json"
out.write_text(
    json.dumps(build_contract_app().openapi(), ensure_ascii=False, indent=2), encoding="utf-8"
)
print(f"wrote {out}")
