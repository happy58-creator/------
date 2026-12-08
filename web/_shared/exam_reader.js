/* ITパスポート・基本情報の 読み上げ（もとは web/_shared/exam_reader.js。起動したときに web/itpass・web/fe へ コピー）
   端末の 日本語の 声（speechSynthesis）で 読む。そのままだと 聞きにくいので、
   - 英語・略語は カタカナの 読みに なおす（用語の 読みがな＋よく出る 言葉の 辞書＋大文字の 略語は 1文字ずつ）
   - 「、」「。」で 区切って 1つずつ 読み、あいだに 間（ま）を あける（すぐ 次に 行かない）
   - 記号（→ ×  ％ など）や 表・プログラムを 読みやすい ことばに する
   ExamReader.read(タイトル, [{ t: 文 or HTML, label, gap, wait, unit }...]) で 読む。下に 再生バー（ExamReader.Bar）が 出る。
   聞き流し：問題 → 考える時間（wait）→ 正解と 解説 → 次の 問題 … と 自動で 進む。 */
window.ExamReader = (() => {
  "use strict";
  const { reactive } = Vue;
  const OK = typeof window !== "undefined" && "speechSynthesis" in window && "SpeechSynthesisUtterance" in window;
  const LS = "exam_reader_v1";
  const saved = (() => { try { return JSON.parse(localStorage.getItem(LS) || "{}"); } catch (e) { return {}; } })();
  const R = reactive({ ok: OK, on: false, paused: false, title: "", label: "", now: "", unit: 0, units: 0,
                       rate: saved.rate || 1, think: saved.think ?? 6, voice: saved.voice || "", voices: [], waitLeft: 0 });
  const keep = () => { try { localStorage.setItem(LS, JSON.stringify({ rate: R.rate, think: R.think, voice: R.voice })); } catch (e) {} };

  // ---------------------------------------------------------------- 声
  const PREF = [/Google 日本語/, /Kyoko.*(Enhanced|Premium|拡張|高品質)/i, /O-?ren/i, /Nanami/, /Kyoko/, /Otoya/, /Hattori/, /Keita/, /Ayumi/, /Haruka/, /Sayaka/, /Ichiro/];
  const jaVoices = () => (OK ? speechSynthesis.getVoices() : []).filter(v => /^ja/i.test(v.lang));
  const loadVoices = () => { R.voices = jaVoices().map(v => ({ uri: v.voiceURI, name: v.name.replace(/\s*\(.*?\)\s*$/, m => m) })); };
  if (OK) { loadVoices(); try { speechSynthesis.addEventListener("voiceschanged", loadVoices); } catch (e) { speechSynthesis.onvoiceschanged = loadVoices; } }
  function voiceObj() {
    const vs = jaVoices();
    if (R.voice) { const v = vs.find(x => x.voiceURI === R.voice); if (v) return v; }
    for (const re of PREF) { const v = vs.find(x => re.test(x.name)); if (v) return v; }
    return vs[0] || null;
  }

  // ---------------------------------------------------------------- 読みやすく
  const LET = { A: "エー", B: "ビー", C: "シー", D: "ディー", E: "イー", F: "エフ", G: "ジー", H: "エイチ", I: "アイ", J: "ジェイ", K: "ケー", L: "エル", M: "エム",
                N: "エヌ", O: "オー", P: "ピー", Q: "キュー", R: "アール", S: "エス", T: "ティー", U: "ユー", V: "ブイ", W: "ダブリュー", X: "エックス", Y: "ワイ", Z: "ゼット" };
  // 1文字ずつ ではなく 1語として 読む もの・英単語（大文字・小文字 どちらでも）
  const DICT = {
    LAN: "ラン", MAC: "マック", RISC: "リスク", CISC: "シスク", CAPTCHA: "キャプチャ", PIN: "ピン", FAQ: "エフエーキュー", ASCII: "アスキー", Unicode: "ユニコード", BASIC: "ベーシック", WAN: "ワン", SaaS: "サース", PaaS: "パース", IaaS: "イアース", DaaS: "ダース", "Wi-Fi": "ワイファイ", WiFi: "ワイファイ", JPEG: "ジェイペグ", MPEG: "エムペグ", GIF: "ジフ", PNG: "ピング",
    NAND: "ナンド", NOR: "ノア", XOR: "エックスオア", RAID: "レイド", ACID: "アシッド", ITIL: "アイティル", PMBOK: "ピンボック", DevOps: "デブオプス", NoSQL: "ノーエスキューエル",
    Cookie: "クッキー", Bluetooth: "ブルートゥース", JavaScript: "ジャバスクリプト", Java: "ジャバ", Python: "パイソン", JSON: "ジェイソン", SWOT: "スウォット", PERT: "パート", WAF: "ワフ",
    POP3: "ポップスリー", POP: "ポップ", IMAP: "アイマップ", MIPS: "ミップス", NAT: "ナット", NAPT: "ナプト", RAG: "ラグ", CAD: "キャド", CAM: "キャム", SIEM: "シーム", CSIRT: "シーサート", SOC: "ソック",
    SDGs: "エスディージーズ", ROM: "ロム", RAM: "ラム", DRAM: "ディーラム", SRAM: "エスラム", SSID: "エスエスアイディー", VLAN: "ブイラン", WPA3: "ダブリューピーエースリー", IPv4: "アイピーブイフォー", IPv6: "アイピーブイシックス",
    UNIX: "ユニックス", Linux: "リナックス", Windows: "ウィンドウズ", Android: "アンドロイド", iOS: "アイオーエス", Excel: "エクセル", Web: "ウェブ", web: "ウェブ", Email: "イーメール", email: "イーメール",
    IoT: "アイオーティー", AI: "エーアイ", DX: "ディーエックス", OSS: "オーエスエス", BYOD: "ビーワイオーディー", FinTech: "フィンテック", HRTech: "エイチアールテック", EdTech: "エドテック",
    Agile: "アジャイル", Scrum: "スクラム", Kanban: "カンバン", COBOL: "コボル", FORTRAN: "フォートラン", HTML: "エイチティーエムエル", CSS: "シーエスエス", XML: "エックスエムエル", URL: "ユーアールエル",
    DNS: "ディーエヌエス", DHCP: "ディーエイチシーピー", HTTP: "エイチティーティーピー", HTTPS: "エイチティーティーピーエス", SMTP: "エスエムティーピー", FTP: "エフティーピー", TCP: "ティーシーピー", UDP: "ユーディーピー",
    LPWA: "エルピーダブリューエー", LTE: "エルティーイー", "5G": "ファイブジー", "4G": "フォージー", NFC: "エヌエフシー", RFID: "アールエフアイディー", QR: "キューアール", USB: "ユーエスビー", HDMI: "エイチディーエムアイ",
    SSL: "エスエスエル", TLS: "ティーエルエス", VPN: "ブイピーエヌ", DMZ: "ディーエムゼット", DDoS: "ディードス", DoS: "ドス", XSS: "クロスサイトスクリプティング", CSRF: "シーサーフ", SQL: "エスキューエル",
    UML: "ユーエムエル", DFD: "ディーエフディー", WBS: "ダブリュービーエス", EVM: "イーブイエム", KPI: "ケーピーアイ", KGI: "ケージーアイ", ROI: "アールオーアイ", ERP: "イーアールピー", CRM: "シーアールエム", SCM: "エスシーエム",
    SFA: "エスエフエー", BPR: "ビーピーアール", BPO: "ビーピーオー", RPA: "アールピーエー", PoC: "ポック", MVP: "エムブイピー", CEO: "シーイーオー", CIO: "シーアイオー", CTO: "シーティーオー", CFO: "シーエフオー",
    NULL: "ヌル", null: "ヌル", true: "トゥルー", false: "フォールス", if: "イフ", else: "エルス", elseif: "エルスイフ", endif: "エンドイフ", while: "ホワイル", endwhile: "エンドホワイル", for: "フォー", endfor: "エンドフォー",
    do: "ドゥー", return: "リターン", and: "アンド", or: "オア", not: "ノット", AND: "アンド", OR: "オア", NOT: "ノット", mod: "モッド", div: "ディブ", to: "トゥー", of: "オブ", in: "イン", as: "アズ",
    SELECT: "セレクト", FROM: "フロム", WHERE: "ホエア", GROUP: "グループ", BY: "バイ", ORDER: "オーダー", HAVING: "ハビング", INSERT: "インサート", UPDATE: "アップデート", DELETE: "デリート", JOIN: "ジョイン",
    COUNT: "カウント", SUM: "サム", AVG: "アベレージ", MAX: "マックス", MIN: "ミン", DISTINCT: "ディスティンクト", INTO: "イントゥー", VALUES: "バリューズ", CREATE: "クリエイト", TABLE: "テーブル", VIEW: "ビュー",
    push: "プッシュ", pop: "ポップ", enqueue: "エンキュー", dequeue: "デキュー", next: "ネクスト", prev: "プレブ", head: "ヘッド", tail: "テイル", top: "トップ", left: "レフト", right: "ライト", key: "キー",
    max: "マックス", min: "ミン", sum: "サム", count: "カウント", tmp: "テンプ", temp: "テンプ", idx: "インデックス", index: "インデックス", size: "サイズ", data: "データ", list: "リスト", array: "アレイ",
    Management: "マネジメント", Service: "サービス", Process: "プロセス", Product: "プロダクト", Price: "プライス", Place: "プレイス", Promotion: "プロモーション", Customer: "カスタマー", Cost: "コスト",
    Business: "ビジネス", Network: "ネットワーク", Computer: "コンピュータ", Society: "ソサエティ", Check: "チェック", Plan: "プラン", Act: "アクト", Do: "ドゥー", Action: "アクション", Frequency: "フリークエンシー",
    Recency: "リーセンシー", Monetary: "マネタリー", Bcc: "ビーシーシー", Cc: "シーシー", To: "トゥー", Temperature: "テンパラチャー", fib: "フィボナッチ", merge: "マージ", mergeSort: "マージソート",
    log: "ログ", curr: "カレント", cur: "カレント", nxt: "ネクスト", user: "ユーザー", home: "ホーム", value: "バリュー", order: "オーダー", best: "ベスト", digit: "ディジット",
    insert: "インサート", search: "サーチ", element: "エレメント", fact: "ファクト", dist: "ディスト", score: "スコア", main: "メイン", calc: "カルク", token: "トークン", queue: "キュー",
    tree: "ツリー", heap: "ヒープ", text: "テキスト", move: "ムーブ", height: "ハイト", example: "イグザンプル", info: "インフォ", docs: "ドックス", logo: "ロゴ", comb: "コンビネーション", km: "キロメートル", GHz: "ギガヘルツ", MHz: "メガヘルツ", kHz: "キロヘルツ", Hz: "ヘルツ", GB: "ギガバイト", MB: "メガバイト", KB: "キロバイト", kB: "キロバイト", TB: "テラバイト",
    bps: "ビーピーエス", Mbps: "メガビーピーエス", Gbps: "ギガビーピーエス", kbps: "キロビーピーエス", ms: "ミリ秒", ns: "ナノ秒", byte: "バイト", bit: "ビット", dpi: "ディーピーアイ", ppm: "ピーピーエム",
  };
  // 用語の 読みがなから（英字だけの 用語：例 CRC → しーあーるしー）
  const fromTerms = {};
  function addTerms(terms) {
    for (const t of terms || []) {
      const w = String(t.term || "").trim(), y = String(t.yomi || "").trim();
      if (y && /^[A-Za-z0-9 .\-+/#&]+$/.test(w) && /[A-Za-z]/.test(w) && !/[A-Za-z]/.test(y)) fromTerms[w] = y;
    }
  }
  const spellOne = ch => LET[ch.toUpperCase()] || ch;
  const spell = w => w.split("").map(c => /[A-Za-z]/.test(c) ? spellOne(c) : c).join("");
  function word(w) {
    if (DICT[w]) return DICT[w];
    if (fromTerms[w]) return fromTerms[w];
    const lw = w.toLowerCase();
    for (const k of [lw, w[0].toUpperCase() + w.slice(1).toLowerCase()]) if (DICT[k]) return DICT[k];
    // 「CI/CD」「ISO/IEC」「E-R」のように つながった もの → 分けて 読む
    if (/[\/\-]/.test(w)) return w.split(/[\/\-]/).filter(Boolean).map(word).join(" ");
    // 大文字（＋数字）の 略語 → 1文字ずつ（MP3 → エムピー3）
    if (/^[A-Z0-9]+s?$/.test(w) && /[A-Z]/.test(w)) return w.endsWith("s") && w.length > 2 ? spell(w.slice(0, -1)) + "ズ" : spell(w);
    // IPv6・eKYC のような まぜがき → 大文字の かたまりと 小文字の かたまりに 分ける
    const parts = w.match(/[A-Z]+(?![a-z])|[A-Z]?[a-z]+|[0-9]+/g);
    if (parts && parts.length > 1) return parts.map(p => word(p)).join("");
    // 3文字までの 小文字（変数名 a, b, x など）→ 1文字ずつ
    if (w.length <= 3) return spell(w);
    return w;                                   // ふつうの 英単語：声に まかせる
  }
  const ENT = { "&lt;": "<", "&gt;": ">", "&amp;": "&", "&quot;": '"', "&#39;": "'", "&nbsp;": " " };
  // HTML・記号 → 読む ことば
  function speech(src) {
    let s = String(src ?? "");
    s = s.replace(/<sup>\s*([^<]{1,4})\s*<\/sup>/gi, "の$1乗").replace(/<sub>\s*([^<]{1,4})\s*<\/sub>/gi, " $1 ");
    s = s.replace(/<pre[\s\S]*?<\/pre>/gi, "。プログラムや 図は、画面で 見てね。");
    s = s.replace(/<\/(td|th)>/gi, "、").replace(/<\/tr>/gi, "。").replace(/<br\s*\/?>/gi, "。").replace(/<\/(p|div|li|h\d|ul|ol|table)>/gi, "。").replace(/<li[^>]*>/gi, "");
    s = s.replace(/<[^>]+>/g, "").replace(/&[a-z#0-9]+;/gi, m => ENT[m] ?? " ");
    s = s.replace(/[\r\n]+/g, "。");
    // 「WBS（Work Breakdown Structure）」のような 英語の 正式名は 読まない（聞いても わかりにくい）
    s = s.replace(/[（(]\s*[A-Za-z][A-Za-z.,&'\-]*(?:\s+[A-Za-z][A-Za-z.,&'\-]*)+\s*[）)]/g, "");
    // 記号（全角の ，．は 、。に）
    s = s.replace(/，/g, "、").replace(/(?<![0-9０-９])．|．(?![0-9０-９])/g, "。");
    s = s.replace(/>=|≧/g, " 大なりイコール ").replace(/<=|≦/g, " 小なりイコール ").replace(/<>|!=|≠/g, " ノットイコール ").replace(/==/g, " イコール ").replace(/\s*[＝=]\s*/g, " イコール ");
    s = s.replace(/[「」『』【】〈〉《》]/g, " ").replace(/[（(]/g, "、").replace(/[）)]/g, "、");
    s = s.replace(/⇒|→|⟶/g, "、").replace(/←/g, "、").replace(/[⇔↔]/g, "、と、");
    s = s.replace(/[×✕]/g, " かける ").replace(/÷/g, " わる ").replace(/≦|≤/g, " 以下 ").replace(/≧|≥/g, " 以上 ").replace(/≠/g, " ノットイコール ").replace(/≒/g, " ニアリーイコール ");
    s = s.replace(/>=|≧/g, " 大なりイコール ").replace(/<=|≦/g, " 小なりイコール ").replace(/<>|!=/g, " ノットイコール ").replace(/==/g, " イコール ").replace(/>/g, " 大なり ").replace(/</g, " 小なり ");
    s = s.replace(/([0-9A-Za-z）)])\s*[＝=]\s*/g, "$1 イコール ").replace(/^[＝=]/, "イコール ");
    s = s.replace(/[％%]/g, "パーセント").replace(/〜|～/g, "から").replace(/…|‥/g, "、").replace(/[：:]/g, "、").replace(/[；;]/g, "。").replace(/＆|&/g, " アンド ");
    s = s.replace(/([A-Za-z])\+\+/g, "$1プラスプラス").replace(/C#/g, "シーシャープ").replace(/＋|\+/g, " プラス ").replace(/(\d)\s*[−\-]\s*(\d)/g, "$1 マイナス $2");
    s = s.replace(/([0-9])\s*\*\s*([0-9A-Za-z])/g, "$1 かける $2").replace(/([A-Za-z0-9])\s*\/\s*([0-9])/g, "$1 わる $2");
    s = s.replace(/([A-Za-z0-9）)])\s*\/\s*(?=、)/g, "$1 わる ").replace(/[／]/g, "、").replace(/[|｜]/g, "、").replace(/[*＊#＃_＿^~`]/g, " ");
    // 英字・略語
    s = s.replace(/[A-Za-z][A-Za-z0-9]*(?:[\-\/][A-Za-z0-9]+)*/g, w => " " + word(w) + " ");
    // 句読点の そうじ
    s = s.replace(/[ 　]+/g, " ").replace(/\s*([、。！？])\s*/g, "$1").replace(/、+/g, "、").replace(/。[、。]+/g, "。").replace(/、。/g, "。").replace(/^[、。\s]+/, "");
    return s.trim();
  }
  // 「、」「。」で 区切る（gap：そのあとの 間 ミリ秒）
  function chunks(text) {
    const out = [];
    const parts = text.split(/(?<=[。！？!?])/);
    for (const p of parts) {
      const sub = p.split(/(?<=、)/);
      sub.forEach((x, k) => {
        const t = x.replace(/[、。]+$/, "").trim();
        if (!t) return;
        const end = /[。！？!?]$/.test(x) || k === sub.length - 1;
        // 長すぎる 文は 途中で 止まる 声が あるので 80文字くらいで 切る
        let r = t;
        while (r.length > 100) {   // 空白・「・」・助詞の あとで 切る
          let k = -1; for (let j = 100; j > 40; j--) if (/[ ・をはがにでと]/.test(r[j - 1])) { k = j; break; }
          if (k < 0) k = 100;
          out.push({ t: r.slice(0, k).trim(), gap: 150 }); r = r.slice(k);
        }
        if (r.trim()) out.push({ t: r.trim(), gap: end ? 650 : 300 });
      });
    }
    return out;
  }

  // ---------------------------------------------------------------- 再生
  let Qu = [], pos = 0, timer = 0, gen = 0, lock = null, tick = 0;
  const wake = async on => {
    try {
      if (on && "wakeLock" in navigator && !lock) { lock = await navigator.wakeLock.request("screen"); lock.addEventListener("release", () => { lock = null; }); }
      if (!on && lock) { await lock.release(); lock = null; }
    } catch (e) { lock = null; }
  };
  document.addEventListener("visibilitychange", () => { if (!document.hidden && R.on && !R.paused) wake(true); });
  const clear = () => { clearTimeout(timer); clearInterval(tick); if (OK) speechSynthesis.cancel(); };
  function step() {
    const my = gen;
    if (pos >= Qu.length) { stop(true); return; }
    const c = Qu[pos];
    R.unit = c.unit; R.label = c.label || "";
    const go = ms => { timer = setTimeout(() => { if (my !== gen) return; pos++; step(); }, ms); };
    if (c.wait) {
      R.now = c.waitText || "考える時間…"; R.waitLeft = Math.round(c.wait / 1000);
      tick = setInterval(() => { if (my !== gen) return clearInterval(tick); R.waitLeft = Math.max(0, R.waitLeft - 1); }, 1000);
      go(c.wait); return;
    }
    R.waitLeft = 0; R.now = c.t;
    const u = new SpeechSynthesisUtterance(c.t);
    u.lang = "ja-JP"; const v = voiceObj(); if (v) u.voice = v;
    u.rate = R.rate; u.pitch = 1;
    let done = false;
    const end = () => { if (done || my !== gen || R.paused) return; done = true; go(Math.round(c.gap / Math.max(0.6, R.rate))); };
    u.onend = end; u.onerror = end;
    try { speechSynthesis.speak(u); } catch (e) { end(); return; }
    // 声によっては onend が 来ない ことが あるので、長さから みて 来なければ すすむ
    setTimeout(() => { if (!done && my === gen && !R.paused && !speechSynthesis.speaking) end(); }, 1500 + c.t.length * 260 / R.rate);
  }
  // items：[{ t, label, gap, wait, waitText, unit }]。unit が 同じ ものが 1まとまり（前へ・次へで とぶ 単位）
  function read(title, items) {
    if (!OK) { alert("この ブラウザでは 読み上げが 使えません"); return; }
    clear(); gen++;
    Qu = []; let u = 0;
    for (const it of items) {
      if (it.unit != null) u = it.unit;
      if (it.wait) { Qu.push({ wait: it.wait, waitText: it.waitText, label: it.label, unit: u }); continue; }
      const cs = chunks(speech(it.t));
      cs.forEach((c, k) => Qu.push({ t: c.t, gap: k === cs.length - 1 && it.gap != null ? it.gap : c.gap, label: it.label, unit: u }));
    }
    if (!Qu.length) return;
    pos = 0; R.on = true; R.paused = false; R.title = title || ""; R.units = Math.max(...Qu.map(q => q.unit)) + 1;
    wake(true);
    step();
  }
  function stop(fin) { gen++; clear(); R.on = false; R.paused = false; R.now = ""; R.label = ""; R.waitLeft = 0; wake(false); }
  function toggle() {
    if (!R.on) return;
    if (R.paused) { R.paused = false; gen++; wake(true); step(); }
    else { R.paused = true; gen++; clear(); wake(false); }
  }
  function jump(d) {
    if (!R.on) return;
    const cur = Qu[pos] ? Qu[pos].unit : 0, target = Math.max(0, cur + d);
    let i = d < 0 ? Qu.findIndex(q => q.unit === target) : Qu.findIndex(q => q.unit >= target);
    if (d < 0 && Qu[pos] && Qu.findIndex(q => q.unit === cur) < pos - 1 && d === -1) i = Qu.findIndex(q => q.unit === cur);   // 途中なら まず その はじめへ
    if (i < 0) { if (d > 0) return stop(true); i = 0; }
    gen++; clear(); pos = i; R.paused = false; step();
  }
  const setRate = r => { R.rate = r; keep(); };
  const setThink = t => { R.think = t; keep(); };
  const setVoice = v => { R.voice = v; keep(); };
  const say = (title, text) => read(title, [{ t: text }]);

  // ---------------------------------------------------------------- 画面（下の 再生バー・設定）
  const css = `
  .rd-bar{position:fixed;left:8px;right:8px;bottom:8px;z-index:60;background:#1f2a44;color:#fff;border-radius:16px;padding:10px 12px;box-shadow:0 8px 24px rgba(0,0,0,.3);font-size:14px}
  .rd-bar .rd-t{display:flex;align-items:center;gap:8px}.rd-bar .rd-t b{flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .rd-bar .rd-now{margin:6px 0;line-height:1.5;max-height:3em;overflow:hidden;color:#dfe6ff}
  .rd-bar .rd-c{display:flex;align-items:center;gap:6px;flex-wrap:wrap}
  .rd-bar button{border:none;border-radius:10px;background:rgba(255,255,255,.14);color:#fff;font-size:15px;padding:6px 11px;cursor:pointer}
  .rd-bar button.big{font-size:18px;padding:6px 16px;background:#4c7dff}
  .rd-bar .rd-rate{margin-left:auto;display:flex;gap:4px}.rd-bar .rd-rate button{font-size:12px;padding:4px 7px}.rd-bar .rd-rate button.on{background:#fff;color:#1f2a44;font-weight:700}
  .rd-bar small{opacity:.75}
  .rd-btn{display:inline-flex;align-items:center;gap:4px;border:1px solid #c9d3ee;background:#f4f7ff;color:#2c49b8;border-radius:999px;padding:4px 12px;font-size:13px;font-weight:700;cursor:pointer}
  .rd-set .rd-row{display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin:8px 0}.rd-set .rd-row>span{min-width:6.5em;font-weight:700;font-size:14px}
  .rd-set .chip{border:1px solid #d5dbea;background:#fff;border-radius:999px;padding:4px 12px;cursor:pointer}.rd-set .chip.on{background:#2c49b8;color:#fff;border-color:#2c49b8}
  .rd-set select{padding:6px;border-radius:8px;border:1px solid #d5dbea;max-width:100%}
  .rd-line{margin-top:8px}.lesson-head .rd-btn{margin-top:8px}
  body.rd-on{padding-bottom:140px}`;
  try { const st = document.createElement("style"); st.textContent = css; document.head.appendChild(st); } catch (e) {}
  const RATES = [0.8, 1, 1.2, 1.5, 1.8];
  const Bar = {
    setup() { return { R, toggle, stop, jump, setRate, RATES }; },
    template: `<div v-if="R.on" class="rd-bar">
      <div class="rd-t"><span>🎧</span><b>{{ R.title }}<small v-if="R.label">　{{ R.label }}</small></b><small v-if="R.units > 1">{{ R.unit + 1 }} / {{ R.units }}</small><button @click="stop()">✕</button></div>
      <div class="rd-now">{{ R.waitLeft ? '🤔 考える時間… あと ' + R.waitLeft + '秒' : R.now }}</div>
      <div class="rd-c"><button @click="jump(-1)" title="前へ">⏮</button><button class="big" @click="toggle">{{ R.paused ? '▶' : '⏸' }}</button><button @click="jump(1)" title="次へ">⏭</button>
        <span class="rd-rate"><button v-for="r in RATES" :key="r" :class="{ on: R.rate === r }" @click="setRate(r)">{{ r }}×</button></span></div>
    </div>`,
  };
  const Settings = {
    props: { think: { type: Boolean, default: true } },
    setup() { return { R, setRate, setThink, setVoice, RATES, THINK: [0, 3, 6, 10, 15] }; },
    template: `<div class="rd-set">
      <div class="rd-row"><span>はやさ</span><button v-for="r in RATES" :key="r" class="chip" :class="{ on: R.rate === r }" @click="setRate(r)">{{ r }}倍</button></div>
      <div v-if="think" class="rd-row"><span>考える時間</span><button v-for="t in THINK" :key="t" class="chip" :class="{ on: R.think === t }" @click="setThink(t)">{{ t ? t + '秒' : 'なし' }}</button></div>
      <div v-if="R.voices.length > 1" class="rd-row"><span>声</span><select :value="R.voice" @change="setVoice($event.target.value)"><option value="">おまかせ</option><option v-for="v in R.voices" :key="v.uri" :value="v.uri">{{ v.name }}</option></select></div>
    </div>`,
  };
  // バーが 出て いる あいだ、下に すきまを あける
  try { const { watch } = Vue; watch(() => R.on, v => document.body.classList.toggle("rd-on", v)); } catch (e) {}
  return { R, OK, read, say, stop, toggle, jump, speech, chunks, addTerms, setRate, setThink, setVoice, Bar, Settings };
})();
