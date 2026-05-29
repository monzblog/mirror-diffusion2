/* ============================================================
   記号の破片 — Symbol Fragments
   有では記号が立ち上がり、無では痕跡だけが残り、忘却で還る。
   計算機自然の語彙(漢字・カナ・論理/数学記号・二進)が
   ゆっくり立ち上がっては、ほどけて消えていく 2D オーバーレイ。
   ============================================================ */

const GlyphLayer = (() => {
  // 落合的語彙: 計算機自然・空性・鏡・光・森羅万象、そして記号の素片
  const VOCAB = [
    "有","無","空","鏡","光","界","面","流","転","森","羅","万","象",
    "計","算","機","自","然","虚","実","間","映","像","波","粒","子",
    "ヌ","ル","リ","キ","ッ","ド","ユ","ニ","バ","ス",
    "∞","∮","∂","∇","⊗","⊕","∅","≡","∴","∵","∫","√","≈","∆","Ψ","λ","φ","π",
    "0","1","0","1","{","}","</>","[ ]","0x","fn","null"
  ];

  let canvas, ctx, W, H, dpr;
  let glyphs = [];
  let enabled = true;
  let phase = 1.0;       // テトラレンマ相 (app から供給)
  let intensity = 1.0;
  let lastSpawn = 0;

  function rand(a, b){ return a + Math.random() * (b - a); }
  function pick(arr){ return arr[(Math.random() * arr.length) | 0]; }

  function resize(){
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    W = canvas.clientWidth; H = canvas.clientHeight;
    canvas.width = Math.floor(W * dpr);
    canvas.height = Math.floor(H * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function spawn(){
    const size = rand(14, 64) * (0.8 + 0.5 * intensity);
    glyphs.push({
      ch: pick(VOCAB),
      x: rand(0.04, 0.96) * W,
      y: rand(0.1, 0.95) * H,
      size,
      vy: -rand(2, 14) / 60,          // ゆっくり上昇 (立ち上がり)
      drift: rand(-0.4, 0.4) / 60,
      rot: rand(-0.18, 0.18),
      life: 0,
      ttl: rand(7, 16),               // 秒
      hue: rand(180, 320),            // シアン〜マゼンタ (液晶スペクトル)
      max: rand(0.18, 0.5),           // 最大不透明度
    });
  }

  function tick(dt){
    if (!ctx) return;
    ctx.clearRect(0, 0, W, H);
    if (!enabled){ glyphs.length = 0; return; }

    // スポーン頻度は「有(presence)」の相で上がる
    lastSpawn += dt;
    const presence = Math.max(0.05, phase);
    const interval = 0.55 / (intensity * (0.25 + presence));
    while (lastSpawn > interval && glyphs.length < 90){
      lastSpawn -= interval;
      spawn();
    }

    ctx.textAlign = "center";
    ctx.textBaseline = "middle";

    for (let i = glyphs.length - 1; i >= 0; i--){
      const g = glyphs[i];
      g.life += dt;
      const u = g.life / g.ttl;
      if (u >= 1){ glyphs.splice(i, 1); continue; }

      g.y += g.vy * g.size * dt * 6;
      g.x += g.drift * g.size * dt * 6;

      // 立ち上がり→保持→ほどけて還る (fade in/out)
      const env = Math.sin(Math.PI * u);
      // 終盤は「ほどける」: ぼかしと拡散
      const dissolve = Math.max(0, u - 0.6) / 0.4;
      const alpha = env * g.max * presence * intensity;
      if (alpha <= 0.003) continue;

      const blur = dissolve * g.size * 0.4;
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(g.x, g.y);
      ctx.rotate(g.rot * dissolve);
      ctx.font = `300 ${g.size}px "Hiragino Mincho ProN", "Yu Mincho", serif`;
      ctx.shadowColor = `hsla(${g.hue}, 95%, 75%, 0.9)`;
      ctx.shadowBlur = 12 + blur;
      ctx.fillStyle = `hsla(${g.hue}, 80%, ${78 - dissolve * 20}%, 1)`;
      ctx.fillText(g.ch, 0, 0);
      ctx.restore();
    }
  }

  return {
    init(cv){
      canvas = cv;
      ctx = cv.getContext("2d");
      resize();
      window.addEventListener("resize", resize);
    },
    tick,
    setEnabled(v){ enabled = v; if (!v && ctx) ctx.clearRect(0,0,W,H); },
    setPhase(p){ phase = p; },
    setIntensity(v){ intensity = v; },
    resize,
  };
})();
