"""教材の 家族アカウント：招待コード・新規登録・家族メンバーの 管理・家族の ログインID の 変更。

- 招待コードを 作る・見る・取り消すのは システム管理者だけ（家族の 管理者には させない）
- 新規登録は 招待コードが ある 人だけ（だれでも 登録できる 形には しない：AI の 回数と 費用を 守る）
- 登録は 1つの まとまり（トランザクション）で：とちゅうで 失敗したら 何も 作らず、コードも 使わない
- メンバーの 追加・編集・停止・PIN の 再設定・管理者の 付け外し・ログインID の 変更は 家族の 管理者だけ
- 最後の 家族の 管理者は 停止・降格 できない（だれも 設定を 変えられなく なる 事故を ふせぐ）
- さわる 表は 家族・利用者・役割・端末・招待 だけ。家計簿・買い物（アプリのパスワード・アプリの端末）には さわらない
"""
import hmac
import re
import secrets
import threading
from datetime import date
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel

from . import apps, config, db, security
from .main import Session, _ip, _set_cookie, need_profile

router = APIRouter()

INVITE_DAYS = 7
ADMIN = "家族の管理者"
SYSADMIN = "システム管理者"
LOGIN_RE = re.compile(r"^[a-z0-9][a-z0-9._-]{2,31}$")      # 半角の 英小文字・数字・. _ -（3〜32文字）
_ADMIN_LOCK = threading.Lock()                             # 管理者の 数が かわる 操作を 1つずつ（サーバーは 1つの プロセス）
REVOKED = "-"                                              # 取り消した 招待の「使った家族ID」


def _roles(s):
    return s.family.roles(s.profile["利用者ID"]) if s.profile else set()


def _need_pin(s):
    """管理の 操作は、PIN を 決めた 大人だけ（PIN が ないと、端末を さわれる だれでも 操作 できて しまう）"""
    if not s.profile["PIN"]:
        raise HTTPException(403, "先に あなたの PIN を 決めてね（設定の 画面か はじめの 設定から）。")


def need_sysadmin(s: Session = Depends(need_profile)):
    if s.profile["種類"] != "大人" or SYSADMIN not in _roles(s):     # 子どもに まちがって 役割が 付いて いても できない
        raise HTTPException(403, "システム管理者だけが できます。")
    _need_pin(s)
    return s


def need_family_admin(s: Session = Depends(need_profile)):
    r = _roles(s)
    if s.profile["種類"] != "大人" or (ADMIN not in r and SYSADMIN not in r):
        raise HTTPException(403, "家族の 管理者だけが できます。おうちの人に たのんでね。")
    _need_pin(s)
    return s


def _not_sysadmin(s, pid, what):
    """システム管理者の プロフィールは、本人 いがいは 変えられない（PIN を 決めなおして 入り、招待を 作る ことを ふせぐ）"""
    if pid != s.profile["利用者ID"] and SYSADMIN in s.family.roles(pid):
        raise HTTPException(403, f"システム管理者の {what}は 本人だけが 変えられます。")


def _name(text, label, most=30):
    t = security.norm(text)
    if not t:
        raise HTTPException(400, f"{label}を 入れてね。")
    if len(t) > most:
        raise HTTPException(400, f"{label}は {most}文字までに してね。")
    return t


def _birthday(text):
    t = security.norm(text)
    if not t:
        return ""
    try:
        d = date.fromisoformat(t)
    except ValueError:
        raise HTTPException(400, "誕生日の 形が ちがいます（例：2015-04-01）。")
    if not date(1900, 1, 1) <= d <= date.today():
        raise HTTPException(400, "誕生日を たしかめてね。")
    return d.isoformat()


def _pin(text, required):
    t = security.norm(text)
    if not t:
        if required:
            raise HTTPException(400, "大人は PIN（4けたの 数字）が いります。")
        return ""
    if not security.valid_pin(t):
        raise HTTPException(400, "PIN は 4けたの 数字に してね。")
    return security.hash_secret(t)


def _login_id(text):
    t = security.norm_login(text)
    if not LOGIN_RE.match(t):
        raise HTTPException(400, "ログインID は 半角の 英小文字・数字・「. _ -」で 3〜32文字に してね（はじめは 英数字）。")
    return t


def _password(text):
    if len(security.norm(text)) < 8:
        raise HTTPException(400, "パスワードは 8文字以上に してね。")
    if len(text) > 200:
        raise HTTPException(400, "パスワードが 長すぎます。")
    return text


# ---------------------------------------------------------------------------
# 招待コード（システム管理者だけ）
# ---------------------------------------------------------------------------
def _invite_state(r, now):
    if r["使った家族ID"] == REVOKED:
        return "取り消し"
    if r["使った家族ID"]:
        return "使用済み"
    return "期限切れ" if int(r["有効期限"]) < now else "未使用"


@router.get("/api/invites")
def list_invites(s: Session = Depends(need_sysadmin)):
    now = db.now()
    rows = sorted(db.select("招待", "1 = 1", []), key=lambda r: -int(r["作成日時"]))
    names = {}
    out = []
    for r in rows[:100]:
        used = r["使った家族ID"]
        fam = ""
        if used and used != REVOKED:
            if used not in names:
                info = db.Family(used).info()
                names[used] = info["家族名"] if info else "（なし）"
            fam = names[used]
        maker = db.select("利用者", f"{db.q('利用者ID')} = {db.ph()}", [r["作った人"]])
        st = _invite_state(r, now)
        out.append({"code": r["コード"] if st == "未使用" else r["コード"][:4] + "…", "state": st, "expires": int(r["有効期限"]),
                    "created": int(r["作成日時"]), "by": maker[0]["名前"] if maker else "", "family": fam, "id": r["コード"][:8]})
    return {"invites": out, "days": INVITE_DAYS}


class InviteIn(BaseModel):
    days: int = INVITE_DAYS


@router.post("/api/invites")
def create_invite(body: InviteIn, request: Request, s: Session = Depends(need_sysadmin)):
    days = max(1, min(30, int(body.days or INVITE_DAYS)))
    code = secrets.token_urlsafe(12)                          # 16文字・推測できない
    now = db.now()
    db.insert("招待", {"コード": code, "作った人": s.profile["利用者ID"], "有効期限": now + days * 86400, "使った家族ID": "", "作成日時": now})
    db.log("招待を作る", f"{days}日", family_id=s.family.id, profile_id=s.profile["利用者ID"], device_id=s.device["端末ID"], ip=_ip(request))
    return {"code": code, "expires": now + days * 86400}


class InviteRevokeIn(BaseModel):
    id: str


@router.post("/api/invites/revoke")
def revoke_invite(body: InviteRevokeIn, request: Request, s: Session = Depends(need_sysadmin)):
    """未使用の 招待を 取り消す（id：コードの はじめの 8文字。使用済みは 取り消せない）"""
    hits = [r for r in db.select("招待", f"{db.q('使った家族ID')} = ''", []) if r["コード"][:8] == str(body.id)[:8] and len(str(body.id)) >= 8]
    if len(hits) != 1:
        raise HTTPException(404, "その 招待は 見つからないか、もう 使われて います。")
    db.run(f"UPDATE {db.q('招待')} SET {db.q('使った家族ID')} = {db.ph()} WHERE {db.q('コード')} = {db.ph()} AND {db.q('使った家族ID')} = ''",
           [REVOKED, hits[0]["コード"]])
    db.log("招待を取り消す", hits[0]["コード"][:4], family_id=s.family.id, profile_id=s.profile["利用者ID"], ip=_ip(request))
    return {"ok": True}


# ---------------------------------------------------------------------------
# 新規登録（ログイン不要。招待コードが いる）
# ---------------------------------------------------------------------------
def _find_invite(code):
    """未使用・期限内の 招待（定数時間で 比べる）"""
    code = security.norm(code)
    if not code or len(code) > 64:
        return None
    now = db.now()
    found = None
    for r in db.select("招待", f"{db.q('使った家族ID')} = '' AND {db.q('有効期限')} >= {db.ph()}", [now]):
        if hmac.compare_digest(r["コード"].encode(), code.encode()):
            found = r
    return found


# 登録の まちがいの 数え方：場所（IP）ごとに 5回で 5分。全体は 500回で 15分（ほかの 人の ためしで 正しい 登録が 止まらない ように 大きめ）
REG_ALL_FAILS, REG_ALL_LOCK = 500, 900


def _gate(request):
    ip = _ip(request)
    t = security.login_throttle
    wait = max(t.wait(f"register|ip:{ip}"), t.wait("register|all"))
    if wait:
        raise HTTPException(429, f"まちがいが 続いたので、{wait // 60 + 1}分ほど 待ってから やりなおしてね。")
    return ip


def _reg_fail(ip):
    security.login_throttle.fail(f"register|ip:{ip}")
    security.login_throttle.fail("register|all", REG_ALL_FAILS, REG_ALL_LOCK)


class CheckIn(BaseModel):
    code: str


@router.post("/api/register/check")
def check_invite(body: CheckIn, request: Request):
    ip = _gate(request)
    inv = _find_invite(body.code)
    if not inv:
        _reg_fail(ip)
        raise HTTPException(404, "この 招待コードは 使えません（まちがい・期限切れ・使用済み）。")
    return {"ok": True, "expires": int(inv["有効期限"])}


class RegisterIn(BaseModel):
    code: str
    family_name: str
    login_id: str
    password: str
    adult_name: str


@router.post("/api/register")
def register(body: RegisterIn, request: Request):
    ip = _gate(request)
    fam_name = _name(body.family_name, "家族の 名前", 50)
    login_id = _login_id(body.login_id)
    password = _password(body.password)
    adult = _name(body.adult_name, "おうちの人の 名前")
    inv = _find_invite(body.code)
    if not inv:
        _reg_fail(ip)
        db.log("新規登録", "コードが ちがう", ip=ip)
        raise HTTPException(404, "この 招待コードは 使えません（まちがい・期限切れ・使用済み）。")
    if db.family_by_login(login_id):
        raise HTTPException(409, "その ログインID は もう 使われて います。ほかの ID に してね。")
    token, key = security.new_device_token()
    now = db.now()
    dev_id = db.new_id("d_")
    try:
        with db.tx():                                         # ここから 1つの まとまり（失敗したら 何も 作らない・コードも 使わない）
            fam = db.create_family(fam_name, login_id, security.hash_secret(password))
            pid = fam.add_profile(adult, "大人", legacy_name="")
            fam.add_role(pid, ADMIN)
            n = db.run(f"UPDATE {db.q('招待')} SET {db.q('使った家族ID')} = {db.ph()} "
                       f"WHERE {db.q('コード')} = {db.ph()} AND {db.q('使った家族ID')} = '' AND {db.q('有効期限')} >= {db.ph()}",
                       [fam.id, inv["コード"], now])
            if n != 1:                                        # 同時に だれかが 使った
                raise RuntimeError("invite")
            name = security.norm(request.headers.get("user-agent", ""))[:200]
            db.insert("端末", {"端末ID": dev_id, "家族ID": fam.id, "鍵": key, "端末名": name, "利用者ID": pid, "選んだ日時": now,
                             "最後に使った日時": now, "期限": now + config.DEVICE_DAYS * 86400, "作成日時": now})
    except RuntimeError:
        raise HTTPException(409, "この 招待コードは たった今 使われました。")
    except Exception as e:
        if db.family_by_login(login_id):
            raise HTTPException(409, "その ログインID は もう 使われて います。ほかの ID に してね。")
        print(f"[新規登録] 失敗：{type(e).__name__}: {e}", flush=True)
        raise HTTPException(500, "登録 できませんでした。少し あとで もう一度 ためしてね。")
    security.login_throttle.ok(f"register|ip:{ip}")
    db.log("新規登録", "成功", family_id=fam.id, profile_id=pid, device_id=dev_id, ip=ip)
    resp = JSONResponse({"ok": True})
    _set_cookie(resp, token, config.DEVICE_DAYS * 86400)
    return resp


# ---------------------------------------------------------------------------
# 家族メンバー（見るのは 大人、変えるのは 家族の 管理者）
# ---------------------------------------------------------------------------
def _admins(fam):
    """使用中の 家族の 管理者（システム管理者も ふくむ）"""
    return [p["利用者ID"] for p in fam.profiles() if fam.roles(p["利用者ID"]) & {ADMIN, SYSADMIN}]


def _member(fam, pid, me):
    p = fam.profile(pid)
    r = fam.roles(pid)
    age = None
    try:
        age = apps.age_on(date.fromisoformat(p["誕生日"])) if p["誕生日"] else None
    except ValueError:
        pass
    return {"id": pid, "name": p["名前"], "kind": p["種類"], "birthday": p["誕生日"], "grade": p["学年"], "age": age,
            "pin": bool(p["PIN"]), "state": p["状態"], "admin": bool(r & {ADMIN, SYSADMIN}), "sysadmin": SYSADMIN in r,
            "me": pid == me, "icon": p["アイコン"] or "smile", "color": p["色"] or ""}


@router.get("/api/family")
def family_info(s: Session = Depends(need_profile)):
    if s.profile["種類"] != "大人":
        raise HTTPException(403, "おうちの人に たのんでね。")
    info = s.family.info()
    r = _roles(s)
    return {"family": {"name": info["家族名"], "login_id": info["ログインID"]},
            "admin": bool(r & {ADMIN, SYSADMIN}), "sysadmin": SYSADMIN in r,
            "needsPin": not s.profile["PIN"],
            "members": [_member(s.family, p["利用者ID"], s.profile["利用者ID"]) for p in s.family.profiles(include_paused=True)]}


class MemberIn(BaseModel):
    name: str
    kind: str = "子ども"
    birthday: str = ""
    grade: str = ""
    pin: str = ""


def _same_name_in_family(fam, name, but=""):
    key = security.norm(name).replace(" ", "").replace("\u3000", "")
    return any(p["利用者ID"] != but and security.norm(p["名前"]).replace(" ", "").replace("\u3000", "") == key
               for p in fam.profiles(include_paused=True))


@router.post("/api/members")
def add_member(body: MemberIn, request: Request, s: Session = Depends(need_family_admin)):
    name = _name(body.name, "名前")
    if body.kind not in ("大人", "子ども"):
        raise HTTPException(400, "大人か 子どもを えらんでね。")
    if _same_name_in_family(s.family, name):
        raise HTTPException(409, "同じ 名前の 人が もう います（記録が まざらない ように、少し 変えてね）。")
    if len(s.family.profiles(include_paused=True)) >= 12:
        raise HTTPException(400, "1つの 家族は 12人までです。")
    pin = _pin(body.pin, body.kind == "大人")
    order = len(s.family.profiles(include_paused=True))
    pid = s.family.add_profile(name, body.kind, birthday=_birthday(body.birthday), grade=security.norm(body.grade)[:16], pin_hash=pin, order=order)
    db.log("メンバー追加", body.kind, family_id=s.family.id, profile_id=s.profile["利用者ID"], ip=_ip(request))
    return {"ok": True, "member": _member(s.family, pid, s.profile["利用者ID"])}


class MemberEdit(BaseModel):
    name: Optional[str] = None
    birthday: Optional[str] = None
    grade: Optional[str] = None


def _target(s, pid):
    p = s.family.profile(pid)                                 # ほかの 家族の ID なら None
    if not p:
        raise HTTPException(404, "その人は いないよ。")
    return p


def _update(fam, pid, **cols):
    sets = ", ".join(f"{db.q(k)} = {db.ph()}" for k in cols)
    db.run(f"UPDATE {db.q('利用者')} SET {sets} WHERE {db.q('家族ID')} = {db.ph()} AND {db.q('利用者ID')} = {db.ph()}",
           [*cols.values(), fam.id, pid])


@router.patch("/api/members/{pid}")
def edit_member(pid: str, body: MemberEdit, request: Request, s: Session = Depends(need_family_admin)):
    p = _target(s, pid)
    _not_sysadmin(s, pid, "名前や 誕生日")
    cols = {}
    if body.name is not None:
        name = _name(body.name, "名前")
        if name != p["名前"] and _same_name_in_family(s.family, name, but=pid):
            raise HTTPException(409, "同じ 名前の 人が もう います。")
        cols["名前"] = name
        if not p["元の名前"]:                                  # 名前だけの 前の 記録と つながる ように、はじめの 名前を のこす
            cols["元の名前"] = p["名前"]
    if body.birthday is not None:
        cols["誕生日"] = _birthday(body.birthday)
    if body.grade is not None:
        cols["学年"] = security.norm(body.grade)[:16]
    if cols:
        _update(s.family, pid, **cols)
        db.log("メンバー編集", ",".join(cols), family_id=s.family.id, profile_id=s.profile["利用者ID"], ip=_ip(request))
    return {"ok": True, "member": _member(s.family, pid, s.profile["利用者ID"])}


class StateIn(BaseModel):
    active: bool


@router.post("/api/members/{pid}/state")
def member_state(pid: str, body: StateIn, request: Request, s: Session = Depends(need_family_admin)):
    p = _target(s, pid)
    _not_sysadmin(s, pid, "停止・再開")
    with _ADMIN_LOCK, db.tx():                                 # 「最後の 管理者か」を 見て 変える まで ひと まとまり（同時に 押されても 0人に しない）
        if not body.active:
            if pid in _admins(s.family) and len(_admins(s.family)) <= 1:
                raise HTTPException(400, "最後の 家族の 管理者は 停止 できません（先に ほかの 大人を 管理者に してね）。")
            if pid == s.profile["利用者ID"]:
                raise HTTPException(400, "自分は 停止 できません。ほかの 管理者に たのんでね。")
        _update(s.family, pid, 状態="使用中" if body.active else "停止")
        if not body.active:                                    # 停止した 人を 選んで いる 端末は「だれが使う？」へ
            db.run(f"UPDATE {db.q('端末')} SET {db.q('利用者ID')} = '' WHERE {db.q('家族ID')} = {db.ph()} AND {db.q('利用者ID')} = {db.ph()}",
                   [s.family.id, pid])
    db.log("メンバー" + ("再開" if body.active else "停止"), p["名前"][:20], family_id=s.family.id, profile_id=s.profile["利用者ID"], ip=_ip(request))
    return {"ok": True}


class PinIn(BaseModel):
    pin: str = ""


@router.post("/api/members/{pid}/pin")
def reset_pin(pid: str, body: PinIn, request: Request, s: Session = Depends(need_family_admin)):
    """ほかの 人の PIN を 再設定（家族の 管理者）。大人は 空に できない、子どもは 空で PIN なし"""
    p = _target(s, pid)
    _not_sysadmin(s, pid, "PIN ")
    if pid == s.profile["利用者ID"]:
        raise HTTPException(400, "自分の PIN は「自分の PIN を かえる」から（いまの PIN が いります）。")
    _update(s.family, pid, PIN=_pin(body.pin, p["種類"] == "大人"))
    db.log("PIN再設定", p["名前"][:20], family_id=s.family.id, profile_id=s.profile["利用者ID"], ip=_ip(request))
    return {"ok": True}


class AdminIn(BaseModel):
    on: bool


@router.post("/api/members/{pid}/admin")
def set_admin(pid: str, body: AdminIn, request: Request, s: Session = Depends(need_family_admin)):
    p = _target(s, pid)
    if body.on:
        if p["種類"] != "大人" or p["状態"] != "使用中":
            raise HTTPException(400, "管理者に できるのは 使用中の 大人だけです。")
        if not p["PIN"]:
            raise HTTPException(400, "先に その人の PIN を 決めてね（管理者は PIN が いります）。")
        s.family.add_role(pid, ADMIN)
    else:
        if SYSADMIN in s.family.roles(pid):
            raise HTTPException(400, "システム管理者は ここでは はずせません。")
        with _ADMIN_LOCK, db.tx():
            if pid in _admins(s.family) and len(_admins(s.family)) <= 1:
                raise HTTPException(400, "最後の 家族の 管理者は はずせません。")
            db.run(f"DELETE FROM {db.q('役割')} WHERE {db.q('利用者ID')} = {db.ph()} AND {db.q('役割')} = {db.ph()}", [pid, ADMIN])
    db.log("管理者" + ("にする" if body.on else "をはずす"), p["名前"][:20], family_id=s.family.id, profile_id=s.profile["利用者ID"], ip=_ip(request))
    return {"ok": True}


class MyPinIn(BaseModel):
    old: str = ""
    new: str


@router.post("/api/me/pin")
def my_pin(body: MyPinIn, request: Request, s: Session = Depends(need_profile)):
    """自分の PIN を かえる（大人。いまの PIN が いる。PIN が まだ ない ときは そのまま 決められる）"""
    p = s.profile
    if p["種類"] != "大人":
        raise HTTPException(403, "PIN は おうちの人に かえて もらってね。")
    key = f"pin:{p['利用者ID']}"
    if p["PIN"]:
        wait = security.pin_throttle.wait(key)
        if wait:
            raise HTTPException(429, f"まちがいが 続いたので、{wait // 60 + 1}分ほど 待ってね。")
        if not security.check_secret(p["PIN"], body.old):
            security.pin_throttle.fail(key)
            raise HTTPException(403, "いまの PIN が ちがいます。")
        security.pin_throttle.ok(key)
    _update(s.family, p["利用者ID"], PIN=_pin(body.new, True))
    db.log("自分のPIN変更", "", family_id=s.family.id, profile_id=p["利用者ID"], device_id=s.device["端末ID"], ip=_ip(request))
    return {"ok": True}


class LoginIdIn(BaseModel):
    password: str
    login_id: str


@router.post("/api/family/login-id")
def change_login_id(body: LoginIdIn, request: Request, s: Session = Depends(need_family_admin)):
    """家族の ログインID を かえる（いまの パスワードが いる）。記録は 家族IDで つながって いるので 成績・セーブは そのまま"""
    key = f"pw:{s.family.id}"
    wait = security.pin_throttle.wait(key)
    if wait:
        raise HTTPException(429, f"まちがいが 続いたので、{wait // 60 + 1}分ほど 待ってね。")
    if not security.check_secret(s.family.info()["パスワード"], body.password):
        security.pin_throttle.fail(key)
        raise HTTPException(403, "パスワードが ちがいます。")
    security.pin_throttle.ok(key)
    new = _login_id(body.login_id)
    if new == s.family.info()["ログインID"]:
        return {"ok": True}
    other = db.family_by_login(new)
    if other and other["家族ID"] != s.family.id:
        raise HTTPException(409, "その ログインID は もう 使われて います。")
    try:
        db.run(f"UPDATE {db.q('家族')} SET {db.q('ログインID')} = {db.ph()} WHERE {db.q('家族ID')} = {db.ph()}", [new, s.family.id])
    except Exception:
        raise HTTPException(409, "その ログインID は もう 使われて います。")
    db.log("ログインID変更", "", family_id=s.family.id, profile_id=s.profile["利用者ID"], ip=_ip(request))
    return {"ok": True, "login_id": new}


class FamilyNameIn(BaseModel):
    name: str


@router.post("/api/family/name")
def change_family_name(body: FamilyNameIn, s: Session = Depends(need_family_admin)):
    db.run(f"UPDATE {db.q('家族')} SET {db.q('家族名')} = {db.ph()} WHERE {db.q('家族ID')} = {db.ph()}",
           [_name(body.name, "家族の 名前", 50), s.family.id])
    return {"ok": True}

