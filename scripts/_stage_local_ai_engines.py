"""One-shot: acquire pinned Local-AI engines into apps/desktop/runtime/local-ai."""
from __future__ import annotations

import shutil
import sys
import threading
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SIDEKICK = ROOT / "services" / "sidekick"
sys.path.insert(0, str(SIDEKICK))

from runtime.local_ai.store_engines import prepare_engine, verify_engine  # noqa: E402
from runtime.local_ai.store_registry import load_registry  # noqa: E402


def main() -> int:
    _, engines, _ = load_registry()
    cache_root = ROOT / "output" / "engine-cache"
    cache_root.mkdir(parents=True, exist_ok=True)
    cancel = threading.Event()

    def progress(event=None, **kwargs):
        label = getattr(event, "phase", None) or kwargs.get("phase") or "progress"
        print(f"  [{label}] {kwargs or event}", flush=True)

    for engine_id, engine in engines.items():
        package_rel = engine["manifestObject"].package_relative_dir
        target = ROOT / package_rel
        print(f"==> {engine_id} -> {package_rel}", flush=True)
        if target.is_dir():
            try:
                verify_engine(target, engine, require_crt=True)
                print(f"    already staged and verified", flush=True)
                continue
            except (OSError, ValueError) as exc:
                print(f"    existing tree invalid ({exc}); rebuilding", flush=True)
                shutil.rmtree(target)
        prepared = prepare_engine(cache_root, ROOT, engine, cancel, progress)
        verify_engine(prepared, engine, require_crt=True)
        target.parent.mkdir(parents=True, exist_ok=True)
        # Copy verified inventory into the packaging path (no links).
        shutil.copytree(prepared, target, symlinks=False, ignore_dangling_symlinks=True)
        # Drop cache marker from the packaged tree; packaging verify does not need it.
        marker = target / ".inventory-verified"
        if marker.exists():
            marker.unlink()
        verify_engine(target, engine, require_crt=True)
        print(f"    staged {len(list(target.rglob('*')))} paths", flush=True)
    print("All pinned engines staged under apps/desktop/runtime/local-ai", flush=True)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
