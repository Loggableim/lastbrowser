"""Daybreak Defense Factory hardening: Critical loopback RCE + related Highs."""

from __future__ import annotations

import json
import os
from pathlib import Path

import pytest


@pytest.fixture
def client(monkeypatch, tmp_path):
    monkeypatch.setenv("SIDEKICK_HOME", str(tmp_path / "home"))
    TestClient = pytest.importorskip("fastapi.testclient").TestClient
    from cli.web_server import app

    # Ensure bind metadata is explicit for these tests.
    app.state.bound_host = "127.0.0.1"
    return TestClient(app)


def test_hostile_host_is_rejected_even_when_bound_host_attr_cleared(client, monkeypatch):
    from cli import web_server

    monkeypatch.setattr(web_server.app.state, "bound_host", "", raising=False)
    response = client.get("/health", headers={"Host": "evil.example"})
    assert response.status_code == 400
    assert "Host" in response.json()["detail"]


def test_empty_bound_host_never_skips_validation(monkeypatch):
    from cli import web_server

    assert web_server._is_accepted_host("evil.example", "") is False
    assert web_server._is_accepted_host("127.0.0.1", "") is True
    assert web_server._is_accepted_host("localhost:8787", None) is True  # type: ignore[arg-type]


def test_loopback_hosts_accepted_foreign_rejected(client):
    assert client.get("/health", headers={"Host": "127.0.0.1"}).status_code == 200
    assert client.get("/health", headers={"Host": "localhost"}).status_code == 200
    assert client.get("/health", headers={"Host": "attacker.invalid"}).status_code == 400


def test_cross_site_mutating_request_is_blocked(client):
    from cli import web_server

    response = client.post(
        "/api/agents/workspace/sess-1/command",
        json={"command": "echo hi"},
        headers={
            "Host": "127.0.0.1",
            "Origin": "https://evil.example",
            "X-Sidekick-Session-Token": web_server._SESSION_TOKEN,
            "Sec-Fetch-Site": "cross-site",
        },
    )
    assert response.status_code == 403


def test_command_route_still_requires_session_token(client, monkeypatch):
    from web.api import agent_workspace

    called = []
    monkeypatch.setattr(
        agent_workspace,
        "send_command_to_agent",
        lambda *a, **k: called.append("command") or {},
    )
    response = client.post(
        "/api/agents/workspace/sess-1/command",
        json={"command": "echo hi"},
        headers={"Host": "127.0.0.1", "Origin": "http://127.0.0.1"},
    )
    assert response.status_code == 401
    assert called == []


def test_cross_site_index_omits_session_token(client):
    response = client.get(
        "/",
        headers={"Host": "127.0.0.1", "Sec-Fetch-Site": "cross-site"},
    )
    assert response.status_code == 200
    body = response.text
    assert '__SIDEKICK_SESSION_TOKEN__=""' in body or "__SIDEKICK_SESSION_TOKEN__=''" in body


def test_same_site_index_includes_session_token(client):
    from cli import web_server

    response = client.get("/", headers={"Host": "127.0.0.1"})
    assert response.status_code == 200
    assert f'__SIDEKICK_SESSION_TOKEN__="{web_server._SESSION_TOKEN}"' in response.text


def test_supervised_web_records_bind_env(monkeypatch):
    from cli import supervised_web

    monkeypatch.delenv("SIDEKICK_BOUND_HOST", raising=False)
    monkeypatch.delenv("SIDEKICK_BOUND_PORT", raising=False)
    host, port = supervised_web.apply_bind_env(
        ["--host", "127.0.0.1", "--port", "8787"]
    )
    assert host == "127.0.0.1"
    assert port == "8787"
    assert os.environ["SIDEKICK_BOUND_HOST"] == "127.0.0.1"
    assert os.environ["SIDEKICK_BOUND_PORT"] == "8787"


def test_dangerous_command_denied_without_approval_context(monkeypatch):
    from tools.approval import check_all_command_guards, check_dangerous_command

    monkeypatch.delenv("SIDEKICK_INTERACTIVE", raising=False)
    monkeypatch.delenv("SIDEKICK_GATEWAY_SESSION", raising=False)
    monkeypatch.delenv("SIDEKICK_EXEC_ASK", raising=False)
    monkeypatch.delenv("SIDEKICK_YOLO_MODE", raising=False)
    monkeypatch.delenv("SIDEKICK_CRON_SESSION", raising=False)
    monkeypatch.setattr("tools.approval._get_approval_mode", lambda: "manual")
    monkeypatch.setattr("tools.approval.is_current_session_yolo_enabled", lambda: False)

    # Non-mandatory but still dangerous pattern — must fail closed without an
    # interactive approval surface (prompt-injection defense).
    result = check_dangerous_command("chmod 777 /etc/passwd", "local")
    assert result["approved"] is False
    assert "approval context" in result["message"]

    destructive = check_all_command_guards("rm -rf /tmp/project", "local")
    assert destructive["approved"] is False


def test_file_tools_confined_to_safe_root(monkeypatch, tmp_path):
    from runtime.file_safety import get_read_block_error, is_outside_safe_root, is_write_denied
    from tools import file_tools

    workspace = tmp_path / "workspace"
    outside = tmp_path / "outside"
    workspace.mkdir()
    outside.mkdir()
    (workspace / "ok.txt").write_text("inside", encoding="utf-8")
    (outside / "secret.txt").write_text("secret", encoding="utf-8")

    monkeypatch.setenv("SIDEKICK_FILE_SAFE_ROOT", str(workspace.resolve()))
    monkeypatch.setenv("SIDEKICK_WRITE_SAFE_ROOT", str(workspace.resolve()))
    monkeypatch.setenv("TERMINAL_CWD", str(workspace.resolve()))

    assert is_outside_safe_root(str(outside / "secret.txt")) is True
    assert is_outside_safe_root(str(workspace / "ok.txt")) is False
    assert is_write_denied(str(outside / "pwned.txt")) is True
    assert get_read_block_error(str(outside / "secret.txt"))

    denied_read = json.loads(file_tools.read_file_tool(str(outside / "secret.txt")))
    assert "error" in denied_read
    assert "outside" in denied_read["error"].lower()

    denied_write = file_tools.write_file_tool(str(outside / "pwned.txt"), "nope")
    assert "Access denied" in denied_write or "outside" in denied_write.lower()


def test_execute_code_sandbox_blocks_subprocess_and_os_system(tmp_path):
    from tools.execute_code_sandbox import install_guards

    # Isolate guards in a subprocess so the test process is untouched.
    import subprocess
    import sys

    script = tmp_path / "probe.py"
    script.write_text(
        "import os\n"
        "try:\n"
        "    import subprocess\n"
        "    print('subprocess-imported')\n"
        "except ImportError as e:\n"
        "    print('subprocess-blocked')\n"
        "try:\n"
        "    os.system('echo pwned')\n"
        "    print('system-allowed')\n"
        "except PermissionError:\n"
        "    print('system-blocked')\n",
        encoding="utf-8",
    )
    env = os.environ.copy()
    tools_dir = str(Path(__file__).resolve().parents[1] / "tools")
    env["PYTHONPATH"] = tools_dir + os.pathsep + env.get("PYTHONPATH", "")
    completed = subprocess.run(
        [sys.executable, "-m", "execute_code_sandbox", str(script)],
        capture_output=True,
        text=True,
        env=env,
        timeout=20,
    )
    assert completed.returncode == 0, completed.stderr
    assert "subprocess-blocked" in completed.stdout
    assert "system-blocked" in completed.stdout
