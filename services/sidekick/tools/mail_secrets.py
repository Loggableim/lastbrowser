"""Fernet helpers for space-scoped mail credentials on disk."""

from __future__ import annotations

import os
import threading
from pathlib import Path

from cryptography.fernet import Fernet

from shared.paths import sidekick_home

_LOCK = threading.RLock()


def resolve_mail_crypto_home(home: Path | None = None) -> Path:
    """Profile/home directory used for the mail Fernet key file."""
    if home is not None:
        return Path(home).expanduser().resolve()
    try:
        from web.api._home import get_active_webui_home

        return get_active_webui_home()
    except Exception:
        return sidekick_home()


def mail_fernet(home: Path | None = None) -> Fernet:
    """Return a Fernet instance backed by ``mail-plugin/secret.key`` under *home*."""
    with _LOCK:
        root = resolve_mail_crypto_home(home) / "mail-plugin"
        root.mkdir(parents=True, exist_ok=True)
        path = root / "secret.key"
        if not path.exists():
            try:
                with path.open("xb") as file:
                    file.write(Fernet.generate_key())
                path.chmod(0o600)
            except FileExistsError:
                pass
        return Fernet(path.read_bytes())


def encrypt_mail_secret(plaintext: str, home: Path | None = None) -> str:
    return mail_fernet(home).encrypt(plaintext.encode()).decode()


def decrypt_mail_secret(ciphertext: str, home: Path | None = None) -> str:
    return mail_fernet(home).decrypt(ciphertext.encode()).decode()