"""Regression tests for the Sidekick loopback Host boundary."""

import pytest
from fastapi.testclient import TestClient

from cli import web_server


@pytest.mark.parametrize("host", ["attacker.example", "attacker.example:8765", "localhost.attacker.example"])
def test_uninitialized_bind_rejects_rebinding_hosts(monkeypatch, host):
    monkeypatch.delattr(web_server.app.state, "bound_host", raising=False)
    client = TestClient(web_server.app, base_url="http://127.0.0.1:8765")
    response = client.get("/", headers={"host": host})
    assert response.status_code == 400
    assert web_server._SESSION_TOKEN not in response.text


@pytest.mark.parametrize("host", ["localhost:8765", "127.0.0.1:8765", "[::1]:8765"])
def test_uninitialized_bind_accepts_loopback_aliases(monkeypatch, host):
    monkeypatch.delattr(web_server.app.state, "bound_host", raising=False)
    client = TestClient(web_server.app, base_url="http://127.0.0.1:8765")
    assert client.get("/openapi.json", headers={"host": host}).status_code == 200


def test_valid_token_does_not_bypass_host_validation(monkeypatch):
    monkeypatch.delattr(web_server.app.state, "bound_host", raising=False)
    client = TestClient(web_server.app, base_url="http://127.0.0.1:8765")
    response = client.get(
        "/api/worktree/settings",
        headers={"host": "attacker.example", web_server._SESSION_HEADER_NAME: web_server._SESSION_TOKEN},
    )
    assert response.status_code == 400


def test_explicit_bind_host_is_still_enforced(monkeypatch):
    monkeypatch.setattr(web_server.app.state, "bound_host", "dashboard.local", raising=False)
    client = TestClient(web_server.app, base_url="http://127.0.0.1:8765")
    assert client.get("/openapi.json", headers={"host": "dashboard.local:8765"}).status_code == 200
    assert client.get("/openapi.json", headers={"host": "attacker.example"}).status_code == 400
