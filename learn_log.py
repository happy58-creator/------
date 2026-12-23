"""「まなぶ」でまなんだ単元の記録（まなんだ ✓）。履歴の「学習」シートに残し、次に開いても ✓ が出る。"""
import kzctx

import history


def _key(subject):
    return f"learned_{subject}"


def learned(subject):
    """いまの人が まなんだ単元id の集合（最初の1回だけシートを読み、あとはセッションに置いておく）"""
    key = _key(subject)
    ss = kzctx.state()
    if key not in ss:
        me = kzctx.player_name()
        try:
            rows = history.read_history("学習")
        except Exception:                   # 読めない：おぼえない（つぎに また 読む。✓が ぜんぶ 消えた ままに ならない）
            return set()
        ss[key] = {str(r.get("単元")) for r in kzctx.mine(rows, me) if str(r.get("教科")) == subject}
    return ss[key]


def mark(subject, grade, unit_id, unit_name):
    """まなんだ ✓ をつける（1つの単元は1回だけ記録する）。保存 できなかったら False"""
    done = learned(subject)
    if unit_id in done:
        return True
    if history.log_result("学習", 教科=subject, 学年=grade, 単元=unit_id, 単元名=unit_name) is None:
        return False
    done.add(unit_id)
    return True
