/* みらいすごろくの キャラクター（10体。この アプリの オリジナル）。SVG の 文字列を 作る
   動き（ぴょんと はねる・よろこぶ・しょんぼり・まばたき）は style.css の .chr */
(function () {
  "use strict";
  const C = [
    { id: 0, name: "ぴょん", kind: "うさぎ", body: "#f7f1ea", belly: "#ffffff", ear: "usagi", inner: "#ffb9c6" },
    { id: 1, name: "みけ", kind: "ねこ", body: "#f6b26b", belly: "#fff3e0", ear: "neko", inner: "#ffcfa8", patch: "#7a4b2a" },
    { id: 2, name: "ごろ", kind: "くま", body: "#a9764a", belly: "#e8c9a4", ear: "kuma", inner: "#e8c9a4" },
    { id: 3, name: "ぽち", kind: "いぬ", body: "#f3dcb4", belly: "#fffaf0", ear: "inu", inner: "#b88350" },
    { id: 4, name: "ぺた", kind: "ペンギン", body: "#3b4a6b", belly: "#ffffff", ear: "pen", inner: "#ffb347" },
    { id: 5, name: "けろ", kind: "かえる", body: "#7fcf6a", belly: "#e9f8d8", ear: "kaeru", inner: "#ffffff" },
    { id: 6, name: "ぽん", kind: "たぬき", body: "#9b8670", belly: "#efe3d1", ear: "tanuki", inner: "#5a4a3c" },
    { id: 7, name: "こん", kind: "きつね", body: "#f08a3c", belly: "#fff6ea", ear: "kitsune", inner: "#fff6ea" },
    { id: 8, name: "ささ", kind: "パンダ", body: "#ffffff", belly: "#ffffff", ear: "panda", inner: "#2b2b2b" },
    { id: 9, name: "もち", kind: "ハムスター", body: "#f5d08a", belly: "#fffdf4", ear: "hamu", inner: "#ffc4b0" },
  ];
  function ears(c) {
    const b = c.body, i = c.inner;
    switch (c.ear) {
      case "usagi": return `<ellipse cx="36" cy="22" rx="8" ry="22" fill="${b}" stroke="#d9cfc4" stroke-width="1.5"/><ellipse cx="36" cy="24" rx="4" ry="15" fill="${i}"/>
        <ellipse cx="64" cy="22" rx="8" ry="22" fill="${b}" stroke="#d9cfc4" stroke-width="1.5" transform="rotate(12 64 40)"/><ellipse cx="64" cy="24" rx="4" ry="15" fill="${i}" transform="rotate(12 64 40)"/>`;
      case "neko": return `<path d="M24 46 L28 14 L46 32 Z" fill="${b}"/><path d="M30 38 L31 22 L41 32 Z" fill="${i}"/><path d="M76 46 L72 14 L54 32 Z" fill="${c.patch}"/><path d="M70 38 L69 22 L59 32 Z" fill="${i}"/>`;
      case "kuma": return `<circle cx="28" cy="34" r="11" fill="${b}"/><circle cx="28" cy="34" r="6" fill="${i}"/><circle cx="72" cy="34" r="11" fill="${b}"/><circle cx="72" cy="34" r="6" fill="${i}"/>`;
      case "inu": return `<ellipse cx="22" cy="50" rx="9" ry="18" fill="${i}" transform="rotate(18 22 50)"/><ellipse cx="78" cy="50" rx="9" ry="18" fill="${i}" transform="rotate(-18 78 50)"/>`;
      case "pen": return "";
      case "kaeru": return `<circle cx="34" cy="34" r="12" fill="${b}"/><circle cx="66" cy="34" r="12" fill="${b}"/><circle cx="34" cy="34" r="8" fill="#fff"/><circle cx="66" cy="34" r="8" fill="#fff"/>`;
      case "tanuki": return `<circle cx="29" cy="36" r="9" fill="${i}"/><circle cx="71" cy="36" r="9" fill="${i}"/>`;
      case "kitsune": return `<path d="M22 50 L26 10 L48 34 Z" fill="${b}"/><path d="M29 40 L30 22 L41 34 Z" fill="${i}"/><path d="M78 50 L74 10 L52 34 Z" fill="${b}"/><path d="M71 40 L70 22 L59 34 Z" fill="${i}"/>`;
      case "panda": return `<circle cx="28" cy="34" r="11" fill="#2b2b2b"/><circle cx="72" cy="34" r="11" fill="#2b2b2b"/>`;
      case "hamu": return `<circle cx="30" cy="36" r="8" fill="${b}"/><circle cx="30" cy="36" r="4.5" fill="${i}"/><circle cx="70" cy="36" r="8" fill="${b}"/><circle cx="70" cy="36" r="4.5" fill="${i}"/>`;
    }
    return "";
  }
  function face(c) {
    let extra = "";
    if (c.ear === "tanuki") extra = `<ellipse cx="39" cy="56" rx="9" ry="7" fill="${c.inner}" opacity=".85"/><ellipse cx="61" cy="56" rx="9" ry="7" fill="${c.inner}" opacity=".85"/>`;
    if (c.ear === "panda") extra = `<ellipse cx="39" cy="56" rx="8" ry="9" fill="#2b2b2b" transform="rotate(-20 39 56)"/><ellipse cx="61" cy="56" rx="8" ry="9" fill="#2b2b2b" transform="rotate(20 61 56)"/>`;
    if (c.ear === "pen") extra = `<ellipse cx="50" cy="60" rx="22" ry="20" fill="#fff"/>`;
    if (c.ear === "kitsune") extra = `<ellipse cx="50" cy="66" rx="15" ry="10" fill="${c.inner}"/>`;
    const eyeY = c.ear === "kaeru" ? 34 : 55, eyeX = c.ear === "kaeru" ? 16 : 11, eyeC = c.ear === "panda" || c.ear === "tanuki" ? "#fff" : "#2a2128";
    const pupil = c.ear === "panda" || c.ear === "tanuki" ? `<circle cx="${50 - eyeX}" cy="${eyeY}" r="2.6" fill="#2a2128"/><circle cx="${50 + eyeX}" cy="${eyeY}" r="2.6" fill="#2a2128"/>` : "";
    const nose = c.ear === "pen" ? `<path d="M45 63 L55 63 L50 70 Z" fill="${c.inner}"/>`
      : c.ear === "kaeru" ? "" : `<ellipse cx="50" cy="63" rx="3" ry="2.2" fill="#5a3b2e"/>`;
    const mouth = c.ear === "kaeru" ? `<path d="M38 62 Q50 72 62 62" stroke="#2a2128" stroke-width="2.4" fill="none" stroke-linecap="round"/>`
      : `<path d="M44 67 Q47 71 50 67 Q53 71 56 67" stroke="#2a2128" stroke-width="2" fill="none" stroke-linecap="round"/>`;
    const cheekR = c.ear === "hamu" ? 7 : 5;
    return `${extra}<g class="eye"><circle cx="${50 - eyeX}" cy="${eyeY}" r="${c.ear === "kaeru" ? 4.2 : 4}" fill="${eyeC}"/><circle cx="${50 + eyeX}" cy="${eyeY}" r="${c.ear === "kaeru" ? 4.2 : 4}" fill="${eyeC}"/>${pupil}
      <circle cx="${50 - eyeX + 1.3}" cy="${eyeY - 1.4}" r="1.2" fill="#fff"/><circle cx="${50 + eyeX + 1.3}" cy="${eyeY - 1.4}" r="1.2" fill="#fff"/></g>
      ${nose}${mouth}<ellipse cx="31" cy="66" rx="${cheekR}" ry="${cheekR - 1.5}" fill="#ff9aa8" opacity=".55"/><ellipse cx="69" cy="66" rx="${cheekR}" ry="${cheekR - 1.5}" fill="#ff9aa8" opacity=".55"/>`;
  }
  function svg(id) {
    const c = C[((+id % C.length) + C.length) % C.length];
    const stroke = c.body === "#ffffff" || c.body === "#f7f1ea" ? `stroke="#d9cfc4" stroke-width="1.5"` : "";
    return `<svg viewBox="0 0 100 100" class="chr-svg" aria-label="${c.name}">
      <ellipse cx="50" cy="95" rx="26" ry="4" fill="rgba(0,0,0,.15)" class="shadow"/>
      <g class="bodyg">${ears(c)}
        <ellipse cx="38" cy="88" rx="9" ry="6" fill="${c.ear === "pen" ? c.inner : c.body}" ${stroke}/><ellipse cx="62" cy="88" rx="9" ry="6" fill="${c.ear === "pen" ? c.inner : c.body}" ${stroke}/>
        <ellipse cx="50" cy="62" rx="31" ry="29" fill="${c.body}" ${stroke}/>
        <ellipse cx="50" cy="73" rx="18" ry="14" fill="${c.belly}" opacity="${c.ear === "pen" ? 0 : .9}"/>
        ${face(c)}</g></svg>`;
  }
  window.LIFE_CHARS = { list: C, svg };
})();
