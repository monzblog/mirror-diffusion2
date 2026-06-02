/* ============================================================
   リキッドユニバース — App
   WebGL2 のフルスクリーンシェーダーを駆動し、UI・自律変容・
   アイドル(キオスク)挙動・記号/環境音の各層をまとめる。
   ============================================================ */

(() => {
  "use strict";

  const cv = document.getElementById("gl");
  const enterEl = document.getElementById("enter");
  const noglEl = document.getElementById("nogl");

  // 「開く」は初期化の成否に関わらず必ず閉じられるよう、最初に独立して配線する。
  // (シェーダー失敗などで以降の初期化が中断しても、オーバーレイは閉じられる)
  const dismissEnter = () => {
    enterEl.classList.add("gone");
    setTimeout(() => { try { enterEl.style.display = "none"; } catch (_) {} }, 1500);
  };
  enterEl.addEventListener("click", dismissEnter);   // ボタン含めどこでも閉じる
  window.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === "Escape" || e.key === " ") dismissEnter();
  });

  function fail(html){
    noglEl.innerHTML = html;
    noglEl.hidden = false;
  }

  const glOpts = { antialias: false, alpha: false, depth: false, stencil: false,
                   preserveDrawingBuffer: true };
  // まず高性能GPU指定、ダメなら既定属性でも試す(ハイブリッドGPU機対策)
  const gl = cv.getContext("webgl2", { ...glOpts, powerPreference: "high-performance" })
          || cv.getContext("webgl2", glOpts)
          || cv.getContext("webgl2");

  if (!gl){
    fail("お使いのブラウザ/環境は <b>WebGL2</b> に対応していません。<br/>" +
         "最新の Chrome / Edge / Safari / Firefox でお試しください。<br/>" +
         "（Safari は環境設定→詳細→「WebGL」、社用PC等ではGPUが無効な場合があります）");
    return;
  }

  // ---------- シェーダー構築 ----------
  function compile(type, src){
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)){
      const log = gl.getShaderInfoLog(s) || "(no log)";
      console.error(log, src);
      throw new Error(log);
    }
    return s;
  }
  let prog;
  try {
    prog = gl.createProgram();
    gl.attachShader(prog, compile(gl.VERTEX_SHADER, VERT_SRC));
    gl.attachShader(prog, compile(gl.FRAGMENT_SHADER, FRAG_SRC));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)){
      throw new Error("link error: " + (gl.getProgramInfoLog(prog) || "(no log)"));
    }
  } catch (err){
    fail("描画エンジン(シェーダー)の初期化に失敗しました。<br/><br/>" +
         "<code style='font-size:11px;color:#ff9b9b;white-space:pre-wrap;text-align:left;display:inline-block;max-width:80vw'>" +
         String(err && err.message || err).slice(0, 600) + "</code><br/><br/>" +
         "お手数ですが、この内容とブラウザ名をお知らせください。");
    return;
  }
  gl.useProgram(prog);

  // フルスクリーン三角形
  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  const buf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1,-1, 3,-1, -1,3]), gl.STATIC_DRAW);
  const aPos = gl.getAttribLocation(prog, "a_pos");
  gl.enableVertexAttribArray(aPos);
  gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);

  const U = {};
  ["u_res","u_time","u_mouse","u_speed","u_swirl","u_irid","u_warp","u_mirror","u_pillar","u_fill","u_phase","u_seed"]
    .forEach(n => U[n] = gl.getUniformLocation(prog, n));

  // ---------- 状態 ----------
  const state = {
    speed: 1.0, swirl: 1.0, irid: 1.15, warp: 1.0, mirror: 0.0, pillar: 0.16,
    quality: 1.0, seed: Math.random() * 1000,
    fill: true, glyphs: false, audio: false, auto: true, paused: false,
    phase: 1.0,
  };
  // 自律変容: テトラレンマ相をゆっくり巡る (有→亦有亦無→無→非有非無→…)
  const STATES = [
    { p: 1.00, label: "有" },          // 記号が立ち上がる
    { p: 0.55, label: "亦有亦無" },    // 二重写しのパリンプセスト
    { p: 0.08, label: "無" },          // 痕跡だけが残る
    { p: 0.55, label: "非有非無" },    // 立ち上がり自体が宙吊り
  ];
  let phaseClock = 0;
  const PHASE_DUR = 15; // 各相のおおよその秒数

  // ---------- 解像度 ----------
  let mouse = [0, 0], mouseTarget = [0, 0];
  function resize(){
    const q = state.quality;
    const dpr = Math.min(window.devicePixelRatio || 1, 2) * q;
    const w = Math.max(1, Math.floor(innerWidth * dpr));
    const h = Math.max(1, Math.floor(innerHeight * dpr));
    if (cv.width !== w || cv.height !== h){
      cv.width = w; cv.height = h;
    }
    gl.viewport(0, 0, cv.width, cv.height);
  }
  window.addEventListener("resize", resize);

  // ---------- 層の初期化 ----------
  GlyphLayer.init(document.getElementById("glyphs"));

  // ---------- レンダーループ ----------
  let simTime = 0;        // 一時停止可能な作品内時間
  let last = performance.now();
  const stateLabel = document.getElementById("stateLabel");
  let curLabel = "";

  function frame(now){
    const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
    last = now;

    if (!state.paused) simTime += dt * 1.0;

    // 自律的な相転移
    if (state.auto && !state.paused){
      phaseClock += dt;
      const seg = Math.max(0, phaseClock) / PHASE_DUR;
      const n = STATES.length;
      const i = ((Math.floor(seg) % n) + n) % n;
      const j = (i + 1) % n;
      const f = seg - Math.floor(seg);
      const ease = f < 0.5 ? 2*f*f : 1 - Math.pow(-2*f+2, 2)/2; // smoothstep風
      state.phase = STATES[i].p + (STATES[j].p - STATES[i].p) * ease;
      const lbl = f < 0.5 ? STATES[i].label : STATES[j].label;
      if (lbl !== curLabel){ curLabel = lbl; stateLabel.textContent = lbl; }

      // 普段は非対称(写真1〜3)。時折だけ左右対称が立ち上がる(写真4,5)。
      // 起動直後は非対称から始まるよう位相0で mv=0 になる式にする。
      const raw = Math.sin(phaseClock * 0.045);
      const mv = Math.max(0, (raw - 0.72) / 0.28);   // sin>0.72 のときだけ ≒全体の1/4
      state.mirror = mv * mv;
      $("mirror").value = state.mirror;
    }

    // マウス追従(慣性)
    mouse[0] += (mouseTarget[0] - mouse[0]) * 0.04;
    mouse[1] += (mouseTarget[1] - mouse[1]) * 0.04;

    resize();
    gl.useProgram(prog);
    gl.bindVertexArray(vao);
    gl.uniform2f(U.u_res, cv.width, cv.height);
    gl.uniform1f(U.u_time, simTime);
    gl.uniform2f(U.u_mouse, mouse[0], mouse[1]);
    gl.uniform1f(U.u_speed, state.speed);
    gl.uniform1f(U.u_swirl, state.swirl);
    gl.uniform1f(U.u_irid, state.irid);
    gl.uniform1f(U.u_warp, state.warp);
    gl.uniform1f(U.u_mirror, state.mirror);
    gl.uniform1f(U.u_pillar, state.pillar);
    gl.uniform1f(U.u_fill, state.fill ? 1.0 : 0.0);
    gl.uniform1f(U.u_phase, state.phase);
    gl.uniform1f(U.u_seed, state.seed);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    // 記号の破片
    GlyphLayer.setPhase(state.phase);
    if (!state.paused) GlyphLayer.tick(dt);

    // 環境音の相
    if (state.audio) Ambient.setPhase(state.phase);

    requestAnimationFrame(frame);
  }

  // ---------- UI 配線 ----------
  const $ = id => document.getElementById(id);
  function bindRange(id, key){
    const el = $(id);
    el.value = state[key];
    el.addEventListener("input", () => { state[key] = parseFloat(el.value); if (id === "quality") resize(); });
  }
  bindRange("speed", "speed");
  bindRange("swirl", "swirl");
  bindRange("irid", "irid");
  bindRange("warp", "warp");
  bindRange("mirror", "mirror");
  bindRange("pillar", "pillar");
  bindRange("quality", "quality");

  function setToggle(btn, on){ btn.classList.toggle("on", on); }

  GlyphLayer.setEnabled(state.glyphs);   // 既定は OFF (実物は記号を出さない)

  $("btnFill").addEventListener("click", e => {
    state.fill = !state.fill;
    setToggle(e.currentTarget, state.fill);
    e.currentTarget.textContent = state.fill ? "全画面 ▣" : "縦柱 ▯";
  });
  $("btnGlyphs").addEventListener("click", e => {
    state.glyphs = !state.glyphs;
    GlyphLayer.setEnabled(state.glyphs);
    setToggle(e.currentTarget, state.glyphs);
  });
  $("btnAudio").addEventListener("click", async e => {
    state.audio = !state.audio;
    setToggle(e.currentTarget, state.audio);
    if (state.audio) await Ambient.start(); else Ambient.stop();
  });
  $("btnAuto").addEventListener("click", e => {
    state.auto = !state.auto;
    setToggle(e.currentTarget, state.auto);
  });
  $("btnSeed").addEventListener("click", () => { state.seed = Math.random() * 1000; });
  $("btnPause").addEventListener("click", e => {
    state.paused = !state.paused;
    e.currentTarget.textContent = state.paused ? "▶ 再生" : "⏸ 停止";
  });
  $("btnFull").addEventListener("click", toggleFull);
  $("btnShot").addEventListener("click", screenshot);
  $("panelClose").addEventListener("click", () => toggleUI(true));

  function toggleFull(){
    if (!document.fullscreenElement) document.documentElement.requestFullscreen?.();
    else document.exitFullscreen?.();
  }

  function screenshot(){
    // 主映像 + 記号を合成して保存
    const out = document.createElement("canvas");
    out.width = cv.width; out.height = cv.height;
    const o = out.getContext("2d");
    o.drawImage(cv, 0, 0);
    const gcv = document.getElementById("glyphs");
    o.globalCompositeOperation = "screen";
    o.drawImage(gcv, 0, 0, out.width, out.height);
    out.toBlob(b => {
      const a = document.createElement("a");
      a.href = URL.createObjectURL(b);
      a.download = `liquid-universe-${Date.now()}.png`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    }, "image/png");
  }

  // ---------- 入力 ----------
  window.addEventListener("pointermove", e => {
    mouseTarget[0] = (e.clientX / innerWidth) * 2 - 1;
    mouseTarget[1] = -((e.clientY / innerHeight) * 2 - 1);
    wake();
  });

  let uiHidden = false;
  function toggleUI(hide){
    uiHidden = (hide === undefined) ? !uiHidden : hide;
    document.body.classList.toggle("hideui", uiHidden);
  }

  window.addEventListener("keydown", e => {
    switch (e.key.toLowerCase()){
      case "f": toggleFull(); break;
      case " ": e.preventDefault(); $("btnPause").click(); break;
      case "n": state.seed = Math.random() * 1000; break;
      case "s": screenshot(); break;
      case "h": toggleUI(); break;
      case "l": $("btnFill").click(); break;
      case "g": $("btnGlyphs").click(); break;
      case "m": $("btnAudio").click(); break;
      case "a": $("btnAuto").click(); break;
    }
    wake();
  });

  // ---------- アイドル(キオスク)挙動 ----------
  // 無操作が続くと UI とカーソルを消し、純粋な作品だけにする。
  let idleTimer = null;
  const IDLE_MS = 4000;
  function wake(){
    document.body.classList.remove("idle");
    if (!uiHidden) document.body.classList.remove("hideui");
    clearTimeout(idleTimer);
    idleTimer = setTimeout(() => {
      document.body.classList.add("idle", "hideui");
    }, IDLE_MS);
  }

  // タブが隠れている間はループ継続(時間は進める)— 省電力のため描画は継続でも軽量
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden){ last = performance.now(); }
  });

  // ---------- 起動 ----------
  $("enterBtn").addEventListener("click", async () => {
    const enter = $("enter");
    enter.classList.add("gone");
    setTimeout(() => enter.style.display = "none", 1500);
    // ユーザー操作のタイミングで音を有効化(自動再生ポリシー対策)
    state.audio = true;
    setToggle($("btnAudio"), true);
    try { await Ambient.start(); } catch (_) {}
    wake();
  });

  resize();
  GlyphLayer.resize();
  requestAnimationFrame(frame);
})();
