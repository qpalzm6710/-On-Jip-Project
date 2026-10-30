"""Platform adapter; the application itself also runs with plain Uvicorn."""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "services" / "api"))

from app.main import create_app  # noqa: E402

app = create_app()
