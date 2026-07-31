"""Test setup: import the server modules, and keep them off the real data.

The server is a flat package imported as `import registry`, `import sync`, so
its directory has to be on sys.path. BUDGET_DATA_DIR is redirected to a
temporary directory *before* those imports, because db.py resolves it at import
time — without this the tests would open the household's actual budgets.
"""

import os
import sys
import tempfile
from pathlib import Path

SERVER = Path(__file__).resolve().parents[2] / "server"
sys.path.insert(0, str(SERVER))

os.environ.setdefault("BUDGET_DATA_DIR", tempfile.mkdtemp(prefix="domus-tests-"))

import pytest  # noqa: E402


@pytest.fixture
def registry_db(tmp_path, monkeypatch):
    """A registry on its own, so revocation tests cannot see each other."""
    import registry
    monkeypatch.setattr(registry, "REGISTRY_PATH", tmp_path / "registry.db")
    registry.init_registry()
    return registry
