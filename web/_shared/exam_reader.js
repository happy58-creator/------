/* ITパスポート・基本情報の 読み上げ（もとは web/_shared/exam_reader.js。起動したときに web/itpass・web/fe へ コピー）
   端末の 日本語の 声（speechSynthesis）で 読む。そのままだと 聞きにくいので、
   - 英語・略語は カタカナの 読みに なおす（用語の 読みがな＋よく出る 言葉の 辞書＋大文字の 略語は 1文字ずつ）
   - 1文ずつ 読んで、文の あいだに 間（ま）を あける（「なめらか」）。「区切って」に すると「、」でも 止まる
   - 記号（→ ×  ％ など）や 表・プログラムを 読みやすい ことばに する
   - 画面の 文を 読むとき（ExamReader.dom）は、いま 読んでいる 文に 色を つけて、見える 場所まで スクロールする。
     読んでいる あいだに 文を タップすると、そこから 読む
   ExamReader.read(タイトル, [{ t: 文 or HTML, label, gap, wait, unit, hl, sec, show }...]) で 読む。下に 再生バー（ExamReader.Bar）が 出る。 */
window.ExamReader = (() => {
  "use strict";
  const { reactive, nextTick } = Vue;
  const OK = typeof window !== "undefined" && "speechSynthesis" in window && "SpeechSynthesisUtterance" in window;
  const LS = "exam_reader_v1";
  const saved = (() => { try { return JSON.parse(localStorage.getItem(LS) || "{}"); } catch (e) { return {}; } })();
  const R = reactive({ ok: OK, on: false, paused: false, dom: false, title: "", label: "", now: "", unit: 0, units: 0, show: null, panel: false,
                       rate: saved.rate || 1, think: saved.think ?? 6, voice: saved.voice || "", smooth: saved.smooth ?? true, voices: [], waitLeft: 0 });
  const keep = () => { try { localStorage.setItem(LS, JSON.stringify({ rate: R.rate, think: R.think, voice: R.voice, smooth: R.smooth })); } catch (e) {} };

  // ---------------------------------------------------------------- 声
  // 人に 近い 声から じゅんに えらぶ：Edge の Natural（Nanami など）→ iPhone・Mac の 拡張／プレミアム（Kyoko）→ Chrome の Google → ふつうの 声
  const UA = navigator.userAgent || "";
  const IOS = /iPhone|iPad|iPod/.test(UA) || (/Macintosh/.test(UA) && navigator.maxTouchPoints > 1);
  const AND = /Android/.test(UA), EDGE = /Edg[A-Z]?\//.test(UA), MAC = !IOS && /Macintosh/.test(UA), WIN = /Windows/.test(UA);
  const HQ = /(enhanced|premium|拡張|プレミアム|高品質)/i;
  function rank(v) {
    const n = v.name + " " + v.voiceURI;
    if (/Nanami.*Natural/i.test(n)) return 0;
    if (/Natural/i.test(n)) return 1;
    if (HQ.test(n) && /Kyoko/i.test(n)) return 2;
    if (HQ.test(n)) return 3;
    if (/Google/i.test(n)) return 4;
    if (/Kyoko/i.test(n)) return 5;
    return 6;
  }
  const tierOf = r => r <= 1 ? "natural" : r <= 3 ? "enhanced" : r === 4 ? "good" : "basic";
  function nameOf(v) {
    let n = v.name.replace(/^Microsoft\s+/, "").replace(/\s+Online/, "").replace(/\s*-\s*Japanese.*$/i, "").replace(/\s*\((Natural)\)/i, "（Natural）")
      .replace(/\s*\((Enhanced|拡張)\)/i, "（拡張）").replace(/\s*\((Premium|プレミアム)\)/i, "（プレミアム）").replace(/^com\.apple\..*\./, "");
    if (/enhanced/i.test(v.voiceURI) && !/拡張/.test(n)) n += "（拡張）";
    if (/premium/i.test(v.voiceURI) && !/プレミアム/.test(n)) n += "（プレミアム）";
    return n;
  }
  const jaVoices = () => (OK ? speechSynthesis.getVoices() : []).filter(v => /^ja/i.test(v.lang) || /Japanese|日本語/.test(v.name));
  const loadVoices = () => {
    R.voices = jaVoices().map(v => ({ uri: v.voiceURI, name: nameOf(v), r: rank(v) })).sort((a, b) => a.r - b.r)
      .map(v => ({ ...v, tier: tierOf(v.r), label: nameOf({ name: v.name, voiceURI: v.uri }) + (v.r <= 3 ? "　★おすすめ" : "") }));
  };
  if (OK) { loadVoices(); try { speechSynthesis.addEventListener("voiceschanged", loadVoices); } catch (e) { speechSynthesis.onvoiceschanged = loadVoices; } setTimeout(loadVoices, 1500); }
  function voiceObj() {
    const vs = jaVoices();
    if (R.voice) { const v = vs.find(x => x.voiceURI === R.voice); if (v) return v; }
    return vs.slice().sort((a, b) => rank(a) - rank(b))[0] || null;
  }
  const curTier = () => { const v = voiceObj(); return v ? tierOf(rank(v)) : "none"; };
  const curName = () => { const v = voiceObj(); return v ? nameOf(v) : "（日本語の 声が ありません）"; };
  // もっと 聞きやすい 声に する 方法（端末ごと）
  function hint() {
    if (IOS) return ["iPhone・iPad：「設定」→「アクセシビリティ」→「読み上げコンテンツ」→「声」→「日本語」→「Kyoko」を ひらいて、「Kyoko（拡張）」を ダウンロード（Wi-Fi で）。",
                     "終わったら この ページを 開き直すと、自動で その 声に なります。※ Siri の 声は ブラウザからは 使えません。"];
    if (AND) return ["Android：「設定」→「システム」→「言語と入力」→「テキスト読み上げの出力」で、エンジンを「Google 音声サービス」に。",
                     "歯車 →「音声データをインストール」→「日本語」で 好きな 声を えらんで ダウンロード（Wi-Fi で）。"];
    if (EDGE) return ["Edge の「Nanami（Natural）」が いちばん 人に 近い 声です。上の「声」で えらべます（インターネットに つながって いる ときだけ 出ます）。",
                      "出て こない ときは ページを 開き直して ください。"];
    if (MAC) return ["Mac：Microsoft Edge で この ページを 開くと、人に 近い「Nanami（Natural）」が 無料で 使えます（いちばん おすすめ）。",
                     "Safari・Chrome の ままなら：「システム設定」→「アクセシビリティ」→「読み上げコンテンツ」→「システムの声」の ⓘ →「日本語」の「Kyoko（拡張）」を ダウンロード。"];
    if (WIN) return ["Windows：Microsoft Edge で この ページを 開くと、人に 近い「Nanami（Natural）」が 無料で 使えます。"];
    return ["Microsoft Edge で 開くと、人に 近い「Nanami（Natural）」が 使えます。"];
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
    s = s.replace(/[ 　]+/g, " ").replace(/\s*([、。！？])\s*/g, "$1").replace(/、+/g, "、").replace(/。[、。]+/g, "。").replace(/、。/g, "。").replace(/。、/g, "、").replace(/^[、。\s]+/, "");
    return s.trim();
  }
  // 文を 読む 単位に 分ける（gap：そのあとの 間 ミリ秒）
  // なめらか：1文ずつ（「、」では 切らない → 文の 中の 抑揚が 自然に なる）。長すぎる 文だけ「、」で 切る
  // 区切って：「、」でも 切って 短く 止まる
  function chunks(text) {
    const out = [];
    for (const p of text.split(/(?<=[。！？!?])/)) {
      const end = /[。！？!?]$/.test(p);
      if (R.smooth) {
        let r = p.trim(); if (!r.replace(/[、。]/g, "")) continue;
        while (r.length > 110) {
          let k = -1; for (let j = 110; j > 30; j--) if (r[j - 1] === "、") { k = j; break; }
          if (k < 0) for (let j = 110; j > 40; j--) if (/[ ・をはがにでと]/.test(r[j - 1])) { k = j; break; }
          if (k < 0) k = 110;
          out.push({ t: r.slice(0, k).trim(), gap: 220 }); r = r.slice(k);
        }
        if (r.replace(/[、。\s]/g, "")) out.push({ t: r.trim(), gap: end ? 650 : 300 });
        continue;
      }
      const sub = p.split(/(?<=、)/);
      sub.forEach((x, k) => {
        const t = x.replace(/、+$/, "").trim();
        if (!t.replace(/[、。]/g, "")) return;
        const last = k === sub.length - 1;
        let r = t;
        while (r.length > 100) {
          let q = -1; for (let j = 100; j > 40; j--) if (/[ ・をはがにでと]/.test(r[j - 1])) { q = j; break; }
          if (q < 0) q = 100;
          out.push({ t: r.slice(0, q).trim(), gap: 150 }); r = r.slice(q);
        }
        if (r.trim()) out.push({ t: r.trim(), gap: last && end ? 650 : 300 });
      });
    }
    return out;
  }

  // ---------------------------------------------------------------- 画面の 文を 読む（色を つける ため）
  // [data-rd] の 要素を 上から じゅんに 読む。
  //   data-rd-say="…"   … その 文を 読む（要素 まるごとに 色）。ない ときは 中身を 1文ずつ（文ごとに 色）
  //   data-rd-unit      … ここから 新しい まとまり（⏮⏭ で とぶ 単位）。data-rd-label で バーに 出す 名前
  //   data-rd-sec       … まとまりの わく（読んでいる あいだ「いま ここ」の しるし）
  //   data-rd-skip      … 読まない
  const BLOCK = /^(P|DIV|LI|UL|OL|TR|TABLE|H[1-6]|DT|DD|BLOCKQUOTE|SECTION|FIGURE)$/;
  const ENDCH = (s, i) => /[。！？!?]/.test(s[i]) || (s[i] === "．" && !(/[0-9０-９]/.test(s[i - 1] || "") && /[0-9０-９]/.test(s[i + 1] || "")));
  function segs(el) {
    const out = [], doc = el.ownerDocument;
    let st = null, last = null, lastBlock = null, skip = null;
    const blockOf = n => { for (let p = n.parentNode; p && p !== el; p = p.parentNode) if (p.nodeType === 1 && BLOCK.test(p.tagName)) return p; return el; };
    const flush = () => {
      if (st && last) {
        const r = doc.createRange(); r.setStart(st.node, st.off); r.setEnd(last.node, last.off);
        const d = doc.createElement("div"); d.appendChild(r.cloneContents());
        if (d.textContent.replace(/[\s、。，．・]/g, "")) out.push({ hl: r, t: d.innerHTML });
      }
      st = null; last = null;
    };
    const w = doc.createTreeWalker(el, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
    let n;
    while ((n = w.nextNode())) {
      if (skip && skip.contains(n)) continue; skip = null;
      if (n.nodeType === 1) {
        if (n.tagName === "PRE") { flush(); out.push({ hl: n, t: "<pre></pre>" }); skip = n; }
        else if (n.hasAttribute("data-rd-skip") || /^(BUTTON|SCRIPT|STYLE)$/.test(n.tagName)) skip = n;
        else if (n.tagName === "BR") flush();
        continue;
      }
      const b = blockOf(n); if (b !== lastBlock) { flush(); lastBlock = b; }
      const s = n.nodeValue;
      for (let i = 0; i < s.length; i++) {
        if (!st) { if (/\s/.test(s[i])) continue; st = { node: n, off: i }; }
        last = { node: n, off: i + 1 };
        if (ENDCH(s, i)) { while (i + 1 < s.length && /[」』）)]/.test(s[i + 1])) { i++; last = { node: n, off: i + 1 }; } flush(); }
      }
    }
    flush();
    return out;
  }
  function dom(src) {
    const list = Array.isArray(src) ? src : src ? (src.matches("[data-rd]") ? [src] : [...src.querySelectorAll("[data-rd]")]) : [];
    const it = []; let u = -1;
    for (const el of list) {
      if (!el || !el.isConnected) continue;
      const sec = el.closest("[data-rd-sec]") || null;
      const head = { label: el.dataset.rdLabel };
      if (el.hasAttribute("data-rd-unit") || u < 0) { u++; head.unit = u; }
      const gap = el.dataset.rdGap ? +el.dataset.rdGap : null;
      if (el.dataset.rdSay != null) { it.push({ ...head, t: el.dataset.rdSay, hl: el, sec, gap: gap ?? 700 }); continue; }
      const ss = segs(el);
      ss.forEach((s, k) => it.push({ ...(k ? {} : head), ...s, sec, gap: k === ss.length - 1 ? (gap ?? 800) : null }));
    }
    return it;
  }

  // ---------------------------------------------------------------- 色・スクロール・再生バーの 位置
  // この 画面は Streamlit の ページの 中の 背の高い 枠（iframe）。外側の ページの スクロールに あわせて 動かす
  const HL = typeof CSS !== "undefined" && CSS.highlights && typeof Highlight !== "undefined";
  let hlEl = null, secEl = null, curHl, userAt = 0;
  const frameInfo = () => {
    try {
      const fe = window.frameElement; if (!fe) return null;
      const P = window.parent, vv = P.visualViewport, r = fe.getBoundingClientRect(), vh = vv ? vv.height : P.innerHeight;
      if (r.height <= vh + 20) return null;                    // 枠が 画面より 低い ときは ふつうに 下へ 固定で よい
      return { fe, P, r, vh, off: vv ? vv.offsetTop : 0 };
    } catch (e) { return null; }
  };
  function scroller(fe, P) {
    for (let n = fe.parentElement; n; n = n.parentElement) {
      const cs = P.getComputedStyle(n);
      if (/(auto|scroll)/.test(cs.overflowY) && n.scrollHeight > n.clientHeight + 2) return n;
    }
    return P.document.scrollingElement || P.document.documentElement;
  }
  const barH = () => { const b = document.querySelector(".rd-bar"); return b ? b.offsetHeight + 16 : 0; };
  function reveal(rect) {
    if (Date.now() - userAt < 5000) return;                   // 自分で スクロールした すぐあとは 動かさない
    const f = frameInfo();
    if (f) {
      const top = f.r.top + rect.top - f.off, bot = f.r.top + rect.bottom - f.off, lim = f.vh - barH();
      if (top >= 50 && bot <= lim) return;
      scroller(f.fe, f.P).scrollBy({ top: top - Math.max(60, lim * 0.3), behavior: "smooth" });
    } else {
      const lim = window.innerHeight - barH();
      if (rect.top >= 50 && rect.bottom <= lim) return;
      window.scrollBy({ top: rect.top - Math.max(60, lim * 0.3), behavior: "smooth" });
    }
  }
  function placeBar() {
    const b = document.querySelector(".rd-bar"); if (!b) return;
    const f = frameInfo();
    if (!f) { b.style.position = ""; b.style.top = ""; b.style.bottom = ""; return; }
    const h = b.offsetHeight, maxTop = Math.max(0, Math.min(document.documentElement.scrollHeight, window.innerHeight) - h - 8);
    const top = Math.min(maxTop, Math.max(0, f.off + f.vh - f.r.top - h - 10));
    b.style.position = "absolute"; b.style.bottom = "auto"; b.style.top = Math.round(top) + "px";
  }
  let placeRaf = 0;
  const placeSoon = () => { if (!placeRaf) placeRaf = requestAnimationFrame(() => { placeRaf = 0; placeBar(); }); };
  const touched = () => { userAt = Date.now(); };
  try {
    window.addEventListener("resize", placeSoon);
    ["wheel", "touchmove"].forEach(t => window.addEventListener(t, touched, { passive: true }));
    const P = window.frameElement && window.parent;
    if (P) {
      P.document.addEventListener("scroll", placeSoon, { passive: true, capture: true });
      P.addEventListener("resize", placeSoon);
      if (P.visualViewport) { P.visualViewport.addEventListener("scroll", placeSoon); P.visualViewport.addEventListener("resize", placeSoon); }
      ["wheel", "touchmove"].forEach(t => P.document.addEventListener(t, touched, { passive: true, capture: true }));
    }
  } catch (e) {}
  setInterval(() => { if (R.on) placeBar(); }, 700);
  function mark(c) {
    if (hlEl) { hlEl.classList.remove("rd-hl"); hlEl = null; }
    if (HL) try { CSS.highlights.delete("rd"); } catch (e) {}
    const sec = c && c.sec || null;
    if (secEl !== sec) { if (secEl) secEl.classList.remove("rd-cur"); secEl = sec; if (secEl) secEl.classList.add("rd-cur"); }
    if (!c || !c.hl) return;
    let rect = null;
    if (c.hl instanceof Range) {
      const r = c.hl; if (!r.startContainer.isConnected) return;
      if (HL) CSS.highlights.set("rd", new Highlight(r));
      else { const a = r.commonAncestorContainer; hlEl = a.nodeType === 1 ? a : a.parentElement; hlEl.classList.add("rd-hl"); }
      rect = r.getBoundingClientRect();
    } else if (c.hl.isConnected) { hlEl = c.hl; hlEl.classList.add("rd-hl"); rect = hlEl.getBoundingClientRect(); }
    if (rect && (rect.width || rect.height)) reveal(rect);
  }
  // 読んでいる あいだに 文を タップ → そこから 読む
  document.addEventListener("click", e => {
    if (!R.on || !R.dom || e.target.closest("button,a,input,select,textarea,label,.rd-bar")) return;
    let pt = null;
    try {
      if (document.caretPositionFromPoint) { const c = document.caretPositionFromPoint(e.clientX, e.clientY); if (c) pt = { node: c.offsetNode, off: c.offset }; }
      else if (document.caretRangeFromPoint) { const c = document.caretRangeFromPoint(e.clientX, e.clientY); if (c) pt = { node: c.startContainer, off: c.startOffset }; }
    } catch (x) {}
    let i = Qu.findIndex(q => {
      const h = q.hl; if (!h) return false;
      if (h instanceof Range) { try { return !!pt && h.isPointInRange(pt.node, pt.off); } catch (x) { return false; } }
      return h.contains(e.target);
    });
    if (i < 0) return;
    while (i > 0 && Qu[i - 1].hl === Qu[i].hl) i--;
    gen++; clear(); pos = i; R.paused = false; curHl = undefined; userAt = 0; wake(true); step();
  });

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
  const jitter = ms => Math.round(ms * (0.88 + Math.random() * 0.24));      // 毎回 同じ 間だと 機械っぽいので 少し ゆらす
  function step() {
    const my = gen;
    if (pos >= Qu.length) { stop(); return; }
    const c = Qu[pos];
    R.unit = c.unit; R.label = c.label || "";
    if (c.show !== undefined) R.show = c.show;
    if (c.hl !== curHl || (c.sec || null) !== secEl) { curHl = c.hl; mark(c); }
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
    const end = () => { if (done || my !== gen || R.paused) return; done = true; go(jitter(c.gap / Math.max(0.6, R.rate))); };
    u.onend = end; u.onerror = end;
    try { speechSynthesis.speak(u); } catch (e) { end(); return; }
    // 声によっては onend が 来ない ことが あるので、長さから みて 来なければ すすむ
    setTimeout(() => { if (!done && my === gen && !R.paused && !speechSynthesis.speaking) end(); }, 1500 + c.t.length * 260 / R.rate);
  }
  // items：[{ t, label, gap, wait, waitText, unit, hl, sec, show }]。unit が 同じ ものが 1まとまり（前へ・次へで とぶ 単位）
  function read(title, items, opt = {}) {
    if (!OK) { alert("この ブラウザでは 読み上げが 使えません"); return; }
    clear(); gen++; mark(null); curHl = undefined;
    Qu = []; let u = 0;
    for (const it of items) {
      if (it.unit != null) u = it.unit;
      const base = { label: it.label, unit: u, hl: it.hl, sec: it.sec, show: it.show };
      if (it.wait) { Qu.push({ ...base, wait: it.wait, waitText: it.waitText }); continue; }
      const cs = chunks(speech(it.t));
      cs.forEach((c, k) => Qu.push({ ...base, t: c.t, gap: k === cs.length - 1 && it.gap != null ? it.gap : c.gap, ...(k ? { show: undefined } : {}) }));
    }
    if (!Qu.length) return;
    pos = 0; R.on = true; R.paused = false; R.dom = !!opt.dom; R.show = null; R.title = title || ""; R.units = Math.max(...Qu.map(q => q.unit)) + 1;
    userAt = 0; wake(true);
    nextTick(placeBar);
    step();
  }
  function stop() { gen++; clear(); mark(null); curHl = undefined; R.on = false; R.paused = false; R.now = ""; R.label = ""; R.waitLeft = 0; R.show = null; R.panel = false; wake(false); }
  const stopDom = () => { if (R.on && R.dom) stop(); };
  function toggle() {
    if (!R.on) return;
    if (R.paused) { R.paused = false; gen++; wake(true); step(); }
    else { R.paused = true; gen++; clear(); wake(false); }
  }
  function jump(d) {
    if (!R.on) return;
    const cur = Qu[pos] ? Qu[pos].unit : 0, target = Math.max(0, cur + d);
    let i = d < 0 ? Qu.findIndex(q => q.unit === target) : Qu.findIndex(q => q.unit >= target);
    if (d === -1 && Qu[pos] && Qu.findIndex(q => q.unit === cur) < pos - 1) i = Qu.findIndex(q => q.unit === cur);   // 途中なら まず その はじめへ
    if (i < 0) { if (d > 0) return stop(); i = 0; }
    gen++; clear(); pos = i; R.paused = false; userAt = 0; step();
  }
  const setRate = r => { R.rate = r; keep(); };
  const setThink = t => { R.think = t; keep(); };
  const setVoice = v => { R.voice = v; keep(); };
  const setSmooth = b => { R.smooth = b; keep(); };
  const say = (title, text) => read(title, [{ t: text }]);
  const sample = () => say("声の ためし", "こんにちは。今日も いっしょに 勉強しましょう。ネットワーク層で 動く 機器は、ルータです。");
  const pick = a => a[Math.floor(Math.random() * a.length)];

  // ---------------------------------------------------------------- 画面（下の 再生バー・設定）
  const css = `
  .rd-bar{position:fixed;left:8px;right:8px;bottom:8px;z-index:60;background:#1f2a44;color:#fff;border-radius:16px;padding:10px 12px;box-shadow:0 8px 24px rgba(0,0,0,.3);font-size:14px;max-width:760px;margin:0 auto}
  .rd-bar .rd-t{display:flex;align-items:center;gap:8px}.rd-bar .rd-t b{flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .rd-bar .rd-now{margin:6px 0;line-height:1.5;max-height:3em;overflow:hidden;color:#dfe6ff}
  .rd-bar .rd-c{display:flex;align-items:center;gap:6px;flex-wrap:wrap}
  .rd-bar button{border:none;border-radius:10px;background:rgba(255,255,255,.14);color:#fff;font-size:15px;padding:6px 11px;cursor:pointer}
  .rd-bar button.big{font-size:18px;padding:6px 16px;background:#4c7dff}
  .rd-bar .rd-rate{margin-left:auto;display:flex;gap:4px}.rd-bar .rd-rate button{font-size:12px;padding:4px 7px}.rd-bar .rd-rate button.on{background:#fff;color:#1f2a44;font-weight:700}
  .rd-bar small{opacity:.75}
  .rd-bar .rd-panel{margin-top:8px;background:#fff;color:#1f2a44;border-radius:12px;padding:4px 10px;max-height:46vh;overflow:auto}
  .rd-bar .rd-panel button{background:#fff;color:#1f2a44}
  .rd-btn{display:inline-flex;align-items:center;gap:4px;border:1px solid #c9d3ee;background:#f4f7ff;color:#2c49b8;border-radius:999px;padding:4px 12px;font-size:13px;font-weight:700;cursor:pointer}
  .rd-set .rd-row{display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin:8px 0}.rd-set .rd-row>span{min-width:6.5em;font-weight:700;font-size:14px}
  .rd-set .chip{border:1px solid #d5dbea;background:#fff;border-radius:999px;padding:4px 12px;cursor:pointer;font-size:13px}.rd-set .chip.on{background:#2c49b8!important;color:#fff!important;border-color:#2c49b8}
  .rd-set select{padding:6px;border-radius:8px;border:1px solid #d5dbea;max-width:100%}
  .rd-set .rd-vq{font-size:12px;padding:2px 8px;border-radius:999px;background:#eef1f7}.rd-set .rd-vq.natural,.rd-set .rd-vq.enhanced{background:#e3f6e8;color:#1c7a3a}
  .rd-set details{background:#fffbea;border:1px solid #f3e2a6;border-radius:10px;padding:6px 10px;margin:6px 0;font-size:13px;line-height:1.6}.rd-set details summary{cursor:pointer;font-weight:700}
  .rd-line{margin-top:8px}.lesson-head .rd-btn{margin-top:8px}
  ::highlight(rd){background-color:#ffe27a;color:inherit}
  .rd-hl{background:#fff1b8!important;border-radius:6px;box-shadow:0 0 0 3px #fff1b8;transition:background .2s}
  .rd-cur{box-shadow:0 0 0 3px #ffd24d!important}
  .rd-cur>h2::after,.rd-cur>h3::after{content:"🔊 いま ここ";margin-left:8px;font-size:12px;font-weight:700;color:#b07800;background:#fff3c4;border-radius:999px;padding:1px 8px;vertical-align:middle}
  .rd-np{border:2px solid #4c7dff}.rd-np .rd-np-h{font-size:12px;color:#4c7dff;font-weight:700;margin-bottom:6px}
  .rd-np .rd-np-q{font-size:16px;line-height:1.7;border-radius:8px;padding:2px 4px}
  .rd-np .rd-np-c{display:flex;gap:8px;padding:6px 8px;margin:4px 0;border-radius:10px;border:1px solid #e3e7f1}
  .rd-np .rd-np-c.ok{border-color:#2fa35a;background:#eaf8ef;font-weight:700}
  .rd-np .rd-np-x{margin-top:8px;padding:8px;border-radius:10px;background:#f6f8fc;line-height:1.7}
  .rd-np .rd-np-big{font-size:18px;line-height:1.7}
  .rd-np .now{background:#fff1b8!important;box-shadow:0 0 0 3px #fff1b8}
  body.rd-on{padding-bottom:150px}`;
  try { const st = document.createElement("style"); st.textContent = css; document.head.appendChild(st); } catch (e) {}
  const RATES = [0.8, 1, 1.2, 1.5, 1.8];
  const TIER = { natural: "人に 近い 声", enhanced: "聞きやすい 声", good: "ふつう", basic: "機械っぽい 声", none: "—" };
  const Settings = {
    props: { think: { type: Boolean, default: true }, rates: { type: Boolean, default: true } },
    setup() { return { R, setRate, setThink, setVoice, setSmooth, sample, RATES, THINK: [0, 3, 6, 10, 15], TIER, curTier, curName, hint }; },
    template: `<div class="rd-set">
      <div v-if="rates" class="rd-row"><span>はやさ</span><button v-for="r in RATES" :key="r" class="chip" :class="{ on: R.rate === r }" @click="setRate(r)">{{ r }}倍</button></div>
      <div v-if="think" class="rd-row"><span>考える時間</span><button v-for="t in THINK" :key="t" class="chip" :class="{ on: R.think === t }" @click="setThink(t)">{{ t ? t + '秒' : 'なし' }}</button></div>
      <div class="rd-row"><span>読み方</span><button class="chip" :class="{ on: R.smooth }" @click="setSmooth(true)">なめらか</button><button class="chip" :class="{ on: !R.smooth }" @click="setSmooth(false)">「、」でも 区切る</button></div>
      <div class="rd-row"><span>声</span><select :value="R.voice" @change="setVoice($event.target.value)"><option value="">おまかせ（いちばん よい 声）</option><option v-for="v in R.voices" :key="v.uri" :value="v.uri">{{ v.label }}</option></select>
        <button class="chip" @click="sample">🔊 ためしに 聞く</button></div>
      <div class="rd-row"><span></span><small>いまの 声：{{ curName() }}</small><span class="rd-vq" :class="curTier()">{{ TIER[curTier()] }}</span></div>
      <details :open="curTier() === 'basic' || curTier() === 'none'"><summary>🔈 もっと 人に 近い 声に するには</summary><p v-for="(h, i) in hint()" :key="i" style="margin:4px 0">{{ h }}</p></details>
    </div>`,
  };
  const Bar = {
    components: { "rd-set": Settings },
    setup() { return { R, toggle, stop, jump, setRate, RATES }; },
    template: `<div v-if="R.on" class="rd-bar">
      <div class="rd-t"><span>🎧</span><b>{{ R.title }}<small v-if="R.label">　{{ R.label }}</small></b><small v-if="R.units > 1">{{ R.unit + 1 }} / {{ R.units }}</small><button @click="R.panel = !R.panel" title="設定">⚙</button><button @click="stop()">✕</button></div>
      <div class="rd-now">{{ R.waitLeft ? '🤔 考える時間… あと ' + R.waitLeft + '秒' : R.now }}</div>
      <div class="rd-c"><button @click="jump(-1)" title="前へ">⏮</button><button class="big" @click="toggle">{{ R.paused ? '▶' : '⏸' }}</button><button @click="jump(1)" title="次へ">⏭</button>
        <span class="rd-rate"><button v-for="r in RATES" :key="r" :class="{ on: R.rate === r }" @click="setRate(r)">{{ r }}×</button></span></div>
      <div v-if="R.panel" class="rd-panel"><rd-set :think="false" :rates="false"></rd-set></div>
      <div v-if="R.dom" style="font-size:11px;opacity:.6;margin-top:4px">文を タップすると、そこから 読みます</div>
    </div>`,
  };
  // バーが 出て いる あいだ、下に すきまを あける
  try { const { watch } = Vue; watch(() => R.on, v => { document.body.classList.toggle("rd-on", v); nextTick(placeBar); }); watch(() => R.panel, () => nextTick(placeBar)); } catch (e) {}
  return { R, OK, read, dom, say, stop, stopDom, toggle, jump, speech, chunks, addTerms, setRate, setThink, setVoice, setSmooth, pick, Bar, Settings };
})();
