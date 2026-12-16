"""チェス（CPU戦・2人対戦）。画面は web/chess。ゲームが 終わると 画面から 結果が とどくので、1回だけ 記録する。"""
import history
import kzctx


def run(value=None):
    if isinstance(value, dict) and value.get("type") == "game_over":
        if history.log_once("チェス", value["id"], あそびかた=value["mode"], 難易度=value["level"], 結果=value["result"], 手数=value["moves"]):
            kzctx.toast("せいせきを記録したよ！", "success")
    return {}
