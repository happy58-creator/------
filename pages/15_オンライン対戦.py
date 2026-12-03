"""オンライン対戦：別の家の 端末どうしで じゃんけん・くじ引き・チェス。中身は online.py と web/online/"""
import common
import online

common.setup_page("オンライン対戦", ":material/public:")
common.hero("オンライン対戦", "部屋を 作って 番号を 伝えるか、招待しよう。別の家の 友だちとも あそべるよ！")
online.run_page()
