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
uniform vec2  u_mouse;     // -1..1
uniform float u_speed;     // 流速
uniform float u_swirl;     // 渦の強さ
uniform float u_irid;      // 発色
uniform float u_warp;      // マーブルのうねり
uniform float u_mirror;    // 0..1 縦軸対称
uniform float u_pillar;    // ズーム(柱モード時は半幅)
uniform float u_fill;      // 1:全画面 0:縦柱
uniform float u_phase;     // 0..1 テトラレンマ相
uniform float u_seed;      // 宇宙のシード

#define TAU 6.28318530718

// ---------------- hash / noise ----------------
float hash1(vec2 p){
  return fract(sin(dot(p, vec2(127.1, 311.7)) + u_seed*1.7) * 43758.5453);
}
float vnoise(vec2 p){
  vec2 i = floor(p), f = fract(p);
  vec2 u = f*f*(3.0-2.0*f);
  float a=hash1(i), b=hash1(i+vec2(1,0)), c=hash1(i+vec2(0,1)), d=hash1(i+vec2(1,1));
  return mix(mix(a,b,u.x), mix(c,d,u.x), u.y);
}
float fbm(vec2 p){
  float v=0.0, a=0.55;
  mat2 m=mat2(1.6,1.2,-1.2,1.6);
  for(int i=0;i<6;i++){ v+=a*vnoise(p); p=m*p; a*=0.5; }
  return v;
}

// ---------------- 宝石色パレット (5つの相をモーフ) ----------------
vec3 palAt(int i, float t){
  vec3 a,b,c,d;
  if(i==0){      // 宇宙のマゼンタ/青
    a=vec3(0.14,0.05,0.20); b=vec3(0.55,0.28,0.42); c=vec3(1.0,1.0,1.0); d=vec3(0.00,0.12,0.32);
  } else if(i==1){ // 植物の緑/青
    a=vec3(0.10,0.17,0.13); b=vec3(0.32,0.42,0.30); c=vec3(1.0,1.0,1.0); d=vec3(0.25,0.05,0.55);
  } else if(i==2){ // 紫の星雲
    a=vec3(0.17,0.12,0.26); b=vec3(0.42,0.30,0.52); c=vec3(1.0,1.0,1.0); d=vec3(0.10,0.20,0.40);
  } else if(i==3){ // 暗い花の菫色
    a=vec3(0.12,0.06,0.16); b=vec3(0.48,0.24,0.52); c=vec3(1.0,1.0,1.1); d=vec3(0.00,0.10,0.24);
  } else {        // 虹彩 (深いシアン/マゼンタ/金。オレンジに寄りすぎない)
    a=vec3(0.28,0.22,0.34); b=vec3(0.42,0.36,0.46); c=vec3(1.0,1.0,1.0); d=vec3(0.55,0.18,0.92);
  }
  return clamp(a + b*cos(TAU*(c*t + d)), 0.0, 1.0);
}
vec3 mood(float m, float t){
  m = mod(m, 5.0);
  int i = int(floor(m));
  int j = int(mod(float(i)+1.0, 5.0));
  float f = smoothstep(0.0, 1.0, fract(m));
  return mix(palAt(i,t), palAt(j,t), f);
}

mat2 rot(float a){ float s=sin(a), c=cos(a); return mat2(c,-s,s,c); }

void main(){
  vec2 res = u_res;
  float aspect = res.x / res.y;
  // 画面座標 (高さ基準, 中心0)
  vec2 P = vec2((gl_FragCoord.x/res.x - 0.5)*aspect, (gl_FragCoord.y/res.y - 0.5));

  float t = u_time * u_speed;

  // --- 作品座標 ---
  float zoom = u_pillar;          // スケール(共通)
  float inside;                   // 描画領域(柱モードで縁を黒に)
  if(u_fill > 0.5){
    inside = 1.0;                 // 全画面: 余白なく全面に広げる
  } else {
    float soft = 0.006;
    inside = smoothstep(zoom+soft, zoom-soft, abs(P.x));   // 縦柱
    if(inside <= 0.0015){ fragColor = vec4(0.0,0.0,0.0,1.0); return; }
  }

  // x も y も同一スケール(歪みなし)。y は縦に長く取られる。
  vec2 uv = P / zoom;
  uv += 0.05 * u_mouse;

  // 縦軸対称 (万華鏡/ロールシャッハ)
  uv.x = mix(uv.x, abs(uv.x), clamp(u_mirror,0.0,1.0));

  // --- 渦(ブラックホール)の中心: 縦に連なり、ゆっくり漂う ---
  vec2 c0 = vec2(0.10*sin(t*0.47),          -2.05 + 0.30*sin(t*0.34));
  vec2 c1 = vec2(-0.14*sin(t*0.41+1.0),      0.00 + 0.44*sin(t*0.29+2.0));
  vec2 c2 = vec2(0.16*sin(t*0.36+2.0),       2.05 + 0.34*sin(t*0.38+4.0));
  vec2 cen[3]; cen[0]=c0; cen[1]=c1; cen[2]=c2;
  float dir[3]; dir[0]=1.0; dir[1]=-1.0; dir[2]=1.0;

  // 渦による回転ワープ + 黒孔コア + 降着リング
  vec2 w = uv;
  float core = 1.0;     // ブラックホール(0で黒)
  float accret = 0.0;   // 縁の発光
  float cr = 0.30 + 0.10*u_swirl;   // 黒孔の半径(柱半幅基準)
  for(int k=0;k<3;k++){
    vec2 c = cen[k];
    vec2 d = uv - c;
    float r = length(d);
    // 渦巻きの回転ワープ: 中心へ向かうほど強く巻き込む (螺旋の腕)
    float ang = dir[k] * u_swirl * (3.0*exp(-r*1.25) + 0.55/(r+0.32));
    vec2 dw = w - c;
    w = c + rot(ang) * dw;
    // 黒孔: 中心は黒く抜け、縁に細い降着光のリング
    core *= smoothstep(cr*0.68, cr*1.12, r);
    accret += smoothstep(cr*1.85, cr*1.12, r) * smoothstep(cr*0.92, cr*1.12, r);
  }

  // --- 絵画的マーブル (ドメインワープした fbm)。本物に寄せて速く churn ---
  vec2 m = w * 1.7;
  float f1 = fbm(m + vec2(0.0, 0.32*t));
  float f2 = fbm(m + vec2(5.2, 1.3) - 0.27*t);
  vec2 wq = vec2(f1, f2) - 0.5;
  m += u_warp * 1.6 * wq;
  float base = fbm(m*1.25 + 2.5*wq + 0.18*t);
  float det  = fbm(m*3.6 - 0.14*t);
  float fine = fbm(m*8.0 + 0.09*t);

  // 色相を駆動するスカラー
  float tv = base*0.85 + det*0.30 + fine*0.12 + 0.12*length(w);

  // 相を巡るムード(やや速め)
  float moodIdx = u_seed*0.27 + t*0.06 + 0.5*base;
  vec3 col = mood(moodIdx, tv);

  // 明暗(厚み)とハイライト
  float lum = base*0.7 + det*0.3;
  col *= 0.62 + 1.05*lum;
  col += mood(moodIdx+0.7, fine) * pow(max(det,0.0),2.0) * 0.7;   // 上層の光

  // 流れに沿う繊維(渦の腕/葉脈/花弁の筋)
  float vein = pow(1.0 - abs(2.0*fract(base*4.0 + det*1.5) - 1.0), 10.0);
  col += mood(moodIdx+1.5, 0.9) * vein * 0.35 * (0.5+0.7*u_irid);

  // --- 星のきらめき ---
  float spark = 0.0;
  for(int s=0;s<2;s++){
    float sc = 20.0 + 16.0*float(s);
    vec2 g = floor(w*sc);
    float h = hash1(g + 13.0*float(s));
    if(h > 0.972){
      vec2 cp = fract(w*sc) - 0.5;
      float tw = 0.45 + 0.55*sin(t*2.6 + h*40.0);
      spark += smoothstep(0.42, 0.0, length(cp)) * tw;
    }
  }
  col += vec3(1.0, 0.97, 1.0) * spark * (0.7 + 0.5*lum);

  // --- 黒孔と降着光 ---
  col *= core;
  col += vec3(0.75, 0.85, 1.0) * accret * (0.20 + 0.30*u_irid) * core;

  // 彩度コントロール
  float g = dot(col, vec3(0.299,0.587,0.114));
  col = mix(vec3(g), col, clamp(0.55 + 0.6*u_irid, 0.0, 1.6));

  // --- テトラレンマの相転移 (明度/彩度の呼吸。暗くしすぎない) ---
  float presence = smoothstep(0.0,1.0,u_phase);
  col *= mix(0.78, 1.18, presence);
  col = mix(vec3(dot(col,vec3(0.299,0.587,0.114))), col, 0.78+0.22*presence);

  // 縁の処理: 全画面はやわらかな周辺減光、縦柱は上下端を締める
  float vig;
  if(u_fill > 0.5){
    vig = smoothstep(1.5, 0.35, length(P));        // 全画面の周辺減光
  } else {
    vig = smoothstep(0.52, 0.40, abs(P.y));        // 柱の上下端
  }
  col *= inside * (0.62 + 0.38*vig);

  // 仕上げ: 露出↑ + トーンマップ + グレイン (発光感を強める)
  col += (hash1(gl_FragCoord.xy + fract(u_time)) - 0.5) * 0.02;
  col *= 1.5;                                   // 露出
  col = col / (col + vec3(0.72));               // やわらかな圧縮
  col = pow(max(col,0.0), vec3(0.78));          // ミッドを持ち上げる

  fragColor = vec4(col, 1.0);
}
`;
