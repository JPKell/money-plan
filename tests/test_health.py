from pathlib import Path

from fastapi.testclient import TestClient

from app.utils.export_openapi import export_openapi_schema


def test_health_endpoint_and_openapi_export(client: TestClient, tmp_path: Path) -> None:
    resp = client.get("/api/health")
    assert resp.status_code == 200
    assert resp.json() == {"status": "ok", "database": "ok"}

    out = export_openapi_schema(tmp_path / "openapi.json")
    assert out.is_file()
    content = out.read_text(encoding="utf-8")
    assert "/api/health" in content
    assert "/api/auth/register" in content
