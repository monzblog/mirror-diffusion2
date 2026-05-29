/* ============================================================
   環境音 — Generative Ambient Drone
   作品を「家で流し続ける」ための、ごく静かな計算機自然の通奏低音。
   デチューンした正弦波の層 + ゆっくり呼吸するフィルタ + 残響。
   旋律はなく、相(phase)に応じて静かに明滅する。
   ============================================================ */

const Ambient = (() => {
  let ctx = null;
  let master, wet, lpf, lfo, lfoGain;
  let voices = [];
  let running = false;
  let targetGain = 0.0;

  // 倍音的に積んだ低音〜中音 (Aを基音にした自然な響き)
  const BASE = 55; // A1
  const RATIOS = [1, 1.5, 2, 3, 4, 6, 5.04]; // 純正律寄り + わずかな揺らぎ

  function makeReverb(seconds = 4.2, decay = 3.0){
    const rate = ctx.sampleRate;
    const len = rate * seconds;
    const buf = ctx.createBuffer(2, len, rate);
    for (let c = 0; c < 2; c++){
      const d = buf.getChannelData(c);
      for (let i = 0; i < len; i++){
        d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay);
      }
    }
    const conv = ctx.createConvolver();
    conv.buffer = buf;
    return conv;
  }

  function build(){
    ctx = new (window.AudioContext || window.webkitAudioContext)();

    master = ctx.createGain();
    master.gain.value = 0.0001;

    lpf = ctx.createBiquadFilter();
    lpf.type = "lowpass";
    lpf.frequency.value = 700;
    lpf.Q.value = 0.6;

    // フィルタをゆっくり呼吸させる
    lfo = ctx.createOscillator();
    lfo.frequency.value = 0.035;
    lfoGain = ctx.createGain();
    lfoGain.gain.value = 380;
    lfo.connect(lfoGain).connect(lpf.frequency);
    lfo.start();

    const reverb = makeReverb();
    wet = ctx.createGain();
    wet.gain.value = 0.55;

    // 声部 → LPF → (dry + reverb) → master → 出力
    const dry = ctx.createGain();
    dry.gain.value = 0.6;
    lpf.connect(dry).connect(master);
    lpf.connect(reverb).connect(wet).connect(master);
    master.connect(ctx.destination);

    voices = RATIOS.map((r, idx) => {
      const osc = ctx.createOscillator();
      osc.type = idx % 2 === 0 ? "sine" : "triangle";
      osc.frequency.value = BASE * r;
      // わずかなデチューンでうねりを生む
      osc.detune.value = (Math.random() * 2 - 1) * 6;

      const g = ctx.createGain();
      g.gain.value = 0.0;
      osc.connect(g).connect(lpf);
      osc.start();

      // 各声部を独立した極ゆっくりのLFOで明滅させる
      const amp = ctx.createOscillator();
      amp.frequency.value = 0.01 + Math.random() * 0.05;
      const ampG = ctx.createGain();
      ampG.gain.value = 0.5 / RATIOS.length / (1 + idx * 0.5);
      amp.connect(ampG);
      const bias = ctx.createConstantSource();
      bias.offset.value = 0.5 / RATIOS.length / (1 + idx * 0.5);
      bias.connect(g.gain);
      ampG.connect(g.gain);
      amp.start(); bias.start();

      return { osc, g };
    });
  }

  function rampMaster(to, time = 2.5){
    if (!ctx) return;
    const now = ctx.currentTime;
    master.gain.cancelScheduledValues(now);
    master.gain.setValueAtTime(Math.max(master.gain.value, 0.0001), now);
    master.gain.exponentialRampToValueAtTime(Math.max(to, 0.0001), now + time);
  }

  return {
    async start(){
      if (!ctx) build();
      if (ctx.state === "suspended") await ctx.resume();
      running = true;
      targetGain = 0.16;
      rampMaster(targetGain, 4.0);
    },
    stop(){
      running = false;
      rampMaster(0.0001, 2.0);
    },
    isOn(){ return running; },
    // 相に応じて音量と音色をわずかに動かす
    setPhase(p){
      if (!ctx || !running) return;
      const now = ctx.currentTime;
      lpf.frequency.setTargetAtTime(420 + p * 900, now, 1.5);
      master.gain.setTargetAtTime(targetGain * (0.55 + 0.45 * p), now, 2.0);
    },
  };
})();
