"""The passwordless dashboard must not disclose its API credential over HTTP."""

from fastapi.testclient import TestClient
from cli import web_server
from web.api import config
import os
import secrets
import socket
import subprocess
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path


def test_passwordless_index_and_api_do_not_disclose_the_token(monkeypatch, tmp_path):
    monkeypatch.delenv("SIDEKICK_WEBUI_PASSWORD", raising=False)
    monkeypatch.delenv("HERMES_WEBUI_PASSWORD", raising=False)
    monkeypatch.setattr(config, "STATE_DIR", tmp_path)
    client = TestClient(web_server.app, base_url="http://127.0.0.1:8765")
    for path in ("/", "/workspace"):
        response = client.get(path)
        assert response.status_code == 200
        assert web_server._SESSION_TOKEN not in response.text
    assert client.get("/api/config/raw").status_code == 401
    assert client.get("/api/config/raw", headers={web_server._SESSION_HEADER_NAME: web_server._SESSION_TOKEN}).status_code == 200


def test_standalone_launcher_offers_fragment_link_without_password(monkeypatch, tmp_path, capsys):
    import uvicorn

    monkeypatch.delenv("SIDEKICK_WEBUI_PASSWORD", raising=False)
    monkeypatch.delenv("HERMES_WEBUI_PASSWORD", raising=False)
    monkeypatch.setattr(config, "STATE_DIR", tmp_path)
    monkeypatch.setattr(uvicorn, "run", lambda *args, **kwargs: None)
    monkeypatch.setattr(web_server.app.state, "bound_host", "127.0.0.1", raising=False)
    monkeypatch.setattr(web_server.app.state, "bound_port", 8765, raising=False)
    web_server.start_server(port=8765, open_browser=False)
    output = capsys.readouterr().out
    assert f"http://127.0.0.1:8765/#sidekick_token={web_server._SESSION_TOKEN}" in output


def test_desktop_passed_token_authenticates_real_sidecar_without_html_disclosure(tmp_path):
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
    token = secrets.token_hex(32)
    env = os.environ.copy()
    env.update({"SIDEKICK_DESKTOP_SESSION_TOKEN": token, "SIDEKICK_HOME": str(tmp_path),
                "SIDEKICK_WEBUI_STATE_DIR": str(tmp_path / "state")})
    env.pop("SIDEKICK_WEBUI_PASSWORD", None)
    env.pop("HERMES_WEBUI_PASSWORD", None)
    process = subprocess.Popen(
        [sys.executable, "-m", "uvicorn", "cli.web_server:app", "--host", "127.0.0.1", "--port", str(port)],
        cwd=Path(__file__).resolve().parents[1], env=env,
        stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
    )
    try:
        base = f"http://127.0.0.1:{port}"
        for _ in range(100):
            try:
                with urllib.request.urlopen(base + "/health", timeout=1) as response:
                    assert response.status == 200
                break
            except OSError:
                if process.poll() is not None:
                    raise AssertionError("Sidecar exited during startup")
                time.sleep(0.1)
        else:
            raise AssertionError("Sidecar did not start")
        with urllib.request.urlopen(base + "/") as response:
            assert token not in response.read().decode()
        request = urllib.request.Request(base + "/api/config/raw", headers={"X-Sidekick-Session-Token": token})
        with urllib.request.urlopen(request) as response:
            assert response.status == 200
    finally:
        process.terminate()
        try:
            process.wait(timeout=5)
        except subprocess.TimeoutExpired:
            process.kill()
            process.wait(timeout=5)
