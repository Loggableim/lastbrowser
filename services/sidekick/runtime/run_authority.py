"""Per-run authorization context (workspace, browser grants, session identity).

Concurrent WebUI agent turns previously relied on process-global ``os.environ``
for confinement roots and browser permission tokens. Another session could swap
those values between lock release and tool execution (Daybreak H2).

Tools should read this module first; ``os.environ`` remains a legacy fallback.
"""

from __future__ import annotations

import os
import threading
from contextlib import contextmanager
from contextvars import ContextVar, Token
from dataclasses import dataclass
from typing import Iterator, Optional

# Serialize mutations/restores of authority-related process env keys.
AUTHORITY_ENV_LOCK = threading.Lock()

_AUTHORITY_ENV_KEYS = (
    "TERMINAL_CWD",
    "SIDEKICK_SESSION_KEY",
    "SIDEKICK_WRITE_SAFE_ROOT",
    "SIDEKICK_FILE_SAFE_ROOT",
    "SIDEKICK_WEBUI_BROWSER_SESSION_ID",
    "SIDEKICK_WEBUI_BROWSER_BASE_URL",
    "SIDEKICK_WEBUI_BROWSER_PERMISSION_MODE",
    "SIDEKICK_WEBUI_BROWSER_PERMISSION_TOKEN",
)


@dataclass(frozen=True)
class RunAuthority:
    session_key: str = ""
    terminal_cwd: str = ""
    file_safe_root: str = ""
    write_safe_root: str = ""
    browser_session_id: str = ""
    browser_base_url: str = ""
    browser_permission_mode: str = ""
    browser_permission_token: str = ""

    def apply_to_environ(self) -> None:
        if self.terminal_cwd:
            os.environ["TERMINAL_CWD"] = self.terminal_cwd
        if self.session_key:
            os.environ["SIDEKICK_SESSION_KEY"] = self.session_key
        if self.write_safe_root:
            os.environ["SIDEKICK_WRITE_SAFE_ROOT"] = self.write_safe_root
        if self.file_safe_root:
            os.environ["SIDEKICK_FILE_SAFE_ROOT"] = self.file_safe_root
        if self.browser_session_id:
            os.environ["SIDEKICK_WEBUI_BROWSER_SESSION_ID"] = self.browser_session_id
        if self.browser_base_url:
            os.environ["SIDEKICK_WEBUI_BROWSER_BASE_URL"] = self.browser_base_url
        if self.browser_permission_mode:
            os.environ["SIDEKICK_WEBUI_BROWSER_PERMISSION_MODE"] = self.browser_permission_mode
        os.environ["SIDEKICK_WEBUI_BROWSER_PERMISSION_TOKEN"] = self.browser_permission_token or ""


_run_authority: ContextVar[Optional[RunAuthority]] = ContextVar(
    "sidekick_run_authority",
    default=None,
)


def _resolve_path(root: str) -> Optional[str]:
    if not root:
        return None
    try:
        return os.path.realpath(os.path.expanduser(root))
    except Exception:
        return None


def activate_from_mapping(env: dict) -> Token:
    """Bind a run authority from a thread-env / streaming env dict."""
    mapping = env if isinstance(env, dict) else {}
    workspace = str(mapping.get("SIDEKICK_FILE_SAFE_ROOT") or mapping.get("SIDEKICK_WRITE_SAFE_ROOT") or "").strip()
    ctx = RunAuthority(
        session_key=str(mapping.get("SIDEKICK_SESSION_KEY") or "").strip(),
        terminal_cwd=str(mapping.get("TERMINAL_CWD") or "").strip(),
        file_safe_root=workspace,
        write_safe_root=workspace or str(mapping.get("SIDEKICK_WRITE_SAFE_ROOT") or "").strip(),
        browser_session_id=str(mapping.get("SIDEKICK_WEBUI_BROWSER_SESSION_ID") or "").strip(),
        browser_base_url=str(mapping.get("SIDEKICK_WEBUI_BROWSER_BASE_URL") or "").strip().rstrip("/"),
        browser_permission_mode=str(mapping.get("SIDEKICK_WEBUI_BROWSER_PERMISSION_MODE") or "").strip(),
        browser_permission_token=str(mapping.get("SIDEKICK_WEBUI_BROWSER_PERMISSION_TOKEN") or "").strip(),
    )
    return _run_authority.set(ctx)


def deactivate(token: Token) -> None:
    _run_authority.reset(token)


def current() -> Optional[RunAuthority]:
    return _run_authority.get()


def get_file_safe_root() -> Optional[str]:
    ctx = current()
    if ctx and ctx.file_safe_root:
        return _resolve_path(ctx.file_safe_root)
    for key in ("SIDEKICK_FILE_SAFE_ROOT", "SIDEKICK_WRITE_SAFE_ROOT"):
        root = os.getenv(key)
        if root:
            resolved = _resolve_path(root)
            if resolved:
                return resolved
    return None


def get_write_safe_root() -> Optional[str]:
    ctx = current()
    if ctx and ctx.write_safe_root:
        return _resolve_path(ctx.write_safe_root)
    root = os.getenv("SIDEKICK_WRITE_SAFE_ROOT")
    return _resolve_path(root) if root else None


def get_browser_context() -> tuple[str, str, str]:
    ctx = current()
    if ctx is not None:
        return ctx.browser_session_id, ctx.browser_base_url, ctx.browser_permission_token
    session_id = os.getenv("SIDEKICK_WEBUI_BROWSER_SESSION_ID", "").strip()
    base_url = os.getenv("SIDEKICK_WEBUI_BROWSER_BASE_URL", "").strip().rstrip("/")
    token = os.getenv("SIDEKICK_WEBUI_BROWSER_PERMISSION_TOKEN", "").strip()
    return session_id, base_url, token


@contextmanager
def authority_sensitive_dispatch() -> Iterator[None]:
    """Hold authority env stable for the duration of a tool handler call."""
    ctx = current()
    if ctx is None:
        yield
        return
    with AUTHORITY_ENV_LOCK:
        saved = {key: os.environ.get(key) for key in _AUTHORITY_ENV_KEYS}
        try:
            ctx.apply_to_environ()
            yield
        finally:
            for key, old in saved.items():
                if old is None:
                    os.environ.pop(key, None)
                else:
                    os.environ[key] = old