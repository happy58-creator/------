"""入口。サイドバーのメニューを作って、選ばれたページを動かす（トップ画面の中身は home.py）。"""
import sys
from pathlib import Path

# 公開先（Streamlit Cloud）では、更新(push)のあとも、前の版の部品(common.py など)がメモリに残ることがある。
# そのまま新しい home.py が動くと「ページが見つからない」などのエラーになるので、
# .py ファイルが更新されていたら、部品を読み直す。
_HERE = Path(__file__).resolve().parent
_STAMP = max(p.stat().st_mtime for p in [*_HERE.glob("*.py"), *_HERE.glob("kakeibo/*.py"), *_HERE.glob("shopping/*.py")])   # 家計簿・買い物リストの部品も見る
if getattr(sys, "_kyouzai_code_stamp", None) != _STAMP:
    # この フォルダ（と 家計簿・買い物リスト）の 部品は ぜんぶ 読み直す（online.py なども。名前を 並べると 足し忘れる）
    for _name, _mod in list(sys.modules.items()):
        _f = getattr(_mod, "__file__", None) or ""
        try:
            if (_f and _name != "__main__" and "site-packages" not in _f and ".venv" not in _f
                    and Path(_f).resolve().is_relative_to(_HERE)):     # 手元の 仮想環境（.venv）の ライブラリは さわらない
                sys.modules.pop(_name, None)
        except (OSError, ValueError):
            pass
    sys._kyouzai_code_stamp = _STAMP

import common  # noqa: E402

common.build_navigation().run()
