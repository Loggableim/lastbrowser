import sys

import pytest

from swarm_core.config import SwarmProjectPathError, initialize_project, pinned_swarm_database


@pytest.mark.skipif(sys.platform != "darwin", reason="macOS descriptor semantics")
def test_configuration_works_while_sqlite_requires_a_safe_path(tmp_path):
    initialize_project(tmp_path)
    assert (tmp_path / ".swarm" / "swarm.yaml").is_file()
    with pytest.raises(SwarmProjectPathError, match="SQLite"):
        with pinned_swarm_database(tmp_path, read_only=False):
            pytest.fail("macOS SQLite requires a safely pinned path")
