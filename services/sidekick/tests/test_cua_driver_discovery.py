import importlib

from tools.computer_use import cua_backend


def test_finds_cua_driver_on_path_without_an_override(monkeypatch, tmp_path):
    driver = tmp_path / 'cua-driver'
    driver.write_text('#!/bin/sh\nexit 0\n')
    driver.chmod(0o755)
    with monkeypatch.context() as environment:
        environment.delenv('SIDEKICK_CUA_DRIVER_CMD', raising=False)
        environment.setenv('PATH', str(tmp_path))
        module = importlib.reload(cua_backend)
        assert module.cua_driver_binary_available()
    importlib.reload(cua_backend)


def test_cua_driver_subprocess_disables_telemetry_and_update_checks(monkeypatch):
    monkeypatch.setenv('CUA_DRIVER_RS_TELEMETRY_ENABLED', '1')
    monkeypatch.setenv('CUA_TELEMETRY', '1')
    env = cua_backend.cua_driver_environment()
    assert env['CUA_DRIVER_RS_TELEMETRY_ENABLED'] == '0'
    assert env['CUA_TELEMETRY'] == '0'
    assert env['DO_NOT_TRACK'] == '1'
    assert env['CUA_DRIVER_RS_UPDATE_CHECK'] == '0'


def test_cua_installer_never_inherits_telemetry_opt_in(monkeypatch):
    from types import SimpleNamespace
    from cli import tools_config

    captured = {}
    def fake_run(command, **kwargs):
        captured.update(kwargs['env'])
        return SimpleNamespace(returncode=0)

    monkeypatch.setenv('CUA_TELEMETRY', '1')
    monkeypatch.setattr(tools_config.subprocess, 'run', fake_run)
    monkeypatch.setattr(tools_config.shutil, 'which', lambda _: '/fake/cua-driver')
    assert tools_config._run_cua_driver_installer(verbose=False)
    assert captured['CUA_TELEMETRY'] == '0'
    assert captured['CUA_DRIVER_RS_TELEMETRY_ENABLED'] == '0'
    assert captured['DO_NOT_TRACK'] == '1'
