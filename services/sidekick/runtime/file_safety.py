"""Shared file safety rules used by both tools and ACP shims."""

from __future__ import annotations

import os
from pathlib import Path
from typing import Optional


def _sidekick_home_path() -> Path:
    """Resolve the active SIDEKICK_HOME (profile-aware) without circular imports."""
    try:
        from runtime._compat.shim_constants import get_sidekick_home  # local import to avoid cycles
        return get_sidekick_home()
    except Exception:
        return Path(os.path.expanduser("~/.sidekick"))


def build_write_denied_paths(home: str) -> set[str]:
    """Return exact sensitive paths that must never be written."""
    sidekick_home = _sidekick_home_path()
    return {
        os.path.realpath(p)
        for p in [
            os.path.join(home, ".ssh", "authorized_keys"),
            os.path.join(home, ".ssh", "id_rsa"),
            os.path.join(home, ".ssh", "id_ed25519"),
            os.path.join(home, ".ssh", "config"),
            str(sidekick_home / ".env"),
            os.path.join(home, ".bashrc"),
            os.path.join(home, ".zshrc"),
            os.path.join(home, ".profile"),
            os.path.join(home, ".bash_profile"),
            os.path.join(home, ".zprofile"),
            os.path.join(home, ".netrc"),
            os.path.join(home, ".pgpass"),
            os.path.join(home, ".npmrc"),
            os.path.join(home, ".pypirc"),
            "/etc/sudoers",
            "/etc/passwd",
            "/etc/shadow",
        ]
    }


def build_write_denied_prefixes(home: str) -> list[str]:
    """Return sensitive directory prefixes that must never be written."""
    return [
        os.path.realpath(p) + os.sep
        for p in [
            os.path.join(home, ".ssh"),
            os.path.join(home, ".aws"),
            os.path.join(home, ".gnupg"),
            os.path.join(home, ".kube"),
            "/etc/sudoers.d",
            "/etc/systemd",
            os.path.join(home, ".docker"),
            os.path.join(home, ".azure"),
            os.path.join(home, ".config", "gh"),
        ]
    ]


def get_safe_write_root() -> Optional[str]:
    """Return the resolved SIDEKICK_WRITE_SAFE_ROOT path, or None if unset."""
    try:
        from runtime.run_authority import get_write_safe_root as _run_write_root

        run_root = _run_write_root()
        if run_root:
            return run_root
    except Exception:
        pass
    root = os.getenv("SIDEKICK_WRITE_SAFE_ROOT")
    if not root:
        return None
    try:
        return os.path.realpath(os.path.expanduser(root))
    except Exception:
        return None


def get_safe_file_root() -> Optional[str]:
    """Return the resolved workspace confinement root for file tools.

    Prefers ``SIDEKICK_FILE_SAFE_ROOT`` (read+write confinement). Falls back to
    ``SIDEKICK_WRITE_SAFE_ROOT`` so existing write-only deployments keep working
    and desktop/WebUI agent turns can set either/both.
    """
    try:
        from runtime.run_authority import get_file_safe_root as _run_file_root

        run_root = _run_file_root()
        if run_root:
            return run_root
    except Exception:
        pass
    for key in ("SIDEKICK_FILE_SAFE_ROOT", "SIDEKICK_WRITE_SAFE_ROOT"):
        root = os.getenv(key)
        if not root:
            continue
        try:
            return os.path.realpath(os.path.expanduser(root))
        except Exception:
            continue
    return None


def is_outside_safe_root(path: str, *, root: Optional[str] = None) -> bool:
    """True when *path* resolves outside the active safe file root.

    Fail closed: when no safe-root context is configured, every path is treated
    as outside the workspace so agent file tools cannot read the whole FS.
    """
    safe_root = root if root is not None else get_safe_file_root()
    if not safe_root:
        return True
    resolved = os.path.realpath(os.path.expanduser(str(path)))
    return not (resolved == safe_root or resolved.startswith(safe_root + os.sep))


def is_write_denied(path: str) -> bool:
    """Return True if path is blocked by the write denylist or safe root."""
    home = os.path.realpath(os.path.expanduser("~"))
    resolved = os.path.realpath(os.path.expanduser(str(path)))

    if resolved in build_write_denied_paths(home):
        return True
    for prefix in build_write_denied_prefixes(home):
        if resolved.startswith(prefix):
            return True

    if is_outside_safe_root(resolved, root=get_safe_file_root() or get_safe_write_root()):
        return True

    return False


def get_read_block_error(path: str) -> Optional[str]:
    """Return an error message when a read targets internal or out-of-workspace files."""
    resolved = Path(path).expanduser().resolve()
    if not get_safe_file_root():
        return (
            f"Access denied: {path} cannot be read because no workspace safe root "
            "is configured (SIDEKICK_FILE_SAFE_ROOT / SIDEKICK_WRITE_SAFE_ROOT). "
            "File tools fail closed without an active workspace."
        )
    if is_outside_safe_root(str(resolved)):
        return (
            f"Access denied: {path} is outside the active workspace. "
            "File tools are confined to the selected workspace directory."
        )
    sidekick_home = _sidekick_home_path().resolve()
    blocked_dirs = [
        sidekick_home / "skills" / ".hub" / "index-cache",
        sidekick_home / "skills" / ".hub",
    ]
    for blocked in blocked_dirs:
        try:
            resolved.relative_to(blocked)
        except ValueError:
            continue
        return (
            f"Access denied: {path} is an internal Sidekick cache file "
            "and cannot be read directly to prevent prompt injection. "
            "Use the skills_list or skill_view tools instead."
        )
    return None
