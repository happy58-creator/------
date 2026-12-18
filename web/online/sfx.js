/* 効果音（ファイルを 使わず、ブラウザの 中で 音を 合成する）
   window.SFX.play("tick") のように つかう。スマホは さいしょの タップで 音が 出せる ように なる。
   オン・オフは この 端末に おぼえる（localStorage） */
(function () {
  "use strict";
  let ctx = null, master = null, noiseBuf = null;
  let on = true, bgmOn = true;
  try { on = localStorage.getItem("sfx-on") !== "0"; bgmOn = localStorage.getItem("bgm-on") !== "0"; } catch (e) {}
  // BGM（ファイル）：いつもの 曲は くりかえし。ゴールの ジングルの あいだは 小さく する
  // iPhone・iPad は <audio> の 音量を 変えられないので、Web Audio の ゲインで 大きさを きめる
  const BGM_VOL = 0.33, JINGLE_VOL = 0.45;
  let bgm = null, bgmGain = null, want = false, duck = 0, owner = 0;
  const route = (el, vol) => {           // 音声ファイルを ゲインに つなぐ（つなげない ときは el.volume）
    const c = ensure();
    if (!c) { el.volume = vol; return null; }
    try { const src = c.createMediaElementSource(el), g = c.createGain(); g.gain.value = vol; src.connect(g); g.connect(c.destination); el.volume = 1; return g; }
    catch (e) { el.volume = vol; return null; }
  };
  const setBgmVol = v => { if (bgmGain) bgmGain.gain.value = v; else if (bgm) bgm.volume = v; };
  const bgmEl = () => { if (!bgm) { bgm = new Audio("bgm_walk.mp3"); bgm.loop = true; bgm.preload = "auto"; bgmGain = route(bgm, BGM_VOL); } return bgm; };
  const bgmPlay = () => { if (want && bgmOn && !document.hidden) { const b = bgmEl(); if (b.paused) b.play().catch(() => {}); } };
  function ensure() {
    if (ctx) return ctx;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
    master = ctx.createGain(); master.gain.value = 1.5;          // 効果音の 大きさ（音が われない ように コンプレッサーを とおす）
    const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -10; comp.knee.value = 6; comp.ratio.value = 8;
    master.connect(comp); comp.connect(ctx.destination);
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 1, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    return ctx;
  }
  // さいしょの タップで 音を 出せる ように する（iPhone など）
  const unlock = () => { const c = ensure(); if (c && c.state === "suspended") c.resume(); bgmPlay(); };
  ["pointerdown", "touchend", "keydown"].forEach(ev => window.addEventListener(ev, unlock, { passive: true }));
  // 画面が かくれたら（ほかの アプリ・タブ・ロック）止める。もどったら つづきから
  const hidden = () => document.hidden || (window.parent !== window && (() => { try { return window.parent.document.hidden; } catch (e) { return false; } })());
  const onVis = () => { if (hidden()) { if (bgm) bgm.pause(); if (ctx && ctx.state === "running") ctx.suspend(); } else { if (ctx && ctx.state === "suspended") ctx.resume(); bgmPlay(); } };
  document.addEventListener("visibilitychange", onVis);
  window.addEventListener("pagehide", () => { if (bgm) bgm.pause(); });
  try { if (window.parent !== window) window.parent.document.addEventListener("visibilitychange", onVis); } catch (e) {}

  // 1つの 音（周波数 f → f2 に すべらせる・dur 秒・vol 大きさ・at 何秒後）
  function tone(f, dur, o = {}) {
    const c = ensure(); if (!c || !on || c.state !== "running") return;
    const t = c.currentTime + (o.at || 0), osc = c.createOscillator(), g = c.createGain();
    osc.type = o.type || "sine"; osc.frequency.setValueAtTime(f, t);
    if (o.f2) osc.frequency.exponentialRampToValueAtTime(o.f2, t + dur);
    const v = o.vol ?? 0.2;
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(v, t + Math.min(0.01, dur / 4));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(g); g.connect(master); osc.start(t); osc.stop(t + dur + 0.02);
  }
  function noise(dur, o = {}) {
    const c = ensure(); if (!c || !on || c.state !== "running") return;
    const t = c.currentTime + (o.at || 0), src = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
    src.buffer = noiseBuf; f.type = o.ftype || "bandpass"; f.frequency.value = o.freq || 1200; f.Q.value = o.q || 1;
    const v = o.vol ?? 0.2;
    g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f); f.connect(g); g.connect(master); src.start(t); src.stop(t + dur + 0.02);
  }
  const notes = (list, o = {}) => list.forEach(([f, at, dur]) => tone(f, dur || 0.18, { type: o.type || "triangle", vol: o.vol ?? 0.18, at }));

  const S = {
    tick: () => tone(1900, 0.025, { type: "square", vol: 0.06 }),
    stop: () => notes([[523, 0, 0.12], [784, 0.08, 0.35]], { type: "triangle", vol: 0.22 }),
    hop: () => tone(520, 0.09, { f2: 980, vol: 0.12 }),
    land: () => tone(200, 0.08, { f2: 110, vol: 0.18 }),
    coin: () => notes([[988, 0, 0.07], [1319, 0.06, 0.22]], { type: "square", vol: 0.08 }),
    lose: () => notes([[392, 0, 0.16], [330, 0.14, 0.16], [262, 0.28, 0.32]], { type: "triangle", vol: 0.16 }),
    pikon: () => notes([[880, 0, 0.07], [1320, 0.06, 0.14]], { type: "sine", vol: 0.16 }),
    ok: () => notes([[660, 0, 0.1], [880, 0.08, 0.18]], { type: "sine", vol: 0.16 }),
    buzz: () => tone(150, 0.3, { type: "square", vol: 0.06 }),
    fanfare: () => notes([[523, 0, 0.12], [523, 0.13, 0.12], [523, 0.26, 0.12], [698, 0.4, 0.5], [880, 0.4, 0.5], [1047, 0.4, 0.6]], { type: "triangle", vol: 0.16 }),
    win: () => notes([[523, 0, 0.1], [659, 0.09, 0.1], [784, 0.18, 0.1], [1047, 0.27, 0.35]], { type: "square", vol: 0.07 }),
    bigwin: () => { notes([[523, 0, 0.1], [659, 0.08, 0.1], [784, 0.16, 0.1], [1047, 0.24, 0.1], [1319, 0.32, 0.1], [1568, 0.4, 0.5]], { type: "square", vol: 0.07 }); for (let i = 0; i < 6; i++) tone(2000 + i * 300, 0.12, { at: 0.5 + i * 0.07, vol: 0.05 }); },
    reel: () => noise(0.03, { freq: 2500, vol: 0.08 }),
    reelStop: () => { tone(220, 0.08, { f2: 140, vol: 0.2 }); noise(0.05, { freq: 800, vol: 0.12 }); },
    hoof: () => { noise(0.05, { freq: 300, q: 2, vol: 0.25 }); noise(0.05, { freq: 260, q: 2, vol: 0.2, at: 0.09 }); },
    snare: () => noise(0.06, { freq: 1800, vol: 0.12 }),
    crash: () => noise(0.6, { freq: 5000, ftype: "highpass", vol: 0.12 }),
    ding: () => { tone(1568, 0.5, { vol: 0.1 }); tone(2349, 0.4, { vol: 0.05 }); },
    sweep: (up, dur = 2) => tone(up ? 300 : 900, dur, { f2: up ? 1100 : 180, type: "sawtooth", vol: 0.04 }),
    swish: () => noise(0.18, { freq: 900, q: 0.7, vol: 0.12 }),
    // ボードゲーム・トランプ用
    place: () => { tone(900, 0.05, { f2: 500, type: "triangle", vol: 0.22 }); noise(0.04, { freq: 2200, vol: 0.12 }); },          // コトッ（駒・石を 置く）
    place2: () => { tone(760, 0.05, { f2: 420, type: "triangle", vol: 0.2 }); noise(0.04, { freq: 1900, vol: 0.1 }); },          // 相手の 手
    capture: () => { tone(300, 0.12, { f2: 120, vol: 0.28 }); noise(0.08, { freq: 900, vol: 0.18 }); tone(1200, 0.06, { at: 0.05, type: "square", vol: 0.05 }); },
    check: () => notes([[880, 0, 0.1], [1175, 0.1, 0.22]], { type: "square", vol: 0.08 }),
    flip: () => { noise(0.07, { freq: 3000, q: 0.8, vol: 0.12 }); tone(1400, 0.04, { at: 0.03, vol: 0.05 }); },
    card: () => { noise(0.12, { freq: 2600, q: 0.6, vol: 0.16 }); },
    nope: () => tone(330, 0.18, { f2: 260, type: "triangle", vol: 0.12 }),
    // みらいすごろく：自分の 番（ポロン♪）・へんじが いる（ピンポン）
    myturn: () => notes([[784, 0, 0.12], [988, 0.1, 0.12], [1319, 0.2, 0.4]], { type: "sine", vol: 0.2 }),
    askme: () => notes([[1047, 0, 0.12], [784, 0.14, 0.25]], { type: "sine", vol: 0.16 }),
  };
  // 時間の かかる 音（くりかえし）。止める 関数を かえす
  const loop = (fn, every, ms) => { if (!on) return () => {}; let n = 0; const id = setInterval(() => { fn(n++); }, every); const tm = setTimeout(() => clearInterval(id), ms); return () => { clearInterval(id); clearTimeout(tm); }; };
  window.SFX = {
    play: (k, ...a) => { try { if (on && S[k]) S[k](...a); } catch (e) {} },
    loop: (k, every, ms) => loop(() => { try { S[k](); } catch (e) {} }, every, ms),
    get on() { return on; },
    get bgmOn() { return bgmOn; },
    // ゲームの 画面に 入ったら bgm(true) → 番号が かえる。出る ときは bgm(false, その番号)。
    // 画面が 作りなおされる とき（つぎの 期・もう一回）は 新しい 画面の bgm(true) の あとに 古い 画面の bgm(false) が 来る ので、
    // 番号が いまの 持ち主と ちがう bgm(false) は 何も しない（前は ここで BGM が 止まって いた）
    bgm(start, id) {
      if (start) { want = true; owner += 1; bgmPlay(); return owner; }
      if (id !== undefined && id !== owner) return owner;
      want = false; if (bgm) bgm.pause(); return owner;
    },
    toggleBgm() { bgmOn = !bgmOn; try { localStorage.setItem("bgm-on", bgmOn ? "1" : "0"); } catch (e) {} if (bgmOn) bgmPlay(); else if (bgm) bgm.pause(); return bgmOn; },
    // ゴールの ジングル（BGMを 小さく して 鳴らし、おわったら もどす）
    jingle() {
      if (!bgmOn && !on) return;
      try {
        const j = new Audio("bgm_goal.mp3"); route(j, JINGLE_VOL);
        const c = ensure(); if (c && c.state === "suspended") c.resume();
        const id = ++duck; setBgmVol(BGM_VOL * 0.2);
        const back = () => { if (duck === id) setBgmVol(BGM_VOL); };
        j.addEventListener("ended", back); setTimeout(back, 8000);
        j.play().catch(back);
      } catch (e) {}
    },
    toggle() { on = !on; try { localStorage.setItem("sfx-on", on ? "1" : "0"); } catch (e) {} if (on) { unlock(); S.ok(); } return on; },
  };
})();
