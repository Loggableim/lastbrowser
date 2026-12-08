#!/usr/bin/env python3
"""
LastBrowser legacy standalone launcher — NEUTRALIZED.

Tracked installer paths previously downloaded mutable, unauthenticated code
(repo ZIPs, get-pip, embedded Python, llama.cpp, models) without pinned
digests or publisher signatures.

Supported Windows distribution is Microsoft Store / MSIX via the desktop app
only. This entrypoint refuses to run.
"""

from __future__ import annotations

import sys

MESSAGE = """
============================================================
 LastBrowser legacy launcher (disabled)
============================================================

This standalone installer/launcher is retired.

It previously downloaded and executed mutable network artifacts without
immutable revision pins, SHA-256 digests, or publisher signatures.

Supported Windows installs:
  Microsoft Store / MSIX packages only (apps/desktop packaging).

Developers: use the in-tree monorepo. Do not re-enable network self-bootstrap.
"""


def main() -> int:
    print(MESSAGE, file=sys.stderr)
    return 2


if __name__ == "__main__":
    raise SystemExit(main())
