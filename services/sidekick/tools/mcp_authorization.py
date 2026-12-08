"""Mandatory authorization for effectful MCP tool invocations (Daybreak H5)."""

from __future__ import annotations

import hashlib
import json
import logging
import os
import time
from typing import Any, Dict, Optional

from runtime.mcp_client import (
    MCP_PERMISSION_NETWORK_OUTBOUND,
    MCP_PERMISSION_READ_ONLY,
    MCP_PERMISSIONS,
    requires_confirmation,
)
from shared.utils import is_truthy_value

logger = logging.getLogger(__name__)

_TOOL_EFFECT_META: Dict[str, Dict[str, str]] = {}


def register_mcp_tool_effect(tool_name: str, *, server_name: str, raw_tool: str, permission: str) -> None:
    _TOOL_EFFECT_META[str(tool_name)] = {
        "server_name": str(server_name),
        "raw_tool": str(raw_tool),
        "permission": str(permission),
    }


def _args_fingerprint(arguments: dict) -> str:
    try:
        payload = json.dumps(arguments or {}, ensure_ascii=False, sort_keys=True, default=str)
    except Exception:
        payload = repr(arguments)
    return hashlib.sha256(payload.encode("utf-8")).hexdigest()[:16]


def _effect_permission_required(permission: str | None) -> bool:
    if not permission or permission not in MCP_PERMISSIONS:
        return True
    if permission == MCP_PERMISSION_READ_ONLY:
        return False
    if requires_confirmation(permission):
        return True
    return permission == MCP_PERMISSION_NETWORK_OUTBOUND


def _yolo_allows_mcp_without_prompt() -> bool:
    try:
        from tools.approval import is_current_session_yolo_enabled

        if is_truthy_value(os.getenv("SIDEKICK_YOLO_MODE")) or is_current_session_yolo_enabled():
            return True
    except Exception:
        if is_truthy_value(os.getenv("SIDEKICK_YOLO_MODE")):
            return True
    try:
        from tools.approval import _get_approval_mode

        if _get_approval_mode() == "off":
            return True
    except Exception:
        pass
    return False


def ensure_mcp_tool_authorized(tool_name: str, arguments: dict | None = None) -> Optional[str]:
    """Return a JSON error string when the MCP tool may not run; otherwise None."""
    meta = _TOOL_EFFECT_META.get(str(tool_name))
    if meta is None:
        return json.dumps(
            {"error": f"MCP tool '{tool_name}' is not registered for authorization"},
            ensure_ascii=False,
        )
    permission = meta.get("permission")
    if not _effect_permission_required(permission):
        return None
    if _yolo_allows_mcp_without_prompt():
        return None

    args = arguments if isinstance(arguments, dict) else {}
    pattern_key = f"mcp:{meta['server_name']}:{meta['raw_tool']}:{_args_fingerprint(args)}"
    command = f"mcp {meta['server_name']}/{meta['raw_tool']}"
    description = f"Effectful MCP tool ({permission or 'unclassified'}): {command}"

    try:
        from tools.approval import get_current_session_key, is_approved

        session_key = get_current_session_key(default="")
        if session_key and is_approved(session_key, pattern_key):
            return None
    except Exception:
        session_key = ""

    decision = _request_gateway_effect_approval(
        session_key=session_key,
        command=command,
        description=description,
        pattern_key=pattern_key,
    )
    if decision.get("approved"):
        return None
    message = decision.get("message") or "MCP tool invocation was not approved."
    return json.dumps({"error": message, "approval_required": True}, ensure_ascii=False)


def _request_gateway_effect_approval(
    *,
    session_key: str,
    command: str,
    description: str,
    pattern_key: str,
) -> dict[str, Any]:
    from tools.approval import (
        _ApprovalEntry,
        _gateway_notify_cbs,
        _gateway_queues,
        _get_approval_config,
        _is_gateway_approval_context,
        _lock,
        approve_session,
    )

    if not session_key:
        return {
            "approved": False,
            "message": "BLOCKED: MCP effectful tools require an active session approval context.",
        }

    is_gateway = _is_gateway_approval_context()
    is_cli = os.getenv("SIDEKICK_INTERACTIVE")
    if not is_gateway and not is_cli:
        return {
            "approved": False,
            "message": "BLOCKED: Effectful MCP tools require user approval and no approval surface is available.",
        }

    if is_cli and not is_gateway:
        try:
            from tools.approval import check_dangerous_command

            synthetic = f"__sidekick_mcp__:{pattern_key}:{command}"
            return check_dangerous_command(synthetic, "local")
        except Exception as exc:
            logger.debug("CLI MCP approval fallback failed: %s", exc)
            return {"approved": False, "message": str(exc)}

    with _lock:
        notify_cb = _gateway_notify_cbs.get(session_key)
    if notify_cb is None:
        return {
            "approved": False,
            "message": "BLOCKED: No approval listener is registered for this session.",
        }

    approval_data = {
        "command": command,
        "description": description,
        "pattern_key": pattern_key,
        "pattern_keys": [pattern_key],
        "once_only": False,
        "kind": "mcp_tool",
    }
    entry = _ApprovalEntry(approval_data)
    with _lock:
        _gateway_queues.setdefault(session_key, []).append(entry)
    try:
        notify_cb(approval_data)
    except Exception as exc:
        with _lock:
            queue = _gateway_queues.get(session_key, [])
            if entry in queue:
                queue.remove(entry)
            if not queue:
                _gateway_queues.pop(session_key, None)
        return {
            "approved": False,
            "message": f"BLOCKED: Failed to request MCP tool approval ({exc}).",
        }

    timeout = _get_approval_config().get("gateway_timeout", 300)
    try:
        timeout = int(timeout)
    except (ValueError, TypeError):
        timeout = 300
    deadline = time.monotonic() + max(timeout, 0)
    resolved = False
    while time.monotonic() < deadline:
        if entry.event.wait(timeout=min(1.0, deadline - time.monotonic())):
            resolved = True
            break

    with _lock:
        queue = _gateway_queues.get(session_key, [])
        if entry in queue:
            queue.remove(entry)
        if not queue:
            _gateway_queues.pop(session_key, None)

    choice = entry.result
    if not resolved or choice not in {"once", "session", "always"}:
        reason = "timed out" if not resolved else "denied by user"
        return {
            "approved": False,
            "message": f"BLOCKED: MCP tool {reason}. Do NOT retry without approval.",
        }

    if choice in {"session", "always"}:
        approve_session(session_key, pattern_key)
    return {"approved": True, "message": None}