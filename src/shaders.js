/* ============================================================
   リキッドユニバース — GLSL シェーダー (実物準拠 v2)
   実機写真より:
   - 黒地の中の「縦長のLEDの柱」一本
   - 流体が吸い込まれる渦=ブラックホールが縦に連なる
   - 花/葉/宇宙がモーフするような絵画的マーブル
   - きらめく星点 (sparkle)
   - 縦軸の左右対称 (万華鏡/ロールシャッハ)
   - LEDドットの粒状感
   - 宝石色 (マゼンタ宇宙/緑の植物/紫星雲/暗い花/虹) がゆっくり遷移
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
uniform vec2  u_mouse;
uniform float u_speed;     // 流速
uniform float u_swirl;     // 渦の強さ
uniform float u_irid;      // 構造色の鮮烈さ
uniform float u_warp;      // 流体のうねり
uniform float u_mirror;    // 0..1 縦軸対称
uniform float u_pillar;    // ズーム(柱モード時は半幅)
uniform float u_fill;      // 1:全画面 0:縦柱
uniform float u_phase;     // 0..1 テトラレンマ相
uniform float u_seed;      // 宇宙のシード

#define TAU 6.28318530718

float hash1(vec2 p){
  return fract(sin(dot(p, vec2(127.1, 311.7)) + u_seed*1.7) * 43758.5453);
}
float vnoise(vec2 p){
  vec2 i=floor(p), f=fract(p);
  vec2 u=f*f*(3.0-2.0*f);
  float a=hash1(i),b=hash1(i+vec2(1,0)),c=hash1(i+vec2(0,1)),d=hash1(i+vec2(1,1));
  return mix(mix(a,b,u.x), mix(c,d,u.x), u.y);
}
// なめらかさ重視: 低めの周波数で4オクターブ
float fbm(vec2 p){
  float v=0.0, a=0.55;
  mat2 m=mat2(1.6,1.2,-1.2,1.6);
  for(int i=0;i<4;i++){ v+=a*vnoise(p); p=m*p; a*=0.5; }
  return v;
}

// 蝶の鱗粉 / 油膜 / ガラスの構造色 (玉虫色)
vec3 iri(float t){
  vec3 a = 0.5 + 0.5*cos(TAU*(t + vec3(0.00, 0.33, 0.67)));
  vec3 b = 0.5 + 0.5*cos(TAU*(2.0*t + vec3(0.10, 0.55, 0.95)));
  return mix(a, b, 0.42);
}
mat2 rot(float a){ float s=sin(a), c=cos(a); return mat2(c,-s,s,c); }

void main(){
  vec2 res = u_res;
  float aspect = res.x / res.y;
  vec2 P = vec2((gl_FragCoord.x/res.x - 0.5)*aspect, (gl_FragCoord.y/res.y - 0.5));

  float zoom = u_pillar;
  float inside;
  if(u_fill > 0.5){
    inside = 1.0;
  } else {
    float soft = 0.006;
    inside = smoothstep(zoom+soft, zoom-soft, abs(P.x));
    if(inside <= 0.0015){ fragColor = vec4(0.0,0.0,0.0,1.0); return; }
  }

  vec2 uv = P / zoom;
  uv += 0.05 * u_mouse;
  uv.x = mix(uv.x, abs(uv.x), clamp(u_mirror,0.0,1.0));

  float t = u_time * u_speed;
  float rise = t * 0.55;                    // 流体は上昇する

  // --- 生きて上昇し、反発し合う渦中心 ---
  vec2 cen[3]; float dir[3];
  for(int k=0;k<3;k++){
    float fk = float(k);
    float baseY = (fk - 1.0) * 2.1;
    float cy = mod(baseY + rise + fk*1.3 + 3.2, 6.4) - 3.2;   // 上へ流れて循環
    float cx = 0.55*sin(t*(0.33 + 0.08*fk) + fk*2.1);
    cen[k] = vec2(cx, cy);
    dir[k] = (mod(fk,2.0) < 0.5) ? 1.0 : -1.0;               // 互いに逆回転=反発感
  }

  // 渦の回転ワープ + 中心の黒孔
  vec2 q = uv;
  float core = 1.0;
  for(int k=0;k<3;k++){
    vec2 d = uv - cen[k];
    float r = length(d);
    float ang = dir[k] * u_swirl * (2.5*exp(-r*1.05) + 0.42/(r+0.34));
    q = cen[k] + rot(ang) * (q - cen[k]);
    core *= smoothstep(0.085, 0.20, r);
  }

  // --- なめらかな流体場 (低周波・上昇スクロール) ---
  vec2 wc = q;
  vec2 warp = vec2(fbm(wc*0.8 + vec2(0.0, -rise)),
                   fbm(wc*0.8 + vec2(7.3, 2.1) - vec2(0.0, rise))) - 0.5;
  wc += u_warp * 1.7 * warp;
  float field = fbm(wc*1.05 - vec2(0.0, rise*0.6));

  // 真っ黒の中に液体が浮かぶ(高い所だけ発色。大半は黒)
  float mask = smoothstep(0.50, 0.70, field) * inside;

  // 法線(画面微分=安価&なめらか) → 光沢と構造色
  float gx = dFdx(field), gy = dFdy(field);
  vec3 N = normalize(vec3(-gx*55.0, -gy*55.0, 1.0));
  vec3 V = vec3(0.0, 0.0, 1.0);
  vec3 L = normalize(vec3(0.45*sin(t*0.25), 0.55, 0.85));
  vec3 Hh = normalize(L + V);
  float fres = pow(1.0 - clamp(N.z, 0.0, 1.0), 2.4);     // 縁(グレイズ)で強い
  float spec = pow(max(dot(N, Hh), 0.0), 46.0);          // 濡れた光沢

  // 構造色: 薄膜の厚み(=傾き/厚さ)で玉虫色が移ろう
  float thick = field*3.0 + fres*2.4 + 0.22*t + 0.35*length(q);
  vec3 sheen = iri(thick*0.5);
  sheen = mix(vec3(dot(sheen, vec3(0.33))), sheen, clamp(0.5 + 0.7*u_irid, 0.0, 1.7));

  vec3 col = vec3(0.0);
  col += sheen * (0.08 + 0.95*fres);          // 縁ほど鮮烈な構造色
  col += sheen * pow(max(field,0.0), 1.6) * 0.55;  // 厚みの発色
  col += vec3(1.0, 0.98, 1.0) * spec * 1.35;  // ぬるっとした白いハイライト

  // 鱗粉のようなきらめき(構造色の微粒・上昇する)
  vec2 gc = floor(q*72.0 + vec2(0.0, -rise*6.0));
  float gh = hash1(gc + 31.7);
  float spk = step(0.94, gh) * (0.5 + 0.5*sin(t*5.0 + gh*60.0));
  col += iri(gh*4.0) * spk * 1.5;

  col *= mask;        // 背景は真っ黒
  col *= core;        // 渦中心の黒孔

  // 相: 明度の呼吸(暗くしすぎない)
  float presence = smoothstep(0.0, 1.0, u_phase);
  col *= mix(0.82, 1.2, presence);

  // 仕上げ: 露出 + やわらかな圧縮
  col *= 1.5;
  col = col / (col + vec3(0.68));
  col = pow(max(col, 0.0), vec3(0.80));

  fragColor = vec4(col, 1.0);
}
`;

