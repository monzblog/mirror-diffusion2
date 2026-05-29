/* ============================================================
   リキッドユニバース — GLSL シェーダー
   割れた液晶界面が、液体のように終わりなく変容する。
   - ドメインワープによる流体のうねり (liquid)
   - 流れに乗って再編する亀裂網 (Voronoi cracks)
   - 薄膜干渉=液晶スペクトルの虹彩 (thin-film iridescence)
   - 破断線での色分散 (chromatic refraction)
   - テトラレンマの相 (有/無/亦有亦無/非有非無) による相転移
   WebGL2 / GLSL ES 3.00
   ============================================================ */

const VERT_SRC = `#version 300 es
in vec2 a_pos;
void main(){ gl_Position = vec4(a_pos, 0.0, 1.0); }
`;

const FRAG_SRC = `#version 300 es
precision highp float;
out vec4 fragColor;

uniform vec2  u_res;
uniform float u_time;
uniform vec2  u_mouse;     // -1..1, 中心0
uniform float u_speed;     // 流速
uniform float u_crack;     // 亀裂の強さ
uniform float u_irid;      // 虹彩の量
uniform float u_warp;      // 液体のうねり
uniform float u_scale;     // 空間スケール(密度)
uniform float u_phase;     // 0..1 テトラレンマ相 (1:有 / 0:無)
uniform float u_seed;      // 宇宙のシード

#define PI 6.28318530718

// ---------------- hash / noise ----------------
vec2 hash2(vec2 p){
  p = vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)));
  return fract(sin(p + u_seed) * 43758.5453);
}
float hash1(vec2 p){
  return fract(sin(dot(p, vec2(127.1, 311.7)) + u_seed) * 43758.5453);
}

// value noise + 微分なしの滑らかな補間
float vnoise(vec2 p){
  vec2 i = floor(p), f = fract(p);
  vec2 u = f*f*(3.0-2.0*f);
  float a = hash1(i);
  float b = hash1(i+vec2(1,0));
  float c = hash1(i+vec2(0,1));
  float d = hash1(i+vec2(1,1));
  return mix(mix(a,b,u.x), mix(c,d,u.x), u.y);
}

float fbm(vec2 p){
  float v = 0.0, a = 0.5;
  mat2 m = mat2(1.6, 1.2, -1.2, 1.6);
  for(int i=0;i<5;i++){
    v += a * vnoise(p);
    p = m * p;
    a *= 0.5;
  }
  return v;
}

// 液体のドメインワープ (Inigo Quilez 流): 場が自分自身を歪める
vec2 flowField(vec2 p, float t, out float den){
  vec2 q = vec2(fbm(p + vec2(0.0, 0.0) + 0.10*t),
                fbm(p + vec2(5.2, 1.3) - 0.11*t));
  vec2 r = vec2(fbm(p + 3.5*q + vec2(1.7, 9.2) + 0.13*t),
                fbm(p + 3.5*q + vec2(8.3, 2.8) - 0.09*t));
  den = fbm(p + 4.0*r);             // 厚み/濃度の場
  return p + u_warp * (0.55*q + 0.45*r);
}

// ---------------- Voronoi (割れた界面) ----------------
// F1, F2 と最近セルの種を返す。edge = F2-F1 が小さいほど破断線。
struct Vor { float f1; float f2; vec2 cell; vec2 toPoint; };
Vor voronoi(vec2 x, float t){
  vec2 n = floor(x);
  vec2 f = fract(x);
  Vor o; o.f1 = 8.0; o.f2 = 8.0; o.cell = vec2(0.0); o.toPoint = vec2(0.0);
  for(int j=-1;j<=1;j++)
  for(int i=-1;i<=1;i++){
    vec2 g = vec2(float(i), float(j));
    vec2 rnd = hash2(n + g);
    // セル点をゆっくり動かす → 亀裂が生き物のように再編
    vec2 p = g + 0.5 + 0.42*sin(0.6*t + PI*rnd);
    vec2 d = p - f;
    float dist = dot(d, d);
    if(dist < o.f1){
      o.f2 = o.f1; o.f1 = dist;
      o.cell = n + g; o.toPoint = d;
    } else if(dist < o.f2){
      o.f2 = dist;
    }
  }
  o.f1 = sqrt(o.f1); o.f2 = sqrt(o.f2);
  return o;
}

// ---------------- 虹彩 (薄膜干渉 / 液晶スペクトル) ----------------
vec3 iridescent(float t){
  // 複数の余弦層を重ね、マゼンタ-シアン-ゴールドの油膜的スペクトルに
  vec3 a = 0.5 + 0.5*cos(PI*(t + vec3(0.00, 0.12, 0.24)) + vec3(0.0, 1.8, 3.6));
  vec3 b = 0.5 + 0.5*cos(PI*(2.0*t + vec3(0.0, 0.20, 0.45)) + vec3(0.8, 2.6, 5.0));
  return mix(a, b, 0.45);
}

// 薄暗い計算機自然の地色 (深い藍〜紫)
vec3 baseTint(float h){
  vec3 c1 = vec3(0.02, 0.03, 0.08);   // 深海の藍
  vec3 c2 = vec3(0.06, 0.02, 0.12);   // 紫
  vec3 c3 = vec3(0.01, 0.05, 0.09);   // 翠がかった藍
  return mix(mix(c1, c2, h), c3, h*h);
}

void main(){
  vec2 uv = (gl_FragCoord.xy - 0.5*u_res) / u_res.y;
  float t = u_time * u_speed;

  // マウス/タッチで宇宙がわずかに引き寄せられる
  uv += 0.10 * u_mouse;

  vec2 p = uv * (1.6 * u_scale);

  // --- 液体の場 ---
  float den;
  vec2 fp = flowField(p, t, den);          // ワープ後の座標
  float flowMag = length(fp - p);          // うねりの強さ

  // --- 割れた界面: 流れに乗って再編する亀裂網 ---
  Vor v = voronoi(fp * 1.25, t);
  float edge = v.f2 - v.f1;                 // 破断線までの距離
  float cellSeed = hash1(v.cell);

  // 破断線の発光 (薄く鋭い線。bloom風の柔らかい裾を加算)
  float crackCore = 1.0 - smoothstep(0.0, 0.045, edge);
  float crackGlow = 1.0 - smoothstep(0.0, 0.30, edge);
  float crack = (crackCore + 0.35*crackGlow) * u_crack;

  // --- 光学的厚みの場 (虹彩の位相を駆動) ---
  float optical = den*1.6 + cellSeed*0.8 + flowMag*1.4
                + 0.15*t + 0.6*v.f1;

  // 破断線での色分散: R/G/B を少しずらしてサンプル → 虹の屈折
  float disp = 0.12 * (crackCore + flowMag);
  vec3 irid = vec3(
    iridescent(optical - disp).r,
    iridescent(optical).g,
    iridescent(optical + disp).b
  );
  irid = mix(vec3(dot(irid, vec3(0.33))), irid, 0.6 + 0.7*u_irid);

  // --- 合成 ---
  float h = clamp(den, 0.0, 1.0);
  vec3 col = baseTint(h);

  // 各シャード(破片)の内部に弱い自発光 → 液晶セルの明滅
  float shard = 0.5 + 0.5*sin(PI*cellSeed + 1.7*t + 6.0*v.f1);
  col += irid * (0.10 + 0.16*shard) * (0.4 + 0.9*u_irid);

  // セル内部のグラデーション(屈折面の濃淡)
  col += irid * smoothstep(0.9, 0.0, v.f1) * 0.18;

  // 破断線: 白熱した界面 + 虹の縁取り
  vec3 crackCol = mix(vec3(0.9, 0.97, 1.0), irid, 0.55);
  col += crackCol * crack * (0.9 + 0.6*shard);

  // LED光場を横切る、ゆっくりとした発光の波
  float sweep = 0.5 + 0.5*sin(0.35*t - 2.5*uv.x - 1.5*uv.y + 3.0*den);
  col += irid * 0.05 * sweep * u_irid;

  // --- テトラレンマの相転移 ---
  // u_phase=1:有(記号が立ち上がる/高コントラスト)
  // u_phase=0:無(痕跡だけが残る/減衰)
  float presence = smoothstep(0.0, 1.0, u_phase);
  col *= mix(0.35, 1.15, presence);                 // 明度の呼吸
  col = mix(vec3(dot(col, vec3(0.299,0.587,0.114))), col, 0.55 + 0.45*presence); // 彩度
  // 「無」の相では破断線が痕跡(パリンプセスト)として淡く残る
  col += crackGlow * u_crack * 0.04 * (1.0 - presence);

  // --- 仕上げ ---
  // 微かなフィルムグレイン
  float grain = (hash1(gl_FragCoord.xy + fract(u_time)) - 0.5) * 0.025;
  col += grain;

  // 周辺減光 (鏡の間の奥行き)
  float vig = smoothstep(1.35, 0.25, length(uv));
  col *= 0.55 + 0.45*vig;

  // トーンマッピング (やわらかなハイライト圧縮) + わずかな持ち上げ
  col = col / (col + vec3(0.85));
  col = pow(col, vec3(0.86));
  col += vec3(0.006, 0.008, 0.013);

  fragColor = vec4(col, 1.0);
}
`;
