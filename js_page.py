"""JavaScript の 画面（web/〇〇）と Python の やりとりを、どの アプリでも 同じ 形に する 小物。

画面 → Python：たのみごと {"type": ..., "nonce": ...}（同じ nonce は 1回だけ 受けとる）
Python → 画面：返事を args の reply に 入れて 返す（reply.nonce で、どの たのみごとの 返事か わかる）"""
import kzctx


def serve(key, value, handle, make_args):
    """value（画面から 来た たのみごと。なければ None）を handle(たのみごと) → 返事の dict で 受けて、
    make_args() で 画面に わたす もの（args）を 作って 返す。返事は args の reply に 入る"""
    ss = kzctx.state()
    done = ss.setdefault(f"{key}_done", set())
    if isinstance(value, dict) and value.get("nonce") and value["nonce"] not in done:
        done.add(value["nonce"])
        try:
            out = handle(value) or {}
        except Exception as e:                       # 画面が 待ちつづけない ように、かならず 返事を する
            import traceback
            print(f"[{key}] たのみごと {value.get('type')} で エラー：", flush=True)
            traceback.print_exc()                    # サーバーの ログに 残す（画面には 短い 文だけ）
            out = {"error": str(e) if isinstance(e, RuntimeError) else f"うまくいかなかったよ（{type(e).__name__}）"}     # RuntimeError は そのまま 見せる 文
        ss[f"{key}_reply"] = {**out, "nonce": value["nonce"]}
    return {**make_args(), "reply": ss.get(f"{key}_reply")}


def pdf_b64(pdf_bytes):
    import base64
    return base64.b64encode(pdf_bytes).decode("ascii") if pdf_bytes else ""
