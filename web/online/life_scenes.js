/* みらいすごろく（現代）の 地図に おく 小さな 場面イラスト。期ごとに ふさわしい 場面を えらぶ
   window.LIFE_SCENES = { list: {id: svg文字列}, byPhase: {1: [id...], ...} }
   ひとつの 場面は 横140 × 縦100 の 中に かく（足もとが y≒88） */
(function () {
  "use strict";
  const O = "#4a3530";
  const SK = "#fde3cf", SK2 = "#f3cdb0";
  const ln = (c = O, w = 2) => `fill="none" stroke="${c}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"`;
  const fl = (c, w = 1.6) => `fill="${c}" stroke="${O}" stroke-width="${w}" stroke-linejoin="round"`;

  // ---- 小さな 人（足もと x,y・高さ 約48）----
  // o: {x,y,s, skin, hair, hs(髪がた), top, bot, skirt, pose, face, lean, tie, flip, cheek}
  const ARMS = {
    stand: [[-11, -13], [11, -13]], cheer: [[-13, -44], [13, -44]], wave: [[-11, -13], [14, -42]],
    hold: [[-5, -17], [5, -17]], push: [[15, -24], [16, -21]], toast: [[-11, -13], [12, -40]],
    hips: "hips", cross: "cross", carry: [[-12, -12], [13, -12]], point: [[-11, -13], [17, -30]],
    give: [[14, -22], [10, -16]], hand: [[-11, -13], [13, -18]], cane: [[-11, -13], [12, -14]],
  };
  function person(o) {
    const s = o.s || 1, top = o.top || "#6b8fd6", bot = o.bot || "#4a5a7a", skin = o.skin || SK, hair = o.hair || "#3b2c28";
    const pose = o.pose || "stand", face = o.face || "smile";
    let g = "";
    // 足
    const walk = o.walk, sit = o.sit;
    if (sit) g += `<path d="M-4,-10 L-4,-4 L8,-4 L8,4 M4,-10 L4,-6 L12,-6 L12,4" ${ln(bot, 4.2)}/><path d="M6,4 h5 M10,4 h5" ${ln(O, 3)}/>`;
    else {
      const lx = walk ? [-7, 7] : [-4, 4];
      g += `<path d="M-3.5,-10 L${lx[0]},0" ${ln(bot, 4.6)}/><path d="M3.5,-10 L${lx[1]},0" ${ln(bot, 4.6)}/>`;
      g += `<path d="M${lx[0] - 3},0.5 h5 M${lx[1] - 2},0.5 h5" ${ln(O, 3)}/>`;
    }
    // 上半身（前に かたむける ときは 腰を 中心に まわす）
    let up = "";
    if (o.skirt) up += `<path d="M-8,-14 L8,-14 L10,-6 L-10,-6 Z" ${fl(o.skirt === true ? bot : o.skirt, 1.4)}/>`;
    up += `<path d="M-8,-26 Q0,-29 8,-26 L8,-11 Q0,-9 -8,-11 Z" ${fl(top, 1.4)}/>`;
    if (o.tie) up += `<path d="M0,-26 L-2,-20 L0,-14 L2,-20 Z" fill="${o.tie}"/>`;
    if (o.collar) up += `<path d="M-6,-26 L0,-21 L6,-26 L6,-29 L-6,-29 Z" fill="${o.collar}" stroke="${O}" stroke-width="1"/>`;
    if (o.sailor) up += `<path d="M-7,-26 L0,-19 L7,-26" ${ln("#fff", 1.6)}/><path d="M-2,-20 L0,-16 L2,-20 Z" fill="#e0533d"/>`;
    // うで
    const sh = [[-7, -24], [7, -24]], A = ARMS[pose];
    if (A === "hips") up += `<path d="M-7,-24 L-13,-18 L-8,-13 M7,-24 L13,-18 L8,-13" ${ln(top, 3.6)}/>`;
    else if (A === "cross") up += `<path d="M-7,-24 L-9,-18 L6,-18 M7,-24 L9,-19 L-6,-19" ${ln(top, 3.6)}/>`;
    else A.forEach(([hx, hy], i) => { up += `<path d="M${sh[i][0]},${sh[i][1]} L${hx},${hy}" ${ln(top, 3.6)}/><circle cx="${hx}" cy="${hy}" r="2.2" fill="${skin}" stroke="${O}" stroke-width="1"/>`; });
    // 頭
    const hy = -36;
    let hd = `<circle cx="0" cy="${hy}" r="9.5" ${fl(skin, 1.5)}/>`;
    const hs = o.hs || "short";
    if (hs === "short") hd += `<path d="M-9.5,${hy - 1} Q-10,${hy - 12} 0,${hy - 11} Q10,${hy - 12} 9.5,${hy - 1} Q6,${hy - 7} 0,${hy - 6} Q-5,${hy - 8} -9.5,${hy - 1} Z" fill="${hair}"/>`;
    if (hs === "long") hd += `<path d="M-10,${hy + 8} Q-12,${hy - 13} 0,${hy - 11} Q12,${hy - 13} 10,${hy + 8} L7,${hy + 8} Q8,${hy - 4} 0,${hy - 6} Q-8,${hy - 4} -7,${hy + 8} Z" fill="${hair}"/>`;
    if (hs === "pony") hd += `<path d="M-9.5,${hy - 1} Q-10,${hy - 12} 0,${hy - 11} Q10,${hy - 12} 9.5,${hy - 1} Q5,${hy - 7} -9.5,${hy - 1} Z" fill="${hair}"/><path d="M8,${hy - 7} Q16,${hy - 4} 13,${hy + 6}" ${ln(hair, 4)}/>`;
    if (hs === "bun") hd += `<path d="M-9.5,${hy - 1} Q-10,${hy - 12} 0,${hy - 11} Q10,${hy - 12} 9.5,${hy - 1} Q5,${hy - 7} 0,${hy - 6} Q-5,${hy - 7} -9.5,${hy - 1} Z" fill="${hair}"/><circle cx="0" cy="${hy - 12}" r="4" fill="${hair}"/>`;
    if (hs === "bald") hd += `<path d="M-9.5,${hy + 1} Q-10,${hy - 4} -8,${hy - 4} M9.5,${hy + 1} Q10,${hy - 4} 8,${hy - 4}" ${ln(hair, 3)}/>`;
    if (hs === "kid") hd += `<path d="M-9.5,${hy} Q-9,${hy - 12} 0,${hy - 11} Q9,${hy - 12} 9.5,${hy} Q4,${hy - 9} -9.5,${hy} Z" fill="${hair}"/>`;
    if (o.cap) hd += `<path d="M-10,${hy - 4} Q0,${hy - 17} 10,${hy - 4} Z" fill="${o.cap}" stroke="${O}" stroke-width="1"/><path d="M-1,${hy - 6} h13" ${ln(o.cap, 2.4)}/>`;
    if (o.veil) hd += `<path d="M-9,${hy - 8} Q0,${hy - 15} 9,${hy - 8} Q14,${hy + 6} 12,${hy + 16} L-12,${hy + 16} Q-14,${hy + 6} -9,${hy - 8} Z" fill="#ffffffcc" stroke="#ddd" stroke-width="1"/>`;
    if (o.band) hd += `<path d="M-10,${hy - 5} Q0,${hy - 9} 10,${hy - 5}" ${ln(o.band, 2.6)}/><path d="M9,${hy - 5} l5,-3 M9,${hy - 5} l5,2" ${ln(o.band, 2)}/>`;
    if (o.glasses) hd += `<circle cx="-4" cy="${hy + 1}" r="3" ${ln(O, 1.1)}/><circle cx="4" cy="${hy + 1}" r="3" ${ln(O, 1.1)}/><path d="M-1,${hy + 1} h2" ${ln(O, 1)}/>`;
    // 顔
    const ey = hy + 1;
    const eyes = {
      smile: `<path d="M-5.5,${ey} q1.5,-2 3,0 M2.5,${ey} q1.5,-2 3,0" ${ln(O, 1.4)}/>`,
      dot: `<circle cx="-4" cy="${ey}" r="1.3" fill="${O}"/><circle cx="4" cy="${ey}" r="1.3" fill="${O}"/>`,
      sad: `<circle cx="-4" cy="${ey + 1}" r="1.2" fill="${O}"/><circle cx="4" cy="${ey + 1}" r="1.2" fill="${O}"/><path d="M-6.5,${ey - 3} l4,1.5 M6.5,${ey - 3} l-4,1.5" ${ln(O, 1.1)}/>`,
      angry: `<circle cx="-4" cy="${ey + 1}" r="1.3" fill="${O}"/><circle cx="4" cy="${ey + 1}" r="1.3" fill="${O}"/><path d="M-7,${ey - 3.5} l5,2 M7,${ey - 3.5} l-5,2" ${ln(O, 1.5)}/>`,
      drunk: `<path d="M-6,${ey} l2.5,-1.5 l-2.5,-1.5 M6,${ey} l-2.5,-1.5 l2.5,-1.5" ${ln(O, 1.2)}/>`,
      shut: `<path d="M-6,${ey} h3.5 M2.5,${ey} h3.5" ${ln(O, 1.3)}/>`,
    }[face === "happy" ? "smile" : face === "talk" ? "dot" : face] || "";
    const mouth = { smile: `<path d="M-2.5,${hy + 5} q2.5,2.5 5,0" ${ln(O, 1.3)}/>`, happy: `<path d="M-3,${hy + 4.5} q3,4 6,0 Z" fill="#d0564c" stroke="${O}" stroke-width="1"/>`,
      sad: `<path d="M-2.5,${hy + 6.5} q2.5,-2.5 5,0" ${ln(O, 1.3)}/>`, angry: `<path d="M-3,${hy + 6} h6" ${ln(O, 1.4)}/>`, dot: `<path d="M-2,${hy + 5.5} q2,1.5 4,0" ${ln(O, 1.2)}/>`,
      talk: `<ellipse cx="0" cy="${hy + 5.5}" rx="2" ry="1.6" fill="#d0564c"/>`, drunk: `<path d="M-3,${hy + 5} q1.5,2 3,0 q1.5,-2 3,0" ${ln(O, 1.2)}/>`, shut: `<path d="M-2,${hy + 5.5} q2,1.5 4,0" ${ln(O, 1.2)}/>` }[face] || "";
    const cheek = `<ellipse cx="-6" cy="${hy + 4}" rx="2.2" ry="1.3" fill="${o.cheek || "#f6a7a0"}" opacity="${o.cheek ? 0.9 : 0.6}"/><ellipse cx="6" cy="${hy + 4}" rx="2.2" ry="1.3" fill="${o.cheek || "#f6a7a0"}" opacity="${o.cheek ? 0.9 : 0.6}"/>`;
    hd += eyes + mouth + cheek;
    if (face === "sad") hd += `<path d="M-13,${hy - 12} v6 M-9,${hy - 14} v6 M13,${hy - 12} v6" ${ln("#7a9ad8", 1.2)}/>`;
    if (o.sweat) hd += `<path d="M11,${hy - 6} q2,3 0,5 q-2,-2 0,-5 Z" fill="#9fd6f2" stroke="#5aa8d8" stroke-width=".8"/>`;
    if (o.anger) hd += `<path d="M9,${hy - 13} l3,3 M12,${hy - 13} l-3,3 M13,${hy - 9} l3,3" ${ln("#e0533d", 1.6)}/>`;
    up += hd;
    const lean = o.lean || 0;
    g += lean ? `<g transform="rotate(${lean} 0 -11)">${up}</g>` : up;
    const sc = (o.flip ? -s : s);
    return `<g transform="translate(${o.x},${o.y || 88}) scale(${sc},${s})">${g}</g>`;
  }

  // ---- 小物 ----
  const shadow = (x, y, w = 16) => `<ellipse cx="${x}" cy="${y + 1}" rx="${w}" ry="3" fill="#00000018"/>`;
  const sakura = (x, y, s = 1) => `<g transform="translate(${x},${y}) scale(${s})"><path d="M-3,0 L-2,-26 Q0,-30 2,-26 L3,0 Z" fill="#9a6b4e" stroke="${O}" stroke-width="1.2"/>
    <path d="M0,-20 l-9,-8 M1,-22 l8,-7" ${ln("#9a6b4e", 2.4)}/>
    ${[[-14, -36, 12], [0, -44, 14], [14, -36, 12], [-8, -28, 10], [9, -28, 10], [0, -32, 11]].map(([cx, cy, r]) => `<circle cx="${cx}" cy="${cy}" r="${r}" fill="#ffc6d8"/>`).join("")}
    ${[[-10, -40], [6, -46], [12, -32], [-4, -30], [-15, -30], [3, -38]].map(([cx, cy]) => `<circle cx="${cx}" cy="${cy}" r="2.2" fill="#ff9ec0"/>`).join("")}</g>`;
  const petals = (pts) => pts.map(([x, y, r]) => `<path d="M${x},${y} q2,-3 4,0 q-2,3 -4,0 Z" fill="#ffb3cc" transform="rotate(${r || 0} ${x} ${y})"/>`).join("");
  const bubble = (x, y, t, w) => { w = w || t.length * 9 + 10; return `<g transform="translate(${x},${y})"><rect x="${-w / 2}" y="-11" width="${w}" height="16" rx="7" fill="#fff" stroke="${O}" stroke-width="1.2"/><path d="M-3,5 L0,10 L4,5" fill="#fff" stroke="${O}" stroke-width="1.2"/><path d="M-2.4,4.4 h5.6" stroke="#fff" stroke-width="2"/><text x="0" y="1" font-size="9" font-weight="800" text-anchor="middle" fill="${O}" font-family="'Hiragino Maru Gothic ProN','M PLUS Rounded 1c','Noto Sans JP',sans-serif">${t}</text></g>`; };
  const sign = (x, y, t, c = "#fff7e6", w) => { w = w || t.length * 9.5 + 12; return `<g transform="translate(${x},${y})"><rect x="-1.5" y="0" width="3" height="18" fill="#9a6b4e"/><rect x="${-w / 2}" y="-14" width="${w}" height="16" rx="3" fill="${c}" stroke="${O}" stroke-width="1.3"/><text x="0" y="-2.5" font-size="9" font-weight="800" text-anchor="middle" fill="${O}" font-family="'Hiragino Maru Gothic ProN','M PLUS Rounded 1c','Noto Sans JP',sans-serif">${t}</text></g>`; };
  const bag = (x, y, c = "#7a4f2a") => `<rect x="${x - 6}" y="${y - 8}" width="12" height="9" rx="2" ${fl(c, 1.2)}/><path d="M${x - 3},${y - 8} q3,-4 6,0" ${ln(O, 1.2)}/>`;
  const shopBag = (x, y, c) => `<path d="M${x - 5},${y - 10} h10 l1,11 h-12 Z" ${fl(c, 1.1)}/><path d="M${x - 3},${y - 10} q3,-5 6,0" ${ln(O, 1.1)}/>`;
  const mug = (x, y) => `<rect x="${x - 3.5}" y="${y - 7}" width="7" height="8" rx="1.2" fill="#ffcf4a" stroke="${O}" stroke-width="1"/><path d="M${x - 3.5},${y - 7} q3.5,-3 7,0" fill="#fff" stroke="${O}" stroke-width="1"/><path d="M${x + 3.5},${y - 5} q3,1 0,4" ${ln(O, 1)}/>`;
  const star = (x, y, r = 4, c = "#ffd54f") => `<path d="M${x},${y - r} L${x + r * .3},${y - r * .3} L${x + r},${y} L${x + r * .3},${y + r * .3} L${x},${y + r} L${x - r * .3},${y + r * .3} L${x - r},${y} L${x - r * .3},${y - r * .3} Z" fill="${c}"/>`;
  const confetti = (pts) => pts.map(([x, y, c, r]) => `<rect x="${x}" y="${y}" width="3.5" height="2" fill="${c}" transform="rotate(${r} ${x} ${y})"/>`).join("");
  const heart = (x, y, s = 1, c = "#ff7a9c") => `<path transform="translate(${x},${y}) scale(${s})" d="M0,3 C-6,-2 -4,-7 0,-4 C4,-7 6,-2 0,3 Z" fill="${c}"/>`;
  const gloom = (x, y) => `<path d="M${x - 14},${y} q-4,-8 4,-9 q2,-7 10,-4 q6,-5 10,2 q7,0 4,8 Z" fill="#9aa3b8" opacity=".85"/><path d="M${x - 8},${y + 3} l-2,5 M${x},${y + 3} l-2,5 M${x + 8},${y + 3} l-2,5" ${ln("#7a9ad8", 1.4)}/>`;
  const bench = (x, y, w = 40) => `<rect x="${x - w / 2}" y="${y - 12}" width="${w}" height="4" rx="1" fill="#c08a5a" stroke="${O}" stroke-width="1"/><rect x="${x - w / 2}" y="${y - 20}" width="${w}" height="3" rx="1" fill="#c08a5a" stroke="${O}" stroke-width="1"/><path d="M${x - w / 2 + 4},${y - 8} v8 M${x + w / 2 - 4},${y - 8} v8" ${ln("#7a5a3a", 2.4)}/>`;
  const desk = (x, y, w = 36) => `<rect x="${x - w / 2}" y="${y - 20}" width="${w}" height="5" rx="1" fill="#c08a5a" stroke="${O}" stroke-width="1.2"/><path d="M${x - w / 2 + 3},${y - 15} v15 M${x + w / 2 - 3},${y - 15} v15" ${ln("#7a5a3a", 2.4)}/>`;
  const W = (body, label) => `<svg viewBox="0 0 140 100" width="210" height="150" xmlns="http://www.w3.org/2000/svg">${body}</svg>`;

  const list = {
    // ===== 1期：学生 =====
    sakura_walk: W(sakura(28, 88, 1.1) + sakura(112, 86, .9) + petals([[50, 30, 20], [70, 18, -30], [90, 40, 10], [60, 60, 40], [100, 22, 0]]) + shadow(62, 88, 12) + shadow(82, 88, 12)
      + person({ x: 62, top: "#2c3550", bot: "#2c3550", collar: "#2c3550", pose: "carry", walk: 1, face: "happy" }) + bag(75, 77, "#5a3d2e")
      + person({ x: 84, top: "#ffffff", bot: "#2c3a66", skirt: "#2c3a66", sailor: 1, hs: "long", hair: "#5a3324", pose: "wave", face: "happy" })),
    nyugaku: W(sakura(22, 88) + `<rect x="44" y="40" width="56" height="48" rx="2" fill="#f3e6d3" stroke="${O}" stroke-width="1.3"/><path d="M40,42 L72,24 L104,42 Z" fill="#c9705a" stroke="${O}" stroke-width="1.3"/><circle cx="72" cy="36" r="4" fill="#fff" stroke="${O}" stroke-width="1"/><rect x="66" y="66" width="12" height="22" fill="#a0785a"/>`
      + `<rect x="50" y="50" width="9" height="8" fill="#9fd3f0"/><rect x="85" y="50" width="9" height="8" fill="#9fd3f0"/>` + sign(120, 70, "入学式", "#ffe0ea") + petals([[30, 20, 0], [96, 14, 30], [118, 40, -20]])),
    study: W(desk(70, 88, 50) + `<rect x="50" y="64" width="16" height="4" fill="#6b8fd6" stroke="${O}" stroke-width=".8"/><rect x="52" y="60" width="14" height="4" fill="#ffcf4a" stroke="${O}" stroke-width=".8"/><path d="M74,66 l12,-2 l0,3 l-12,2 Z" fill="#fff" stroke="${O}" stroke-width=".8"/>`
      + person({ x: 78, y: 82, top: "#2c3550", bot: "#2c3550", collar: "#2c3550", pose: "hold", face: "shut", s: .95 }) + bubble(104, 30, "テスト前…", 56) + `<path d="M90,44 q4,-4 8,0" ${ln("#7a9ad8", 1.2)}/>`),
    club: W(sakura(118, 88, .85) + shadow(46, 88) + `<circle cx="80" cy="76" r="7" fill="#fff" stroke="${O}" stroke-width="1.3"/><path d="M76,72 l4,3 l4,-3 M80,75 v5 M74,79 l6,1 l6,-1" ${ln(O, 1)}/>`
      + person({ x: 46, top: "#e0533d", bot: "#fff", pose: "cheer", walk: 1, face: "happy", band: "#fff" }) + `<path d="M58,66 q6,-6 12,2" ${ln("#c9b8d8", 1.4)}/>` + bubble(46, 22, "ナイス！", 48)),
    graduate: W(sakura(20, 88, .9) + shadow(58, 88) + shadow(88, 88)
      + person({ x: 58, top: "#2c3550", bot: "#2c3550", pose: "cheer", face: "happy", cap: "#2c2c2c" }) + person({ x: 90, top: "#8a4fd8", bot: "#3b2c28", skirt: "#3b2c28", hs: "bun", hair: "#2c211d", pose: "hold", face: "happy" })
      + `<rect x="84" y="62" width="12" height="4" rx="2" fill="#fff" stroke="${O}" stroke-width="1"/><path d="M90,62 v4" stroke="#e0533d" stroke-width="1.4"/>` + confetti([[40, 20, "#ff8fb8", 20], [70, 14, "#ffd54f", -30], [100, 22, "#7cc4ff", 40], [120, 30, "#9be3b0", 10]]) + sign(120, 74, "卒業", "#e6f0ff")),
    friends: W(sakura(70, 60, 1.2) + bench(70, 88, 56) + person({ x: 56, y: 80, top: "#ffffff", bot: "#2c3a66", skirt: "#2c3a66", sailor: 1, hs: "pony", hair: "#6b4630", pose: "hand", face: "happy", sit: 1 })
      + person({ x: 82, y: 80, top: "#2c3550", bot: "#2c3550", collar: "#2c3550", pose: "stand", face: "talk", sit: 1 }) + heart(70, 26, 1.2) + petals([[30, 40, 10], [110, 30, -20], [100, 60, 40]])),

    // ===== 2期：社会人 前半 =====
    rush: W(`<path d="M10,82 h12 M6,74 h14 M14,66 h10" ${ln("#c9b8a8", 2)}/>` + shadow(58, 88) + person({ x: 58, top: "#44505e", bot: "#44505e", tie: "#d9534f", pose: "carry", walk: 1, face: "dot", sweat: 1, lean: 12 }) + bag(73, 76, "#3b2c28")
      + `<g transform="translate(104,38)"><circle r="14" fill="#fff" stroke="${O}" stroke-width="1.5"/><path d="M0,-9 V0 L6,4" ${ln(O, 1.8)}/></g>` + bubble(58, 18, "まにあえ〜！", 64)),
    apology: W(shadow(46, 88) + shadow(98, 88) + `<rect x="80" y="54" width="36" height="5" rx="1" fill="#c08a5a" stroke="${O}" stroke-width="1"/>`
      + person({ x: 46, top: "#44505e", bot: "#44505e", tie: "#3a7ad9", pose: "stand", face: "shut", lean: 48, sweat: 1 })
      + person({ x: 98, top: "#5a5a6a", bot: "#5a5a6a", tie: "#8a4fd8", pose: "cross", face: "angry", hs: "bald", hair: "#555", glasses: 1, anger: 1 }) + bubble(62, 24, "申しわけ ありません！", 98)),
    gloomy: W(bench(70, 88, 50) + person({ x: 70, y: 80, top: "#44505e", bot: "#44505e", tie: "#d9534f", pose: "hold", face: "sad", sit: 1, lean: 14 }) + gloom(70, 26) + bag(98, 88, "#3b2c28")),
    shopping: W(`<rect x="82" y="38" width="50" height="50" fill="#fff4e0" stroke="${O}" stroke-width="1.3"/><path d="M78,38 h58 l-4,-10 h-50 Z" fill="#ff8fb8" stroke="${O}" stroke-width="1.3"/><path d="M84,28 v10 M96,28 v10 M108,28 v10 M120,28 v10" stroke="#fff" stroke-width="5"/><rect x="88" y="48" width="38" height="22" fill="#cfeaff" stroke="${O}" stroke-width="1"/>`
      + `<path d="M96,62 l4,-8 l4,8 Z" fill="#ffcf4a"/><circle cx="114" cy="58" r="4" fill="#ff7a9c"/>` + shadow(50, 88, 18)
      + person({ x: 44, top: "#ff9c5b", bot: "#5a6a8a", skirt: "#5a6a8a", hs: "long", hair: "#7a4a2a", pose: "carry", face: "happy" }) + shopBag(30, 80, "#ffc1d3") + shopBag(58, 80, "#a8d8ff") + `<text x="107" y="84" font-size="8" font-weight="800" text-anchor="middle" fill="#e0533d">SALE</text>`),
    wedding: W(`<path d="M86,88 V44 L104,30 L122,44 V88 Z" fill="#fff" stroke="${O}" stroke-width="1.3"/><path d="M104,18 v12 M99,22 h10" ${ln("#ffcf4a", 2.4)}/><path d="M98,88 v-14 q6,-8 12,0 v14" fill="#ffe7c2" stroke="${O}" stroke-width="1"/><circle cx="104" cy="52" r="5" fill="#ffd1e0" stroke="${O}" stroke-width="1"/>`
      + shadow(42, 88) + shadow(66, 88) + person({ x: 42, top: "#2c2c2c", bot: "#2c2c2c", tie: "#fff", pose: "hand", face: "happy" }) + person({ x: 66, top: "#ffffff", bot: "#ffffff", skirt: "#ffffff", hs: "bun", hair: "#3b2c28", veil: 1, pose: "hold", face: "happy" })
      + heart(54, 30, 1.4) + heart(36, 20, .9, "#ffb3cc") + heart(74, 16, .9, "#ffb3cc") + confetti([[20, 30, "#ffd54f", 20], [84, 24, "#ff8fb8", -20]])),
    payday: W(shadow(60, 88) + person({ x: 60, top: "#44505e", bot: "#44505e", tie: "#2aa267", pose: "cheer", face: "happy" }) + `<rect x="67" y="38" width="14" height="9" rx="1" fill="#fff" stroke="${O}" stroke-width="1"/><text x="74" y="45" font-size="6" text-anchor="middle" fill="${O}" font-weight="800">給料</text>`
      + star(34, 40) + star(92, 30, 5) + star(100, 62, 3) + bubble(60, 20, "はじめての お給料！", 92)),

    // ===== 3期：中堅〜管理職 =====
    nomikai: W(`<rect x="22" y="62" width="96" height="8" rx="2" fill="#c08a5a" stroke="${O}" stroke-width="1.2"/><path d="M28,70 v18 M112,70 v18" ${ln("#7a5a3a", 3)}/>`
      + person({ x: 36, y: 64, top: "#44505e", bot: "#44505e", tie: "#d9534f", pose: "toast", face: "happy", cheek: "#ff8a80" }) + mug(48, 25)
      + person({ x: 70, y: 64, top: "#5a5a6a", bot: "#5a5a6a", tie: "#8a4fd8", pose: "cheer", face: "happy", hs: "bald", hair: "#555", cheek: "#ff8a80" })
      + person({ x: 104, y: 64, top: "#6b8fd6", bot: "#44505e", pose: "toast", face: "happy", hs: "long", hair: "#3b2c28", flip: 1 }) + mug(92, 25) + `<path d="M58,20 l4,-6 M70,16 v-7 M82,20 l-4,-6" ${ln("#ffcf4a", 2)}/>` + bubble(70, 12, "カンパーイ！", 64)),
    scolded: W(`<rect x="76" y="34" width="56" height="54" fill="#fff4e0" stroke="${O}" stroke-width="1.3"/><path d="M72,36 L104,16 L136,36 Z" fill="#e0785a" stroke="${O}" stroke-width="1.3"/><rect x="96" y="56" width="16" height="32" fill="#b0805a" stroke="${O}" stroke-width="1"/>`
      + `<circle cx="22" cy="18" r="8" fill="#fff6b0"/><circle cx="25" cy="16" r="7" fill="#2c3a66" opacity=".0"/>` + star(40, 14, 2.5, "#fff3a6") + star(56, 24, 2, "#fff3a6")
      + shadow(46, 88) + person({ x: 46, top: "#44505e", bot: "#44505e", tie: "#d9534f", pose: "stand", face: "drunk", cheek: "#ff6b6b", lean: -10, walk: 1, band: "#d9534f" })
      + person({ x: 90, top: "#ff9c5b", bot: "#7a5a8a", skirt: "#7a5a8a", hs: "bun", hair: "#3b2c28", pose: "hips", face: "angry", anger: 1, flip: 1 }) + bubble(84, 24, "何時だと 思ってるの！", 100)),
    promotion: W(shadow(42, 88) + shadow(92, 88) + person({ x: 42, top: "#3a3a4a", bot: "#3a3a4a", tie: "#e0533d", pose: "give", face: "happy", hs: "bald", hair: "#999", glasses: 1 })
      + `<rect x="54" y="56" width="18" height="13" rx="1" fill="#fff" stroke="${O}" stroke-width="1"/><path d="M57,60 h12 M57,63 h12 M57,66 h8" ${ln("#999", .8)}/>`
      + person({ x: 92, top: "#44505e", bot: "#44505e", tie: "#2aa267", pose: "hold", face: "happy", lean: 18, flip: 1 }) + sign(108, 40, "部長に任命", "#fff3c4", 54) + confetti([[60, 20, "#ff8fb8", 20], [80, 12, "#ffd54f", -30], [30, 28, "#7cc4ff", 40]])),
    family3: W(`<rect x="88" y="40" width="44" height="48" fill="#fff4e0" stroke="${O}" stroke-width="1.3"/><path d="M84,42 L110,24 L136,42 Z" fill="#7cc4ff" stroke="${O}" stroke-width="1.3"/><rect x="104" y="62" width="12" height="26" fill="#b0805a"/>`
      + shadow(26, 88) + shadow(48, 88) + shadow(70, 88)
      + person({ x: 26, top: "#44505e", bot: "#44505e", tie: "#d9534f", pose: "wave", face: "happy", s: 1.05 }) + person({ x: 48, top: "#ff9c5b", bot: "#7a5a8a", skirt: "#7a5a8a", hs: "bun", hair: "#3b2c28", pose: "hand", face: "happy" })
      + person({ x: 72, top: "#2c3550", bot: "#2c3550", collar: "#2c3550", pose: "carry", face: "happy", s: 1.02 }) + bag(86, 78, "#5a3d2e") + bubble(72, 22, "いってきます！", 70)),
    golf: W(`<path d="M0,90 Q70,74 140,90 Z" fill="#9fdc88"/><path d="M110,82 V40" ${ln("#8a7d70", 1.6)}/><path d="M110,40 L126,46 L110,52 Z" fill="#e0533d"/><ellipse cx="110" cy="82" rx="4" ry="1.5" fill="#3b2c28"/>`
      + shadow(50, 86) + person({ x: 50, y: 86, top: "#f6e7c8", bot: "#5a6a8a", pose: "cheer", face: "happy", cap: "#fff" }) + `<path d="M37,42 L22,16" ${ln("#8a7d70", 2)}/><circle cx="90" cy="30" r="2.5" fill="#fff" stroke="${O}" stroke-width=".8"/><path d="M60,40 q14,-20 28,-10" ${ln("#c9b8a8", 1)}/>` + bubble(50, 14, "ナイスショット", 72)),
    mycar: W(`<g transform="translate(70,74)"><rect x="-40" y="-6" width="80" height="18" rx="7" fill="#e0533d" stroke="${O}" stroke-width="1.3"/><path d="M-24,-6 L-14,-20 H16 L28,-6 Z" fill="#ff9c8a" stroke="${O}" stroke-width="1.3"/><path d="M-12,-17 H-1 V-7 H-20 Z M3,-17 H14 L22,-7 H3 Z" fill="#cfeaff"/><circle cx="-22" cy="13" r="7" fill="#444"/><circle cx="22" cy="13" r="7" fill="#444"/><circle cx="-22" cy="13" r="3" fill="#bbb"/><circle cx="22" cy="13" r="3" fill="#bbb"/></g>`
      + star(30, 30, 5) + star(112, 36, 4) + star(100, 18, 3) + bubble(70, 22, "新しい 車！", 60)),

    // ===== 4期：シニア =====
    grandkid: W(shadow(50, 88) + shadow(80, 88) + person({ x: 50, top: "#8a9a7a", bot: "#5a5a5a", pose: "hand", face: "happy", hs: "bald", hair: "#ddd", glasses: 1 })
      + person({ x: 78, y: 88, s: .7, top: "#ffcf4a", bot: "#6b8fd6", pose: "cheer", face: "happy", hs: "kid", hair: "#3b2c28" }) + `<path d="M98,30 V64" ${ln("#999", 1)}/><circle cx="98" cy="24" r="9" fill="#ff8fb8" stroke="${O}" stroke-width="1"/>`
      + heart(64, 30) + bubble(40, 20, "おじいちゃん！", 70)),
    teatime: W(`<path d="M10,88 H130" ${ln("#c08a5a", 3)}/><rect x="10" y="66" width="120" height="6" rx="2" fill="#d9b38c" stroke="${O}" stroke-width="1.1"/><path d="M16,72 v16 M124,72 v16" ${ln("#9a6b4e", 3)}/>`
      + person({ x: 50, y: 70, top: "#9a7ab8", bot: "#5a5a5a", pose: "hold", face: "smile", hs: "bun", hair: "#ddd", sit: 1 }) + person({ x: 84, y: 70, top: "#7a8a6a", bot: "#5a5a5a", pose: "hold", face: "smile", hs: "bald", hair: "#ddd", glasses: 1, sit: 1, flip: 1 })
      + `<rect x="62" y="58" width="9" height="8" rx="2" fill="#9fdc88" stroke="${O}" stroke-width="1"/><path d="M64,54 q2,-3 0,-6 M68,54 q2,-3 0,-6" ${ln("#c9b8a8", 1)}/>` + `<circle cx="116" cy="40" r="10" fill="#ffd8a8"/><path d="M106,40 h20" ${ln("#ff9c5b", 1)}/>` + bubble(66, 22, "のんびり", 50)),
    ceo: W(`<rect x="18" y="58" width="58" height="30" rx="2" fill="#7a4f2a" stroke="${O}" stroke-width="1.3"/><rect x="30" y="50" width="28" height="9" rx="1" fill="#ffcf4a" stroke="${O}" stroke-width="1"/><text x="44" y="57.5" font-size="7" text-anchor="middle" font-weight="900" fill="${O}">社長</text>`
      + shadow(86, 88) + shadow(112, 88) + person({ x: 86, top: "#2c2c3a", bot: "#2c2c3a", tie: "#ffcf4a", pose: "stand", face: "dot", hs: "short", hair: "#aaa", sweat: 1 })
      + person({ x: 110, top: "#e07a9a", bot: "#7a5a8a", skirt: "#7a5a8a", hs: "bun", hair: "#999", pose: "push", face: "happy", flip: 1 }) + `<path d="M98,50 l-5,0 M98,56 l-5,0" ${ln("#ff7a59", 1.6)}/>` + bubble(104, 26, "がんばって！", 64)),
    walkcouple: W(`<circle cx="116" cy="34" r="16" fill="#ffc27a" opacity=".85"/><path d="M0,74 Q70,64 140,74" ${ln("#ffd0a8", 2)}/>` + shadow(50, 88) + shadow(78, 88)
      + person({ x: 50, top: "#7a8a6a", bot: "#5a5a5a", pose: "cane", face: "smile", hs: "bald", hair: "#ddd", walk: 1 }) + `<path d="M62,74 V88" ${ln("#7a5a3a", 2)}/>`
      + person({ x: 76, top: "#9a7ab8", bot: "#5a5a5a", skirt: "#5a5a5a", pose: "hand", face: "smile", hs: "bun", hair: "#ddd", walk: 1, flip: 1 }) + heart(63, 36, .9)),
    garden: W(`<rect x="16" y="76" width="108" height="12" rx="2" fill="#a0785a"/>` + [26, 46, 100, 116].map((x, i) => `<path d="M${x},76 V62" ${ln("#5aae62", 2)}/><circle cx="${x}" cy="60" r="5" fill="${["#ff8fa3", "#ffcf4a", "#c6a2ff", "#ff9c5b"][i]}"/>`).join("")
      + person({ x: 72, top: "#7a8a6a", bot: "#5a5a5a", pose: "give", face: "smile", hs: "bald", hair: "#ddd", cap: "#f6e7c8", lean: 20 }) + `<path d="M86,62 l8,6 l-4,3 Z" fill="#7cc4ff" stroke="${O}" stroke-width="1"/><path d="M94,70 l4,4 M96,68 l4,3" ${ln("#9fd6f2", 1.4)}/>`),
    trip: W(shadow(44, 88) + shadow(70, 88) + person({ x: 44, top: "#9a7ab8", bot: "#5a5a5a", skirt: "#5a5a5a", hs: "bun", hair: "#ddd", pose: "wave", face: "happy", cap: "#fff" })
      + person({ x: 70, top: "#7a8a6a", bot: "#5a5a5a", pose: "carry", face: "happy", hs: "bald", hair: "#ddd" }) + `<rect x="80" y="66" width="16" height="22" rx="3" fill="#ff7a59" stroke="${O}" stroke-width="1.2"/><path d="M84,66 v-4 h8 v4" ${ln(O, 1.2)}/>`
      + `<path d="M104,30 l24,-6 l-6,6 l6,6 Z" fill="#cfeaff" stroke="${O}" stroke-width="1"/>` + bubble(56, 22, "夫婦で 旅行", 60)),
  };
  const byPhase = {
    1: ["sakura_walk", "nyugaku", "study", "club", "friends", "graduate"],
    2: ["rush", "apology", "payday", "gloomy", "shopping", "wedding"],
    3: ["nomikai", "promotion", "scolded", "family3", "golf", "mycar"],
    4: ["grandkid", "ceo", "teatime", "garden", "trip", "walkcouple"],
  };
  window.LIFE_SCENES = { list, byPhase, W: 210, H: 150 };
})();
