"""トランプ（コンピューター対戦）：神経衰弱・ババ抜き・七並べ・大富豪。画面は web/cards（ルールと ロボは オンライン対戦の トランプと 共通）"""
import streamlit as st

import common
import history
import web_games

common.setup_page("トランプ", "🃏")
common.hero("🃏 トランプ", "神経衰弱・ババ抜き・七並べ・大富豪を コンピューターと 対戦しよう！")

result = web_games.card_game(key="cards")
if result and result.get("type") == "game_over":           # 同じ ゲームは 1回だけ 記録
    if history.log_once("トランプ", result["id"], ゲーム=result.get("game"), 人数=result.get("players"), 結果=result.get("result")):
        st.toast("せいせきを 記録したよ！", icon="📒")

with st.expander("📘 ルール（かんたん説明）"):
    st.markdown("""
**神経衰弱**：うらがえしの カードを 2枚 めくって、同じ 数字なら ゲット。もう一回 めくれる。いちばん 多く とった 人の 勝ち。

**ババ抜き**：となりの 人から 1枚ずつ 引いて、同じ 数字の ペアは 捨てる。さいごに ババ（ジョーカー）を 持っていた 人の 負け。

**七並べ**：7を ならべて スタート。7の となりに じゅんばんに 出していく。出せない ときは パス（回数に 上限あり）。はやく 手札を なくした 人の 勝ち。

**大富豪**：場の カードより 強い カードを 出す。出せない ときは パス。はやく 手札を なくした 人が 大富豪！ 革命・8切り・階段あり。
""")
