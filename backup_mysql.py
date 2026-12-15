"""MySQL（データベース kyouzai）を 丸ごと 書き出して、OneDrive に 日付つきで 残す（14日分）。
iMac の ~/server/kyouzai で：
    .venv/bin/python backup_mysql.py              … 今すぐ 1回 バックアップ
    .venv/bin/python backup_mysql.py --install    … 毎日 3:30 に 自動で 動くように 登録（launchd）して、1回 試す
    .venv/bin/python backup_mysql.py --uninstall  … 自動の 登録を やめる
    .venv/bin/python backup_mysql.py --list       … 残って いる バックアップの 一覧
もどす とき（例）：gunzip -c ファイル名.sql.gz | mysql -u root -p kyouzai

- 接続は .streamlit/secrets.toml の [mysql]。パスワードは コマンドに 出さない（一時ファイルで mysqldump に 渡す）
- 保存先：secrets の [backup] dir があれば そこ。なければ ~/Library/CloudStorage/OneDrive*/きょうざい_バックアップ
- 書き出しは データベースを 止めずに 一瞬の 状態を 切り取る（--single-transaction）
- 書き終わってから 名前を 付けかえる（OneDrive が 書きかけの ファイルを 送らない ように）
- 14日より 古い ものを 消す（ただし 新しい 3つは 必ず 残す）
- 記録は ~/server/logs/backup.log"""
import datetime as dt
import gzip
import os
import re
import shutil
import subprocess
import sys
import tempfile
import tomllib
from pathlib import Path

HERE = Path(__file__).resolve().parent
SECRETS = HERE / ".streamlit" / "secrets.toml"
LOG = Path.home() / "server" / "logs" / "backup.log"
KEEP_DAYS = 14
KEEP_MIN = 3
NAME = re.compile(r"^kyouzai_(\d{4}-\d{2}-\d{2})_(\d{4})\.sql\.gz$")
LABEL = "com.kyouzai.backup"
PLIST = Path.home() / "Library" / "LaunchAgents" / f"{LABEL}.plist"
FOLDER = "きょうざい_バックアップ"


def log(msg):
    line = f"{dt.datetime.now():%Y-%m-%d %H:%M:%S} {msg}"
    print(line, flush=True)
    try:
        LOG.parent.mkdir(parents=True, exist_ok=True)
        with open(LOG, "a", encoding="utf-8") as f:
            f.write(line + "\n")
    except OSError:
        pass


def secrets():
    with open(SECRETS, "rb") as f:
        return tomllib.load(f)


def dest_dir(s, home=None):
    """保存先：[backup] dir → OneDrive の フォルダ（CloudStorage の 中の OneDrive）"""
    d = (s.get("backup") or {}).get("dir")
    if d:
        return Path(os.path.expanduser(d))
    home = Path(home or Path.home())
    cands = sorted((home / "Library" / "CloudStorage").glob("OneDrive*"))
    if not cands:
        legacy = sorted(home.glob("OneDrive*"))          # 古い OneDrive の 置き場所
        cands = [p for p in legacy if p.is_dir()]
    if not cands:
        raise SystemExit("OneDrive の フォルダが 見つかりません。OneDrive の アプリで ログインして ください"
                         "（または secrets.toml に [backup] dir = \"保存先\" を 書く）")
    return cands[0] / FOLDER


def mysqldump_path():
    for p in [shutil.which("mysqldump"), "/usr/local/bin/mysqldump", "/opt/homebrew/bin/mysqldump", "/usr/local/mysql/bin/mysqldump"]:
        if p and Path(p).exists():
            return p
    raise SystemExit("mysqldump が 見つかりません（brew install mysql で 入る もの）")


def dump(s, out_dir, now=None):
    m = s["mysql"]
    now = now or dt.datetime.now()
    out_dir.mkdir(parents=True, exist_ok=True)
    final = out_dir / f"kyouzai_{now:%Y-%m-%d_%H%M}.sql.gz"
    part = out_dir / (final.name + ".part")
    # パスワードは 一時ファイル（本人だけ 読める）で 渡す。コマンドの 引数に 出すと ほかから 見える
    with tempfile.NamedTemporaryFile("w", suffix=".cnf", delete=False) as cnf:
        cnf.write("[client]\n")
        cnf.write(f"user={m['user']}\npassword=\"{m['password']}\"\n")
        if m.get("unix_socket"):
            cnf.write(f"socket={m['unix_socket']}\n")
        else:
            cnf.write(f"host={m.get('host', '127.0.0.1')}\nport={int(m.get('port', 3306))}\n")
    os.chmod(cnf.name, 0o600)
    try:
        cmd = [mysqldump_path(), f"--defaults-extra-file={cnf.name}", "--single-transaction", "--no-tablespaces",
               "--default-character-set=utf8mb4", "--hex-blob", "--databases", m["database"]]
        with gzip.open(part, "wb") as gz:
            p = subprocess.run(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
            if p.returncode != 0:
                raise RuntimeError(p.stderr.decode("utf-8", "replace").strip()[-500:])
            gz.write(p.stdout)
        check(part)
        part.rename(final)
        return final
    except BaseException:
        part.unlink(missing_ok=True)
        raise
    finally:
        os.unlink(cnf.name)


def check(path):
    """書き出しが 最後まで 終わって いるか（mysqldump は 最後に「Dump completed」と 書く）"""
    with gzip.open(path, "rb") as f:
        data = f.read()
    tail = data[-300:].decode("utf-8", "replace")
    if len(data) < 200 or "Dump completed" not in tail:
        raise RuntimeError("書き出しが 途中で 終わって います")
    return len(data)


def backups(out_dir):
    out = []
    for p in out_dir.glob("kyouzai_*.sql.gz"):
        m = NAME.match(p.name)
        if m:
            out.append((dt.datetime.strptime(m.group(1) + m.group(2), "%Y-%m-%d%H%M"), p))
    return sorted(out)


def prune(out_dir, now=None):
    """14日より 古い ものを 消す。ただし 新しい 3つは 必ず 残す（何日も 失敗して いても、全部 消えない ように）"""
    now = now or dt.datetime.now()
    items = backups(out_dir)
    keep = {p for _, p in items[-KEEP_MIN:]}
    gone = []
    for t, p in items:
        if p not in keep and now - t > dt.timedelta(days=KEEP_DAYS):
            p.unlink()
            gone.append(p.name)
    for p in out_dir.glob("*.part"):                    # 前に 失敗した 書きかけ
        p.unlink(missing_ok=True)
    return gone


def run_once():
    s = secrets()
    if "mysql" not in s:
        raise SystemExit("secrets.toml に [mysql] が ありません")
    out_dir = dest_dir(s)
    try:
        f = dump(s, out_dir)
        size = f.stat().st_size
        gone = prune(out_dir)
        log(f"OK {f.name}（{size / 1024:,.0f} KB）→ {out_dir}" + (f"／古いものを 消した：{', '.join(gone)}" if gone else ""))
    except Exception as e:
        log(f"失敗：{type(e).__name__}: {e}")
        sys.exit(1)


def install():
    py = Path(sys.executable)
    PLIST.parent.mkdir(parents=True, exist_ok=True)
    LOG.parent.mkdir(parents=True, exist_ok=True)
    PLIST.write_text(f"""<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>{LABEL}</string>
  <key>WorkingDirectory</key><string>{HERE}</string>
  <key>ProgramArguments</key>
  <array><string>{py}</string><string>{HERE / 'backup_mysql.py'}</string></array>
  <key>EnvironmentVariables</key>
  <dict><key>PATH</key><string>/usr/local/bin:/opt/homebrew/bin:/usr/bin:/bin</string><key>LANG</key><string>ja_JP.UTF-8</string></dict>
  <key>StartCalendarInterval</key><dict><key>Hour</key><integer>3</integer><key>Minute</key><integer>30</integer></dict>
  <key>StandardOutPath</key><string>{LOG.parent / 'backup.out.log'}</string>
  <key>StandardErrorPath</key><string>{LOG.parent / 'backup.err.log'}</string>
</dict>
</plist>
""", encoding="utf-8")
    uid = os.getuid()
    subprocess.run(["launchctl", "bootout", f"gui/{uid}/{LABEL}"], capture_output=True)
    r = subprocess.run(["launchctl", "bootstrap", f"gui/{uid}", str(PLIST)], capture_output=True, text=True)
    if r.returncode != 0:
        raise SystemExit(f"登録できませんでした：{r.stderr.strip()}")
    print("毎日 3:30 に 自動で バックアップ するように 登録しました。ためしに 今 1回 動かします…")
    subprocess.run(["launchctl", "kickstart", f"gui/{uid}/{LABEL}"])
    print(f"数秒後に 結果を 確かめて ください：tail -3 {LOG}")


def uninstall():
    subprocess.run(["launchctl", "bootout", f"gui/{os.getuid()}/{LABEL}"], capture_output=True)
    PLIST.unlink(missing_ok=True)
    print("自動の バックアップを やめました（今 ある バックアップは そのまま）")


def show():
    out_dir = dest_dir(secrets())
    items = backups(out_dir)
    print(f"{out_dir}：{len(items)} 個")
    for t, p in items:
        print(f"  {t:%Y-%m-%d %H:%M}  {p.stat().st_size / 1024:>8,.0f} KB  {p.name}")


if __name__ == "__main__":
    if "--install" in sys.argv:
        install()
    elif "--uninstall" in sys.argv:
        uninstall()
    elif "--list" in sys.argv:
        show()
    else:
        run_once()
