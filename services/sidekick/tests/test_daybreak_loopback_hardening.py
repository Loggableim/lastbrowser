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


def test_file_tools_fail_closed_without_safe_root(monkeypatch, tmp_path):
    from runtime.file_safety import get_read_block_error, is_outside_safe_root, is_write_denied
    from tools import file_tools

    target = tmp_path / "anywhere.txt"
    target.write_text("secret", encoding="utf-8")
    monkeypatch.delenv("SIDEKICK_FILE_SAFE_ROOT", raising=False)
    monkeypatch.delenv("SIDEKICK_WRITE_SAFE_ROOT", raising=False)

    assert is_outside_safe_root(str(target)) is True
    assert is_write_denied(str(target)) is True
    assert get_read_block_error(str(target))
    denied = json.loads(file_tools.read_file_tool(str(target)))
    assert "error" in denied
    assert "safe root" in denied["error"].lower() or "workspace" in denied["error"].lower()


def test_native_api_requires_password_session_when_configured(client, monkeypatch):
    from cli import web_server

    monkeypatch.setattr("web.api.auth.is_auth_enabled", lambda: True)
    monkeypatch.setattr("web.api.auth.verify_session", lambda _cookie: False)
    response = client.get(
        "/api/status",
        headers={
            "Host": "127.0.0.1",
            "X-Sidekick-Session-Token": web_server._SESSION_TOKEN,
        },
    )
    # /api/status is session-token public but still password-gated when auth is on.
    assert response.status_code == 401
    assert "password" in response.json()["detail"].lower()


def test_discord_role_only_gateway_requires_role_authorized_flag():
    """Role-only env must not authorize by itself; adapter attestation is required."""
    run_py = (
        Path(__file__).resolve().parents[1] / "runtime" / "gateway" / "run.py"
    ).read_text(encoding="utf-8")
    assert "role_authorized" in run_py
    assert 'and os.getenv("DISCORD_ALLOWED_ROLES", "").strip()' not in run_py
    assert "Merely\n        # configuring DISCORD_ALLOWED_ROLES must never authorize everyone" in run_py or (
        "must never authorize everyone" in run_py
    )


def test_discord_adapter_fails_closed_on_empty_role_allowlist(monkeypatch):
    from gateway.platforms.discord import DiscordAdapter
    from types import SimpleNamespace

    monkeypatch.setenv("DISCORD_ALLOWED_ROLES", "moderators,admins")
    monkeypatch.delenv("DISCORD_ALLOWED_USERS", raising=False)
    adapter = DiscordAdapter(config=SimpleNamespace(token="x"))
    admitted, role_authorized = adapter._is_allowed_user(
        "42",
        author=SimpleNamespace(roles=[SimpleNamespace(id=1)], guild=SimpleNamespace(id=7)),
        guild=SimpleNamespace(id=7, get_member=lambda _uid: None),
        is_dm=False,
    )
    assert admitted is False
    assert role_authorized is False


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


def test_env_reveal_requires_password_session(client, monkeypatch):
    from cli import web_server

    monkeypatch.setattr("web.api.auth.is_auth_enabled", lambda: False)
    response = client.post(
        "/api/env/reveal",
        json={"key": "OPENAI_API_KEY"},
        headers={
            "Host": "127.0.0.1",
            "X-Sidekick-Session-Token": web_server._SESSION_TOKEN,
        },
    )
    assert response.status_code == 403
    assert "password" in response.json()["detail"].lower()


def test_env_reveal_rejects_token_only_when_password_enabled(client, monkeypatch):
    from cli import web_server

    monkeypatch.setattr("web.api.auth.is_auth_enabled", lambda: True)
    monkeypatch.setattr("web.api.auth.verify_session", lambda _cookie: False)
    response = client.post(
        "/api/env/reveal",
        json={"key": "OPENAI_API_KEY"},
        headers={
            "Host": "127.0.0.1",
            "X-Sidekick-Session-Token": web_server._SESSION_TOKEN,
        },
    )
    assert response.status_code == 401


def test_delegate_default_toolsets_omit_terminal():
    from tools.delegate_tool import DEFAULT_TOOLSETS, _strip_terminal_unless_trusted

    assert "terminal" not in DEFAULT_TOOLSETS
    assert _strip_terminal_unless_trusted(["terminal", "file", "web"]) == ["file", "web"]


def test_delegate_terminal_requires_explicit_trust(monkeypatch):
    from tools import delegate_tool

    monkeypatch.delenv("SIDEKICK_DELEGATION_ALLOW_TERMINAL", raising=False)
    monkeypatch.setattr(delegate_tool, "_load_config", lambda: {"delegation": {}})
    assert delegate_tool._is_terminal_delegation_trusted() is False
    monkeypatch.setenv("SIDEKICK_DELEGATION_ALLOW_TERMINAL", "1")
    assert delegate_tool._is_terminal_delegation_trusted() is True
    assert delegate_tool._strip_terminal_unless_trusted(["terminal", "file"]) == [
        "terminal",
        "file",
    ]


def test_plugin_install_rejects_http_and_file_schemes():
    from cli.plugins_cmd import PluginOperationError, _install_plugin_core, dashboard_install_plugin

    result = dashboard_install_plugin("http://evil.example/plugin.git", force=False, enable=False)
    assert result["ok"] is False
    assert "http" in result["error"].lower()

    result_file = dashboard_install_plugin("file:///tmp/plugin", force=False, enable=False)
    assert result_file["ok"] is False
    assert "file" in result_file["error"].lower()

    try:
        _install_plugin_core("http://evil.example/plugin.git", force=False)
        assert False, "expected PluginOperationError"
    except PluginOperationError as exc:
        assert "http" in str(exc).lower()


def test_install_ps1_refuses_remote_bootstrap():
    text = (Path(__file__).resolve().parents[1] / "install.ps1").read_text(encoding="utf-8")
    assert "Microsoft Store / MSIX" in text
    assert "astral.sh/uv/install.ps1" in text  # mentioned as refused
    assert "exit 2" in text
    assert "irm https://raw.githubusercontent.com" not in text or "disabled" in text.lower()


def test_mermaid_uses_strict_security_level():
    ui = (Path(__file__).resolve().parents[1] / "web" / "static" / "ui.js").read_text(
        encoding="utf-8"
    )
    assert "securityLevel:'strict'" in ui or 'securityLevel:"strict"' in ui
    assert "cdn.jsdelivr" not in ui
    assert "/static/vendor/mermaid/mermaid.min.js" in ui
