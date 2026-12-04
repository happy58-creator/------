/* みらいすごろくの 人の キャラクター（10人）。いただいた イラストを もとに SVG で 描きなおした もの
   動かせるように 部品を 分けて いる：.p-head（頭）・.p-eyes（目：まばたき）・.p-mouth（口：ふつう／あける／しょんぼり）
   .p-arm-l / .p-arm-r（うで）・.p-leg-l / .p-leg-r（あし）。動きは style.css の .chr（cheer・sad・h0/h1・wave）
   life_chars.js の あとに 読みこむ */
(function () {
  "use strict";
  const O = "#3b2c28", SKIN = "#fde3cf", BLUSH = "#f6a7a0";
  const st = (fill, w = 2.2) => `fill="${fill}" stroke="${O}" stroke-width="${w}" stroke-linejoin="round" stroke-linecap="round"`;
  const line = (c = O, w = 2) => `fill="none" stroke="${c}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"`;
  // 左右反転（"x,y" の x の 符号を かえる）
  const mir = d => d.replace(/(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/g, (_, x, y) => `${-x},${y}`);
  const pair = (d, attrs) => `<path d="${d}" ${attrs}/><path d="${mir(d)}" ${attrs}/>`;

  // ---- 顔 ----
  const EYES = {
    open: (iris = "#6b4630") => [-13, 13].map(cx => `<ellipse cx="${cx}" cy="6" rx="6.3" ry="7.8" fill="#2c211d"/><ellipse cx="${cx}" cy="8" rx="4.7" ry="5.2" fill="${iris}"/>
      <circle cx="${cx - 2}" cy="3" r="2.4" fill="#fff"/><circle cx="${cx + 2.2}" cy="9.5" r="1.1" fill="#fff"/>
      <path d="M${cx - 7.5},${-1} Q${cx},${-5.5} ${cx + 7.5},${-1}" ${line("#2c211d", 2.6)}/>`).join(""),
    smile: () => [-13, 13].map(cx => `<path d="M${cx - 6.5},7 Q${cx},0 ${cx + 6.5},7" ${line("#2c211d", 2.8)}/>`).join(""),
  };
  const BROWS = {
    soft: `<path d="M-19,-7 Q-13,-10 -7,-7" ${line("#5a3d2e", 2)}/><path d="M7,-7 Q13,-10 19,-7" ${line("#5a3d2e", 2)}/>`,
    sharp: `<path d="M-20,-9 L-7,-5" ${line("#2c211d", 2.6)}/><path d="M20,-9 L7,-5" ${line("#2c211d", 2.6)}/>`,
    calm: `<path d="M-19,-8 Q-13,-9 -7,-7" ${line("#3a2c28", 2.2)}/><path d="M7,-7 Q13,-9 19,-8" ${line("#3a2c28", 2.2)}/>`,
  };
  const MOUTH = `<g class="p-mouth"><path class="mo-n" d="M-5,19 Q0,23.5 5,19" ${line(O, 2)}/>
    <path class="mo-o" display="none" d="M-6.5,18 Q0,29 6.5,18 Z" fill="#d0564c" stroke="${O}" stroke-width="1.6" stroke-linejoin="round"/>
    <path class="mo-s" display="none" d="M-5,22.5 Q0,18.5 5,22.5" ${line(O, 2)}/></g>`;
  function head(o) {
    const eyes = o.eyes === "smile" ? EYES.smile() : EYES.open(o.iris);
    return `<g class="p-head">
      <ellipse cx="-33" cy="7" rx="5.5" ry="7" ${st(SKIN)}/><ellipse cx="33" cy="7" rx="5.5" ry="7" ${st(SKIN)}/>
      <path d="M-33,-6 C-33,-38 33,-38 33,-6 C33,20 18,34 0,34 C-18,34 -33,20 -33,-6 Z" ${st(SKIN)}/>
      <ellipse cx="-22" cy="16" rx="5.5" ry="3.2" fill="${BLUSH}" opacity=".55"/><ellipse cx="22" cy="16" rx="5.5" ry="3.2" fill="${BLUSH}" opacity=".55"/>
      ${o.lines || ""}<g class="p-eyes">${eyes}</g>${BROWS[o.brows || "soft"]}${MOUTH}
      ${o.hair || ""}${o.acc || ""}</g>`;
  }
  // ---- 体 ----
  const TORSO = "M-18,42 Q0,38 18,42 L22,88 Q0,92 -22,88 Z";
  const ARM = "M-17,44 C-24,52 -28,64 -30,76 L-22,79 C-20,68 -16,58 -12,52 Z";
  function arms(o) {
    const s = o.sleeve || o.top, h = o.glove || SKIN;
    const L = `<g class="p-arm-l"><path d="${ARM}" ${st(s)}/>${o.cuff ? `<path d="M-31,72 L-21,75 L-22,79 L-31,76 Z" ${st(o.cuff, 1.6)}/>` : ""}<circle cx="-26.5" cy="81" r="5.6" ${st(h)}/>${o.holdL || ""}</g>`;
    const R = `<g class="p-arm-r"><path d="${mir(ARM)}" ${st(s)}/>${o.cuff ? `<path d="${mir("M-31,72 L-21,75 L-22,79 L-31,76 Z")}" ${st(o.cuff, 1.6)}/>` : ""}<circle cx="26.5" cy="81" r="5.6" ${st(h)}/>${o.holdR || ""}</g>`;
    return L + R;
  }
  function legs(o) {
    const shoe = d => `<path d="${d}" ${st(o.shoe)}/>`;
    const SH = "M-18,125 Q-19,134 -10,134 L-1,134 Q0,128 -3,124 Z";
    if (o.skirt) {
      const leg = "M-11,94 L-11.5,126 L-4,126 L-4,94 Z", sock = o.tights ? st(o.tights) : st(SKIN);
      return `<g class="p-leg-l"><path d="${leg}" ${sock}/>${shoe("M-15,124 Q-16,133 -9,133 L-2,133 Q-1,127 -4,124 Z")}</g>
              <g class="p-leg-r"><path d="${mir(leg)}" ${sock}/>${shoe(mir("M-15,124 Q-16,133 -9,133 L-2,133 Q-1,127 -4,124 Z"))}</g>`;
    }
    const leg = "M-15,84 L-16,126 L-3,126 L-2,84 Z";
    const extra = o.boots ? `<path d="M-17,108 L-3,108 L-3,127 L-17,127 Z" ${st(o.boots)}/>` : "";
    const cuff = o.cuffs ? `<path d="M-16.5,118 L-2.5,118 L-2.5,124 L-16.5,124 Z" ${st(o.cuffs, 1.8)}/>` : "";
    return `<g class="p-leg-l"><path d="${leg}" ${st(o.pants)}/>${extra}${cuff}${shoe(SH)}</g>
            <g class="p-leg-r"><path d="${mir(leg)}" ${st(o.pants)}/>${extra && `<path d="${mir("M-17,108 L-3,108 L-3,127 L-17,127 Z")}" ${st(o.boots)}/>`}${cuff && `<path d="${mir("M-16.5,118 L-2.5,118 L-2.5,124 L-16.5,124 Z")}" ${st(o.cuffs, 1.8)}/>`}${shoe(mir(SH))}</g>`;
  }
  function person(o) {
    return `<g class="p-all">${o.back || ""}${o.backHair ? `<g class="p-hairback">${o.backHair}</g>` : ""}${legs(o)}
      <g class="p-torso"><path d="${o.torso || TORSO}" ${st(o.top)}/>${o.chest || ""}</g>
      ${o.skirt ? `<path d="${o.skirt}" ${st(o.skirtColor)}/>${o.skirtDetail || ""}` : ""}
      ${arms(o)}
      <path d="M-6,30 L-6,42 Q0,45 6,42 L6,30 Z" ${st(SKIN)}/>
      ${head(o)}</g>`;
  }

  // ======================================================================== 10人
  const P = [];
  // ---- 男性・普通の人：黒の くせ毛（アホ毛）・青い パーカー・ジーンズ・白い スニーカー
  P.push({ id: 10, name: "たろう", kind: "普通の人", svg: person({
    top: "#4a73b3", pants: "#3c5d90", shoe: "#f5f5f5", cuffs: "#5b7eb8",
    chest: `<path d="M-19,41 Q0,54 19,41 L15,37 Q0,46 -15,37 Z" ${st("#5b86c6")}/>
      <path d="M-13,66 L13,66 L16,82 L-16,82 Z" ${st("#4068a6", 1.8)}/><path d="M-4,45 L-5,58" ${line("#f4f4f4", 1.8)}/><path d="M4,45 L5,58" ${line("#f4f4f4", 1.8)}/>`,
    hair: `<path d="M-36,-2 C-41,-30 -27,-47 0,-47 C27,-47 41,-30 36,-2 C34,-13 29,-19 23,-21 L19,-11 L13,-22 L5,-13 L-2,-24 L-9,-13 L-16,-23 L-24,-13 C-28,-17 -33,-11 -36,-2 Z" ${st("#2f3036")}/>
      <path d="M1,-46 C3,-58 14,-60 16,-51" ${line("#2f3036", 3)}/>`,
  }) });
  // ---- 男性・優しい人：茶色の ふんわり髪・にっこり 目・緑の カーディガン・クリームの シャツ・茶色の ズボン
  P.push({ id: 11, name: "ゆうき", kind: "優しい人", svg: person({
    top: "#96c6aa", pants: "#6f5747", shoe: "#5a4234", eyes: "smile",
    chest: `<path d="M-9,41 L9,41 L10,89 L-10,89 Z" ${st("#f4ecd4", 1.8)}/><path d="M-9,41 L-11,89" ${line(O, 1.6)}/><path d="M9,41 L11,89" ${line(O, 1.6)}/>`,
    lines: `<path d="M-27,8 Q-25,11 -22,10" ${line("#c9a28c", 1.2)}/><path d="M27,8 Q25,11 22,10" ${line("#c9a28c", 1.2)}/>`,
    hair: `<path d="M-36,2 C-41,-34 -20,-47 2,-47 C26,-47 41,-33 36,2 C34,-12 30,-21 22,-26 C10,-19 -6,-15 -22,-21 C-28,-15 -33,-7 -36,2 Z" ${st("#8b6a52")}/>
      <path d="M-14,-40 C-4,-44 10,-42 18,-36" ${line("#a8876c", 2)}/>`,
  }) });
  // ---- 男性・冒険者：とがった 茶髪・赤い はちまき・赤い マント・革の 服・地図を もつ・ブーツ
  P.push({ id: 12, name: "レオ", kind: "冒険者", svg: person({
    top: "#8d5f3d", pants: "#5d4838", shoe: "#6e4528", boots: "#7a4d2c", brows: "sharp",
    back: `<path d="M-21,42 L-36,114 Q0,122 36,114 L21,42 Z" ${st("#b8382f")}/>`,
    chest: `<path d="M-15,43 L13,73 L18,69 L-10,41 Z" ${st("#6a4428", 1.8)}/><path d="M-21,73 L21,73 L21,80 L-21,80 Z" ${st("#5a3a22", 1.8)}/>
      <rect x="-4" y="72" width="8" height="9" rx="1.5" ${st("#e6b23a", 1.6)}/><circle cx="14" cy="47" r="7" ${st("#7a5232", 1.8)}/>`,
    holdL: `<path d="M-38,58 L-18,53 L-15,72 L-35,77 Z" ${st("#ecdcab", 1.8)}/><path d="M-33,62 Q-28,60 -26,65" ${line("#7aa35a", 2)}/><path d="M-24,68 L-21,67" ${line("#c0503e", 2)}/>`,
    hair: `<path d="M-37,-5 L-45,-20 L-35,-27 L-42,-42 L-25,-40 L-21,-57 L-7,-46 L3,-61 L12,-46 L28,-55 L28,-40 L43,-40 L36,-24 L43,-11 L34,-8 C30,-18 -30,-18 -37,-5 Z" ${st("#7b4a2b")}/>
      <path d="M-35,-17 Q0,-27 35,-17 L35,-9 Q0,-19 -35,-9 Z" ${st("#c0392b", 1.8)}/><path d="M-34,-13 L-47,-3 L-41,3 L-32,-7 Z" ${st("#c0392b", 1.6)}/>`,
  }) });
  // ---- 男性・サラリーマン：七三の 黒髪・メガネ・グレーの スーツ・青い ネクタイ
  P.push({ id: 13, name: "まこと", kind: "サラリーマン", svg: person({
    top: "#8e959f", pants: "#7c838d", shoe: "#2b2b2f", cuff: "#f5f5f5", brows: "calm",
    chest: `<path d="M-9,41 L0,64 L9,41 Z" ${st("#fafafa", 1.6)}/><path d="M-2.5,44 L2.5,44 L3.5,60 L0,65 L-3.5,60 Z" ${st("#2f5fae", 1.5)}/>
      <path d="M-9,41 L-4,56 L-12,58" ${line(O, 1.6)}/><path d="M9,41 L4,56 L12,58" ${line(O, 1.6)}/><circle cx="0" cy="74" r="1.6" fill="${O}"/><circle cx="0" cy="82" r="1.6" fill="${O}"/>`,
    hair: `<path d="M-35,-1 C-38,-36 -18,-46 4,-45 C26,-44 38,-30 35,-1 C33,-15 26,-23 14,-26 C2,-21 -14,-17 -26,-21 C-30,-14 -33,-8 -35,-1 Z" ${st("#2c2d36")}/>`,
    acc: `<g ${line("#6b6f78", 2)}><rect x="-22" y="-1" width="17" height="13" rx="3"/><rect x="5" y="-1" width="17" height="13" rx="3"/><path d="M-5,4 L5,4"/></g>`,
  }) });
  // ---- 男性・ビジネスマン：オールバックの 黒髪・紺の スーツ・赤い ネクタイ・ポケットチーフ
  P.push({ id: 14, name: "しょう", kind: "ビジネスマン", svg: person({
    top: "#2d3c5f", pants: "#28354f", shoe: "#1d1d22", cuff: "#f5f5f5", brows: "sharp",
    chest: `<path d="M-9,41 L0,64 L9,41 Z" ${st("#fafafa", 1.6)}/><path d="M-2.5,44 L2.5,44 L3.5,60 L0,65 L-3.5,60 Z" ${st("#b8323a", 1.5)}/>
      <path d="M-9,41 L-4,56 L-12,58" ${line("#1a2236", 1.6)}/><path d="M9,41 L4,56 L12,58" ${line("#1a2236", 1.6)}/><path d="M9,52 L15,51 L14.5,55 L9.5,56 Z" fill="#fff" stroke="${O}" stroke-width="1.2"/>`,
    hair: `<path d="M-36,4 C-40,-34 -18,-49 2,-48 C26,-47 40,-32 36,4 C34,-8 31,-16 27,-20 C16,-25 -2,-26 -14,-23 C-24,-20 -32,-12 -36,4 Z" ${st("#1f2430")}/>
      <path d="M-22,-31 C-10,-42 12,-42 26,-31" ${line("#4a5570", 2)}/><path d="M-12,-26 C0,-35 16,-35 28,-25" ${line("#4a5570", 1.8)}/>`,
  }) });
  // ---- 女性・普通の人：茶色の ボブ・オレンジの ブラウス・青い スカート
  P.push({ id: 15, name: "はな", kind: "普通の人", svg: person({
    top: "#e57b50", shoe: "#b8613a", skirt: "M-21,80 L21,80 L29,100 Q0,104 -29,100 Z", skirtColor: "#4e75ae",
    torso: "M-18,42 Q0,38 18,42 L21,84 Q0,87 -21,84 Z",
    chest: `<path d="M-6,41 L0,50 L6,41" ${line(O, 1.6)}/>`,
    backHair: `<path d="M-40,-6 C-46,-46 46,-46 40,-6 C43,14 40,30 31,35 L-31,35 C-40,30 -43,14 -40,-6 Z" ${st("#7b4f34")}/>`,
    hair: `<path d="M-36,-1 C-40,-37 -18,-47 0,-47 C18,-47 40,-37 36,-1 C30,-10 22,-16 14,-14 C8,-21 -2,-23 -10,-14 C-18,-19 -28,-12 -36,-1 Z" ${st("#7b4f34")}/>`,
  }) });
  // ---- 女性・優しい人：ゆるふわの ロング・ピンクの ニット・グレーの タイツ
  P.push({ id: 16, name: "あかり", kind: "優しい人", svg: person({
    top: "#f2a6a8", shoe: "#6b4a37", skirt: "M-23,78 L23,78 L24,96 Q0,99 -24,96 Z", skirtColor: "#f2a6a8", tights: "#5a5a63",
    torso: "M-19,42 Q0,37 19,42 L23,80 Q0,84 -23,80 Z",
    chest: `<path d="M-9,40 Q0,46 9,40" ${line(O, 1.6)}/><g ${line("#d9858a", 1.6)}><path d="M-7,48 Q-4,52 -7,56 Q-4,60 -7,64 Q-4,68 -7,72 Q-4,76 -7,80"/><path d="M7,48 Q4,52 7,56 Q4,60 7,64 Q4,68 7,72 Q4,76 7,80"/><path d="M-15,52 L-15,82"/><path d="M15,52 L15,82"/></g>`,
    skirtDetail: `<path d="M-23,90 L23,90" ${line("#d9858a", 1.4)}/>`,
    backHair: `<path d="M-40,-6 C-49,-46 49,-46 40,-6 C47,20 50,48 41,70 C31,78 22,74 19,66 L-19,66 C-22,74 -31,78 -41,70 C-50,48 -47,20 -40,-6 Z" ${st("#8d6b56")}/>
      <path d="M-42,30 Q-38,40 -44,50" ${line("#6f5241", 1.6)}/><path d="M42,30 Q38,40 44,50" ${line("#6f5241", 1.6)}/>`,
    lines: `<path d="M-27,9 Q-25,12 -22,11" ${line("#c9a28c", 1.2)}/>`,
    hair: `<path d="M-36,5 C-40,-35 -14,-47 4,-47 C24,-47 40,-35 36,5 C34,-10 28,-20 18,-24 C6,-18 -10,-16 -24,-20 C-30,-12 -34,-4 -36,5 Z" ${st("#8d6b56")}/>
      ${pair("M-34,0 C-41,20 -39,40 -31,54 L-26,51 C-31,36 -31,18 -28,4 Z", st("#8d6b56", 1.8))}`,
  }) });
  // ---- 女性・冒険者：オレンジの ポニーテール・ゴーグル・緑の マント・革の ベルト・ブーツ
  P.push({ id: 17, name: "リナ", kind: "冒険者", svg: person({
    top: "#76944f", pants: "#6a4a32", shoe: "#5e3d24", boots: "#7a4d2c", glove: "#7a4d2c", brows: "sharp",
    back: `<path d="M-22,40 L-36,112 Q0,120 36,112 L22,40 Z" ${st("#5d7f46")}/>`,
    chest: `<path d="M-20,42 Q0,52 20,42 L16,58 Q0,64 -16,58 Z" ${st("#5d7f46", 1.8)}/><path d="M-14,58 L14,76" ${line("#6a4428", 3)}/><path d="M14,58 L-14,76" ${line("#6a4428", 3)}/>
      <path d="M-21,76 L21,76 L21,83 L-21,83 Z" ${st("#6a4428", 1.8)}/><rect x="-4" y="75" width="8" height="9" rx="1.5" ${st("#e6b23a", 1.5)}/>`,
    backHair: `<path d="M18,-34 C40,-52 60,-32 52,-6 C49,10 57,24 49,36 C43,22 37,10 29,0 Z" ${st("#c66a2c")}/>`,
    hair: `<path d="M-36,0 C-40,-36 -16,-47 0,-47 C18,-47 40,-36 36,0 C31,-11 22,-17 12,-15 C6,-21 -4,-22 -12,-15 C-20,-19 -30,-12 -36,0 Z" ${st("#c66a2c")}/>`,
    acc: `<path d="M-35,-22 Q0,-34 35,-22" ${line("#6a4428", 6)}/><circle cx="-12" cy="-30" r="8.5" ${st("#7d8a96")}/><circle cx="-12" cy="-30" r="5.5" fill="#6bb9e8"/><circle cx="12" cy="-30" r="8.5" ${st("#7d8a96")}/><circle cx="12" cy="-30" r="5.5" fill="#6bb9e8"/><circle cx="-14" cy="-32" r="1.6" fill="#fff"/><circle cx="10" cy="-32" r="1.6" fill="#fff"/>`,
  }) });
  // ---- 女性・会社員：黒の ストレートロング・グレーの ジャケット・水色の ブラウス・タイトスカート
  P.push({ id: 18, name: "みさき", kind: "会社員", svg: person({
    top: "#8f98a4", shoe: "#5f666e", skirt: "M-19,80 L19,80 L18,100 L-18,100 Z", skirtColor: "#8a929d",
    torso: "M-18,42 Q0,38 18,42 L21,84 Q0,87 -21,84 Z",
    chest: `<path d="M-8,41 L8,41 L6,70 L-6,70 Z" ${st("#bfe1f4", 1.6)}/><path d="M-8,41 L-3,58 L-11,62" ${line(O, 1.6)}/><path d="M8,41 L3,58 L11,62" ${line(O, 1.6)}/>`,
    backHair: `<path d="M-40,-6 C-47,-46 47,-46 40,-6 L42,50 Q0,56 -42,50 Z" ${st("#2c2c36")}/>`,
    hair: `<path d="M-36,5 C-40,-36 -12,-47 0,-45 C12,-47 40,-36 36,5 C34,-13 22,-25 0,-27 C-22,-25 -34,-13 -36,5 Z" ${st("#2c2c36")}/>
      ${pair("M-35,0 C-38,18 -38,36 -34,48 L-29,46 C-32,32 -31,16 -29,2 Z", st("#2c2c36", 1.8))}`,
  }) });
  // ---- 女性・ビジネスウーマン：おだんご頭・紺の スーツ・赤い スカーフ
  P.push({ id: 19, name: "れいこ", kind: "ビジネスウーマン", svg: person({
    top: "#2d3c5f", shoe: "#1d1d22", skirt: "M-19,80 L19,80 L18,100 L-18,100 Z", skirtColor: "#28354f", brows: "calm",
    torso: "M-18,42 Q0,38 18,42 L21,84 Q0,87 -21,84 Z",
    chest: `<path d="M-8,41 L0,58 L8,41 Z" ${st("#fafafa", 1.6)}/><path d="M-8,41 L-3,58 L-11,62" ${line("#1a2236", 1.6)}/><path d="M8,41 L3,58 L11,62" ${line("#1a2236", 1.6)}/>
      <path d="M-9,42 Q0,50 9,42 L6,48 Q0,53 -6,48 Z" ${st("#c2392f", 1.5)}/><path d="M3,48 L12,60 L8,62 L1,51 Z" ${st("#c2392f", 1.4)}/><circle cx="1" cy="48" r="3" ${st("#c2392f", 1.4)}/>`,
    hair: `<circle cx="0" cy="-50" r="12" ${st("#1f2430")}/><path d="M-9,-41 Q0,-37 9,-41" ${line("#46506a", 1.6)}/>
      <path d="M-36,2 C-40,-38 -16,-47 0,-47 C16,-47 40,-38 36,2 C33,-14 22,-24 6,-24 C-4,-24 -12,-20 -18,-16 C-26,-14 -33,-8 -36,2 Z" ${st("#1f2430")}/>
      <path d="M-16,-38 C-4,-42 10,-41 20,-35" ${line("#46506a", 1.6)}/>`,
  }) });

  const C = window.LIFE_CHARS, animalSvg = C.svg;
  for (const p of P) C.list.push({ id: p.id, name: p.name, kind: p.kind });
  C.svg = id => {
    const p = P.find(x => x.id === +id);
    return p ? `<svg viewBox="-62 -66 124 206" class="chr-svg person" aria-label="${p.name}"><ellipse cx="0" cy="136" rx="26" ry="4.5" fill="rgba(0,0,0,.14)" class="shadow"/>${p.svg}</svg>` : animalSvg(id);
  };
})();
