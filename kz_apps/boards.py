"""オセロ・五目並べ（CPU対戦・2人対戦）。画面は web/boards、ルールと CPU は web/_shared/boardgames.js（オンライン対戦と 共通）"""
import history
import kzctx


def run(value=None):
    if isinstance(value, dict) and value.get("type") == "game_over":           # 同じ ゲームは 1回だけ 記録
        if history.log_once("ボードゲーム", value["id"], ゲーム=value.get("game"), あそびかた=value.get("mode"), 難易度=value.get("level"),
                            結果=value.get("result"), 手数=value.get("moves")):
            kzctx.toast("せいせきを 記録したよ！", "success")
    return {}
