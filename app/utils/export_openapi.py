"""
Purpose: Export the FastAPI OpenAPI JSON specification for frontend TypeScript contract syncing.
Role: util
Patterns: none
Tests: tests/test_health.py
Invariants: Pure schema export; writes deterministic sorted JSON with zero network calls.
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

from app.main import create_app


def export_openapi_schema(output_path: str | Path) -> Path:
    """Generate and write the FastAPI OpenAPI JSON contract to disk."""
    target = Path(output_path)
    target.parent.mkdir(parents=True, exist_ok=True)
    spec = create_app().openapi()
    target.write_text(json.dumps(spec, indent=2, sort_keys=True) + "\n", encoding="utf-8")
    return target


if __name__ == "__main__":
    dest = sys.argv[1] if len(sys.argv) > 1 else "frontend/src/types/openapi.json"
    export_openapi_schema(dest)
