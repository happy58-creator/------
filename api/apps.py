"""ホームに 並べる アプリの 一覧（home.py の APPS と 同じ 中身）。

文字は 年齢に 合わせて 3つ：[小学生, 中学生, 高校生以上]。2つ目・3つ目を 省くと ひとつ前と 同じ。
legacy は 今の Streamlit 版の URL の 末尾（ひっこしが 終わるまで、ここへ 案内する）。
icon は icons.py の 名前（アプリごとの ホーム画面アイコンにも 使う）。
"""
from datetime import date


def _b(*texts):
    t = list(texts)
    while len(t) < 3:
        t.append(t[-1])
    return t


# (key, icon, タイトル, 説明, 区分, タグ, 小学生には出さない, legacy)
APPS = [
    ("calc", "calc", _b("算数マスター", "数学マスター"),
     _b("学年に合わせた 算数の10問チャレンジ。とき方つき・賞状PDFもできるよ！",
        "方程式・関数・確率など、中学数学を単元ごとに10問チャレンジ。解き方つき。",
        "数学I・A・II・B・C・IIIを単元ごとに10問演習。答えの形（約分・有理化など）まで判定、解き方つき。"),
     "study", "", False, "calc"),
    ("kokugo", "wand", _b("AI国語アドベンチャー", "AI国語"),
     _b("すきな言葉から AIがお話と問題を作ってくれる！ 漢字の読み書きと読解に挑戦しよう。",
        "テーマに合わせてAIが文章と問題を作成。「現代文中心」と「古典中心」から選べるよ。",
        "現代の国語・言語文化・論理国語・文学国語・国語表現・古典探究から選んで演習。古典は原文を収録。"),
     "study", "AI", False, "kokugo"),
    ("kanji", "pen", _b("漢字のかきとり", "漢字の書き取り"),
     _b("指やペンで書いて、書き順・形をチェック！ タブレットやスマホでも使えるよ。",
        "指やペンで書いて、筆順と字形をチェック。タブレット・スマホにも対応。"),
     "study", "", False, "kanji"),
    ("typing", "keyboard", _b("AIタイピング"),
     _b("1キーずつ判定する本格タイピング。5分以内なら ロボットを動かすプログラミングも！",
        "1キーずつ判定する本格タイピング。5分以内にクリアすると、ロボット操作のプログラミングにも挑戦できる。"),
     "study", "AI", False, "typing"),
    ("english", "lang", _b("AI英語チャレンジ", "AI英語"),
     _b("単語コースと文コース。年れいに合わせた問題が出るよ！",
        "単語コースと文コース。学年に合わせた問題をAIが作成。",
        "単語コースと文コース。レベルに合わせた問題をAIが作成（大人まで対応）。"),
     "study", "AI", False, "english"),
    ("speaking", "mic", _b("AI英語スピーキング"),
     _b("英語を 聞いて答える・見て声に出す。さいごに AI先生が 発音を 採点してくれるよ！",
        "リスニング（聞いて答える）とスピーキング（見て話す）。録音をAIが1問ずつ採点し、発音をアドバイス。"),
     "study", "AI", False, "speaking"),
    ("programming", "code", _b("AIプログラミング教室"),
     _b("Python・JavaScriptなどを、たんご→ぶんぽう→書いてみよう→クイズで学ぼう！",
        "Python・JavaScriptなどを、用語 → 文法 → 実際に書く → クイズの順に学習。"),
     "study", "AI", False, "programming"),
    ("itpass", "monitor", _b("ITパスポート"),
     _b("本番形式の模試（100問・120分・合否判定）、分野別の解説と問題演習、用語カード。シラバス Ver.6.5 対応。"),
     "study", "AI", True, "itpass"),
    ("fe", "terminal", _b("基本情報技術者"),
     _b("科目A（60問・90分）と科目B（擬似言語16問＋セキュリティ4問・100分）の模試、分野別の解説と問題演習、用語カード。"),
     "study", "AI", True, "fe"),

    ("online", "globe", _b("オンライン対戦"),
     _b("べつの 家の 友だちと、じゃんけん・くじ引き・チェス・オセロ・五目並べ・トランプ（ババ抜き・七並べ・神経衰弱・大富豪）・みらいすごろくで たいせん！",
        "別の家の友だちと、じゃんけん・くじ引き・チェス・オセロ・五目並べ・トランプ（ババ抜き・七並べ・神経衰弱・大富豪）・みらいすごろくで対戦（ロボも参加できます）。"),
     "game", "NEW", False, "online"),
    ("rapid", "zap", _b("限界突破！連打ゲーム"), _b("制限時間内にどれだけ連打できるかな？", "制限時間内に何回連打できるか挑戦！"),
     "game", "", False, "rapid"),
    ("story", "swords", _b("ストーリーモード"),
     _b("敵をタップして たおそう！ 仲間・装備・アイテムを集めて ステージに挑戦。",
        "敵をタップして倒すバトル。仲間・装備・アイテムを集めて、高難度ステージに挑戦。"),
     "game", "", False, "story"),
    ("janken", "hand", _b("じゃんけんゲーム"), _b("コンピューターと勝負、または2人でたいせん！", "コンピューターと勝負、または2人で対戦。"),
     "game", "", False, "janken"),
    ("lottery", "gift", _b("くじ引き・じゅんばん決め", "くじ引き・順番決め"),
     _b("あみだ風のドキドキ演出で決めよう。", "あみだ風の演出で、くじ引きや順番を決められる。"),
     "game", "", False, "lottery"),
    ("boards", "grid", _b("オセロ・五目並べ"),
     _b("オセロと 五目並べ。CPUは 4だんかい、ヒントつき！ 2人でも あそべるよ。", "オセロと五目並べ。CPUは4段階、ヒントつき。2人対戦も。"),
     "game", "", False, "boards"),
    ("cards", "cards", _b("トランプ"),
     _b("神経衰弱・ババ抜き・七並べ・大富豪を コンピューターと 対戦！", "神経衰弱・ババ抜き・七並べ・大富豪をコンピューターと対戦。"),
     "game", "NEW", False, "cards"),
    ("chess", "pawn", _b("チェス"),
     _b("駒をクリック・ドラッグで動かせる本格チェス。CPUは4段階、ヒントつき！", "クリック・ドラッグで操作する本格チェス。CPUは4段階、ヒントつき。"),
     "game", "", False, "chess"),

    ("history", "clip", _b("せいせきの履歴", "成績の履歴"),
     _b("これまでの点数やタイムを 名前ごとに見られるよ。", "これまでの点数やタイムを振り返ろう。", "これまでの点数やタイムを確認できます。"),
     "record", "", False, "history"),
]

# 大人だけの アプリ（家族の 設定で 家計簿が オンの とき）
ADULT_APPS = [
    ("kakeibo", "chart", _b("家計簿"), _b("家族で 共有する 家計簿。レシートの 読み取りも できます。"), "home", "", True, "kakeibo"),
    ("kaimono", "list", _b("買い物リスト"), _b("家族で 共有する 買い物リスト。"), "home", "", True, "kaimono"),
]

HOME_ICON = "home"
BAND_INDEX = {"小": 0, "中": 1, "高": 2}
SECTION_TITLES = {"study": _b("べんきょう", "学習"), "game": _b("ゲーム"), "record": _b("きろく", "記録"), "home": _b("家のこと")}


def all_keys():
    return {a[0]: a for a in APPS + ADULT_APPS}


def age_on(birthday, today=None):
    today = today or date.today()
    return today.year - birthday.year - ((today.month, today.day) < (birthday.month, birthday.day))


def band_of(profile, today=None):
    """"小"（12さいまで・わからない）/ "中"（13〜15さい）/ "高"（16さい以上・大人）"""
    if profile.get("種類") == "大人":
        return "高"
    try:
        y, m, d = (int(x) for x in str(profile.get("誕生日") or "").split("-"))
        age = age_on(date(y, m, d), today)
    except ValueError:
        return "小"
    return "小" if age <= 12 else ("中" if age <= 15 else "高")


def for_profile(profile, family_features):
    """この 利用者の ホームに 出す アプリ"""
    band = band_of(profile)
    i = BAND_INDEX[band]
    out = []
    items = list(APPS)
    if profile.get("種類") == "大人" and (family_features or {}).get("家計簿", True):
        items += ADULT_APPS
    for key, icon, title, desc, section, tag, adult_only, legacy in items:
        if adult_only and band == "小":
            continue
        out.append({"key": key, "icon": icon, "title": title[i], "desc": desc[i], "section": section, "tag": tag})
    sections = [{"key": k, "title": t[i]} for k, t in SECTION_TITLES.items() if any(a["section"] == k for a in out)]
    return band, sections, out
