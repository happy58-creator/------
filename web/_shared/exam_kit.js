/* ITパスポート・基本情報で 共通の 道具（もとは web/_shared/exam_kit.js。起動したときに web/itpass・web/fe へ コピー）
   - 間隔を あけた 復習：まちがえた問題は 次の日、続けて 正解するほど 間を あけて もう一度 出す
   - 難しさで 重みを つけた 点数（本番の IRT に 近づけた 目安）
   - 予想点・まちがえた理由・学習の 連続日数 */
window.ExamKit = (() => {
  const DAY = 86400000;
  // その土地の 日付の 通し番号（日本なら 日本時間の 0時で 変わる）
  const dayNo = ms => Math.floor((ms - new Date(ms).getTimezoneOffset() * 60000) / DAY);
  const todayNo = () => dayNo(Date.now());
  const strNo = s => Math.floor(Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10)) / DAY);   // "2026-12-02" → 通し番号
  const dayStr = no => new Date(no * DAY).toISOString().slice(0, 10);

  // 続けて k 回 正解 → GAP[k] 日後に もう一度（k=0：まちがえた → 次の日）
  const GAP = [1, 3, 7, 14, 30, 60];
  function dueDay(s) {
    if (!s || !s.t) return null;
    const k = s.last ? Math.max(1, s.k || 1) : 0;
    return dayNo(s.t) + GAP[Math.min(k, GAP.length - 1)];
  }
  // 今日 復習する 問題：期限が 来た もの（まちがい → 続けて正解した 回数の 少ない順 → 期限を 過ぎた 日数の 多い順）
  function dueList(ids, stat) {
    const t = todayNo(), out = [];
    for (const id of ids) {
      const s = stat(id), d = dueDay(s);
      if (d != null && d <= t) out.push({ id, wrong: s.last ? 0 : 1, k: s.last ? (s.k || 1) : 0, over: t - d, r: Math.random() });
    }
    return out.sort((a, b) => b.wrong - a.wrong || a.k - b.k || b.over - a.over || a.r - b.r).map(x => x.id);
  }

  // 難しさの 重み（●1つ 0.8・●2つ 1・●3つ 1.3）。本番の IRT は 難しい問題ほど 点が 大きい
  const W = { 1: 0.8, 2: 1, 3: 1.3 };
  const weight = q => W[(q && q.level) || 2] || 1;
  function weighted(qs, ok) {
    let a = 0, b = 0;
    for (const q of qs) { b += weight(q); if (ok(q)) a += weight(q); }
    return b ? Math.round(a / b * 1000) : null;
  }
  // 予想点：解いたことが ある 問題の 出来（最後の 結果を 重く）× 難しさの 重み。sure：15問 以上 解いていれば 目安に なる
  function estimate(qs, stat) {
    let a = 0, b = 0, seen = 0;
    for (const q of qs) {
      const s = stat(q.id); if (!s || !s.n) continue;
      seen++;
      const p = 0.65 * (s.last ? 1 : 0) + 0.35 * s.c / s.n;
      a += weight(q) * p; b += weight(q);
    }
    return { score: b ? Math.round(a / b * 1000) : null, seen, total: qs.length, sure: seen >= Math.min(15, qs.length) };
  }

  // まちがえた 理由（えらぶと 記録して、くせと 直し方を 出す）
  const REASONS = [
    ["term", "用語・知識が あいまい", "用語カードと「学ぶ」で、その分野の 用語を 先に 固めましょう。"],
    ["read", "問題文を 読みちがえた", "「適切でないもの」「誤っているもの」など、問われ方に 線を 引くつもりで 読みましょう。"],
    ["calc", "計算・トレースの ミス", "途中の 式や 変数の 値を 必ず 書き出しましょう（基本情報は「トレース練習」も）。"],
    ["two", "2つで 迷った", "似た 用語の ちがいを、解説の 表や「AIに聞く」で 見比べましょう。"],
    ["guess", "わからず 勘で 答えた", "その分野の「学ぶ」を 読んでから、10問 解いて 確かめましょう。"],
  ];
  const REASON = Object.fromEntries(REASONS.map(([k, name, tip]) => [k, { name, tip }]));

  // 学習した 日の 連続日数（今日 まだでも、昨日まで 続いていれば 数える）
  function streak(nos) {
    const set = new Set(nos), t = todayNo();
    let n = 0, d = set.has(t) ? t : t - 1;
    while (set.has(d)) { n++; d--; }
    return n;
  }
  return { DAY, dayNo, todayNo, strNo, dayStr, GAP, dueDay, dueList, weight, weighted, estimate, REASONS, REASON, streak };
})();
