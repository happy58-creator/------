#!/bin/bash
# Streamlit 版（launchd「com.kyouzai.app」・8501番）を 止めて、自動で 起動しない ように する。
# plist は 消さずに ~/Library/LaunchAgents/止めたもの/ へ うつす（もどす ときは 戻して launchctl bootstrap）。
# データ（MySQL）と バックアップ（com.kyouzai.backup）は そのまま。
set -uo pipefail
LABEL="com.kyouzai.app"
AGENTS="$HOME/Library/LaunchAgents"
launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null && echo "止めました：$LABEL" || echo "$LABEL は 動いて いませんでした"
if [ -f "$AGENTS/$LABEL.plist" ]; then
  mkdir -p "$AGENTS/止めたもの"
  mv "$AGENTS/$LABEL.plist" "$AGENTS/止めたもの/"
  echo "plist を $AGENTS/止めたもの/ へ うつしました"
fi
sleep 1
if lsof -nP -iTCP:8501 -sTCP:LISTEN >/dev/null 2>&1; then
  echo "まだ 8501番で 何かが 動いて います："; lsof -nP -iTCP:8501 -sTCP:LISTEN
else
  echo "8501番は 止まりました。"
fi
