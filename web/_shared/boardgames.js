/* マス目の ボードゲームの ルールと CPU（オセロ・五目並べ）。ひとり用の ページ（web/boards）と オンライン対戦（web/online）で 共通。
   もとは web/_shared/boardgames.js（起動したときに 各部品へ コピー）。

   ゲームの 形（どの ゲームも 同じ）：
     N（盤の 一辺）・init() → 局面・legal(局面) → 置ける マスの 一覧（オセロで 空なら パス）
     play(局面, マス) → 新しい 局面（マス＝−1 は パス）・over(局面) → null か { winner: 1|2|0, text }
     ai(局面, 強さ) → マス・evalFor(局面, 色) → その色から 見た 形勢（＋なら 有利）
   局面：{ b: [0=空, 1=黒, 2=白]×N×N, turn: 1|2, last: マス, n: 手数, pass: 続けて パスした 回数 } */
(function (root) {
  "use strict";
  const other = c => 3 - c;
  const LEVELS = ["easy", "normal", "hard", "expert"];

  // ============================================================ オセロ
  const ON = 8, DIRS = [-9, -8, -7, -1, 1, 7, 8, 9];
  function oFlips(b, i, c) {
    if (b[i]) return [];
    const out = [], r0 = i >> 3, c0 = i & 7;
    for (const d of DIRS) {
      const dr = Math.sign(Math.round(d / 8)), dc = d - dr * 8;
      let r = r0 + dr, cc = c0 + dc; const line = [];
      while (r >= 0 && r < 8 && cc >= 0 && cc < 8 && b[r * 8 + cc] === other(c)) { line.push(r * 8 + cc); r += dr; cc += dc; }
      if (line.length && r >= 0 && r < 8 && cc >= 0 && cc < 8 && b[r * 8 + cc] === c) out.push(...line);
    }
    return out;
  }
  const oLegalFor = (b, c) => { const out = []; for (let i = 0; i < 64; i++) if (!b[i] && oFlips(b, i, c).length) out.push(i); return out; };
  const W8 = [120, -20, 20, 5, 5, 20, -20, 120, -20, -40, -5, -5, -5, -5, -40, -20, 20, -5, 15, 3, 3, 15, -5, 20, 5, -5, 3, 3, 3, 3, -5, 5,
              5, -5, 3, 3, 3, 3, -5, 5, 20, -5, 15, 3, 3, 15, -5, 20, -20, -40, -5, -5, -5, -5, -40, -20, 120, -20, 20, 5, 5, 20, -20, 120];
  const count = (b, c) => b.reduce((a, x) => a + (x === c ? 1 : 0), 0);
  const othello = {
    key: "othello", name: "オセロ", N: ON, stones: { 1: "黒", 2: "白" },
    init() { const b = Array(64).fill(0); b[27] = b[36] = 2; b[28] = b[35] = 1; return { b, turn: 1, last: -1, n: 0, pass: 0 }; },
    legal(s) { return this.over(s) ? [] : oLegalFor(s.b, s.turn); },
    flips(s, i) { return oFlips(s.b, i, s.turn); },
    play(s, i) {
      const b = [...s.b];
      if (i < 0) return { b, turn: other(s.turn), last: -1, n: s.n + 1, pass: s.pass + 1, flipped: [] };
      const f = oFlips(b, i, s.turn);
      if (!f.length) return null;
      b[i] = s.turn; for (const x of f) b[x] = s.turn;
      return { b, turn: other(s.turn), last: i, n: s.n + 1, pass: 0, flipped: f };
    },
    over(s) {
      if (s.pass >= 2 || !s.b.includes(0) || (!oLegalFor(s.b, 1).length && !oLegalFor(s.b, 2).length)) {
        const k = count(s.b, 1), w = count(s.b, 2);
        return { winner: k > w ? 1 : w > k ? 2 : 0, text: `黒 ${k} − 白 ${w}`, score: [k, w] };
      }
      return null;
    },
    score(s) { return [count(s.b, 1), count(s.b, 2)]; },
    evalFor(s, c) {        // 石の 数より「置き場所」と「打てる 場所の 多さ」を 重く（終盤は 石の 数）
      const empt = count(s.b, 0);
      if (empt <= 8 || this.over(s)) return (count(s.b, c) - count(s.b, other(c))) * 10;
      let v = 0; for (let i = 0; i < 64; i++) if (s.b[i]) v += s.b[i] === c ? W8[i] : -W8[i];
      return v + (oLegalFor(s.b, c).length - oLegalFor(s.b, other(c)).length) * 8;
    },
    ai(s, level) {
      const moves = this.legal(s);
      if (!moves.length) return -1;
      if (level === "easy" && Math.random() < 0.45) return moves[Math.floor(Math.random() * moves.length)];
      const empt = count(s.b, 0);
      const depth = { easy: 1, normal: 2, hard: 4, expert: 5 }[level] || 2;
      const full = (level === "expert" && empt <= 12) || (level === "hard" && empt <= 8);
      const me = s.turn, self = this;
      function nega(st, d, a, bb) {
        const o = self.over(st);
        if (o || d === 0) return self.evalFor(st, st.turn) + (o ? (o.winner === st.turn ? 5000 : o.winner ? -5000 : 0) : 0);
        let ms = oLegalFor(st.b, st.turn);
        if (!ms.length) return -nega(self.play(st, -1), d, -bb, -a);
        ms.sort((x, y) => W8[y] - W8[x]);
        let best = -1e9;
        for (const m of ms) { const v = -nega(self.play(st, m), d - 1, -bb, -a); if (v > best) best = v; if (v > a) a = v; if (a >= bb) break; }
        return best;
      }
      let best = moves[0], bestV = -1e9;
      const order = [...moves].sort((x, y) => W8[y] - W8[x]);
      for (const m of order) {
        const v = -nega(this.play(s, m), full ? 60 : depth - 1, -1e9, -bestV) + Math.random() * (level === "normal" ? 6 : 0.5);
        if (v > bestV) { bestV = v; best = m; }
      }
      void me; return best;
    },
    isCorner: i => [0, 7, 56, 63].includes(i),
  };

  // ============================================================ 五目並べ（自由ルール：5つ以上 並べたら 勝ち）
  const GN = 15, G4 = [[0, 1], [1, 0], [1, 1], [1, -1]];
  function runAt(b, i, c) {        // i に c を 置いたと 考えて、4方向の [並び数, ひらいた はし の 数]
    const r0 = Math.floor(i / GN), c0 = i % GN, out = [];
    for (const [dr, dc] of G4) {
      let n = 1, open = 0;
      for (const sgn of [1, -1]) {
        let r = r0 + dr * sgn, cc = c0 + dc * sgn;
        while (r >= 0 && r < GN && cc >= 0 && cc < GN && b[r * GN + cc] === c) { n++; r += dr * sgn; cc += dc * sgn; }
        if (r >= 0 && r < GN && cc >= 0 && cc < GN && !b[r * GN + cc]) open++;
      }
      out.push([n, open]);
    }
    return out;
  }
  const PAT = (n, open) => n >= 5 ? 1e6 : n === 4 ? (open === 2 ? 1e5 : open ? 1.2e4 : 0) : n === 3 ? (open === 2 ? 5e3 : open ? 400 : 0)
    : n === 2 ? (open === 2 ? 250 : open ? 40 : 0) : (open === 2 ? 8 : open ? 2 : 0);
  const gScore = (b, i, c) => runAt(b, i, c).reduce((a, [n, o]) => a + PAT(n, o), 0);
  function gCands(b) {
    const out = new Set(); let any = false;
    for (let i = 0; i < GN * GN; i++) if (b[i]) {
      any = true;
      const r = Math.floor(i / GN), c = i % GN;
      for (let dr = -2; dr <= 2; dr++) for (let dc = -2; dc <= 2; dc++) {
        const rr = r + dr, cc = c + dc;
        if (rr >= 0 && rr < GN && cc >= 0 && cc < GN && !b[rr * GN + cc]) out.add(rr * GN + cc);
      }
    }
    return any ? [...out] : [7 * GN + 7];
  }
  const gomoku = {
    key: "gomoku", name: "五目並べ", N: GN, stones: { 1: "黒", 2: "白" },
    init() { return { b: Array(GN * GN).fill(0), turn: 1, last: -1, n: 0, pass: 0 }; },
    legal(s) { if (this.over(s)) return []; const out = []; for (let i = 0; i < GN * GN; i++) if (!s.b[i]) out.push(i); return out; },
    play(s, i) {
      if (i < 0 || s.b[i]) return null;
      const b = [...s.b]; b[i] = s.turn;
      return { b, turn: other(s.turn), last: i, n: s.n + 1, pass: 0 };
    },
    over(s) {
      if (s.last >= 0) {
        const c = s.b[s.last];
        if (runAt(s.b, s.last, c).some(([n]) => n >= 5)) return { winner: c, text: `${c === 1 ? "黒" : "白"}が 5つ ならべた！`, line: this.line(s) };
      }
      if (!s.b.includes(0)) return { winner: 0, text: "盤が うまって 引き分け" };
      return null;
    },
    line(s) {        // 勝った 5つの マス（光らせる）
      const i = s.last, c = s.b[i], r0 = Math.floor(i / GN), c0 = i % GN;
      for (const [dr, dc] of G4) {
        const cells = [i];
        for (const sgn of [1, -1]) { let r = r0 + dr * sgn, cc = c0 + dc * sgn; while (r >= 0 && r < GN && cc >= 0 && cc < GN && s.b[r * GN + cc] === c) { cells.push(r * GN + cc); r += dr * sgn; cc += dc * sgn; } }
        if (cells.length >= 5) return cells;
      }
      return [];
    },
    threat(s, c) {         // c が 次に 作れる いちばん 強い 形の 点数（ひとことの 判断に 使う）
      let best = 0; for (const i of gCands(s.b)) best = Math.max(best, gScore(s.b, i, c)); return best;
    },
    runs(s, i) { return runAt(s.b, i, s.b[i]); },
    evalFor(s, c) { return Math.log10(1 + this.threat(s, c)) * 100 - Math.log10(1 + this.threat(s, other(c))) * 110; },
    ai(s, level) {
      const me = s.turn, op = other(me), cs = gCands(s.b);
      const w = { easy: 0.6, normal: 0.85, hard: 0.95, expert: 0.9 }[level] || 0.9;
      // 優先順位：5つ → 相手の 5つを 止める → ひらいた 4 → 相手の ひらいた 3 を 止める → 両方 ねらう 形 → 形の 点数
      const kind = (b, i, c) => {         // 置いたら どうなるか：five・ひらいた4・勝ちが 決まる 2方向（4＋3・3＋3 など）
        const rs = runAt(b, i, c), four = rs.filter(([n, o]) => n === 4 && o >= 1).length, three = rs.filter(([n, o]) => n === 3 && o === 2).length;
        return { five: rs.some(([n]) => n >= 5), open4: rs.some(([n, o]) => n === 4 && o === 2), dbl: four >= 2 || (four >= 1 && three >= 1) || three >= 2 };
      };
      const tier = (b, i, c) => {
        const ka = kind(b, i, c), kd = kind(b, i, other(c)), a = gScore(b, i, c), d = gScore(b, i, other(c));
        if (ka.five) return 1e12; if (kd.five) return 1e11; if (ka.open4) return 1e10;
        if (kd.open4) return 1e9 + a; if (ka.dbl) return 1e8 + a; if (kd.dbl) return 1e7 + a + d * w;
        return a + d * w;
      };
      let xs = cs.map(i => ({ i, v: tier(s.b, i, me) })).sort((x, y) => y.v - x.v);
      if (level === "easy") {                       // かんたん：5つ だけは 見のがさない。あとは 上位から 気まぐれに
        if (xs[0].v >= 1e11 && Math.random() < 0.8) return xs[0].i;
        const top = xs.slice(0, 5); return top[Math.floor(Math.random() * top.length)].i;
      }
      if (level === "normal") return (xs[0].v >= 1e7 || Math.random() < 0.8 ? xs[0] : xs[Math.min(1, xs.length - 1)]).i;
      if (xs[0].v >= 1e9) return xs[0].i;            // 急ぎの 手は そのまま
      // つよい・さいきょう：上位の 手を 置いてみて、相手の 返し → 自分の 次の 手 まで 読む
      const atk = (b, i, c) => { const k = kind(b, i, c); return k.five ? 1e12 : k.open4 ? 1e10 : k.dbl ? 1e8 : gScore(b, i, c); };
      const K = level === "expert" ? 8 : 6;
      let best = xs[0].i, bestV = -1e18;
      for (const x of xs.slice(0, K)) {
        const b2 = [...s.b]; b2[x.i] = me;
        const c2 = gCands(b2);
        const myFive = c2.filter(j => kind(b2, j, me).five);             // 5つの リーチ → 相手は そこを 止めるしか ない
        let rep, danger;
        if (myFive.length >= 2) { bestV = 1e15; best = x.i; break; }      // 止めきれない → 勝ち
        if (myFive.length === 1) { rep = myFive[0]; danger = atk(b2, rep, op); }
        else { rep = c2.reduce((p, j) => (tier(b2, j, op) > tier(b2, p, op) ? j : p), c2[0]); danger = Math.max(...c2.map(j => atk(b2, j, op))); }
        const b3 = [...b2]; b3[rep] = op;
        const mine = Math.max(0, ...gCands(b3).map(j => atk(b3, j, me)));
        const v = danger >= 1e8 && mine < 1e12 ? -danger : Math.log10(1 + x.v) * 2 + Math.log10(1 + mine) * (level === "expert" ? 1.3 : 1) - Math.log10(1 + danger) * 2;
        if (v > bestV) { bestV = v; best = x.i; }
      }
      return best;
    },
  };

  root.BoardGames = { othello, gomoku, LEVELS, other };
})(typeof self !== "undefined" ? self : this);
