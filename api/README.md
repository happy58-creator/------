# きょうざい FastAPI 版（Streamlit 版の 置きかえ）

順番：①土台 ②家計簿・買い物 ③教材・ゲーム（ここまで 済み） ④オンライン対戦などを Node で 常時接続に（済み） ⑤Streamlit を 止める（済み）

## 教材の アプリの 動かし方（3とおり）
- 画面＋Python の アプリ（算数・国語・英語・漢字・タイピング・ITパス など・オンライン対戦）：中身は `kz_apps/〇〇.py` の `run(value)`。
  画面（web/〇〇）は `kz.js` で たのみごとを 出し、`/static/kz_bridge.js` が サーバー（/api/a/〇〇）と つなぐ。
  いまの 人・その人の 状態・設定は `kzctx.py`（たのみごと 1回ぶんの 入れもの）
- ボタンで できた ページ（ストーリーモード）：`kz_apps/story_page.py` を `story_ui.py` で 実行して ページの 形を 木に して 返し、`/static/ui_render.js` が HTML に して 出す
- 画面を 作り直した もの（じゃんけん・くじ引き・連打）：web/janken_app・lottery_app・rapid_app（記録は /api/record）

## しくみ
- `api/` … FastAPI。データベースは Streamlit 版と 同じ MySQL（`sqlstore.py` で つなぐ。設定は `.streamlit/secrets.toml` の `[mysql]` を プログラムが 読む）
- `frontend/` … 画面（Vite + TypeScript + Vue）。`npm run build` の `dist/` を FastAPI が 出す
- 新しい 表：家族・利用者・役割・端末・招待・操作の記録（今ある 表は さわらない）
- ログイン：家族の ログインID と パスワード → 「だれが使う？」で 利用者を 選ぶ（大人は PIN）。端末は 30日 ログインした まま
- クッキー `kz_device`（HttpOnly・Secure・SameSite=Lax）。中身は ランダムな 値で、データベースには その SHA-256 だけ
- 家族の 壁：家族の 中の 読み書きは `db.Family` を 通す。家族ID は 端末から きめる（画面の 値は 使わない）
- アプリごとの アイコン：`/a/〇〇` の ページに その アプリの apple-touch-icon と manifest を サーバーが 入れる。絵は `python scripts/build_app_icons.py` で 作る

## iMac で
```
cd ~/server/kyouzai && git pull && bash scripts/setup_api.sh     # 入れる・更新する（443番＝今の アドレスで 公開）
bash scripts/stop_streamlit.sh                                  # Streamlit 版を 止める（最初の 1回）
.venv-api/bin/python -m api.manage init-family                  # 最初の 1回：今の「ユーザー」から 野上家を 作る
.venv-api/bin/python -m api.manage list | set-pin | set-password
```

## 手元で
```
KZ_SQLITE=/tmp/t.db KZ_INSECURE_COOKIE=1 uvicorn api.main:app --port 8000
cd frontend && npm run dev
python -m pytest tests/test_api.py
```

## 常時接続（Node：realtime/server.js）
- 「変わった」を すぐ 画面に 知らせる だけ（データは 持たない）。知らせを 受けた 画面は いつもの API で 読みなおす
- 話題：オンライン対戦（online:lobby・online:room:〇〇）、家計簿・買い物リスト（kb）
- FastAPI → Node：`api/realtime.py` の publish()（127.0.0.1:8001/publish・ひみつの 鍵 .rt_secret）
- 画面 → Node：`/static/rt.js`。札（/api/rt/ticket）を もらって wss://〜.ts.net/rt/ に つなぐ（Funnel の /rt → 8001番）
- Node が 止まって いても 動く（オンライン対戦は 1秒ごとに 見に くる 形に もどる）
- テスト：`node realtime/test.js`、`python -m pytest tests/test_realtime.py`
- ログ：~/Library/Logs/kyouzai-rt.log、ようす：`curl -s 127.0.0.1:8001/health`
