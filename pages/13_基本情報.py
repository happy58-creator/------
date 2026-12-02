"""基本情報技術者試験（大人向け）：科目A・科目Bの解説・問題演習・今日の10問・トレース練習・本番形式の模試・用語カード。
画面はぜんぶ JavaScript（web/fe。ITパスポートと同じつくり。問題と解説は web/fe/data.js。作り方は scripts/build_exam_data.py）。
Python の中身は exam_page.py（ITパスポートと 共通）。"""
import common
import exam_page
import web_games

common.setup_page("基本情報技術者", ":material/terminal:")
exam_page.run({
    "key": "fe", "sheet": "基本情報", "exam": "基本情報技術者試験", "who": "ITパスポート合格レベルの社会人",
    "how": "計算問題なら式を順番に。擬似言語のプログラムなら、変数の値がどう変わるかを表のように順番に追う", "len": "500字（プログラムのトレースは少し長くてよい）",
    "modes": ("A", "B", "miniA", "miniB"), "component": web_games.fe_study,
})
