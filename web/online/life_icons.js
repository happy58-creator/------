/* みらいすごろくの アイコン（この アプリの オリジナル）。絵文字の かわりに 出す SVG。
   LIFE_ICONS.svg(絵文字)  → その 絵の <svg>（なければ ""）
   LIFE_ICONS.html(文字)   → 文字を HTML に して、知って いる 絵文字を 絵に おきかえる（名前など ほかの 文字は エスケープ）
   LIFE_ICONS.stamp(絵文字) → スタンプ（キャラクターの 表情）の <svg>
   どの 絵も 100×100。ふちは こげ茶（キャラクターと 同じ ふんいき） */
(function () {
  "use strict";
  const K = "#4a3530";                                   // ふちの 色
  const C = { red: "#ff7a6b", ora: "#ffb347", yel: "#ffd85a", grn: "#7ccf8a", tea: "#5cc6c0", blu: "#6fb2f0", nav: "#4a6fb5", pur: "#b48ef0",
              pnk: "#ff9fc0", brn: "#c28a5a", gry: "#d9d2cb", wht: "#ffffff", crm: "#fff4dc", skn: "#ffd9b8", drk: K };
  const G = `stroke="${K}" stroke-width="4.5" stroke-linejoin="round" stroke-linecap="round"`;
  const wrap = b => `<svg viewBox="0 0 100 100" class="lic" aria-hidden="true"><g ${G}>${b}</g></svg>`;
  // よく 使う 形
  const ci = (x, y, r, f) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${f}"/>`;
  const rc = (x, y, w, h, r, f) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${f}"/>`;
  const pa = (d, f = "none") => `<path d="${d}" fill="${f}"/>`;
  const el = (x, y, rx, ry, f) => `<ellipse cx="${x}" cy="${y}" rx="${rx}" ry="${ry}" fill="${f}"/>`;
  const ln = d => `<path d="${d}" fill="none"/>`;
  const star = (x, y, r, f) => { let d = ""; for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, rr = i % 2 ? r * 0.45 : r; d += (i ? "L" : "M") + (x + Math.cos(a) * rr).toFixed(1) + " " + (y + Math.sin(a) * rr).toFixed(1); } return pa(d + "Z", f); };
  const house = (f, roof, x = 0, y = 0, s = 1) => `<g transform="translate(${x} ${y}) scale(${s})">${pa("M18 50 L50 22 L82 50", "none")}${rc(26, 46, 48, 36, 4, f)}${pa("M14 52 L50 20 L86 52 L80 58 L50 32 L20 58 Z", roof)}${rc(43, 60, 14, 22, 3, C.brn)}${rc(30, 54, 10, 10, 2, C.blu)}${rc(60, 54, 10, 10, 2, C.blu)}</g>`;
  const bldg = (f, x, y, w, h) => { let w2 = ""; for (let yy = y + 8; yy < y + h - 12; yy += 13) for (let xx = x + 7; xx < x + w - 9; xx += 13) w2 += `<rect x="${xx}" y="${yy}" width="7" height="7" rx="1.5" fill="${C.blu}" stroke-width="2.5"/>`; return rc(x, y, w, h, 4, f) + w2; };
  const coin = (x, y, r) => ci(x, y, r, C.yel) + `<path d="M${x - r * 0.35} ${y - r * 0.45} L${x} ${y} L${x + r * 0.35} ${y - r * 0.45} M${x} ${y} L${x} ${y + r * 0.5} M${x - r * 0.35} ${y + r * 0.05} L${x + r * 0.35} ${y + r * 0.05}" fill="none" stroke-width="3.5"/>`;
  const book = (x, y, f) => rc(x, y, 50, 14, 3, f) + ln(`M${x + 6} ${y + 7} L${x + 40} ${y + 7}`);
  const person = (body, hat) => el(50, 86, 26, 14, body) + ci(50, 46, 20, C.skn) + ci(43, 46, 2.2, K) + ci(57, 46, 2.2, K) + ln("M45 54 Q50 58 55 54") + (hat || "");
  const plane = ang => `<g transform="rotate(${ang} 50 50)">${pa("M50 10 Q57 10 57 24 L57 40 L88 58 L88 66 L57 56 L56 76 L66 84 L66 90 L50 86 L34 90 L34 84 L44 76 L43 56 L12 66 L12 58 L43 40 L43 24 Q43 10 50 10 Z", C.wht)}${ln("M47 22 L53 22")}</g>`;
  const heart = (x, y, s, f) => pa(`M${x} ${y + 12 * s} C${x - 26 * s} ${y - 6 * s} ${x - 10 * s} ${y - 22 * s} ${x} ${y - 10 * s} C${x + 10 * s} ${y - 22 * s} ${x + 26 * s} ${y - 6 * s} ${x} ${y + 12 * s} Z`, f);
  const chart = up => rc(12, 14, 76, 72, 8, C.wht) + rc(22, up ? 60 : 40, 12, up ? 18 : 38, 2, C.blu) + rc(44, 48, 12, 30, 2, C.tea) + rc(66, up ? 32 : 62, 12, up ? 46 : 16, 2, up ? C.grn : C.red) +
    (up ? pa("M20 50 L44 38 L56 42 L78 22", "none") + pa("M68 20 L80 20 L78 32", "none") : pa("M20 26 L44 40 L56 36 L78 56", "none") + pa("M68 58 L80 58 L78 46", "none"));

  const D = {
    // ---------------- マスの 種類
    "🚩": pa("M28 88 L28 14", "none") + pa("M28 16 L78 26 L28 46 Z", C.red),
    "💰": pa("M30 40 Q16 86 50 88 Q84 86 70 40 Z", C.ora) + pa("M36 40 L64 40 L58 24 Q50 30 42 24 Z", C.ora) + ln("M36 40 L64 40") + `<path d="M42 56 L50 64 L58 56 M50 64 L50 78 M43 68 L57 68" fill="none" stroke-width="4"/>`,
    "📝": rc(20, 12, 52, 72, 6, C.wht) + ln("M30 30 L62 30 M30 44 L62 44 M30 58 L50 58") + `<g transform="rotate(35 70 66)">${rc(64, 34, 12, 50, 3, C.yel)}${pa("M64 84 L70 96 L76 84 Z", C.skn)}</g>`,
    "🎨": pa("M50 14 C20 14 10 40 14 58 C18 76 34 88 50 86 C58 85 58 76 54 70 C50 64 56 58 64 60 C78 63 90 56 88 42 C86 24 70 14 50 14 Z", C.crm) + ci(34, 36, 7, C.red) + ci(52, 28, 7, C.yel) + ci(70, 36, 7, C.blu) + ci(30, 58, 7, C.grn),
    "🎡": ci(50, 44, 32, "none") + ln("M50 44 L50 12 M50 44 L78 60 M50 44 L22 60 M50 44 L78 28 M50 44 L22 28 M50 44 L50 76") + ci(50, 44, 7, C.pnk) + ci(50, 12, 7, C.red) + ci(78, 28, 7, C.yel) + ci(78, 60, 7, C.grn) + ci(22, 60, 7, C.blu) + ci(22, 28, 7, C.pur) + pa("M36 90 L50 50 L64 90", "none"),
    "🎁": rc(16, 40, 68, 46, 5, C.pnk) + rc(12, 30, 76, 16, 4, C.pnk) + rc(44, 30, 12, 56, 2, C.yel) + pa("M50 30 C40 10 22 18 34 30 M50 30 C60 10 78 18 66 30", "none"),
    "🍽️": ci(50, 54, 30, C.wht) + ci(50, 54, 18, C.crm) + ln("M12 16 L12 40 M6 16 L6 30 Q6 40 12 40 Q18 40 18 30 L18 16 M12 40 L12 88") + ln("M88 16 Q80 30 88 46 L88 88"),
    "🎟️": pa("M10 30 L90 30 L90 44 Q82 50 90 56 L90 70 L10 70 L10 56 Q18 50 10 44 Z", C.yel) + `<path d="M62 32 L62 68" fill="none" stroke-dasharray="5 6"/>` + star(36, 50, 10, C.red),
    "🔀": pa("M50 90 L50 30", "none") + pa("M50 24 L82 24 L92 34 L82 44 L50 44 Z", C.grn) + pa("M50 50 L18 50 L8 60 L18 70 L50 70 Z", C.blu),
    "💼": rc(10, 32, 80, 52, 8, C.brn) + pa("M36 32 L36 22 Q36 16 42 16 L58 16 Q64 16 64 22 L64 32", "none") + ln("M10 52 L90 52") + rc(44, 46, 12, 12, 2, C.yel),
    "💴": rc(8, 26, 84, 48, 6, C.grn) + ci(50, 50, 13, C.crm) + `<path d="M44 42 L50 49 L56 42 M50 49 L50 59 M45 52 L55 52" fill="none" stroke-width="3.5"/>` + ci(22, 50, 4, C.crm) + ci(78, 50, 4, C.crm),
    "💍": ci(50, 62, 26, "none") + `<circle cx="50" cy="62" r="26" fill="none" stroke="${C.yel}" stroke-width="7"/>` + pa("M36 26 L44 14 L56 14 L64 26 L50 42 Z", "#bfe8ff"),
    "👶": ci(50, 54, 34, C.skn) + pa("M44 22 Q50 12 56 22", "none") + ci(38, 52, 3, K) + ci(62, 52, 3, K) + el(50, 70, 8, 6, C.pnk) + el(30, 62, 6, 4, "#ffb3b3") + el(70, 62, 6, 4, "#ffb3b3"),
    "🏇": pa("M20 70 Q18 44 34 36 L46 18 L54 26 L50 34 Q70 34 80 46 L86 62 L76 66 L70 56 Q60 60 56 76 L46 76 L44 62 L34 64 L30 80 L20 80 Z", C.brn) + ci(42, 30, 2.5, K) + pa("M46 18 Q60 12 66 26", "none"),
    "🏠": house(C.crm, C.red),
    "📈": chart(true),
    "🎰": rc(12, 22, 66, 66, 8, C.red) + rc(20, 34, 50, 26, 4, C.wht) + ln("M37 34 L37 60 M53 34 L53 60") + ci(28, 47, 5, C.yel) + ci(45, 47, 5, C.grn) + ci(61, 47, 5, C.yel) + ln("M78 40 L88 40 L88 18") + ci(88, 14, 6, C.yel) + rc(24, 68, 42, 10, 3, C.drk),
    "📊": chart(true),
    "🧑‍🏫": rc(8, 12, 60, 44, 4, C.grn) + ln("M18 26 L46 26 M18 38 L38 38") + person(C.nav).replace("50, 86", "50, 86"),
    "🚀": pa("M50 8 Q72 26 68 62 L32 62 Q28 26 50 8 Z", C.wht) + ci(50, 34, 8, C.blu) + pa("M32 50 L18 70 L32 66 Z", C.red) + pa("M68 50 L82 70 L68 66 Z", C.red) + pa("M40 62 L50 92 L60 62 Z", C.ora),
    "🏆": pa("M28 14 L72 14 L70 42 Q66 62 50 62 Q34 62 30 42 Z", C.yel) + pa("M28 22 Q12 22 14 36 Q18 48 30 46 M72 22 Q88 22 86 36 Q82 48 70 46", "none") + rc(44, 62, 12, 14, 2, C.yel) + rc(30, 76, 40, 12, 4, C.brn) + star(50, 36, 9, C.wht),
    "🎒": rc(22, 26, 56, 62, 14, C.red) + pa("M36 26 Q36 10 50 10 Q64 10 64 26", "none") + rc(32, 54, 36, 22, 6, "#ff9a8d") + ln("M32 40 L68 40"),
    "🎉": pa("M14 88 L36 36 L66 66 Z", C.yel) + ln("M28 60 L44 66 M22 74 L34 78") + ci(70, 22, 5, C.red) + ci(84, 42, 5, C.blu) + ci(52, 16, 4, C.grn) + pa("M60 36 Q72 30 76 16", "none") + pa("M66 48 Q80 48 88 60", "none"),
    "🏁": pa("M24 90 L24 12", "none") + `<path d="M24 14 L84 14 L84 54 L24 54 Z" fill="${C.wht}"/><path d="M24 14h15v10h-15zM54 14h15v10h-15zM39 24h15v10h-15zM69 24h15v10h-15zM24 34h15v10h-15zM54 34h15v10h-15zM39 44h15v10h-15zM69 44h15v10h-15z" fill="${K}" stroke-width="0"/>`,
    "🛠️": `<g transform="rotate(45 50 50)">${rc(44, 30, 12, 62, 4, C.brn)}${rc(28, 10, 44, 20, 5, C.gry)}</g><g transform="rotate(-45 50 50)">${rc(45, 30, 10, 60, 4, C.blu)}${pa("M38 8 L38 26 Q50 36 62 26 L62 8 L56 8 L56 18 L44 18 L44 8 Z", C.gry)}</g>`,
    "🏪": rc(14, 40, 72, 48, 4, C.crm) + pa("M10 40 L18 18 L82 18 L90 40 Z", C.grn) + `<path d="M26 18 L22 40 M42 18 L40 40 M58 18 L60 40 M74 18 L78 40" fill="none" stroke-width="3"/>` + rc(22, 54, 24, 34, 3, C.blu) + rc(54, 54, 24, 18, 3, C.blu),
    "🗳️": rc(16, 44, 68, 44, 6, C.blu) + rc(34, 44, 32, 6, 2, C.drk) + rc(36, 12, 28, 34, 3, C.wht) + pa("M42 28 L48 34 L58 22", "none"),
    "🌟": star(50, 52, 40, C.yel) + ci(40, 50, 3, K) + ci(60, 50, 3, K) + ln("M44 60 Q50 65 56 60"),
    "🧺": pa("M14 46 L86 46 L76 88 L24 88 Z", C.ora) + pa("M28 46 Q30 14 50 14 Q70 14 72 46", "none") + ln("M22 60 L78 60 M26 74 L74 74 M38 46 L40 88 M62 46 L60 88"),
    "🎤": `<g transform="rotate(-30 50 50)">${rc(42, 46, 16, 46, 6, C.drk)}${ci(50, 30, 20, C.gry)}${ln("M36 26 L64 26 M34 36 L66 36")}</g>`,
    "🩺": pa("M28 12 L28 40 Q28 60 46 60 Q64 60 64 40 L64 12", "none") + pa("M46 60 L46 72 Q46 88 64 88 Q78 88 78 74 L78 64", "none") + ci(78, 56, 9, C.gry) + ci(28, 12, 4, C.drk) + ci(64, 12, 4, C.drk),
    "🧑‍🤝‍🧑": el(32, 84, 18, 12, C.blu) + ci(32, 50, 14, C.skn) + el(68, 84, 18, 12, C.pnk) + ci(68, 50, 14, C.skn) + ci(28, 50, 2, K) + ci(36, 50, 2, K) + ci(64, 50, 2, K) + ci(72, 50, 2, K) + ln("M44 74 L56 74"),
    "⚔️": `<g transform="rotate(45 50 50)">${rc(46, 8, 8, 60, 3, C.gry)}${rc(34, 64, 32, 8, 3, C.yel)}${rc(46, 72, 8, 18, 3, C.brn)}</g><g transform="rotate(-45 50 50)">${rc(46, 8, 8, 60, 3, C.gry)}${rc(34, 64, 32, 8, 3, C.yel)}${rc(46, 72, 8, 18, 3, C.brn)}</g>`,
    "🤝": pa("M6 46 L26 32 L44 40 L58 36 L94 46 L94 60 L74 62 L56 78 Q48 84 42 78 L24 64 L6 64 Z", C.skn) + ln("M44 40 L36 50 Q42 56 52 48 L62 54 M54 60 L62 68 M46 64 L54 72"),
    "🃏": `<g transform="rotate(-10 50 50)">${rc(24, 12, 52, 76, 7, C.wht)}${star(50, 50, 16, C.red)}${ln("M32 22 L32 30 M68 70 L68 78")}</g>`,
    "🏷️": pa("M14 14 L54 14 L88 48 L50 86 L14 50 Z", C.yel) + ci(32, 32, 6, C.wht),
    "📉": chart(false),
    "📜": rc(22, 18, 56, 64, 4, C.crm) + el(22, 22, 8, 8, C.crm) + el(78, 78, 8, 8, C.crm) + ln("M32 36 L68 36 M32 48 L68 48 M32 60 L56 60") + ci(64, 70, 8, C.red),
    "🔁": pa("M20 46 Q20 24 42 24 L74 24", "none") + pa("M66 14 L78 24 L66 34", "none") + pa("M80 54 Q80 76 58 76 L26 76", "none") + pa("M34 66 L22 76 L34 86", "none"),
    "💻": rc(18, 18, 64, 44, 5, C.nav) + rc(24, 24, 52, 32, 2, C.blu) + pa("M8 70 L92 70 L84 82 L16 82 Z", C.gry),
    "👔": pa("M30 10 L50 22 L70 10 L76 18 L60 30 L40 30 L24 18 Z", C.wht) + pa("M42 26 L58 26 L54 36 L62 80 L50 92 L38 80 L46 36 Z", C.blu) + ln("M48 50 L56 58 M46 64 L56 72"),
    "📚": book(22, 70, C.red) + book(28, 54, C.blu) + book(18, 38, C.grn) + book(26, 22, C.yel),
    "✏️": `<g transform="rotate(40 50 50)">${rc(40, 4, 20, 66, 4, C.yel)}${rc(40, 4, 20, 12, 4, C.pnk)}${pa("M40 70 L50 92 L60 70 Z", C.skn)}${pa("M46 84 L50 92 L54 84 Z", K)}</g>`,
    "🧭": ci(50, 50, 38, C.wht) + ci(50, 50, 30, C.crm) + pa("M50 22 L58 50 L50 78 L42 50 Z", C.red) + pa("M50 50 L58 50 L50 78 L42 50 Z", C.gry) + ci(50, 50, 4, K),
    "🌸": [0, 72, 144, 216, 288].map(a => `<ellipse cx="50" cy="28" rx="14" ry="20" fill="${C.pnk}" transform="rotate(${a} 50 50)"/>`).join("") + ci(50, 50, 8, C.yel),
    "⚡": pa("M58 6 L22 56 L46 56 L38 94 L78 40 L54 40 Z", C.yel),
    "🍙": pa("M50 12 Q78 40 84 70 Q86 86 70 86 L30 86 Q14 86 16 70 Q22 40 50 12 Z", C.wht) + rc(34, 62, 32, 24, 3, C.drk) + ci(42, 46, 2.5, K) + ci(58, 46, 2.5, K),
    "🌑": ci(50, 50, 36, C.nav) + ci(36, 40, 7, "#3a5590") + ci(62, 62, 9, "#3a5590") + ci(64, 32, 4, "#3a5590"),
    // ---------------- 家
    "🏢": bldg(C.gry, 26, 12, 48, 78) + rc(42, 74, 16, 16, 2, C.brn),
    "🏬": bldg(C.crm, 14, 26, 72, 64) + rc(14, 20, 72, 10, 3, C.pnk),
    "🏡": house(C.crm, C.ora) + el(16, 80, 10, 10, C.grn) + el(86, 78, 10, 12, C.grn),
    "🏘️": house(C.crm, C.blu, -14, 10, 0.75) + house(C.crm, C.red, 36, 2, 0.75),
    "🌊": house(C.wht, C.blu, 12, -6, 0.75) + pa("M4 82 Q16 70 28 82 Q40 94 52 82 Q64 70 76 82 Q88 94 96 84 L96 96 L4 96 Z", C.blu),
    "🏛️": pa("M10 34 L50 10 L90 34 Z", C.crm) + rc(14, 34, 72, 8, 2, C.crm) + rc(20, 44, 10, 34, 2, C.wht) + rc(38, 44, 10, 34, 2, C.wht) + rc(54, 44, 10, 34, 2, C.wht) + rc(70, 44, 10, 34, 2, C.wht) + rc(10, 78, 80, 10, 2, C.crm),
    "🏰": rc(22, 40, 56, 48, 2, C.gry) + rc(12, 26, 20, 62, 2, C.gry) + rc(68, 26, 20, 62, 2, C.gry) + pa("M12 26 L22 8 L32 26 Z", C.red) + pa("M68 26 L78 8 L88 26 Z", C.red) + pa("M40 88 L40 66 Q50 56 60 66 L60 88 Z", C.brn) + rc(42, 44, 16, 12, 2, C.blu),
    "🏝️": pa("M6 80 Q50 62 94 80 L94 94 L6 94 Z", C.yel) + pa("M52 78 Q48 50 56 30", "none") + pa("M56 30 Q36 18 22 32 Q40 28 56 30 Q66 12 84 18 Q66 24 56 30 Q78 34 82 48 Q66 36 56 30", C.grn) + ci(60, 36, 4, C.brn),
    // ---------------- 趣味
    "🎹": rc(8, 26, 84, 52, 6, C.wht) + ln("M22 26 L22 78 M36 26 L36 78 M50 26 L50 78 M64 26 L64 78 M78 26 L78 78") + `<g stroke-width="0" fill="${K}"><rect x="17" y="26" width="9" height="28"/><rect x="31" y="26" width="9" height="28"/><rect x="59" y="26" width="9" height="28"/><rect x="73" y="26" width="9" height="28"/></g>`,
    "⚽": ci(50, 50, 38, C.wht) + pa("M50 34 L64 44 L58 60 L42 60 L36 44 Z", K) + ln("M50 34 L50 12 M64 44 L84 38 M58 60 L70 80 M42 60 L30 80 M36 44 L16 38"),
    "🖌️": `<g transform="rotate(40 50 50)">${rc(44, 4, 12, 50, 4, C.brn)}${rc(42, 50, 16, 10, 2, C.gry)}${pa("M42 60 Q40 84 50 96 Q60 84 58 60 Z", C.pur)}</g>`,
    "🎣": pa("M14 88 L70 16", "none") + pa("M70 16 Q86 30 84 70", "none") + pa("M74 72 Q84 82 94 72 Q84 62 74 72 Z", C.blu) + pa("M68 72 L76 66 L76 78 Z", C.blu) + rc(12, 74, 14, 8, 3, C.red),
    "🎮": pa("M18 36 Q4 36 8 66 Q12 84 24 76 L34 66 L66 66 L76 76 Q88 84 92 66 Q96 36 82 36 Z", C.gry) + ln("M26 46 L26 58 M20 52 L32 52") + ci(68, 48, 4.5, C.red) + ci(78, 56, 4.5, C.blu),
    "🎸": `<g transform="rotate(35 50 50)">${rc(45, 2, 10, 46, 3, C.brn)}${pa("M50 44 Q30 44 32 62 Q20 70 28 86 Q40 98 50 96 Q60 98 72 86 Q80 70 68 62 Q70 44 50 44 Z", C.red)}${ci(50, 70, 7, K)}</g>`,
    "🍰": pa("M14 50 L86 34 L86 76 L14 84 Z", C.crm) + pa("M14 50 L86 34 L86 46 L14 62 Z", C.pnk) + pa("M14 50 L50 22 L86 34 Z", C.wht) + ci(56, 22, 7, C.red),
    "📷": rc(10, 30, 80, 54, 8, C.gry) + rc(30, 20, 22, 12, 3, C.gry) + ci(50, 58, 18, C.nav) + ci(50, 58, 9, C.blu) + ci(76, 42, 4, C.yel),
    "🏕️": pa("M10 84 L50 16 L90 84 Z", C.ora) + pa("M50 16 L50 84", "none") + pa("M38 84 L50 56 L62 84 Z", C.brn),
    "💃": ci(54, 18, 10, C.skn) + pa("M52 30 L44 52 L22 86 L74 86 L58 52 Z", C.red) + ln("M50 36 L28 26 M56 36 L80 46"),
    // ---------------- ゴール ほか
    "🎓": pa("M6 40 L50 20 L94 40 L50 60 Z", K) + pa("M26 50 L26 70 Q50 84 74 70 L74 50", C.drk) + ln("M86 44 L86 72") + ci(86, 74, 4, C.yel),
    "🍵": pa("M16 40 L84 40 L76 76 Q72 88 50 88 Q28 88 24 76 Z", C.grn) + pa("M84 48 Q96 50 92 62 Q88 72 78 68", "none") + ln("M38 30 Q34 20 40 12 M52 30 Q48 20 54 12"),
    "🌏": ci(50, 50, 38, C.blu) + pa("M30 26 Q44 22 48 34 Q40 44 30 42 Q20 40 30 26 Z M54 54 Q70 46 76 60 Q72 76 60 78 Q50 70 54 54 Z", C.grn),
    "🌍": ci(50, 50, 38, C.blu) + pa("M30 26 Q44 22 48 34 Q40 44 30 42 Q20 40 30 26 Z M54 54 Q70 46 76 60 Q72 76 60 78 Q50 70 54 54 Z", C.grn),
    // ---------------- 下の ボタン
    "📖": pa("M50 26 Q32 16 8 20 L8 80 Q32 76 50 86 Q68 76 92 80 L92 20 Q68 16 50 26 Z", C.wht) + ln("M50 26 L50 86 M18 36 L40 38 M18 50 L40 52 M60 38 L82 36 M60 52 L82 50"),
    "🎵": pa("M36 78 L36 22 L82 12 L82 66", "none") + el(28, 78, 12, 10, C.pur) + el(74, 68, 12, 10, C.pur) + pa("M36 34 L82 24", "none"),
    "🔊": pa("M12 38 L30 38 L52 18 L52 82 L30 62 L12 62 Z", C.gry) + ln("M64 36 Q74 50 64 64 M74 26 Q90 50 74 74"),
    "🔇": pa("M12 38 L30 38 L52 18 L52 82 L30 62 L12 62 Z", C.gry) + ln("M64 36 L88 64 M88 36 L64 64"),
    "📣": pa("M14 40 L56 18 L56 82 L14 60 Z", C.red) + rc(8, 40, 10, 20, 3, C.gry) + pa("M24 60 L30 84 L42 84 L38 66", C.gry) + ln("M68 34 L84 26 M70 50 L90 50 M68 66 L84 74"),
    "⏹": rc(18, 18, 64, 64, 12, C.red) + rc(36, 36, 28, 28, 4, C.wht),
    // ---------------- えらぶ 画面に よく 出る もの
    "🙂": ci(50, 50, 38, C.yel) + ci(38, 44, 4, K) + ci(62, 44, 4, K) + ln("M36 60 Q50 72 64 60"),
    "👫": el(32, 84, 18, 12, C.blu) + ci(32, 52, 14, C.skn) + el(68, 84, 18, 12, C.pnk) + ci(68, 52, 14, C.skn) + pa("M54 50 Q56 34 68 36 Q80 34 82 50", C.brn) + pa("M20 46 Q22 36 32 36 Q42 36 44 46", C.drk),
    "🧳": rc(14, 30, 72, 54, 8, C.ora) + pa("M38 30 L38 20 L62 20 L62 30", "none") + ln("M14 50 L86 50") + rc(28, 30, 8, 54, 2, C.brn) + rc(64, 30, 8, 54, 2, C.brn),
    "🏦": pa("M8 36 L50 12 L92 36 Z", C.crm) + rc(14, 36, 72, 8, 2, C.crm) + rc(22, 46, 8, 30, 2, C.wht) + rc(46, 46, 8, 30, 2, C.wht) + rc(70, 46, 8, 30, 2, C.wht) + rc(8, 78, 84, 10, 2, C.crm) + coin(50, 26, 7),
    "🖋️": `<g transform="rotate(40 50 50)">${rc(42, 2, 16, 56, 4, C.nav)}${pa("M42 58 L58 58 L50 92 Z", C.yel)}${ln("M50 70 L50 84")}</g>`,
    "🔨": `<g transform="rotate(-35 50 50)">${rc(45, 34, 10, 60, 3, C.brn)}${rc(24, 14, 52, 22, 4, C.gry)}</g>`,
    "💹": chart(true),
    "🌙": pa("M62 10 Q24 14 22 52 Q24 88 62 90 Q36 76 36 50 Q36 24 62 10 Z", C.yel),
    "📺": rc(10, 24, 80, 56, 8, C.gry) + rc(18, 32, 64, 40, 4, C.blu) + ln("M36 10 L50 24 L64 10"),
    "💡": pa("M50 10 Q78 10 78 40 Q78 56 64 66 L64 76 L36 76 L36 66 Q22 56 22 40 Q22 10 50 10 Z", C.yel) + rc(38, 76, 24, 14, 3, C.gry),
    "🔥": pa("M50 92 Q18 88 20 60 Q22 40 38 28 Q36 44 48 48 Q44 26 62 8 Q62 30 74 42 Q86 56 80 72 Q74 90 50 92 Z", C.ora) + pa("M50 88 Q36 84 38 70 Q40 60 50 54 Q52 66 60 70 Q64 84 50 88 Z", C.yel),
    "💪": pa("M20 70 Q18 48 36 44 L40 30 Q38 18 50 16 Q62 18 58 32 L54 46 Q76 44 84 60 Q90 80 70 86 L30 86 Q20 84 20 70 Z", C.skn),
    "🚪": rc(26, 10, 48, 80, 4, C.brn) + ci(64, 52, 4, C.yel),
    "💸": rc(16, 40, 60, 34, 5, C.grn) + ci(46, 57, 9, C.crm) + pa("M70 30 Q78 18 90 22 M62 26 Q66 12 76 10", "none"),
    "🌱": pa("M50 90 L50 50", "none") + pa("M50 56 Q24 58 18 32 Q44 30 50 56 Z", C.grn) + pa("M50 50 Q60 24 86 24 Q84 50 50 50 Z", C.grn) + rc(30, 82, 40, 10, 3, C.brn),
    "🎤2": "",
  };
  // ---------------- しごと（絵文字 → 絵）
  Object.assign(D, {
    "🥐": pa("M10 62 Q10 40 30 38 Q40 22 60 26 Q86 30 90 58 Q76 50 66 56 Q56 46 44 54 Q30 48 22 60 Z", C.ora) + ln("M40 34 L44 52 M58 30 L58 48"),
    "🚌": rc(10, 22, 80, 54, 10, C.yel) + rc(18, 30, 64, 20, 3, C.blu) + ln("M41 30 L41 50 M61 30 L61 50") + ci(28, 78, 8, C.drk) + ci(72, 78, 8, C.drk),
    "🌾": pa("M50 92 L50 30 M50 70 L30 40 M50 70 L70 40", "none") + el(50, 22, 7, 14, C.yel) + el(28, 34, 6, 12, C.yel) + el(72, 34, 6, 12, C.yel),
    "🎥": rc(10, 36, 56, 40, 6, C.gry) + pa("M66 48 L90 36 L90 76 L66 64 Z", C.gry) + ci(26, 26, 10, C.nav) + ci(50, 26, 10, C.nav),
    "📦": pa("M14 34 L50 18 L86 34 L86 74 L50 90 L14 74 Z", C.ora) + ln("M14 34 L50 50 L86 34 M50 50 L50 90") + pa("M30 26 L66 42 L66 56", "none"),
    "🐟": pa("M10 50 Q34 20 66 34 L90 20 L84 50 L90 80 L66 66 Q34 80 10 50 Z", C.blu) + ci(30, 46, 4, K),
    "🛡️": pa("M50 8 L86 20 Q86 66 50 92 Q14 66 14 20 Z", C.blu) + pa("M50 20 L74 28 Q72 60 50 78 Z", C.wht),
    "🏭": pa("M10 88 L10 46 L32 34 L32 46 L54 34 L54 46 L76 34 L76 88 Z", C.gry) + rc(76, 14, 12, 74, 2, C.red) + rc(20, 60, 10, 10, 2, C.yel) + rc(42, 60, 10, 10, 2, C.yel),
    "🚚": rc(6, 28, 56, 44, 4, C.wht) + pa("M62 40 L80 40 L94 56 L94 72 L62 72 Z", C.blu) + ci(24, 76, 8, C.drk) + ci(76, 76, 8, C.drk),
    "🍜": pa("M10 46 L90 46 Q88 84 50 86 Q12 84 10 46 Z", C.red) + ln("M24 46 Q30 30 40 46 Q48 30 56 46") + ln("M60 10 L80 46 M74 10 L88 44"),
    "🌳": rc(44, 60, 12, 30, 3, C.brn) + ci(50, 40, 30, C.grn) + ci(32, 50, 14, C.grn) + ci(68, 50, 14, C.grn),
    "🧹": `<g transform="rotate(30 50 50)">${rc(46, 2, 8, 54, 3, C.brn)}${pa("M32 56 L68 56 L76 96 L24 96 Z", C.yel)}${ln("M40 62 L36 94 M50 62 L50 94 M60 62 L64 94")}</g>`,
    "✂️": ci(28, 72, 12, C.red) + ci(72, 72, 12, C.red) + pa("M34 62 L70 10 M66 62 L30 10", "none"),
    "🍳": ci(42, 54, 30, C.drk) + el(42, 54, 20, 16, C.wht) + ci(42, 54, 8, C.yel) + rc(70, 48, 26, 10, 4, C.brn),
    "🔧": `<g transform="rotate(45 50 50)">${rc(44, 30, 12, 64, 5, C.gry)}${pa("M30 6 L30 26 Q50 42 70 26 L70 6 L60 6 L60 18 L40 18 L40 6 Z", C.gry)}</g>`,
    "⌨️": rc(6, 28, 88, 46, 6, C.gry) + `<g stroke-width="3">${[14, 28, 42, 56, 70].map(x => rc(x, 36, 10, 9, 2, C.wht) + rc(x + 4, 50, 10, 9, 2, C.wht)).join("")}${rc(26, 62, 48, 7, 2, C.wht)}</g>`,
    "🚒": rc(6, 34, 66, 40, 4, C.red) + pa("M72 44 L86 44 L94 58 L94 74 L72 74 Z", C.red) + rc(10, 22, 56, 8, 3, C.gry) + ci(26, 78, 8, C.drk) + ci(76, 78, 8, C.drk),
    "👮": person(C.nav, pa("M24 36 Q50 10 76 36 L70 42 L30 42 Z", C.nav) + star(50, 28, 6, C.yel)),
    "🪖": pa("M12 64 Q12 22 50 22 Q88 22 88 64 Z", "#7d8f5a") + rc(6, 62, 88, 10, 4, "#7d8f5a"),
    "🐩": ci(62, 30, 14, C.wht) + ci(36, 56, 18, C.wht) + ci(62, 58, 12, C.wht) + ci(30, 84, 7, C.wht) + ci(64, 84, 7, C.wht) + ci(66, 28, 2.5, K),
    "🗂️": pa("M10 26 L40 26 L46 34 L90 34 L90 84 L10 84 Z", C.yel) + rc(18, 42, 64, 10, 2, C.wht),
    "🛍️": pa("M18 34 L82 34 L88 90 L12 90 Z", C.pnk) + pa("M36 40 L36 26 Q36 12 50 12 Q64 12 64 26 L64 40", "none"),
    "💉": `<g transform="rotate(-45 50 50)">${rc(40, 24, 20, 50, 3, C.wht)}${rc(36, 74, 28, 6, 2, C.gry)}${rc(46, 80, 8, 12, 2, C.gry)}${ln("M50 24 L50 6")}${rc(40, 50, 20, 24, 0, "#bfe8ff")}</g>`,
    "🧸": ci(30, 24, 10, C.brn) + ci(70, 24, 10, C.brn) + ci(50, 40, 22, C.brn) + el(50, 76, 22, 18, C.brn) + el(50, 46, 9, 7, C.crm) + ci(42, 36, 2.5, K) + ci(58, 36, 2.5, K),
    "🪥": rc(10, 54, 70, 12, 5, C.tea) + rc(60, 30, 28, 24, 3, C.wht) + ln("M66 30 L66 54 M74 30 L74 54 M82 30 L82 54"),
    "🦿": pa("M44 10 L56 10 L56 50 L64 84 L80 84 L80 92 L52 92 L44 52 Z", C.gry) + ci(50, 50, 7, C.blu),
    "🧑‍🍳": person(C.wht, rc(32, 10, 36, 20, 8, C.wht) + ci(36, 12, 9, C.wht) + ci(50, 8, 10, C.wht) + ci(64, 12, 9, C.wht)),
    "📐": pa("M12 88 L12 14 L86 88 Z", C.yel) + pa("M24 76 L24 44 L56 76 Z", C.crm),
    "🏫": rc(12, 40, 76, 48, 3, C.crm) + pa("M30 40 L50 14 L70 40 Z", C.red) + ci(50, 30, 6, C.wht) + rc(42, 66, 16, 22, 2, C.brn) + rc(20, 52, 12, 10, 2, C.blu) + rc(68, 52, 12, 10, 2, C.blu),
    "📰": rc(12, 16, 76, 68, 4, C.wht) + rc(20, 26, 28, 22, 2, C.gry) + ln("M56 28 L80 28 M56 40 L80 40 M20 58 L80 58 M20 70 L70 70"),
    "✈️": plane(45),
    "🛫": plane(30),
    "⚖️": ln("M50 14 L50 84 M16 26 L84 26") + rc(34, 82, 32, 8, 3, C.yel) + pa("M16 26 L6 54 L26 54 Z", "none") + el(16, 56, 14, 6, C.yel) + pa("M84 26 L74 54 L94 54 Z", "none") + el(84, 56, 14, 6, C.yel),
    "🧮": rc(10, 16, 80, 68, 6, C.brn) + rc(16, 22, 68, 56, 3, C.crm) + `<g stroke-width="2.5">${[32, 50, 68].map(y => ln(`M16 ${y} L84 ${y}`) + [26, 40, 58, 72].map(x => ci(x, y, 5, y === 50 ? C.red : C.blu)).join("")).join("")}</g>`,
    "🌐": ci(50, 50, 38, C.tea) + el(50, 50, 16, 38, "none") + ln("M12 50 L88 50 M18 30 L82 30 M18 70 L82 70"),
    "🏗️": rc(18, 20, 10, 70, 2, C.yel) + rc(18, 18, 70, 8, 2, C.yel) + ln("M28 26 L18 18 M70 26 L70 50") + rc(62, 50, 16, 12, 2, C.gry) + rc(8, 84, 32, 8, 2, C.gry),
    "🕊️": pa("M10 54 Q30 44 46 52 Q40 26 60 16 Q60 34 66 44 Q82 40 92 46 Q80 52 74 58 Q66 78 40 74 Q24 70 10 54 Z", C.wht) + ci(78, 46, 2.5, K) + pa("M86 46 L96 48 L88 52", C.ora),
    "🎙️": rc(36, 10, 28, 46, 14, C.gry) + ln("M40 24 L60 24 M40 34 L60 34") + pa("M26 44 Q26 70 50 70 Q74 70 74 44", "none") + ln("M50 70 L50 86") + rc(32, 84, 36, 8, 3, C.drk),
    "🔬": `<g transform="rotate(-25 50 50)">${rc(40, 8, 16, 44, 4, C.gry)}${rc(36, 50, 24, 8, 3, C.drk)}</g>` + pa("M20 88 L80 88", "none") + pa("M44 66 Q30 70 36 88", "none") + rc(52, 62, 28, 8, 3, C.gry),
    "🤖": rc(20, 28, 60, 48, 10, C.gry) + ci(38, 50, 7, C.blu) + ci(62, 50, 7, C.blu) + ln("M40 64 L60 64 M50 28 L50 14") + ci(50, 12, 5, C.red) + rc(10, 42, 10, 16, 3, C.gry) + rc(80, 42, 10, 16, 3, C.gry),
    "🐾": el(50, 64, 20, 16, C.brn) + el(26, 42, 8, 10, C.brn) + el(42, 28, 8, 10, C.brn) + el(58, 28, 8, 10, C.brn) + el(74, 42, 8, 10, C.brn),
    "💊": `<g transform="rotate(-40 50 50)">${rc(20, 36, 60, 28, 14, C.wht)}${pa("M50 36 L36 36 Q20 36 20 50 Q20 64 36 64 L50 64 Z", C.red)}</g>`,
    "🦷": pa("M22 20 Q36 10 50 18 Q64 10 78 20 Q90 34 80 52 Q74 64 72 88 Q62 92 58 70 Q54 60 50 60 Q46 60 42 70 Q38 92 28 88 Q26 64 20 52 Q10 34 22 20 Z", C.wht),
    "🧑‍⚖️": `<g transform="rotate(-35 50 50)">${rc(28, 20, 44, 20, 6, C.brn)}${rc(46, 40, 8, 46, 3, C.brn)}</g>` + rc(54, 76, 38, 12, 4, C.brn),
    "🔌": rc(30, 30, 40, 36, 8, C.gry) + ln("M40 30 L40 14 M60 30 L60 14 M50 66 Q50 90 76 86"),
    "🐙": pa("M22 50 Q20 14 50 14 Q80 14 78 50 L84 80 Q76 84 72 70 L66 86 Q58 86 58 72 L50 88 Q42 88 42 72 L34 86 Q26 86 28 70 Q20 84 14 80 Z", C.pnk) + ci(40, 40, 4, K) + ci(60, 40, 4, K),
    "👛": pa("M14 44 L86 44 Q88 88 50 88 Q12 88 14 44 Z", C.pur) + pa("M36 44 Q36 22 50 22 Q64 22 64 44", "none") + ci(50, 44, 5, C.yel),
    "🏃": ci(58, 16, 10, C.skn) + pa("M54 28 L44 54 L26 64 M44 54 L58 70 L52 92 M50 36 L70 46 L82 38 M48 34 L32 38 L24 30", "none"),
    "🐶": ci(50, 52, 30, C.crm) + el(22, 44, 10, 20, C.brn) + el(78, 44, 10, 20, C.brn) + ci(40, 48, 4, K) + ci(60, 48, 4, K) + el(50, 62, 7, 5, K),
    "🙅": ci(50, 40, 22, C.skn) + ci(42, 38, 2.5, K) + ci(58, 38, 2.5, K) + ln("M44 50 L56 50 M18 62 L82 94 M82 62 L18 94"),
    "🛑": pa("M34 8 L66 8 L92 34 L92 66 L66 92 L34 92 L8 66 L8 34 Z", C.red) + ln("M30 50 L70 50"),
    "🏯": pa("M10 38 L50 14 L90 38 Z", C.drk) + rc(22, 38, 56, 18, 2, C.wht) + pa("M14 60 L50 44 L86 60 Z", C.drk) + rc(26, 60, 48, 28, 2, C.wht) + rc(42, 70, 16, 18, 2, C.brn),
    "🧑‍💻": person(C.tea) + rc(24, 66, 52, 28, 4, C.gry),
    "🌿": pa("M20 86 Q40 50 82 16", "none") + pa("M40 60 Q20 56 18 38 Q36 38 40 60 Z M54 44 Q52 24 70 18 Q72 38 54 44 Z M60 40 Q80 44 86 60 Q66 62 60 40 Z", C.grn),
    "🛤️": pa("M36 10 L18 90 M64 10 L82 90", "none") + ln("M32 24 L68 24 M28 42 L72 42 M24 60 L76 60 M20 78 L80 78"),
    "🌋": pa("M6 90 L38 30 L62 30 L94 90 Z", C.brn) + pa("M38 30 Q44 40 50 32 Q56 40 62 30", C.red) + pa("M44 22 Q36 8 50 6 Q64 8 56 22", C.gry),
    "🏙️": bldg(C.gry, 8, 36, 28, 54) + bldg(C.crm, 36, 14, 30, 76) + bldg(C.gry, 66, 44, 26, 46),
    "👨‍👩‍👧": el(26, 84, 16, 12, C.blu) + ci(26, 54, 12, C.skn) + el(74, 84, 16, 12, C.pnk) + ci(74, 54, 12, C.skn) + el(50, 88, 11, 8, C.yel) + ci(50, 68, 9, C.skn),
    "☁️": pa("M24 74 Q8 74 10 58 Q12 44 28 46 Q30 26 50 26 Q70 26 72 44 Q90 42 90 60 Q90 74 74 74 Z", C.wht),
    "🌤️": ci(36, 36, 18, C.yel) + pa("M36 80 Q22 80 24 66 Q26 54 40 56 Q42 40 58 40 Q74 40 76 56 Q92 54 92 68 Q92 80 78 80 Z", C.wht),
    "💤": `<g fill="none" stroke-width="5">${ln("M20 30 L44 30 L20 56 L44 56")}${ln("M54 52 L72 52 L54 72 L72 72")}</g>`,
  });
  // 名前の ある 絵文字が おなじ 絵を つかう ものを まとめる
  Object.assign(D, { "🍽": D["🍽️"], "🖌": D["🖌️"], "🛠": D["🛠️"], "🗳": D["🗳️"], "⚔": D["⚔️"], "🏘": D["🏘️"], "🏛": D["🏛️"], "🏝": D["🏝️"], "🏕": D["🏕️"],
    "🛡": D["🛡️"], "✂": D["✂️"], "⌨": D["⌨️"], "🗂": D["🗂️"], "🛍": D["🛍️"], "✈": D["✈️"], "⚖": D["⚖️"], "🏗": D["🏗️"], "🕊": D["🕊️"], "🎙": D["🎙️"], "🖋": D["🖋️"],
    "🏷": D["🏷️"], "🎟": D["🎟️"], "🌤": D["🌤️"], "☁": D["☁️"], "🛤": D["🛤️"], "🎤": D["🎤"], "🍪": D["🍰"] });
  delete D["🎤2"];

  const svg = e => (D[e] ? wrap(D[e]) : "");
  // 絵文字の 見つけかた（つなぎ文字 ZWJ・異体字セレクタ も ひとまとまりに）
  const EMO = /(?:[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B50}\u{231A}-\u{23FF}]\uFE0F?(?:\u200D[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]\uFE0F?)*)/gu;
  const esc = t => String(t ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  function html(t) {
    return esc(t).replace(EMO, m => { const k = D[m] ? m : D[m.replace(/\uFE0F/g, "")] ? m.replace(/\uFE0F/g, "") : ""; return k ? wrap(D[k]) : m; });
  }

  // ---------------- スタンプ（キャラクターの 表情）
  // 👍 ぴょん（うさぎ）・😆 みけ（ねこ）・😮 ごろ（くま）・😭 ぽち（いぬ）・🔥 こん（きつね）・🙏 ぺた（ペンギン）・🎉 ささ（パンダ）・🤔 けろ（かえる）
  const SC = { "👍": 0, "😆": 1, "😮": 2, "😭": 3, "🔥": 7, "🙏": 4, "🎉": 8, "🤔": 5 };
  function head(c) {
    const b = c.body, i = c.inner, st = c.body === "#ffffff" || c.body === "#f7f1ea" ? `stroke="#cfc4b8" stroke-width="2"` : `stroke="${K}" stroke-width="2.5"`;
    const ear = {
      usagi: `<ellipse cx="36" cy="18" rx="8" ry="20" fill="${b}" ${st}/><ellipse cx="64" cy="18" rx="8" ry="20" fill="${b}" ${st}/><ellipse cx="36" cy="20" rx="4" ry="13" fill="${i}"/><ellipse cx="64" cy="20" rx="4" ry="13" fill="${i}"/>`,
      neko: `<path d="M22 38 L26 10 L44 28 Z" fill="${b}" ${st}/><path d="M78 38 L74 10 L56 28 Z" fill="${b}" ${st}/>`,
      kuma: `<circle cx="26" cy="28" r="11" fill="${b}" ${st}/><circle cx="74" cy="28" r="11" fill="${b}" ${st}/><circle cx="26" cy="28" r="5" fill="${i}"/><circle cx="74" cy="28" r="5" fill="${i}"/>`,
      inu: `<ellipse cx="20" cy="46" rx="9" ry="18" fill="${i}" ${st}/><ellipse cx="80" cy="46" rx="9" ry="18" fill="${i}" ${st}/>`,
      pen: "", kaeru: `<circle cx="34" cy="28" r="12" fill="${b}" ${st}/><circle cx="66" cy="28" r="12" fill="${b}" ${st}/>`,
      kitsune: `<path d="M20 42 L24 6 L46 28 Z" fill="${b}" ${st}/><path d="M80 42 L76 6 L54 28 Z" fill="${b}" ${st}/>`,
      panda: `<circle cx="26" cy="28" r="11" fill="#2b2b2b"/><circle cx="74" cy="28" r="11" fill="#2b2b2b"/>`,
    }[c.ear] || "";
    return ear + `<ellipse cx="50" cy="56" rx="34" ry="31" fill="${b}" ${st}/>` + (c.ear === "pen" ? `<ellipse cx="50" cy="62" rx="24" ry="22" fill="#fff"/>` : "") +
      (c.ear === "panda" ? `<ellipse cx="37" cy="52" rx="8" ry="9" fill="#2b2b2b" transform="rotate(-20 37 52)"/><ellipse cx="63" cy="52" rx="8" ry="9" fill="#2b2b2b" transform="rotate(20 63 52)"/>` : "");
  }
  const cheek = `<ellipse cx="28" cy="64" rx="6" ry="4" fill="#ff9aa8" opacity=".6"/><ellipse cx="72" cy="64" rx="6" ry="4" fill="#ff9aa8" opacity=".6"/>`;
  const EYE = c => (c.ear === "panda" ? "#fff" : K);
  const FACE = {
    "👍": c => `${ci(39, 52, 4.5, EYE(c))}${ci(61, 52, 4.5, EYE(c))}<path d="M40 66 Q50 76 60 66" fill="none" stroke="${K}" stroke-width="3" stroke-linecap="round"/>${cheek}
      <g ${G} stroke-width="3.5"><path d="M74 96 L74 74 L80 74 L84 60 Q90 60 89 68 L88 74 L98 74 Q100 80 98 86 L96 96 Z" fill="${C.skn}"/></g>`,
    "😆": () => `<path d="M33 54 L41 48 L33 44 M67 54 L59 48 L67 44" fill="none" stroke="${K}" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"/><path d="M38 62 Q50 82 62 62 Z" fill="#c0392b" stroke="${K}" stroke-width="3"/>${cheek}`,
    "😮": c => `${ci(39, 50, 6, EYE(c))}${ci(61, 50, 6, EYE(c))}${ci(41, 48, 2, "#fff")}${ci(63, 48, 2, "#fff")}<ellipse cx="50" cy="70" rx="7" ry="9" fill="#7a2b2b" stroke="${K}" stroke-width="3"/>` + `<path d="M84 14 L84 30 M84 36 L84 38" stroke="${C.red}" stroke-width="5" stroke-linecap="round"/>`,
    "😭": () => `<path d="M32 52 Q39 46 46 52 M54 52 Q61 46 68 52" fill="none" stroke="${K}" stroke-width="3.5" stroke-linecap="round"/><path d="M42 72 Q50 64 58 72" fill="none" stroke="${K}" stroke-width="3" stroke-linecap="round"/>
      <path d="M36 56 Q30 72 34 86 Q40 90 40 80 Q40 70 38 56 Z M64 56 Q70 72 66 86 Q60 90 60 80 Q60 70 62 56 Z" fill="${C.blu}" opacity=".9"/>`,
    "🔥": c => `<path d="M32 46 L46 52 M68 46 L54 52" stroke="${K}" stroke-width="3.5" stroke-linecap="round"/>${ci(40, 56, 4, EYE(c))}${ci(60, 56, 4, EYE(c))}<path d="M42 70 L58 70" stroke="${K}" stroke-width="3.5" stroke-linecap="round"/>
      <g transform="translate(64 -4) scale(.38)"><g ${G}>${D["🔥"]}</g></g>`,
    "🙏": c => `<path d="M33 54 Q39 58 45 54 M55 54 Q61 58 67 54" fill="none" stroke="${K}" stroke-width="3.5" stroke-linecap="round"/><path d="M45 68 Q50 72 55 68" fill="none" stroke="${K}" stroke-width="3" stroke-linecap="round"/>${cheek}
      <g ${G} stroke-width="3"><path d="M50 98 L42 98 Q38 86 46 74 L50 70 Z" fill="${C.skn}"/><path d="M50 98 L58 98 Q62 86 54 74 L50 70 Z" fill="${C.skn}"/></g>`,
    "🎉": c => `<path d="M33 54 L41 48 L33 44 M67 54 L59 48 L67 44" fill="none" stroke="#fff" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"/><path d="M40 64 Q50 76 60 64 Z" fill="#c0392b" stroke="${K}" stroke-width="3"/>
      <path d="M38 26 L50 -4 L62 26 Z" fill="${C.pur}" stroke="${K}" stroke-width="3" stroke-linejoin="round"/>${ci(50, -4, 5, C.yel)}${ci(14, 20, 4, C.red)}${ci(88, 26, 4, C.grn)}${ci(84, 8, 3, C.blu)}${ci(10, 40, 3, C.yel)}`,
    "🤔": c => `${ci(39, 50, 4.5, EYE(c))}<path d="M55 48 L66 50" stroke="${K}" stroke-width="3.5" stroke-linecap="round"/><path d="M42 68 Q50 64 58 70" fill="none" stroke="${K}" stroke-width="3" stroke-linecap="round"/>
      <g ${G} stroke-width="3"><path d="M30 96 Q26 84 36 78 L44 76 Q48 78 44 82 L40 84 Q46 92 40 98 Z" fill="${C.skn}"/></g><text x="80" y="30" font-size="30" font-weight="900" fill="${C.nav}" stroke="none" font-family="sans-serif">?</text>`,
  };
  function stamp(e) {
    const chars = window.LIFE_CHARS && window.LIFE_CHARS.list, f = FACE[e];
    if (!chars || !f) return "";
    const c = chars[SC[e]] || chars[0];
    return `<svg viewBox="0 -10 100 110" class="stp" aria-label="${esc(e)}">${head(c)}${f(c)}</svg>`;
  }

  window.LIFE_ICONS = { svg, html, has: e => !!D[e], stamp, list: () => Object.keys(D) };
})();
