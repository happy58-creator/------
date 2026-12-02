"""ITパスポート（大人向け）：解説・問題演習・今日の10問・本番形式の模試・用語カード。
画面はぜんぶ JavaScript（web/itpass。問題と解説は web/itpass/data.js。作り方は scripts/build_exam_data.py）。
Python の中身は exam_page.py（基本情報と 共通）。"""
import common
import exam_page
import web_games

common.setup_page("ITパスポート", ":material/computer:")
exam_page.run({
    "key": "itp", "sheet": "ITパスポート", "exam": "ITパスポート試験", "who": "社会人の初学者",
    "how": "計算問題なら式を順番に", "len": "400字", "modes": ("full", "mini"), "component": web_games.itpass_study,
})
