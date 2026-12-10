"""Password-protected dashboard requests must not expose or bypass credentials."""

import pytest
from fastapi.testclient import TestClient
from starlette.websockets import WebSocketDisconnect

from cli import web_server
from web.api import auth, config


@pytest.fixture
def protected_client(monkeypatch, tmp_path):
    from web.api import fastapi_bridge, routes

    monkeypatch.setenv("SIDEKICK_HOME", str(tmp_path))
    monkeypatch.setattr(config, "STATE_DIR", tmp_path)
    monkeypatch.setattr(fastapi_bridge, "_prepare_webui_runtime", lambda: None)
    monkeypatch.setattr(routes, "_setup_workspace_from_request", lambda *_: None)
    monkeypatch.setattr(routes, "_teardown_workspace_context", lambda: None)
    monkeypatch.setenv("SIDEKICK_WEBUI_PASSWORD", "correct horse purple bicycle")
    return TestClient(web_server.app, base_url="http://127.0.0.1:8765", follow_redirects=False)


def test_unauthenticated_page_does_not_disclose_dashboard_token(protected_client):
    for path in ("/", "/workspace"):
        response = protected_client.get(path)
        assert response.status_code in (302, 303, 307)
        assert web_server._SESSION_TOKEN not in response.text
        assert "/login" in response.headers["location"]


def test_wrong_password_does_not_authorize(protected_client):
    response = protected_client.post("/api/auth/login", json={"password": "wrong"})
    assert response.status_code == 401
    assert protected_client.get("/").status_code == 303


def test_stolen_dashboard_token_cannot_bypass_password_on_native_api(protected_client):
    response = protected_client.get(
        "/api/config/raw", headers={web_server._SESSION_HEADER_NAME: web_server._SESSION_TOKEN}
    )
    assert response.status_code == 401


def test_password_login_bootstraps_token_and_protected_access(protected_client):
    response = protected_client.post("/api/auth/login", json={"password": "correct horse purple bicycle"})
    assert response.status_code == 200
    assert response.json()["ok"] is True
    page = protected_client.get("/")
    assert page.status_code == 200
    assert web_server._SESSION_TOKEN in page.text
    assert "no-store" in page.headers["cache-control"]
    response = protected_client.get(
        "/api/worktree/settings", headers={web_server._SESSION_HEADER_NAME: web_server._SESSION_TOKEN}
    )
    assert response.status_code == 200
    logout = protected_client.post("/api/auth/logout", headers={web_server._SESSION_HEADER_NAME: web_server._SESSION_TOKEN}, json={})
    assert logout.status_code == 200
    assert protected_client.get("/", follow_redirects=False).status_code == 303
    assert protected_client.get("/api/config/raw", headers={web_server._SESSION_HEADER_NAME: web_server._SESSION_TOKEN}).status_code == 401


def test_stolen_token_does_not_authorize_password_protected_websocket(protected_client, monkeypatch):
    monkeypatch.setattr(web_server, "_DASHBOARD_EMBEDDED_CHAT_ENABLED", True)
    with pytest.raises(WebSocketDisconnect) as error:
        with protected_client.websocket_connect(f"/api/pty?token={web_server._SESSION_TOKEN}"):
            pass
    assert error.value.code == 4401


def test_publication_socket_requires_distinct_private_token(protected_client, monkeypatch):
    monkeypatch.setattr(web_server, "_DASHBOARD_EMBEDDED_CHAT_ENABLED", True)
    with pytest.raises(WebSocketDisconnect) as error:
        with protected_client.websocket_connect(f"/api/pub?channel=abc&token={web_server._SESSION_TOKEN}"):
            pass
    assert error.value.code == 4401
