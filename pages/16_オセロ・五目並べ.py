"""オセロ・五目並べ（CPU対戦・2人対戦）。画面は web/boards、ルールと CPU は web/_shared/boardgames.js（オンライン対戦と 共通）"""
import streamlit as st

import common
import history
import web_games

common.setup_page("オセロ・五目並べ", "⚫")
common.hero("⚫ オセロ・五目並べ", "マスを おして 石を 置こう！ CPU戦も 2人対戦も できるよ。")

result = web_games.board_game(key="boards")
if result and result.get("type") == "game_over":           # 同じ ゲームは 1回だけ 記録
    if history.log_once("ボードゲーム", result["id"], ゲーム=result.get("game"), あそびかた=result.get("mode"), 難易度=result.get("level"),
                        結果=result.get("result"), 手数=result.get("moves")):
        st.toast("せいせきを 記録したよ！", icon="📒")

with st.expander("📘 ルール（かんたん説明）"):
    st.markdown("""
**オセロ**
- 黒が 先。相手の 石を 自分の 石で はさむと、はさんだ 石が 自分の 色に ひっくり返るよ。
- はさめる 所（●の マス）にしか 置けない。置ける 所が なければ パス。
- 最後に 石が 多いほうの 勝ち。**角（すみ）** は ひっくり返されないので 強いよ。

**五目並べ**
- 黒が 先。たて・よこ・ななめの どれかに 自分の 石を **5つ** ならべたら 勝ち。
- 相手の 両はしが あいた「3つ」や「4つ」は、早めに ふさごう。
- 途中で ページを 閉じても、この 端末なら 続きから あそべるよ。
""")
