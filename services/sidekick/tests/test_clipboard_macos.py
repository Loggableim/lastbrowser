from pathlib import Path
from types import SimpleNamespace

from cli import clipboard

PNG = b'\x89PNG\r\n\x1a\nexample'


def test_macos_clipboard_converts_tiff_and_handles_special_destination(tmp_path, monkeypatch):
    dest = tmp_path / 'a "quoted" image.png'
    calls = []

    def run(args, **kwargs):
        calls.append(args)
        if args[0] == 'osascript':
            Path(args[-1]).write_bytes(b'tiff data')
            return SimpleNamespace(returncode=0, stdout='TIFF\n')
        assert args[0] == 'sips'
        Path(args[-1]).write_bytes(PNG)
        return SimpleNamespace(returncode=0, stdout='')

    monkeypatch.setattr(clipboard.subprocess, 'run', run)
    assert clipboard._macos_osascript(dest)
    assert dest.read_bytes() == PNG
    assert str(dest) not in calls[0][2]
    assert any('TIFF' in arg for arg in calls[0])


def test_macos_clipboard_failure_does_not_overwrite_existing_file(tmp_path, monkeypatch):
    dest = tmp_path / 'existing.png'
    dest.write_bytes(b'keep')

    def run(args, **kwargs):
        if args[0] == 'osascript':
            Path(args[-1]).write_bytes(b'tiff data')
            return SimpleNamespace(returncode=0, stdout='TIFF\n')
        return SimpleNamespace(returncode=1, stdout='')

    monkeypatch.setattr(clipboard.subprocess, 'run', run)
    assert not clipboard._macos_osascript(dest)
    assert dest.read_bytes() == b'keep'


def test_macos_clipboard_png_does_not_invoke_converter(tmp_path, monkeypatch):
    dest = tmp_path / 'image.png'

    def run(args, **kwargs):
        assert args[0] == 'osascript'
        Path(args[-1]).write_bytes(PNG)
        return SimpleNamespace(returncode=0, stdout='PNG\n')

    monkeypatch.setattr(clipboard.subprocess, 'run', run)
    assert clipboard._macos_osascript(dest)
    assert dest.read_bytes() == PNG


def test_macos_tiff_conversion_uses_real_sips(tmp_path, monkeypatch):
    import shutil
    import subprocess
    import sys
    import pytest

    if sys.platform != 'darwin':
        pytest.skip('sips is provided by macOS')
    icon = Path(__file__).resolve().parents[3] / 'assets' / 'store' / 'icon-512.png'
    tiff = tmp_path / 'input.tiff'
    real_run = subprocess.run
    real_run(['sips', '-s', 'format', 'tiff', str(icon), '--out', str(tiff)],
             check=True, capture_output=True)

    def run(args, **kwargs):
        if args[0] == 'osascript':
            shutil.copyfile(tiff, args[-1])
            return SimpleNamespace(returncode=0, stdout='TIFF\n')
        return real_run(args, **kwargs)

    monkeypatch.setattr(clipboard.subprocess, 'run', run)
    dest = tmp_path / 'converted.png'
    assert clipboard._macos_osascript(dest)
    assert dest.read_bytes().startswith(b'\x89PNG\r\n\x1a\n')
    real_run(['sips', '-g', 'pixelWidth', str(dest)], check=True, capture_output=True)


def test_failed_pngpaste_preserves_existing_destination(tmp_path, monkeypatch):
    dest = tmp_path / 'existing.png'
    dest.write_bytes(b'keep')

    def run(args, **kwargs):
        Path(args[-1]).write_bytes(b'partial')
        return SimpleNamespace(returncode=1)

    monkeypatch.setattr(clipboard.subprocess, 'run', run)
    assert not clipboard._macos_pngpaste(dest)
    assert dest.read_bytes() == b'keep'
