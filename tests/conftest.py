import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))


@pytest.fixture(autouse=True)
def _fresh_opslog():
    """テストごとに「もう 当てた 操作」の 写しを 空に（テストは 同じ 操作IDを 使いまわす）"""
    import opslog
    opslog._mem.clear()
    yield
    opslog._mem.clear()
