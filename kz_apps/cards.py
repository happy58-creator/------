"""トランプ（コンピューター対戦）：神経衰弱・ババ抜き・七並べ・大富豪。画面は web/cards（ルールと ロボは オンライン対戦の トランプと 共通）"""
import history
import kzctx


def run(value=None):
    if isinstance(value, dict) and value.get("type") == "game_over":           # 同じ ゲームは 1回だけ 記録
        if history.log_once("トランプ", value["id"], ゲーム=value.get("game"), 人数=value.get("players"), 結果=value.get("result")):
            kzctx.toast("せいせきを 記録したよ！", "success")
    return {}
