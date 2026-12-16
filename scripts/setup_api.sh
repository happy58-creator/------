#!/bin/bash
# FastAPI 版を iMac に 入れて 動かす（何回 動かしても よい。git pull の あとの 更新にも 使う）。
#
#   cd ~/server/kyouzai && git pull && bash scripts/setup_api.sh
#
# - Python：今の .venv とは 別の .venv-api に 入れる（Streamlit 版には さわらない）
# - 画面：frontend で npm ci と npm run build（Node が いる）
# - launchd「com.kyouzai.api」で 127.0.0.1:8000 に 常に 起動（ログ：~/Library/Logs/kyouzai-api.log）
# - 公開：Tailscale Funnel の 443番（今の アドレス https://〜.ts.net/）→ 8000番。Streamlit 版は 止めた
set -euo pipefail
cd "$(dirname "$0")/.."
ROOT="$(pwd)"
LABEL="com.kyouzai.api"
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
PORT=8000

say() { printf '\n== %s\n' "$1"; }

say "Python（.venv-api）"
PY="$(command -v python3.13 || command -v python3.12 || command -v python3.11 || command -v python3)"
"$PY" -c 'import sys; assert sys.version_info >= (3, 11), "Python 3.11 以上が いります"'
[ -d .venv-api ] || "$PY" -m venv .venv-api
.venv-api/bin/pip install -q --upgrade pip
.venv-api/bin/pip install -q -r api/requirements.txt
.venv-api/bin/python -c 'import fastapi, uvicorn, argon2, pymysql; print("fastapi", fastapi.__version__)'

say "画面（frontend）"
if ! command -v npm >/dev/null; then
  echo "Node（npm）が ありません。brew install node を してから もう一度 動かしてね。"
  exit 1
fi
(cd frontend && npm ci --no-audit --no-fund && npm run build)

say "launchd（${LABEL}）"
mkdir -p "$HOME/Library/LaunchAgents" "$HOME/Library/Logs"
cat > "$PLIST" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>$LABEL</string>
  <key>WorkingDirectory</key><string>$ROOT</string>
  <key>ProgramArguments</key>
  <array>
    <string>$ROOT/.venv-api/bin/uvicorn</string>
    <string>api.main:app</string>
    <string>--host</string><string>127.0.0.1</string>
    <string>--port</string><string>$PORT</string>
    <string>--proxy-headers</string>
    <string>--forwarded-allow-ips</string><string>127.0.0.1</string>
  </array>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>StandardOutPath</key><string>$HOME/Library/Logs/kyouzai-api.log</string>
  <key>StandardErrorPath</key><string>$HOME/Library/Logs/kyouzai-api.log</string>
</dict>
</plist>
EOF
UID_NOW="$(id -u)"
# 前の ものを 止める。止まりきる 前に bootstrap すると「Bootstrap failed: 5」で 失敗するので、消えるまで 待つ
launchctl bootout "gui/$UID_NOW/$LABEL" 2>/dev/null || true
for i in $(seq 1 15); do
  launchctl print "gui/$UID_NOW/$LABEL" >/dev/null 2>&1 || break
  sleep 1
done
OK=""
for i in 1 2 3 4 5; do
  if launchctl bootstrap "gui/$UID_NOW" "$PLIST" 2>/dev/null; then OK=1; break; fi
  launchctl print "gui/$UID_NOW/$LABEL" >/dev/null 2>&1 && { OK=1; break; }   # もう 登録 されて いる
  sleep 2
done
[ -n "$OK" ] || { echo "launchd に 登録 できませんでした：launchctl bootstrap gui/$UID_NOW $PLIST"; exit 1; }
launchctl kickstart -k "gui/$UID_NOW/$LABEL"

say "動いているか"
for i in $(seq 1 20); do
  if curl -fsS "http://127.0.0.1:$PORT/api/health" >/dev/null 2>&1; then
    curl -fsS "http://127.0.0.1:$PORT/api/health"; echo
    break
  fi
  sleep 1
  [ "$i" = 20 ] && { echo "起動しませんでした。ログ："; tail -30 "$HOME/Library/Logs/kyouzai-api.log"; exit 1; }
done

say "Tailscale Funnel（443番 → ${PORT}番）"
TS="$(command -v tailscale || echo /Applications/Tailscale.app/Contents/MacOS/Tailscale)"
if "$TS" funnel status 2>/dev/null | grep -q "127.0.0.1:$PORT"; then
  echo "もう ${PORT}番を 公開して います。"
else
  "$TS" funnel --https=443 off 2>/dev/null || true       # 前の Streamlit（8501番）の 公開を はずす
  "$TS" funnel --bg --https=443 "http://127.0.0.1:$PORT"
fi
"$TS" funnel status || true

say "おわり"
echo "まだ 家族が なければ：.venv-api/bin/python -m api.manage init-family"
