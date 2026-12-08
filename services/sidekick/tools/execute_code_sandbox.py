"""Import / OS guards for the local execute_code child process.

The child still runs CPython, but prompt-injected scripts must not reach
``os.system``, ``subprocess``, ``ctypes``, or other host-escape modules
directly. Tool access stays on the RPC stubs in ``sidekick_tools``.
``socket`` remains importable because the generated RPC client needs it.
"""

from __future__ import annotations

import builtins
import importlib.abc
import os
import runpy
import sys
from typing import Iterable


_BLOCKED_MODULES = frozenset(
    {
        "subprocess",
        "multiprocessing",
        "ctypes",
        "cffi",
        "_ctypes",
        "pty",
        "fcntl",
        "resource",
        "pickle",
        "pathos",
        "pexpect",
    }
)

_BLOCKED_OS_ATTRS = frozenset(
    {
        "system",
        "popen",
        "execl",
        "execle",
        "execlp",
        "execlpe",
        "execv",
        "execve",
        "execvp",
        "execvpe",
        "spawnl",
        "spawnle",
        "spawnlp",
        "spawnlpe",
        "spawnv",
        "spawnve",
        "spawnvp",
        "spawnvpe",
        "posix_spawn",
        "posix_spawnp",
        "fork",
        "forkpty",
        "kill",
        "killpg",
    }
)


class _BlockedImportFinder(importlib.abc.MetaPathFinder):
    def __init__(self, blocked: Iterable[str]):
        self._blocked = frozenset(blocked)

    def find_spec(self, fullname, path, target=None):  # noqa: ANN001
        root = fullname.split(".", 1)[0]
        if fullname in self._blocked or root in self._blocked:
            raise ImportError(
                f"execute_code sandbox blocks import of {fullname!r}; "
                "use sidekick_tools RPC helpers instead."
            )
        return None


def _deny_os_attr(name: str):
    def _blocked(*_args, **_kwargs):
        raise PermissionError(
            f"execute_code sandbox blocks os.{name}(); "
            "use sidekick_tools RPC helpers instead."
        )

    return _blocked


def install_guards(*, blocked_modules: Iterable[str] | None = None) -> None:
    """Install import and os.* guards in the current interpreter."""
    blocked = frozenset(blocked_modules or _BLOCKED_MODULES)
    # Avoid stacking duplicate finders if called twice.
    sys.meta_path = [
        finder
        for finder in sys.meta_path
        if not isinstance(finder, _BlockedImportFinder)
    ]
    sys.meta_path.insert(0, _BlockedImportFinder(blocked))

    for attr in _BLOCKED_OS_ATTRS:
        if hasattr(os, attr):
            setattr(os, attr, _deny_os_attr(attr))

    real_import = builtins.__import__

    def _guarded_import(name, globals=None, locals=None, fromlist=(), level=0):  # noqa: A002
        root = str(name).split(".", 1)[0]
        if name in blocked or root in blocked:
            raise ImportError(
                f"execute_code sandbox blocks import of {name!r}; "
                "use sidekick_tools RPC helpers instead."
            )
        return real_import(name, globals, locals, fromlist, level)

    builtins.__import__ = _guarded_import


def run_script(script_path: str) -> None:
    """Install guards, then execute *script_path* as ``__main__``."""
    install_guards()
    runpy.run_path(script_path, run_name="__main__")


def main(argv: list[str] | None = None) -> int:
    args = list(sys.argv[1:] if argv is None else argv)
    if not args:
        print("usage: execute_code_sandbox.py <script.py>", file=sys.stderr)
        return 2
    run_script(args[0])
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
