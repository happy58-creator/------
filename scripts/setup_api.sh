#!/bin/bash
# FastAPI 版を iMac に 入れて 動かす（何回 動かしても よい。git pull の あとの 更新にも 使う）。
#
#   cd ~/server/kyouzai && git pull && bash scripts/setup_api.sh
#
# - Python：今の .venv とは 別の .venv-api に 入れる（Streamlit 版には さわらない）
# - 画面：frontend で npm ci と npm run build（Node が いる）
# - launchd「com.kyouzai.api」で 127.0.0.1:8000 に 常に 起動（ログ：~/Library/Logs/kyouzai-api.log）
# - launchd「com.kyouzai.rt」で 常時接続（Node：realtime/server.js）を 127.0.0.1:8001 に（ログ：~/Library/Logs/kyouzai-rt.log）
# - launchd「com.kyouzai.watch」で 2分ごとに 見はり番（止まったら スマホに 通知。scripts/watchdog.py）
# - 公開：Tailscale Funnel の 443番（今の アドレス https://〜.ts.net/）→ 8000番、/rt だけ → 8001番
set -euo pipefail
cd "$(dirname "$0")/.."
ROOT="$(pwd)"
LABEL="com.kyouzai.api"
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
PORT=8000
RT_LABEL="com.kyouzai.rt"                                  # 常時接続（realtime/server.js）
RT_PLIST="$HOME/Library/LaunchAgents/$RT_LABEL.plist"
RT_PORT=8001
WATCH_LABEL="com.kyouzai.watch"                            # 見はり番（scripts/watchdog.py）
WATCH_PLIST="$HOME/Library/LaunchAgents/$WATCH_LABEL.plist"

say() { printf '\n== %s\n' "$1"; }
UID_NOW="$(id -u)"

# launchd に 登録しなおして 起動する（$1：名前、$2：plist）。
# 止まりきる 前に bootstrap すると「Bootstrap failed: 5」で 失敗するので、消えるまで 待つ
restart_agent() {
  local label="$1" plist="$2" ok="" i
  launchctl bootout "gui/$UID_NOW/$label" 2>/dev/null || true
  for i in $(seq 1 15); do
    launchctl print "gui/$UID_NOW/$label" >/dev/null 2>&1 || break
    sleep 1
  done
  for i in 1 2 3 4 5; do
    if launchctl bootstrap "gui/$UID_NOW" "$plist" 2>/dev/null; then ok=1; break; fi
    launchctl print "gui/$UID_NOW/$label" >/dev/null 2>&1 && { ok=1; break; }   # もう 登録 されて いる
    sleep 2
  done
  [ -n "$ok" ] || { echo "launchd に 登録 できませんでした：launchctl bootstrap gui/$UID_NOW $plist"; exit 1; }
  launchctl kickstart -k "gui/$UID_NOW/$label"
}

say "Python（.venv-api）"
PY="$(command -v python3.13 || command -v python3.12 || command -v python3.11 || command -v python3)"
"$PY" -c 'import sys; assert sys.version_info >= (3, 11), "Python 3.11 以上が いります"'
[ -d .venv-api ] || "$PY" -m venv .venv-api
.venv-api/bin/pip install -q --upgrade pip
.venv-api/bin/pip install -q -r api/requirements.txt
.venv-api/bin/python -c 'import fastapi, uvicorn, argon2, pymysql, cryptography; print("fastapi", fastapi.__version__)'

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
restart_agent "$LABEL" "$PLIST"

say "動いているか"
for i in $(seq 1 20); do
  if curl -fsS "http://127.0.0.1:$PORT/api/health" >/dev/null 2>&1; then
    curl -fsS "http://127.0.0.1:$PORT/api/health"; echo
    break
  fi
  sleep 1
  [ "$i" = 20 ] && { echo "起動しませんでした。ログ："; tail -30 "$HOME/Library/Logs/kyouzai-api.log"; exit 1; }
done

say "常時接続（Node：${RT_LABEL}・${RT_PORT}番）"
NODE="$(command -v node)"
if [ ! -s .rt_secret ]; then                              # FastAPI と Node で 共通の ひみつの 鍵（git に 入れない）
  (umask 077; openssl rand -hex 32 > .rt_secret)
fi
chmod 600 .rt_secret
cat > "$RT_PLIST" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>$RT_LABEL</string>
  <key>WorkingDirectory</key><string>$ROOT</string>
  <key>ProgramArguments</key>
  <array>
    <string>$NODE</string>
    <string>$ROOT/realtime/server.js</string>
  </array>
  <key>EnvironmentVariables</key>
  <dict><key>KZ_RT_PORT</key><string>$RT_PORT</string></dict>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>StandardOutPath</key><string>$HOME/Library/Logs/kyouzai-rt.log</string>
  <key>StandardErrorPath</key><string>$HOME/Library/Logs/kyouzai-rt.log</string>
</dict>
</plist>
PLIST
restart_agent "$RT_LABEL" "$RT_PLIST"
for i in $(seq 1 10); do
  if curl -fsS "http://127.0.0.1:$RT_PORT/health" >/dev/null 2>&1; then
    curl -fsS "http://127.0.0.1:$RT_PORT/health"; echo
    break
  fi
  sleep 1
  if [ "$i" = 10 ]; then
    echo "常時接続が 起動しませんでした（オンライン対戦などは 1秒ごとに 見に くる 形で 動きます）。ログ："
    tail -20 "$HOME/Library/Logs/kyouzai-rt.log" || true
  fi
done

say "見はり番（${WATCH_LABEL}：2分ごと。サーバーが 止まったら スマホに 通知）"
cat > "$WATCH_PLIST" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>$WATCH_LABEL</string>
  <key>WorkingDirectory</key><string>$ROOT</string>
  <key>ProgramArguments</key>
  <array>
    <string>$ROOT/.venv-api/bin/python</string>
    <string>$ROOT/scripts/watchdog.py</string>
  </array>
  <key>StartInterval</key><integer>120</integer>
  <key>RunAtLoad</key><true/>
  <key>StandardOutPath</key><string>$HOME/Library/Logs/kyouzai-watch.log</string>
  <key>StandardErrorPath</key><string>$HOME/Library/Logs/kyouzai-watch.log</string>
</dict>
</plist>
PLIST
restart_agent "$WATCH_LABEL" "$WATCH_PLIST"
echo "見はり番を 動かしました（ログ：~/Library/Logs/kyouzai-watch.log）"

say "Tailscale Funnel（443番 → ${PORT}番）"
TS="$(command -v tailscale || echo /Applications/Tailscale.app/Contents/MacOS/Tailscale)"
if "$TS" funnel status 2>/dev/null | grep -q "127.0.0.1:$PORT"; then
  echo "もう ${PORT}番を 公開して います。"
else
  "$TS" funnel --https=443 off 2>/dev/null || true       # 前の Streamlit（8501番）の 公開を はずす
  "$TS" funnel --bg --https=443 "http://127.0.0.1:$PORT"
fi
if "$TS" funnel status 2>/dev/null | grep -q "127.0.0.1:$RT_PORT"; then
  echo "もう /rt（常時接続）を 公開して います。"
else
  "$TS" funnel --bg --https=443 --set-path=/rt "http://127.0.0.1:$RT_PORT" \
    || echo "/rt を 公開 できませんでした（オンライン対戦などは 1秒ごとに 見に くる 形で 動きます）"
fi
"$TS" funnel status || true

say "おわり"
echo "まだ 家族が なければ：.venv-api/bin/python -m api.manage init-family"
