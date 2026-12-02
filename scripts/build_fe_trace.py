"""基本情報 科目B「トレース練習」の データを 作る（web/fe/trace.js）。
擬似言語（IPA の 書き方）の 小さな 実行器で 実際に 動かして、★の 行を 実行した 直後の 変数の 値を 記録する。
答えは 手で 書かずに、すべて この実行器が 計算する（まちがいを 入れないため）。

  python3 scripts/build_fe_trace.py        → web/fe/trace.js を 書きなおす

問題を 足すときは 下の ITEMS に 足す。
- code：擬似言語。トレースする 行の 終わりに /* ★ */ を つける（その行を 実行した 直後の 値を 表に する）
- call：呼び出し（例 sum({4, 7, 2, 5})）。watch：表の 列（変数や data[i] のような 式）
- given：はじめから 答えを 見せる 列（ループの 変数など）。rows：表の 行数の 上限
- kind："trace"（表を 埋める）／"read"（読み方ドリル：結果だけ 答える）"""
import json
import re
from pathlib import Path

OUT = Path(__file__).resolve().parent.parent / "web" / "fe" / "trace.js"


# ---------------------------------------------------------------- 実行器
class Arr:
    """要素番号が 1 から 始まる 配列"""
    def __init__(self, xs):
        self.xs = list(xs)

    def __getitem__(self, i):
        if not 1 <= i <= len(self.xs):
            raise IndexError(f"要素番号 {i} は 範囲外")
        return self.xs[i - 1]

    def __setitem__(self, i, v):
        if not 1 <= i <= len(self.xs):
            raise IndexError(f"要素番号 {i} は 範囲外")
        self.xs[i - 1] = v

    def __len__(self):
        return len(self.xs)

    def __repr__(self):
        return "{" + ", ".join(show(x) for x in self.xs) + "}"


def show(v):
    if v is None:
        return "未定義"
    if v is True:
        return "true"
    if v is False:
        return "false"
    if isinstance(v, float) and v.is_integer():
        return str(int(v))
    return str(v)


def py(e):
    """擬似言語の 式 → Python の 式"""
    e = re.sub(r"([A-Za-z_]\w*)の要素数", r"len(\1)", e)
    for a, b in (("＋", "+"), ("−", "-"), ("×", "*"), ("÷", "//"), ("≠", "!="), ("≦", "<="), ("≧", ">="), ("＜", "<"), ("＞", ">"), ("＝", "==")):
        e = e.replace(a, b)
    e = re.sub(r"\bmod\b", "%", e)
    e = e.replace("{", "Arr([").replace("}", "])").replace("未定義", "None")
    e = re.sub(r"\btrue\b", "True", e)
    e = re.sub(r"\bfalse\b", "False", e)
    return e


class Ret(Exception):
    def __init__(self, v):
        self.v = v


DECL = re.compile(r"^(大域:\s*)?(整数型|実数型|文字列型|論理型)(の配列)?:\s*(.+)$")
FOR = re.compile(r"^for \((\w+) を (.+?) から (.+?) まで (.+?) ずつ(増やす|減らす)\)$")


def split_top(s, sep=","):
    out, depth, cur = [], 0, ""
    for ch in s:
        if ch in "({[":
            depth += 1
        elif ch in ")}]":
            depth -= 1
        if ch == sep and depth == 0:
            out.append(cur)
            cur = ""
        else:
            cur += ch
    return out + [cur]


def cond_of(t):
    a, b = t.index("("), t.rindex(")")
    return t[a + 1:b]


class Prog:
    def __init__(self, code):
        self.lines, self.marks = [], set()          # (行番号, 実行する 文)・コメントだけの ★の 行
        for n, raw in enumerate(code.split("\n"), 1):
            t = re.sub(r"/\*.*?\*/", "", raw).strip()
            if not t and "/*" in raw:
                self.marks.add(n)
            self.lines.append((n, t))
        self.funcs, self.globals, self.gnames = {}, {}, set()
        self.watch, self.at, self.rows, self.steps = [], set(), [], 0
        i = 0
        while i < len(self.lines):
            n, t = self.lines[i]
            if t.startswith("○"):
                m = re.match(r"^○(?:(.+?):\s*)?(\w+)\((.*)\)$", t)
                name, params = m.group(2), [p.split(":")[-1].strip() for p in split_top(m.group(3)) if p.strip()]
                body, i = self.block(i + 1, ["○"])
                self.funcs[name] = (params, body)
            elif t.startswith("大域"):
                self.gnames |= set(self.decl_names(t))
                self.exec_stmt(("decl", n, t), self.globals)
                i += 1
            else:
                i += 1

    def decl_names(self, t):
        m = DECL.match(t)
        left = m.group(4).split("←")[0]
        return [x.strip() for x in left.split(",") if x.strip()]

    def block(self, i, enders):
        out = []
        while i < len(self.lines):
            n, t = self.lines[i]
            if not t:
                if n in self.marks:
                    out.append(("mark", n))      # コメントだけの 行：そこまで 来た 時点の 値を 記録
                i += 1
                continue
            if any(t == e or t.startswith(e + " ") or t.startswith(e + "(") or (e == "○" and t.startswith("○")) for e in enders):
                return out, i
            if t.startswith("if ("):
                br = []
                body, i = self.block(i + 1, ["elseif", "else", "endif"])
                br.append((cond_of(t), body, n))
                while True:
                    n2, t2 = self.lines[i]
                    if t2.startswith("elseif"):
                        body, i = self.block(i + 1, ["elseif", "else", "endif"])
                        br.append((cond_of(t2), body, n2))
                    elif t2 == "else":
                        body, i = self.block(i + 1, ["endif"])
                        br.append((None, body, n2))
                    else:
                        i += 1
                        break
                out.append(("if", n, br))
            elif t.startswith("while ("):
                body, i = self.block(i + 1, ["endwhile"])
                out.append(("while", n, cond_of(t), body))
                i += 1
            elif t == "do":
                body, i = self.block(i + 1, ["while"])
                out.append(("do", n, cond_of(self.lines[i][1]), body, self.lines[i][0]))
                i += 1
            elif t.startswith("for ("):
                m = FOR.match(t)
                body, i = self.block(i + 1, ["endfor"])
                out.append(("for", n, m.groups(), body))
                i += 1
            elif t.startswith("return"):
                out.append(("return", n, t[6:].strip()))
                i += 1
            elif DECL.match(t):
                out.append(("decl", n, t))
                i += 1
            elif "←" in t:
                a, b = t.split("←", 1)
                out.append(("set", n, a.strip(), b.strip()))
                i += 1
            else:
                out.append(("expr", n, t))
                i += 1
        return out, i

    # ---- 実行 ----
    def ev(self, e, env):
        g = {"Arr": Arr, "len": len, "__builtins__": {}}
        g.update(self.globals)
        g.update({k: self.callable(k) for k in self.funcs})
        return eval(py(e), g, env)

    def assign(self, target, v, env):
        m = re.match(r"^(\w+)\[(.+)\]$", target)
        if m:
            arr = env[m.group(1)] if m.group(1) in env else self.globals[m.group(1)]
            arr[self.ev(m.group(2), env)] = v
        elif target in env or target not in self.gnames:
            env[target] = v
        else:
            self.globals[target] = v

    def callable(self, name):
        return lambda *a: self.call(name, list(a))

    def call(self, name, args):
        params, body = self.funcs[name]
        env = dict(zip(params, args))
        try:
            self.run_block(body, env)
        except Ret as r:
            return r.v
        return None

    def run_block(self, body, env):
        for st in body:
            self.exec_stmt(st, env)

    def tick(self, n, env):
        self.steps += 1
        if self.steps > 20000:
            raise RuntimeError("終わらない")
        if n in self.at:
            row = []
            for w in self.watch:
                try:
                    row.append(show(self.ev(w, env)))
                except Exception:
                    row.append("未定義")
            self.rows.append({"line": n, "vals": row})

    def exec_stmt(self, st, env):
        k, n = st[0], st[1]
        if k == "decl":
            m = DECL.match(st[2])
            rest = m.group(4)
            if "←" in rest:
                left, right = rest.split("←", 1)
                for name in [x.strip() for x in left.split(",")]:
                    v = self.ev(right.strip(), env)
                    env[name] = Arr(v.xs) if isinstance(v, Arr) else v
            else:
                for name in [x.strip() for x in rest.split(",")]:
                    env[name] = None
        elif k == "set":
            v = self.ev(st[3], env)
            self.assign(st[2], Arr(v.xs) if isinstance(v, Arr) else v, env)
        elif k == "expr":
            self.ev(st[2], env)
        elif k == "mark":
            pass
        elif k == "return":
            v = self.ev(st[2], env) if st[2] else None
            self.tick(n, env)
            raise Ret(v)
        elif k == "if":
            for cond, body, n2 in st[2]:
                if cond is None or self.ev(cond, env):
                    self.run_block(body, env)
                    break
        elif k == "while":
            while self.ev(st[2], env):
                self.tick(n, env)
                self.run_block(st[3], env)
        elif k == "do":
            while True:
                self.run_block(st[3], env)
                self.tick(st[4], env)
                if not self.ev(st[2], env):
                    break
        elif k == "for":
            var, a, b, c, way = st[2]
            env[var] = self.ev(a, env)
            while (env[var] <= self.ev(b, env)) if way == "増やす" else (env[var] >= self.ev(b, env)):
                self.tick(n, env)
                self.run_block(st[3], env)
                env[var] = env[var] + self.ev(c, env) if way == "増やす" else env[var] - self.ev(c, env)
            return
        if k not in ("return", "while", "do"):
            self.tick(n, env)

    def trace(self, call, watch, at):
        self.watch, self.at, self.rows, self.steps = watch, set(at), [], 0
        result = self.ev(call, {})
        return self.rows, result


# ---------------------------------------------------------------- 問題
ITEMS = [
    dict(id="TR01", kind="trace", level=1, title="配列の 合計",
         desc="関数 sum は、整数型の配列 data の 要素の 合計を 返す。",
         code="""○整数型: sum(整数型の配列: data)
  整数型: total ← 0
  整数型: i
  for (i を 1 から dataの要素数 まで 1 ずつ増やす)
    total ← total ＋ data[i]    /* ★ */
  endfor
  return total""", call="sum({4, 7, 2, 5})", watch=["i", "data[i]", "total"], given=["i", "data[i]"],
         explain="★の 行を 通るたびに、total に data[i] が 足されていく。4 → 11 → 13 → 18。ループが 終わったあとの total が 戻り値。"),
    dict(id="TR02", kind="trace", level=1, title="最大値の 位置",
         desc="関数 maxPos は、配列 data の 最大値が 入っている 要素番号を 返す（同じ値が あれば 先のほう）。",
         code="""○整数型: maxPos(整数型の配列: data)
  整数型: p ← 1
  整数型: i
  for (i を 2 から dataの要素数 まで 1 ずつ増やす)
    if (data[i] ＞ data[p])
      p ← i
    endif
    /* ★ ここで 1回分 おわり */
  endfor
  return p""", call="maxPos({3, 8, 5, 8, 9, 1})", watch=["i", "data[i]", "p", "data[p]"], given=["i", "data[i]"], at_comment="★ ここで",
         explain="data[i] が いまの 最大 data[p] より 大きいときだけ p を 更新する。等しいとき（i＝4 の 8）は 更新しない（＞ なので）。最後の p＝5（値 9）。"),
    dict(id="TR03", kind="trace", level=1, title="線形探索",
         desc="関数 find は、配列 data の 先頭から 順に x を さがし、見つかった 要素番号を 返す。見つからなければ −1 を 返す。",
         code="""○整数型: find(整数型の配列: data, 整数型: x)
  整数型: i ← 1
  while (i ≦ dataの要素数)
    if (data[i] ＝ x)
      return i
    endif
    i ← i ＋ 1    /* ★ */
  endwhile
  return −1""", call="find({6, 2, 9, 4, 7}, 4)", watch=["i"], given=[],
         explain="data[1]＝6、data[2]＝2、data[3]＝9 は ちがうので i が 2,3,4 と 増える。data[4]＝4 で 見つかり、4 を 返す（★の 行は 3回 通る）。"),
    dict(id="TR04", kind="trace", level=2, title="二分探索",
         desc="関数 bsearch は、昇順に 並んだ 配列 data から x を 二分探索で さがし、要素番号を 返す（なければ −1）。",
         code="""○整数型: bsearch(整数型の配列: data, 整数型: x)
  整数型: lo ← 1
  整数型: hi ← dataの要素数
  整数型: mid
  while (lo ≦ hi)
    mid ← (lo ＋ hi) ÷ 2
    if (data[mid] ＝ x)
      return mid
    elseif (data[mid] ＜ x)
      lo ← mid ＋ 1
    else
      hi ← mid − 1
    endif
    /* ★ 1回分 おわり */
  endwhile
  return −1""", call="bsearch({2, 5, 8, 12, 16, 23, 38, 56, 72, 91}, 23)", watch=["lo", "hi", "mid", "data[mid]"], given=[], at_comment="★ 1回分",
         explain="÷ は 整数の 商（小数点以下 切り捨て）。1回目 mid＝(1＋10)÷2＝5、data[5]＝16 ＜ 23 なので lo＝6。2回目 mid＝(6＋10)÷2＝8、data[8]＝56 ＞ 23 なので hi＝7。3回目 mid＝(6＋7)÷2＝6、data[6]＝23 で 見つかる。"),
    dict(id="TR05", kind="trace", level=2, title="バブルソート（1回目の 走査）",
         desc="関数 bubble は、配列 data の 隣どうしを 比べて、前が 大きければ 入れ替える 走査を 1回 行い、入れ替えた 回数を 返す。",
         code="""○整数型: bubble(整数型の配列: data)
  整数型: i, tmp
  整数型: cnt ← 0
  for (i を 1 から dataの要素数 − 1 まで 1 ずつ増やす)
    if (data[i] ＞ data[i ＋ 1])
      tmp ← data[i]
      data[i] ← data[i ＋ 1]
      data[i ＋ 1] ← tmp
      cnt ← cnt ＋ 1
    endif
    /* ★ */
  endfor
  return cnt""", call="bubble({5, 3, 8, 1, 4})", watch=["i", "data", "cnt"], given=["i"], at_comment="★",
         explain="1回の 走査で、いちばん 大きい 8 が 右端まで 移動する。{5,3,8,1,4} → {3,5,8,1,4} → そのまま → {3,5,1,8,4} → {3,5,1,4,8}。入れ替えは 3回。"),
    dict(id="TR06", kind="trace", level=2, title="選択ソート",
         desc="手続 selSort は、未整列の 部分から 最小値を 選んで 先頭と 入れ替える ことを くり返し、配列 data を 昇順に する。",
         code="""○整数型の配列: selSort(整数型の配列: data)
  整数型: i, j, m, tmp
  for (i を 1 から dataの要素数 − 1 まで 1 ずつ増やす)
    m ← i
    for (j を i ＋ 1 から dataの要素数 まで 1 ずつ増やす)
      if (data[j] ＜ data[m])
        m ← j
      endif
    endfor
    tmp ← data[i]
    data[i] ← data[m]
    data[m] ← tmp    /* ★ */
  endfor
  return data""", call="selSort({7, 4, 9, 2, 5})", watch=["i", "m", "data"], given=["i"],
         explain="i 回目は、data[i]〜末尾の 最小値の 位置 m を 探して data[i] と 入れ替える。1回目 最小 2（m＝4）→ {2,4,9,7,5}、2回目 最小 4（m＝2、自分自身）、3回目 最小 5（m＝5）→ {2,4,5,7,9}、4回目 そのまま。"),
    dict(id="TR07", kind="trace", level=2, title="挿入ソート",
         desc="手続 insSort は、2番目以降の 要素を、整列ずみの 前の 部分の 正しい 位置に 差し込んで、配列 data を 昇順に する。",
         code="""○整数型の配列: insSort(整数型の配列: data)
  整数型: i, j, x
  for (i を 2 から dataの要素数 まで 1 ずつ増やす)
    x ← data[i]
    j ← i − 1
    while ((j ≧ 1) and (data[j] ＞ x))
      data[j ＋ 1] ← data[j]
      j ← j − 1
    endwhile
    data[j ＋ 1] ← x    /* ★ */
  endfor
  return data""", call="insSort({6, 3, 8, 2})", watch=["i", "x", "j", "data"], given=["i", "x"],
         explain="x より 大きい 要素を 1つずつ 右へ ずらし、空いた 位置（j＋1）に x を 入れる。j は「x より 小さい（以下の）要素の 位置」で 止まる。i＝4 の x＝2 は 先頭まで 進むので j＝0。"),
    dict(id="TR08", kind="trace", level=1, title="ユークリッドの 互除法",
         desc="関数 gcd は、2つの 正の整数 a, b の 最大公約数を 返す。",
         code="""○整数型: gcd(整数型: a, 整数型: b)
  整数型: r
  while (b ≠ 0)
    r ← a mod b
    a ← b
    b ← r    /* ★ */
  endwhile
  return a""", call="gcd(84, 36)", watch=["a", "b", "r"], given=[],
         explain="a を b で 割った 余り r を 求め、(a, b) を (b, r) に 置きかえる。84 mod 36＝12 → (36, 12)、36 mod 12＝0 → (12, 0)。b＝0 に なったときの a＝12 が 最大公約数。"),
    dict(id="TR09", kind="trace", level=1, title="10進数を 2進数の 各けたへ",
         desc="手続 toBin は、正の整数 n を 2進数に したときの 各けたを、下の けたから 順に 配列 bits に 入れ、けた数を 返す。",
         code="""○整数型: toBin(整数型: n)
  整数型の配列: bits ← {0, 0, 0, 0, 0, 0, 0, 0}
  整数型: k ← 0
  while (n ＞ 0)
    k ← k ＋ 1
    bits[k] ← n mod 2
    n ← n ÷ 2    /* ★ */
  endwhile
  return k""", call="toBin(22)", watch=["k", "bits[k]", "n"], given=["k"],
         explain="2で 割った 余りが 下の けたから 順に 出てくる。22 → 余り0・商11 → 余り1・商5 → 余り1・商2 → 余り0・商1 → 余り1・商0。下から 0,1,1,0,1 なので 22＝10110（2進）、けた数は 5。"),
    dict(id="TR10", kind="trace", level=1, title="各けたの 和",
         desc="関数 digitSum は、正の整数 n の 10進数の 各けたの 数字の 和を 返す。",
         code="""○整数型: digitSum(整数型: n)
  整数型: s ← 0
  while (n ＞ 0)
    s ← s ＋ (n mod 10)
    n ← n ÷ 10    /* ★ */
  endwhile
  return s""", call="digitSum(4096)", watch=["s", "n"], given=[],
         explain="n mod 10 で いちばん 下の けた、n ÷ 10 で 下の けたを 取りのぞく。6 → 9 → 0 → 4 の 順に 足して 19。"),
    dict(id="TR11", kind="trace", level=2, title="素数の 判定",
         desc="関数 isPrime は、2 以上の 整数 n が 素数なら true、そうでなければ false を 返す。",
         code="""○論理型: isPrime(整数型: n)
  整数型: d ← 2
  while (d × d ≦ n)
    if (n mod d ＝ 0)
      return false
    endif
    d ← d ＋ 1    /* ★ */
  endwhile
  return true""", call="isPrime(91)", watch=["d", "d × d"], given=[],
         explain="√n まで（d×d ≦ n の あいだ）割り切れるか 調べれば よい。91 は 2,3,4,5,6 では 割り切れず（★を 5回 通る）、d＝7 で 91 mod 7＝0 なので false。91＝7×13。"),
    dict(id="TR12", kind="trace", level=1, title="フィボナッチ数",
         desc="関数 fib は、フィボナッチ数列（1, 1, 2, 3, 5, …）の n 番目を 返す（n ≧ 3）。",
         code="""○整数型: fib(整数型: n)
  整数型: a ← 1
  整数型: b ← 1
  整数型: i, t
  for (i を 3 から n まで 1 ずつ増やす)
    t ← a ＋ b
    a ← b
    b ← t    /* ★ */
  endfor
  return b""", call="fib(7)", watch=["i", "a", "b"], given=["i"],
         explain="a, b に「1つ前・いま」の 2つを 持って、t＝a＋b で 次を 作り、1つずつ ずらす。i＝7 のとき b＝13。"),
    dict(id="TR13", kind="trace", level=2, title="2つの 整列ずみ配列の 併合（マージ）",
         desc="関数 merge は、昇順の 配列 a, b を、昇順を 保って 1つの 配列 c に まとめて 返す。",
         code="""○整数型の配列: merge(整数型の配列: a, 整数型の配列: b)
  整数型の配列: c ← {0, 0, 0, 0, 0, 0, 0}
  整数型: i ← 1
  整数型: j ← 1
  整数型: k ← 1
  while ((i ≦ aの要素数) and (j ≦ bの要素数))
    if (a[i] ≦ b[j])
      c[k] ← a[i]
      i ← i ＋ 1
    else
      c[k] ← b[j]
      j ← j ＋ 1
    endif
    k ← k ＋ 1    /* ★ */
  endwhile
  while (i ≦ aの要素数)
    c[k] ← a[i]
    i ← i ＋ 1
    k ← k ＋ 1
  endwhile
  while (j ≦ bの要素数)
    c[k] ← b[j]
    j ← j ＋ 1
    k ← k ＋ 1
  endwhile
  return c""", call="merge({2, 6, 9}, {1, 3, 7, 10})", watch=["i", "j", "c[k − 1]"], given=[],
         explain="a[i] と b[j] の 小さいほうを c に 入れ、入れたほうの 番号だけ 進める。どちらかが 終わったら、残りを そのまま 後ろに つなぐ（ここでは 10）。"),
    dict(id="TR14", kind="trace", level=2, title="スタック（配列で 作る）",
         desc="大域の 配列 stack と、いちばん上の 位置 top で スタックを 作る。push は 積む、pop は 取り出す。関数 run は 操作を 順に 行う。",
         code="""大域: 整数型の配列: stack ← {0, 0, 0, 0, 0}
大域: 整数型: top ← 0
○push(整数型: x)
  top ← top ＋ 1
  stack[top] ← x
○整数型: pop()
  整数型: x ← stack[top]
  top ← top − 1
  return x
○整数型: run()
  整数型: v ← 0
  push(5)    /* ★ */
  push(3)    /* ★ */
  v ← v ＋ pop()    /* ★ */
  push(8)    /* ★ */
  push(2)    /* ★ */
  v ← v × 10 ＋ pop()    /* ★ */
  v ← v × 10 ＋ pop()    /* ★ */
  return v""", call="run()", watch=["top", "v"], given=[],
         explain="スタックは 後に 入れたものから 出る（LIFO）。5,3 を 積み、pop で 3。8,2 を 積んで pop で 2、次の pop で 8。v は 3 → 32 → 328。top は 取り出しても 配列の 中身は 消さない（位置だけ 下げる）。"),
    dict(id="TR15", kind="trace", level=3, title="キュー（環状バッファ）",
         desc="大域の 配列 q（要素数 4）を 環状に 使う キュー。head は 次に 取り出す 位置、tail は 次に 入れる 位置、n は 個数。",
         code="""大域: 整数型の配列: q ← {0, 0, 0, 0}
大域: 整数型: head ← 1
大域: 整数型: tail ← 1
大域: 整数型: n ← 0
○enq(整数型: x)
  q[tail] ← x
  tail ← tail mod 4 ＋ 1
  n ← n ＋ 1
○整数型: deq()
  整数型: x ← q[head]
  head ← head mod 4 ＋ 1
  n ← n − 1
  return x
○整数型: run()
  整数型: s ← 0
  enq(1)
  enq(2)
  enq(3)    /* ★ */
  s ← s ＋ deq()    /* ★ */
  enq(4)
  enq(5)    /* ★ */
  s ← s ＋ deq() × 10    /* ★ */
  enq(6)    /* ★ */
  return s""", call="run()", watch=["head", "tail", "n", "s"], given=[],
         explain="「位置 mod 4 ＋ 1」で 4 の 次が 1 に もどる（環状）。5 を 入れた あと tail は 4→1→2 と 回る。キューは 先に 入れたものから 出る（FIFO）ので、取り出すのは 1、次に 2。s＝1＋2×10＝21。"),
    dict(id="TR16", kind="trace", level=2, title="二重ループ（九九の 一部）",
         desc="関数 count は、1〜n の 整数 i, j の 組（i ≦ j）で、i × j が 偶数に なる 組の 数を 返す。",
         code="""○整数型: count(整数型: n)
  整数型: i, j
  整数型: c ← 0
  for (i を 1 から n まで 1 ずつ増やす)
    for (j を i から n まで 1 ずつ増やす)
      if ((i × j) mod 2 ＝ 0)
        c ← c ＋ 1
      endif
    endfor
    /* ★ i の 1回分 おわり */
  endfor
  return c""", call="count(4)", watch=["i", "c"], given=["i"], at_comment="★ i の",
         explain="i＝1：j＝1〜4 で 偶数は 1×2, 1×4 の 2組。i＝2：j＝2〜4 は すべて 偶数で 3組（計5）。i＝3：3×4 の 1組（計6）。i＝4：4×4 の 1組（計7）。"),
    dict(id="TR17", kind="trace", level=2, title="配列を 逆順に する",
         desc="手続 reverse は、配列 data の 要素の 並びを、両端から 入れ替えて 逆順に する。",
         code="""○整数型の配列: reverse(整数型の配列: data)
  整数型: l ← 1
  整数型: r ← dataの要素数
  整数型: t
  while (l ＜ r)
    t ← data[l]
    data[l] ← data[r]
    data[r] ← t
    l ← l ＋ 1
    r ← r − 1    /* ★ */
  endwhile
  return data""", call="reverse({1, 2, 3, 4, 5, 6, 7})", watch=["l", "r", "data"], given=[],
         explain="両端（l と r）を 入れ替えて、内側へ 1つずつ 進む。l ＜ r の あいだ 続けるので、要素数 7 なら 3回（真ん中の 4 は そのまま）。"),
    dict(id="TR18", kind="trace", level=3, title="再帰（階乗）",
         desc="関数 fact は、n の 階乗（n! ＝ 1×2×…×n）を 再帰で 求める。★は 戻る 直前。",
         code="""○整数型: fact(整数型: n)
  if (n ≦ 1)
    return 1    /* ★ */
  endif
  return n × fact(n − 1)    /* ★ */""", call="fact(5)", watch=["n"], given=[],
         explain="fact(5) は fact(4) を、fact(4) は fact(3) を…と 呼び、fact(1) が 最初に 1 を 返す（★の 行が 最初に 通るのは n＝1）。そこから 2, 6, 24, 120 と 戻っていく。呼び出しの 逆順に 戻るのが 再帰の ポイント。"),
    # ---- 読み方ドリル（結果だけ 答える）----
    dict(id="RD01", kind="read", level=1, title="÷ と mod",
         desc="次の 関数 f(17, 5) の 戻り値は？（÷ は 整数の 商）",
         code="""○整数型: f(整数型: a, 整数型: b)
  return (a ÷ b) × 10 ＋ a mod b""", call="f(17, 5)",
         explain="17 ÷ 5 ＝ 3（商）、17 mod 5 ＝ 2（余り）。3 × 10 ＋ 2 ＝ 32。mod は × と 同じく ＋ より 先に 計算する。"),
    dict(id="RD02", kind="read", level=1, title="配列の 要素番号は 1 から",
         desc="次の 関数 g() の 戻り値は？",
         code="""○整数型: g()
  整数型の配列: a ← {10, 20, 30, 40}
  return a[2] ＋ a[aの要素数]""", call="g()",
         explain="擬似言語の 配列は 要素番号が 1 から。a[2]＝20、aの要素数＝4 なので a[4]＝40。合計 60。"),
    dict(id="RD03", kind="read", level=1, title="do-while は 少なくとも 1回",
         desc="次の 関数 h(10) の 戻り値は？",
         code="""○整数型: h(整数型: n)
  整数型: c ← 0
  do
    c ← c ＋ 1
    n ← n ＋ 1
  while (n ＜ 5)
  return c""", call="h(10)",
         explain="do … while は、先に 中身を 実行してから 条件を 調べる。n＝10 で 条件 n ＜ 5 は 最初から 偽だが、1回は 実行するので c＝1。while (…) … endwhile なら 0回。"),
    dict(id="RD04", kind="read", level=1, title="減らしていく for",
         desc="次の 関数 k() の 戻り値は？",
         code="""○整数型: k()
  整数型: i
  整数型: s ← 0
  for (i を 10 から 1 まで 3 ずつ減らす)
    s ← s ＋ i
  endfor
  return s""", call="k()",
         explain="i は 10, 7, 4, 1 と 3ずつ 減る（1 まで 含む）。10＋7＋4＋1＝22。"),
    dict(id="RD05", kind="read", level=2, title="elseif の 順番",
         desc="次の 関数 grade(75) の 戻り値は？",
         code="""○整数型: grade(整数型: p)
  if (p ≧ 90)
    return 5
  elseif (p ≧ 70)
    return 4
  elseif (p ≧ 50)
    return 3
  else
    return 1
  endif""", call="grade(75)",
         explain="上から 順に 調べ、最初に 真に なった ところだけ 実行する。75 ≧ 90 は 偽、75 ≧ 70 は 真なので 4。"),
    dict(id="RD06", kind="read", level=2, title="and と or",
         desc="次の 関数 chk(2024) の 戻り値は？（うるう年の 判定）",
         code="""○論理型: chk(整数型: y)
  return ((y mod 4 ＝ 0) and (y mod 100 ≠ 0)) or (y mod 400 ＝ 0)""", call="chk(2024)",
         explain="2024 mod 4 ＝ 0（真）かつ 2024 mod 100 ＝ 24 ≠ 0（真）なので、左の かっこが 真。or なので 全体も 真 → true。"),
    dict(id="RD07", kind="read", level=2, title="while の 回数",
         desc="次の 関数 m(100) の 戻り値は？",
         code="""○整数型: m(整数型: n)
  整数型: c ← 0
  while (n ＞ 1)
    n ← n ÷ 3
    c ← c ＋ 1
  endwhile
  return c""", call="m(100)",
         explain="100 → 33 → 11 → 3 → 1 と 4回 割ると n ＞ 1 が 偽に なる。c＝4。"),
    dict(id="RD08", kind="read", level=3, title="再帰の 呼び出し",
         desc="次の 関数 r(4) の 戻り値は？",
         code="""○整数型: r(整数型: n)
  if (n ＝ 0)
    return 0
  endif
  return n ＋ r(n − 2)""", call="r(4)",
         explain="r(4) ＝ 4 ＋ r(2)、r(2) ＝ 2 ＋ r(0)、r(0) ＝ 0。戻りながら 足すと 2、6。"),
]


def build():
    out = []
    for it in ITEMS:
        p = Prog(it["code"])
        code_lines = it["code"].split("\n")
        mark = it.get("at_comment", "★")
        at = [n for n, raw in enumerate(code_lines, 1) if "/*" in raw and mark in raw]
        if it["kind"] == "trace":
            rows, res = p.trace(it["call"], it["watch"], at)
            # コメントだけの 行（★ ここで 1回分 おわり）は、その直前の 文の 行で 記録される → 行番号を そろえる
            if not rows:
                raise SystemExit(f"{it['id']}：★の 行を 通りませんでした")
        else:
            rows, res = p.trace(it["call"], [], [])
        rec = {k: it[k] for k in ("id", "kind", "level", "title", "desc", "code", "call", "explain")}
        rec["result"] = show(res)
        if it["kind"] == "trace":
            rec.update(watch=it["watch"], given=it.get("given", []), at=at, rows=rows[:12])
        out.append(rec)
        print(f"{it['id']} {it['title']}：結果 {show(res)}、表 {len(rows)}行")
    OUT.write_text("/* 基本情報 科目B「トレース練習」。scripts/build_fe_trace.py で 作る（擬似言語を 実際に 動かして 答えを 出している）。手で 直さない */\n"
                   "window.FE_TRACE = " + json.dumps(out, ensure_ascii=False) + ";\n", encoding="utf-8")


if __name__ == "__main__":
    build()
