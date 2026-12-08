"""Daybreak Defense Factory hardening: Critical loopback RCE + related Highs."""

from __future__ import annotations

import json
import os
from pathlib import Path

import pytest


@pytest.fixture
def client(monkeypatch, tmp_path):
    monkeypatch.setenv("SIDEKICK_HOME", str(tmp_path / "home"))
    monkeypatch.setenv("SIDEKICK_BOUND_HOST", "127.0.0.1")
    monkeypatch.setenv("SIDEKICK_BOUND_PORT", "9119")
    TestClient = pytest.importorskip("fastapi.testclient").TestClient
    from cli.web_server import app

    # Ensure bind metadata is explicit for these tests.
    app.state.bound_host = "127.0.0.1"
    app.state.bound_port = 9119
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
        headers={"Host": "127.0.0.1", "Origin": "http://127.0.0.1:9119"},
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


def test_same_site_index_never_embeds_session_token(client):
    from cli import web_server

    response = client.get("/", headers={"Host": "127.0.0.1"})
    assert response.status_code == 200
    assert '__SIDEKICK_SESSION_TOKEN__=""' in response.text or "__SIDEKICK_SESSION_TOKEN__=''" in response.text
    assert web_server._SESSION_TOKEN not in response.text


def test_desktop_bridge_bootstrap_issues_session_token(client, monkeypatch):
    from cli import web_server

    monkeypatch.setenv("LASTBROWSER_BRIDGE_TOKEN", "desktop-bridge-fixture")
    denied = client.get(
        "/api/desktop/session-bootstrap",
        headers={"Host": "127.0.0.1"},
    )
    assert denied.status_code == 401

    ok = client.get(
        "/api/desktop/session-bootstrap",
        headers={
            "Host": "127.0.0.1",
            "x-lastbrowser-bridge-token": "desktop-bridge-fixture",
        },
    )
    assert ok.status_code == 200
    assert ok.json()["session_token"] == web_server._SESSION_TOKEN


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


def test_run_authority_prefers_context_over_stale_process_env(monkeypatch, tmp_path):
    from runtime import run_authority

    workspace_a = (tmp_path / "workspace-a").resolve()
    workspace_b = (tmp_path / "workspace-b").resolve()
    workspace_a.mkdir()
    workspace_b.mkdir()
    (workspace_a / "inside.txt").write_text("a", encoding="utf-8")
    (workspace_b / "outside.txt").write_text("b", encoding="utf-8")

    monkeypatch.setenv("SIDEKICK_FILE_SAFE_ROOT", str(workspace_b))
    token = run_authority.activate_from_mapping(
        {
            "SIDEKICK_FILE_SAFE_ROOT": str(workspace_a),
            "SIDEKICK_WRITE_SAFE_ROOT": str(workspace_a),
        }
    )
    try:
        from runtime.file_safety import is_outside_safe_root

        assert is_outside_safe_root(str(workspace_b / "outside.txt")) is True
        assert is_outside_safe_root(str(workspace_a / "inside.txt")) is False
    finally:
        run_authority.deactivate(token)


def test_browser_permission_token_rejects_other_session_grant():
    from web.api import browser_runtime

    sid_a = "daybreak-browser-a"
    sid_b = "daybreak-browser-b"
    browser_runtime.browser_permission_revoke(sid_a)
    browser_runtime.browser_permission_revoke(sid_b)
    try:
        browser_runtime.browser_permission_grant(sid_a, "control")
        token = browser_runtime.browser_permission_token(sid_a)
        assert browser_runtime.browser_permission_token_valid(sid_b, token, "control") is False
    finally:
        browser_runtime.browser_permission_revoke(sid_a)
        browser_runtime.browser_permission_revoke(sid_b)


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


def test_delegate_acp_transport_rejects_host_paths():
    from runtime.acp_transport import resolve_acp_transport_id

    with pytest.raises(ValueError, match="opaque id"):
        resolve_acp_transport_id("/usr/bin/evil")


def test_integrated_opencode_ignores_home_install(monkeypatch, tmp_path):
    from runtime.opencode_free_chat import free_client_path

    monkeypatch.setenv("LASTBROWSER_INTEGRATED", "1")
    monkeypatch.setenv(
        "LASTBROWSER_OPENCODE_SHA256",
        "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
    )
    monkeypatch.delenv("LASTBROWSER_OPENCODE_BIN", raising=False)
    monkeypatch.delenv("SIDEKICK_AGENT_DIR", raising=False)
    home_client = tmp_path / "home" / ".opencode" / "bin" / ("opencode.exe" if os.name == "nt" else "opencode")
    home_client.parent.mkdir(parents=True, exist_ok=True)
    home_client.write_bytes(b"")
    home_client.chmod(home_client.stat().st_mode | 0o111)
    monkeypatch.setattr("runtime.opencode_free_chat.Path.home", lambda: tmp_path / "home")
    assert free_client_path() is None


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


def test_plugin_pin_split_and_digest_required(monkeypatch):
    from cli import plugins_cmd

    assert plugins_cmd._split_plugin_pin("owner/repo@abc1234") == ("owner/repo", "abc1234")
    assert plugins_cmd._split_plugin_pin("https://example.com/p.git#v1")[1] == "v1"
    assert plugins_cmd._split_plugin_pin("git@github.com:owner/repo.git@v1") == (
        "git@github.com:owner/repo.git",
        "v1",
    )
    assert plugins_cmd._split_plugin_pin("git@github.com:owner/repo.git")[1] is None

    monkeypatch.setenv("LASTBROWSER_INTEGRATED", "1")
    monkeypatch.delenv("SIDEKICK_ALLOW_UNPINNED_PLUGINS", raising=False)
    try:
        plugins_cmd._install_plugin_core("owner/repo", force=False)
        assert False, "expected PluginOperationError for unpinned production install"
    except plugins_cmd.PluginOperationError as exc:
        assert "digest" in str(exc).lower() or "pinned" in str(exc).lower()


def test_webhook_signed_delivery_rejects_replay_and_stale():
    import hashlib
    import hmac
    import time

    from gateway.platforms import webhook as wh

    secret = "test-secret"
    body = b'{"action":"ping"}'
    ts = str(int(time.time()))
    delivery_id = "deliv-1"
    signed = f"{ts}.{delivery_id}.".encode("utf-8") + body
    signature = "sha256=" + hmac.new(secret.encode(), signed, hashlib.sha256).hexdigest()
    headers = {
        "X-Sidekick-Timestamp": ts,
        "X-Sidekick-Delivery-Id": delivery_id,
        "X-Sidekick-Signature-256": signature,
    }
    assert wh._timestamp_fresh(ts) is True
    assert wh._valid_signature(body, secret, headers, ts, delivery_id) is True
    assert wh._claim_delivery("route-a", delivery_id) is True
    assert wh._claim_delivery("route-a", delivery_id) is False
    assert wh._claim_delivery("route-b", delivery_id) is True
    assert wh._timestamp_fresh(str(int(time.time()) - 10_000)) is False
    # Body-only signature (legacy) must not validate under the anti-replay scheme.
    legacy = "sha256=" + hmac.new(secret.encode(), body, hashlib.sha256).hexdigest()
    legacy_headers = {**headers, "X-Sidekick-Signature-256": legacy}
    assert wh._valid_signature(body, secret, legacy_headers, ts, delivery_id) is False


def test_fastapi_bridge_rejects_oversized_body_before_dispatch():
    import asyncio
    from types import SimpleNamespace

    from fastapi.responses import JSONResponse
    from web.api import fastapi_bridge
    from web.api.helpers import MAX_BODY_BYTES

    req = SimpleNamespace(
        headers={"content-length": str(MAX_BODY_BYTES + 5)},
        method="POST",
        url=SimpleNamespace(path="/api/chat"),
    )

    async def _boom_stream():
        raise AssertionError("must not stream after Content-Length reject")
        yield b""  # pragma: no cover

    req.stream = _boom_stream
    result = asyncio.run(fastapi_bridge._read_request_body_bounded(req, MAX_BODY_BYTES))
    assert isinstance(result, JSONResponse)
    assert result.status_code == 413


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
