"""Resolve opaque ACP transport ids to trusted executables.

Model-supplied tool parameters must never pass arbitrary host paths into
subprocess transports. Only configured env defaults or explicit opaque ids
(e.g. ``copilot``) are accepted from delegation/tool calls.
"""

from __future__ import annotations

import os
import re

_OPAQUE_ID_RE = re.compile(r"^[a-z][a-z0-9_-]{0,31}$")
_PATHLIKE_RE = re.compile(r"(/|\\|\.\.|:)")


def _looks_like_path(value: str) -> bool:
    raw = value.strip()
    if not raw:
        return False
    if _PATHLIKE_RE.search(raw):
        return True
    if os.path.isabs(raw):
        return True
    return raw.lower().endswith((".exe", ".cmd", ".bat", ".com"))


def resolve_acp_transport_id(transport: str | None) -> tuple[str, list[str]]:
    """Map a model-facing transport id to env-resolved Copilot ACP launch args.

    Raises ValueError when the id is unknown or path-shaped.
    """
    from runtime.copilot_acp_client import _resolve_args, _resolve_command

    raw = str(transport or "").strip()
    if not raw:
        raise ValueError("ACP transport id is empty")
    lowered = raw.lower()
    if _looks_like_path(raw) and lowered not in {"copilot-acp"}:
        raise ValueError(
            "ACP transport must be an opaque id (e.g. 'copilot'), not a host path"
        )
    if not _OPAQUE_ID_RE.match(lowered):
        raise ValueError(f"Invalid ACP transport id {raw!r}")
    if lowered in {"copilot", "copilot-acp"}:
        return _resolve_command(), list(_resolve_args())
    raise ValueError(
        f"Unknown ACP transport {raw!r}; allowed opaque ids: copilot"
    )


def coerce_acp_launch(
    command: str | None,
    args: list[str] | None,
    *,
    from_model: bool,
) -> tuple[str | None, list[str]]:
    """Return a safe (command, args) pair for Copilot ACP child processes."""
    if not command and not args:
        return None, []
    if from_model:
        resolved_cmd, resolved_args = resolve_acp_transport_id(command or "copilot")
        return resolved_cmd, resolved_args
    # Trusted configuration / parent inheritance — still refuse obvious paths
    # from stale configs when an opaque id was stored instead.
    raw = str(command or "").strip()
    if raw and (_looks_like_path(raw) or not _OPAQUE_ID_RE.match(raw.lower())):
        if raw.lower() in {"copilot", "copilot-acp"}:
            return resolve_acp_transport_id(raw)
        from runtime.copilot_acp_client import _resolve_args, _resolve_command

        return _resolve_command(), list(_resolve_args())
    if raw:
        return resolve_acp_transport_id(raw)
    from runtime.copilot_acp_client import _resolve_args, _resolve_command

    return _resolve_command(), list(_resolve_args())