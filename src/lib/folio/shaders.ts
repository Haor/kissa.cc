/**
 * GLSL ES 3.00 sources.
 *
 * Two contexts share COMMON:
 *   under  — opaque canvas below the DOM: the oak table, resting paper,
 *            drop shadows and the gutter crease.
 *   over   — transparent canvas above the DOM: the lifted part of a turning
 *            leaf, the shadow it casts, and the afternoon light itself.
 *
 * The light is one layer over everything (table, paper, print, the pasted
 * label, a leaf in mid-turn), so the same leaf shadows cross all of them:
 * the table and the paper are drawn in full sun, and the overlay takes light
 * away where the window frame, the room and the tree outside block it.
 *
 * All geometry arrives in CSS pixels (positions) or logical page units
 * (the 420 × 588 design grid); uUnit converts logical units to CSS pixels.
 */

const HEADER = /* glsl */ `#version 300 es
precision highp float;
precision highp sampler2D;
`;

const COMMON = /* glsl */ `
const float PI = 3.14159265359;
// Afternoon sun from the window at the upper left, above the table.
const vec3 LIGHT = vec3(-0.30406, -0.39093, 0.86876);
const vec3 LATTE = vec3(0.85098, 0.80000, 0.72549);  // #D9CCB9 cover card
const vec3 OAT = vec3(0.95686, 0.92941, 0.88627);    // #F4EDE2 pages 01, 04
const vec3 IVORY = vec3(0.98039, 0.96471, 0.93333);  // #FAF6EE pages 02, 03

uniform vec2 uView;      // target size, device px
uniform float uDpr;      // device px per CSS px
uniform float uTime;     // seconds
uniform float uDrift;    // 0 holds the light still
uniform float uUnit;     // CSS px per logical unit
uniform sampler2D uFiber;

vec3 toLinear(vec3 c) {
  return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(0.04045, c));
}
vec3 toSrgb(vec3 c) {
  c = max(c, 0.0);
  return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
}
float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
vec2 hash22(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.xx + p3.yz) * p3.zy);
}
float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 w = f * f * (3.0 - 2.0 * f);
  float a = hash12(i);
  float b = hash12(i + vec2(1.0, 0.0));
  float c = hash12(i + vec2(0.0, 1.0));
  float d = hash12(i + vec2(1.0, 1.0));
  return mix(mix(a, b, w.x), mix(c, d, w.x), w.y);
}
float fbm(vec2 p) {
  float sum = 0.0;
  float amp = 0.5;
  for (int i = 0; i < 4; i++) {
    sum += amp * vnoise(p);
    p = p * 2.03 + vec2(17.3, 9.1);
    amp *= 0.5;
  }
  return sum / 0.9375;
}
// The moment the light rests on when it is held still (reduced motion).
const float STILL = 6.0;
// Shade is a warm umber veil, so shaded oak lands on #C7B49B and not on grey.
const vec3 UMBER = vec3(0.365, 0.204, 0.024);
const float VEIL = 0.22;

float ign(vec2 p) {
  return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715))));
}

vec3 paperTint(float kind) {
  return kind < 0.5 ? LATTE : (kind < 1.5 ? OAT : IVORY);
}

// Bare sheet in full sun, linear colour. p: face coordinates in logical units.
// kind 0 = latte card (the most tooth), 1 = oat sheet, 2 = ivory sheet (smoothest).
vec3 paperSheet(float kind, vec2 p, float seed) {
  vec2 uv = p / 236.0 + vec2(seed * 0.318, seed * 0.537);
  vec4 f = texture(uFiber, uv);
  float tooth = kind < 0.5 ? 1.0 : (kind < 1.5 ? 0.55 : 0.3);
  vec2 slope = (f.xy * 2.0 - 1.0) * mix(0.062, 0.1, tooth);
  vec3 n = normalize(vec3(slope, 1.0));
  float lit = dot(n, LIGHT) / LIGHT.z;
  float albedo = 1.0 + (f.z - 0.5) * mix(0.011, 0.024, tooth);
  return toLinear(paperTint(kind)) * albedo * lit;
}

// Gutter of an open spread: a soft crease shadow and the faint lift beside it.
float gutterShade(float dist, float open) {
  float ao = 0.07 * exp(-dist / 10.0) + 0.034 * exp(-dist / 2.8);
  float lift = 0.012 * exp(-pow((dist - 17.0) / 9.0, 2.0));
  return 1.0 - open * (ao - lift);
}

// Spine of the closed folio: the rounded fold and the scored hinge of the card.
float foldShade(float dist, float closed) {
  float fold = 0.05 * exp(-dist / 1.6) - 0.014 * exp(-pow((dist - 3.4) / 2.0, 2.0));
  float score = 0.026 * exp(-pow((dist - 9.0) / 1.1, 2.0)) - 0.016 * exp(-pow((dist - 10.9) / 1.2, 2.0));
  return 1.0 - closed * (fold + score);
}

// Cut edge of a sheet: about one device pixel of slightly darker paper.
float edgeShade(float edgeLogical) {
  return 1.0 - 0.04 * exp(-edgeLogical * uUnit * uDpr / 0.9);
}
`;

export const FULLSCREEN_VS = HEADER + /* glsl */ `
in vec2 aPos;
uniform float uZ;   // clip-space depth, 0 unless a pass is masked by the leaf
out vec2 vUV;
void main() {
  vUV = aPos * 0.5 + 0.5;
  gl_Position = vec4(aPos, uZ, 1.0);
}
`;

/* ------------------------------------------------------------------ under */

export const UNDER_FS = HEADER + COMMON + /* glsl */ `
uniform vec4 uGeo;     // spine x, top y (CSS px), page W, H (logical)
uniform vec4 uRight;   // present, paper, seed, sheets below
uniform vec4 uLeft;    // present, paper, seed, sheets below
uniform vec4 uFold;    // fold point (logical, canonical), normal
uniform vec4 uCurl;    // active, side (+1 right / -1 left), paper, seed of its upper face
uniform float uCurlR;  // curl radius (logical)
uniform float uOpen;   // gutter amount
uniform float uClosed; // spine fold amount
uniform vec2 uDrop;    // drop shadow strength (left, right)
uniform vec2 uExtent;  // how far the resting paper reaches from the spine (left, right), logical
out vec4 outColor;

vec4 erf4(vec4 x) {
  vec4 s = sign(x);
  vec4 a = abs(x);
  x = 1.0 + (0.278393 + (0.230389 + 0.078108 * (a * a)) * a) * a;
  x *= x;
  return s - s / (x * x);
}
float boxShadow(vec2 p, vec4 r, float sigma) {
  vec4 q = vec4(p - r.xy, p - r.zw) / (sigma * 1.41421356);
  vec4 e = erf4(q);
  return 0.25 * (e.x - e.z) * (e.y - e.w);
}
// Shadow of the folio on the table, thrown away from the window.
float dropShadow(vec2 p, vec4 r, float u) {
  float a = 0.17 * boxShadow(p, r + vec4(10.0, 13.0, 10.0, 13.0) * u, 20.0 * u);
  float b = 0.2 * boxShadow(p, r + vec4(3.0, 4.0, 3.0, 4.0) * u, 4.6 * u);
  float c = 0.34 * boxShadow(p, r + vec4(0.9, 1.2, 0.9, 1.2) * u, 1.0 * u);
  return a + b + c;
}
float coverage(vec2 p, vec4 r) {
  vec2 lo = p - r.xy;
  vec2 hi = r.zw - p;
  float e = min(min(lo.x, lo.y), min(hi.x, hi.y)) * uDpr;
  return clamp(e + 0.5, 0.0, 1.0);
}

// Pale oak boards with a matte oil finish, in full sun, linear colour.
vec3 oakTable(vec2 css) {
  vec2 vp = uView / uDpr;
  vec2 c = css - 0.5 * vp;
  // Boards run across the view, a touch off square, sized in page units.
  vec2 w = vec2(c.x * 0.99966 + c.y * 0.02618, -c.x * 0.02618 + c.y * 0.99966) / uUnit;
  const float BOARD = 292.0;
  float ry = w.y / BOARD + 0.41;
  float row = floor(ry);
  float fy = fract(ry);
  float h1 = hash12(vec2(row, 7.31));
  float h2 = hash12(vec2(row, 19.17));
  float len = 1700.0 + 700.0 * h1;
  float rx = (w.x + h2 * 2600.0) / len;
  float seg = floor(rx);
  float fx = fract(rx);
  float id = hash12(vec2(row * 3.17 + 1.0, seg * 5.31 + 2.0));
  vec2 g = w + vec2(id * 937.0, id * 411.0);

  // Growth rings: long lines that wander slowly along the board.
  float flow = vnoise(g * vec2(0.0017, 0.0095)) + 0.32 * vnoise(g * vec2(0.0058, 0.031));
  float v = g.y * (0.07 + 0.028 * id) + flow * 6.2;
  float ring = 0.5 + 0.5 * sin(v * 2.0 * PI);
  ring = ring * ring * (3.0 - 2.0 * ring);
  // Fibres and the open pores of oak, no finer than the screen can hold.
  float fs = uUnit * uDpr / 2.4;
  float fibre = 0.6 * vnoise(g * vec2(0.04, 0.5 * fs + 0.12)) + 0.4 * vnoise(g * vec2(0.1, fs) + 13.0);
  float pore = smoothstep(0.64, 0.9, vnoise(g * vec2(0.17, 0.9 * fs) + 31.7)) * (0.4 + 0.6 * (1.0 - ring));
  float mottle = vnoise(g * vec2(0.0034, 0.015) + 5.0) - 0.5;

  float tone = 1.0 + (id - 0.5) * 0.085 + mottle * 0.07 + (ring - 0.5) * 0.05 + (fibre - 0.5) * 0.06 - pore * 0.06;
  vec3 col = toLinear(vec3(0.89804, 0.84706, 0.77255)); // #E5D8C5
  col *= vec3(1.0 + (h1 - 0.5) * 0.02, 1.0, 1.0 - (h1 - 0.5) * 0.03) * tone;

  // Joints between boards: a hairline and the slight ease of its edges.
  float dy = min(fy, 1.0 - fy) * BOARD;
  float dx = min(fx, 1.0 - fx) * len;
  float joint = 0.12 * exp(-dy / 0.55) + 0.028 * exp(-dy / 2.8) + 0.08 * exp(-dx / 0.55) + 0.02 * exp(-dx / 2.4);
  col *= 1.0 - joint;

  // The oil finish answers the window with a faint sheen along the grain.
  float toWindow = 1.0 - smoothstep(-0.1, 1.15, dot(css / vp, vec2(0.6, 0.8)));
  col += vec3(1.0, 0.965, 0.9) * toWindow * (0.012 + 0.03 * (fibre - 0.4));
  return col;
}

// Sheets lying under the top page show as hairline edges at the foot and outer side.
vec3 stackEdges(vec3 col, vec2 p, vec4 r, float side, float below, float u) {
  vec3 edge = toLinear(mix(OAT, IVORY, 0.5)) * 0.93;
  for (int k = 4; k >= 1; k--) {
    float fk = float(k);
    if (fk > below) continue;
    vec2 off = vec2(side * 0.42 * fk, 0.62 * fk) * u;
    vec4 rk = r + vec4(off, off);
    float cv = coverage(p, rk);
    if (cv > 0.0) {
      float line = 1.0 - 0.08 * (1.0 - clamp(min(rk.w - p.y, side > 0.0 ? rk.z - p.x : p.x - rk.x) * uDpr, 0.0, 1.0));
      col = mix(col, edge * line * (1.0 - 0.02 * fk), cv);
    }
  }
  return col;
}

void main() {
  vec2 css = vec2(gl_FragCoord.x, uView.y - gl_FragCoord.y) / uDpr;
  float u = uUnit;
  float spine = uGeo.x;
  float top = uGeo.y;
  float W = uGeo.z * u;
  float H = uGeo.w * u;
  vec3 col = oakTable(css);

  vec4 rr = vec4(spine, top, spine + W, top + H);
  vec4 rl = vec4(spine - W, top, spine, top + H);
  float covR = coverage(css, rr);
  float covL = coverage(css, rl);
  bool curlR = uCurl.x > 0.5 && uCurl.y > 0.0;
  bool curlL = uCurl.x > 0.5 && uCurl.y < 0.0;

  // The folio's shadow follows the paper that still rests: when the last
  // leaf of a stack lifts, its shadow shrinks with it and the table it
  // uncovers is bare.
  float shR = uDrop.y * dropShadow(css, vec4(spine, top, spine + uExtent.y * u, top + H), u);
  float shL = uDrop.x * dropShadow(css, vec4(spine - uExtent.x * u, top, spine, top + H), u);
  if ((curlR && uRight.x < 0.5 && covR > 0.0) || (curlL && uLeft.x < 0.5 && covL > 0.0)) {
    float cs = curlR ? 1.0 : -1.0;
    float d = dot(vec2((css.x - spine) * cs, css.y - top) / u - uFold.xy, uFold.zw);
    if (d > 0.0) {
      if (curlR) shR *= 1.0 - covR;
      else shL *= 1.0 - covL;
    }
  }
  // A shadow on oak stays warm: it takes more blue than red.
  col *= 1.0 - max(shR, shL) * vec3(0.9, 1.0, 1.12);

  if (uRight.x > 0.5 || curlR) col = stackEdges(col, css, rr, 1.0, uRight.w, u);
  if (uLeft.x > 0.5 || curlL) col = stackEdges(col, css, rl, -1.0, uLeft.w, u);

  if (covR > 0.0 || covL > 0.0) {
    float side = covR > 0.0 ? 1.0 : -1.0;
    vec4 info = side > 0.0 ? uRight : uLeft;
    float cov = side > 0.0 ? covR : covL;
    float present = info.x;
    float kind = info.y;
    float seed = info.z;
    vec2 pc = vec2((css.x - spine) * side, css.y - top) / u;
    float under = 0.0;
    if (uCurl.x > 0.5 && side == uCurl.y) {
      float d = dot(pc - uFold.xy, uFold.zw);
      if (d <= 0.0) {
        present = 1.0;
        kind = uCurl.z;
        seed = uCurl.w;
      } else {
        // What a lifted leaf uncovers lies in its shade, deepest by the fold.
        under = 0.2 * exp(-max(d - 0.7 * uCurlR, 0.0) / (0.75 * uCurlR + 7.0));
      }
    }
    if (present > 0.5) {
      vec2 fp = vec2(side > 0.0 ? pc.x : uGeo.z - pc.x, pc.y);
      vec3 pcol = paperSheet(kind, fp, seed);
      pcol *= gutterShade(pc.x, uOpen) * foldShade(pc.x, uClosed * step(kind, 0.5));
      // Cut edges, about one device pixel: those turned to the window catch
      // the sun, the others fall away from it.
      float ek = uUnit * uDpr / 0.9;
      float eOuter = exp(-(uGeo.z - pc.x) * ek);
      float eSpine = uClosed > 0.5 ? exp(-pc.x * ek) : 0.0;
      float sunny = exp(-pc.y * ek) + (side < 0.0 ? eOuter : eSpine);
      float away = exp(-(uGeo.w - pc.y) * ek) + (side < 0.0 ? eSpine : eOuter);
      pcol *= 1.0 + 0.05 * min(sunny, 1.0) - 0.06 * min(away, 1.0);
      col = mix(col, pcol, cov);
    }
    col *= 1.0 - under * cov * vec3(0.92, 1.0, 1.1);
  }

  vec3 outc = toSrgb(col) + (ign(gl_FragCoord.xy) - 0.5) / 255.0;
  outColor = vec4(outc, 1.0);
}
`;

/* ------------------------------------------------------------------- over */

const CURL_VS_BODY = /* glsl */ `
in vec2 aUV;
uniform vec4 uGeo;   // spine x, top y (CSS px), page W, H (logical)
uniform vec4 uFold;  // fold point, normal (logical, canonical)
uniform float uR;    // curl radius (logical)
uniform float uDir;  // +1 leaf lifts from the right stack, -1 from the left
uniform float uFocal;// eye height above the table, CSS px
uniform float uShift;// 1 = cast along the light, 0 = straight down (ambient)

void curl(vec2 p, out vec3 pos, out vec3 n, out float d) {
  vec2 N = uFold.zw;
  d = dot(p - uFold.xy, N);
  if (d <= 0.0) {
    pos = vec3(p, 0.0);
    n = vec3(0.0, 0.0, 1.0);
  } else if (d < PI * uR) {
    float th = d / uR;
    pos = vec3(p - N * d + N * uR * sin(th), uR * (1.0 - cos(th)));
    n = vec3(-N * sin(th), cos(th));
  } else {
    pos = vec3(p - N * (2.0 * d - PI * uR), 2.0 * uR);
    n = vec3(0.0, 0.0, -1.0);
  }
  pos.x *= uDir;
  n.x *= uDir;
}
vec2 toNdc(vec2 css) {
  vec2 vp = uView / uDpr;
  vec2 ndc = css / vp * 2.0 - 1.0;
  return vec2(ndc.x, -ndc.y);
}
`;

export const LEAF_VS = HEADER + COMMON + CURL_VS_BODY + /* glsl */ `
out vec2 vUV;
out float vD;
out vec3 vN;
out float vZ;
out vec2 vCss;
void main() {
  vec3 pos; vec3 n; float d;
  curl(aUV * uGeo.zw, pos, n, d);
  vec2 css = uGeo.xy + pos.xy * uUnit;
  vec2 centre = uView / uDpr * 0.5;
  float k = uFocal / max(uFocal - pos.z * uUnit, 1.0);
  vec2 proj = centre + (css - centre) * k;
  vUV = aUV;
  vD = d;
  vN = n;
  vZ = pos.z;
  vCss = proj;
  gl_Position = vec4(toNdc(proj), -pos.z / 4096.0, 1.0);
}
`;

export const LEAF_FS = HEADER + COMMON + /* glsl */ `
in vec2 vUV;
in float vD;
in vec3 vN;
in float vZ;
in vec2 vCss;
uniform vec4 uGeo;
uniform float uDir;
uniform sampler2D uInkA;  // face up when the leaf rests on its own side
uniform sampler2D uInkB;  // face down
uniform vec4 uFaceA;      // paper, seed, has ink
uniform vec4 uFaceB;
uniform float uSkirt;     // logical units of flat paper drawn over the DOM seam
uniform float uOpen;
uniform float uBleed;     // show-through of the print on the far side
uniform sampler2D uShade; // room and leaf shade, as drawn by SHADE_FS
uniform vec2 uSpare;      // how much of the shade face A, face B is spared
uniform float uAlpha;
out vec4 outColor;

void main() {
  if (vD < -uSkirt) discard;
  vec3 n = normalize(vN);
  bool up = n.z >= 0.0;
  vec2 uvA = uDir > 0.0 ? vUV : vec2(1.0 - vUV.x, vUV.y);
  vec2 uvB = uDir > 0.0 ? vec2(1.0 - vUV.x, vUV.y) : vUV;
  vec4 face = up ? uFaceA : uFaceB;
  vec2 uv = up ? uvA : uvB;
  vec3 nv = up ? n : -n;

  float lifted = smoothstep(0.0, 4.0, vZ);
  float flatness = 1.0 - smoothstep(0.5, 6.0, vZ);
  vec2 fp = uv * uGeo.zw;
  vec3 c = paperSheet(face.x, fp, face.y);
  float dist = abs(vCss.x - uGeo.x) / uUnit;
  c *= mix(1.0, gutterShade(dist, uOpen), flatness);
  float edge = min(min(fp.x, uGeo.z - fp.x), min(fp.y, uGeo.w - fp.y));
  c *= edgeShade(edge);

  vec3 s = toSrgb(c);
  vec4 ink = up ? (uFaceA.z > 0.5 ? texture(uInkA, uvA) : vec4(0.0))
                : (uFaceB.z > 0.5 ? texture(uInkB, uvB) : vec4(0.0));
  s = s * (1.0 - ink.a) + ink.rgb;
  if (uBleed > 0.0) {
    vec4 other = up ? (uFaceB.z > 0.5 ? texture(uInkB, uvB) : vec4(0.0))
                    : (uFaceA.z > 0.5 ? texture(uInkA, uvA) : vec4(0.0));
    s *= 1.0 - uBleed * other.a * lifted;
  }

  // The sun rakes the rising paper: brighter towards the window, a warm
  // glow along the crest of the curl.
  float lam0 = 0.55 + 0.45 * LIGHT.z;
  float lam = 0.55 + 0.45 * dot(nv, LIGHT);
  vec3 hv = normalize(LIGHT + vec3(0.0, 0.0, 1.0));
  float sheen = max(pow(max(dot(nv, hv), 0.0), 28.0) - pow(hv.z, 28.0), 0.0) * 0.05;
  float glow = 0.04 * lifted * (1.0 - abs(nv.z));
  vec3 lin = toLinear(s) * (lam / lam0) + vec3(1.0, 0.95, 0.84) * (sheen + glow);
  // The leaf takes its own share of the shade; LIGHT_FS leaves it alone.
  float veil = VEIL * texture(uShade, gl_FragCoord.xy / uView).r * (1.0 - (up ? uSpare.x : uSpare.y));
  outColor = vec4(toSrgb(lin) * (1.0 - veil) + UMBER * veil, 1.0) * uAlpha;
}
`;

export const SHADOW_VS = HEADER + COMMON + CURL_VS_BODY + /* glsl */ `
out float vD;
out float vZ;
void main() {
  vec3 pos; vec3 n; float d;
  curl(aUV * uGeo.zw, pos, n, d);
  // Project onto the table along the light direction.
  vec2 ground = pos.xy + vec2(-LIGHT.x, -LIGHT.y) / LIGHT.z * pos.z * uShift;
  vec2 css = uGeo.xy + ground * uUnit;
  vD = d;
  vZ = pos.z;
  gl_Position = vec4(toNdc(css), 0.0, 1.0);
}
`;

export const SHADOW_FS = HEADER + /* glsl */ `
in float vD;
in float vZ;
uniform float uGain;
out vec4 outColor;
void main() {
  if (vD <= 0.0) discard;
  float a = smoothstep(0.0, 5.0, vZ) * (1.0 - 0.5 * smoothstep(6.0, 150.0, vZ));
  outColor = vec4(a * uGain);
}
`;

export const BLUR_FS = HEADER + /* glsl */ `
in vec2 vUV;
uniform sampler2D uSrc;
uniform vec2 uStep;   // texel offset per tap (direction × sigma / 3)
out vec4 outColor;
void main() {
  float sum = 0.0;
  float wsum = 0.0;
  for (int i = -6; i <= 6; i++) {
    float fi = float(i);
    float w = exp(-fi * fi / 18.0);
    sum += texture(uSrc, vUV + uStep * fi).r * w;
    wsum += w;
  }
  outColor = vec4(sum / wsum);
}
`;

export const COMPOSITE_FS = HEADER + /* glsl */ `
in vec2 vUV;
uniform sampler2D uSrc;
uniform float uStrength;
out vec4 outColor;
void main() {
  float a = texture(uSrc, vUV).r * uStrength;
  outColor = vec4(vec3(0.12157, 0.09804, 0.07059) * a, a);
}
`;

/* ------------------------------------------------------------------ light */

/**
 * How much of the sun is taken away at each point, 0 (full sun) .. 1 (room
 * shade). Leaf shadows are soft by nature, so this is drawn at a fraction of
 * the screen resolution and enlarged by LIGHT_FS.
 */
export const SHADE_FS = HEADER + COMMON + /* glsl */ `
out vec4 outColor;

// Gaps in the foliage throw round, soft images of the sun.
float sunDiscs(vec2 p) {
  vec2 cell = floor(p);
  vec2 f = fract(p);
  float sum = 0.0;
  for (int j = -1; j <= 1; j++) {
    for (int i = -1; i <= 1; i++) {
      vec2 o = vec2(float(i), float(j));
      vec2 h = hash22(cell + o);
      float size = 0.2 + 0.3 * hash12(cell + o + 7.7);
      vec2 dlt = (o + 0.15 + 0.7 * h - f) * vec2(1.0, 0.86);
      sum = max(sum, (1.0 - smoothstep(size * 0.35, size, length(dlt))) * step(0.42, h.x + h.y * 0.5));
    }
  }
  return sum;
}

void main() {
  vec2 css = vec2(gl_FragCoord.x, uView.y - gl_FragCoord.y) / uDpr;
  vec2 vp = uView / uDpr;
  // Page heights from the middle of the view: the light keeps its scale to the folio.
  vec2 q = (css - 0.5 * vp) / (uUnit * 588.0);
  // Held still, the light rests on one chosen moment.
  float t = mix(STILL, uTime, uDrift);

  // The room: sun by the window at the upper left, shade towards the lower right.
  float along = dot(q, vec2(0.76, 0.65)) + 0.1 * (vnoise(q * 1.3 + 2.0) - 0.5);
  float room = smoothstep(-0.2, 1.15, along);

  // The tree outside: branches sway as a whole, leaves flutter on their own.
  vec2 sway = 0.03 * vec2(sin(t * 0.23) + 0.5 * sin(t * 0.131 + 1.7), cos(t * 0.19) + 0.5 * sin(t * 0.117));
  vec2 p = q * 1.9 + sway;
  vec2 warp = vec2(fbm(p * 0.85 + vec2(0.0, t * 0.021)), fbm(p * 0.85 + vec2(5.2, 1.3) - vec2(t * 0.017, 0.0))) - 0.5;
  vec2 pp = p + 0.62 * warp;
  float canopy = fbm(pp * 1.15 + 3.1);
  float leaves = fbm(pp * 3.3 + 0.9 * warp + vec2(11.0, t * 0.03));
  float cover = smoothstep(0.43, 0.6, canopy * 0.64 + leaves * 0.36);
  float discs = sunDiscs(pp * 2.7 + 0.4 * warp + vec2(t * 0.012, 0.0));
  cover *= 1.0 - 0.72 * discs;
  // More of the tree towards the top of the window, open sun near its foot.
  cover *= 0.55 + 0.45 * smoothstep(0.75, -0.55, q.y + 0.25 * q.x);

  float sun = (1.0 - room) * (1.0 - 0.8 * cover);
  outColor = vec4(1.0 - sun);
}
`;

/**
 * The light layer, drawn last over everything but the lifted leaf, which
 * shades itself (it is masked out by depth). Premultiplied: the shade is the
 * umber veil, the glass adds its own thin shadow and the gold of its caustics.
 *
 * White paper holds its tone in the shade better than oak does, so each
 * paper is spared a part of the veil. Which paper lies where follows the
 * same rule as UNDER_FS: the resting page of each side, and on the side of a
 * turning leaf the leaf itself up to its fold.
 */
export const LIGHT_FS = HEADER + COMMON + /* glsl */ `
in vec2 vUV;
uniform sampler2D uShade;
uniform vec4 uGeo;     // spine x, top y (CSS px), page W, H (logical)
uniform vec2 uEase;    // how much of the shade the resting paper on the left, right is spared
uniform vec4 uFold;    // fold point (logical, canonical), normal
uniform vec3 uCurl;    // active, side (+1 right / -1 left), share spared on the flat part of the leaf
uniform vec3 uGlass;   // anchor (CSS px), amount
out vec4 outColor;

float inside(vec2 p, vec4 r) {
  vec2 lo = p - r.xy;
  vec2 hi = r.zw - p;
  return clamp(min(min(lo.x, lo.y), min(hi.x, hi.y)) * uDpr + 0.5, 0.0, 1.0);
}

// A glass of iced coffee standing just out of frame. Returns its shadow
// (x) and the light it gathers (y). l: logical units from the far end of
// the shadow, where the rim of the glass falls.
vec2 glass(vec2 l, float t) {
  // s runs away from the window along the cast shadow, v across it.
  vec2 dir = normalize(vec2(-LIGHT.x, -LIGHT.y));
  float s = dot(l, dir);
  float v = dot(l, vec2(-dir.y, dir.x));
  // A tumbler: a little narrower at the foot than at the rim.
  float R = 54.0 * (1.0 + 0.0016 * min(s, 0.0));
  if (abs(v) > R + 30.0 || s > R + 30.0 || s < -230.0) return vec2(0.0);

  float sd = length(vec2(max(s, 0.0), v)) - R;
  float body = 1.0 - smoothstep(-9.0, 9.0, sd);
  // Thick glass at the silhouette holds back more light than the middle.
  float wall = exp(-pow((sd + 6.0) / 5.0, 2.0));
  // The water line is round too: it falls as a shallow arc.
  float line = -30.0 - 14.0 * (1.0 - sqrt(max(1.0 - v * v / (R * R), 0.0)));
  float coffee = body * (1.0 - smoothstep(line - 4.0, line + 4.0, s));
  float shadow = body * 0.075 + wall * body * 0.05 + coffee * 0.11;

  // The liquid is a lens: it gathers a soft streak along the axis, the
  // water line bends a crescent of light, the rim leaves a fainter one, and
  // the surface sends slow bands of light through the coffee.
  float ripple = fbm(vec2(v * 0.05 + t * 0.05, s * 0.035 - t * 0.04) + 3.0) - 0.5;
  float ax = v + ripple * 8.0;
  float reach = line - s;
  float width = 5.0 + 0.1 * max(reach, 0.0);
  float fade = smoothstep(-2.0, 18.0, reach) * (1.0 - smoothstep(40.0, 140.0, reach));
  float core = (0.8 * exp(-pow(ax / width, 2.0)) + 0.4 * exp(-pow(ax / (3.0 * width), 2.0))) * fade;
  float crescent = (exp(-pow((s - line - 3.5) / 2.8, 2.0)) + 0.3 * exp(-pow((s - line - 3.5) / 8.0, 2.0)))
                 * (1.0 - smoothstep(0.3 * R, 0.9 * R, abs(v)));
  float rim = exp(-pow((sd + 3.5) / 2.2, 2.0)) * smoothstep(0.0, 30.0, s) * (1.0 - smoothstep(0.25 * R, 0.8 * R, abs(v)));
  float bands = smoothstep(0.52, 0.8, fbm(vec2(v * 0.035 + ripple * 0.6, s * 0.012 + t * 0.02) + 9.0));
  float light = core * 0.62 + crescent * 0.62 + rim * 0.32 + bands * coffee * 0.14;
  return vec2(shadow, light * body);
}

void main() {
  vec2 css = vec2(gl_FragCoord.x, uView.y - gl_FragCoord.y) / uDpr;
  float shade = texture(uShade, vUV).r;

  float W = uGeo.z * uUnit;
  float H = uGeo.w * uUnit;
  float covR = inside(css, vec4(uGeo.x, uGeo.y, uGeo.x + W, uGeo.y + H));
  float covL = inside(css, vec4(uGeo.x - W, uGeo.y, uGeo.x, uGeo.y + H));
  float spared = 0.0;
  if (covR > 0.0 || covL > 0.0) {
    float side = covR > 0.0 ? 1.0 : -1.0;
    float share = side > 0.0 ? uEase.y : uEase.x;
    if (uCurl.x > 0.5 && side == uCurl.y) {
      vec2 pc = vec2((css.x - uGeo.x) * side, css.y - uGeo.y) / uUnit;
      if (dot(pc - uFold.xy, uFold.zw) <= 0.0) share = uCurl.z;
    }
    spared = share * (side > 0.0 ? covR : covL);
  }
  float a = VEIL * shade * (1.0 - spared);
  vec3 rgb = UMBER * a;

  if (uGlass.z > 0.0) {
    float t = mix(STILL, uTime, uDrift);
    vec2 gs = glass((css - uGlass.xy) / uUnit, t) * uGlass.z;
    // The glass stands in the sun: its shadow and its light fade with the shade.
    float lit = 1.0 - shade;
    float ga = gs.x * lit;
    rgb = rgb * (1.0 - ga) + vec3(0.33, 0.2, 0.07) * ga;
    a = a + ga - a * ga;
    rgb += vec3(1.0, 0.82, 0.5) * gs.y * 0.34 * lit;
  }

  float n = (ign(gl_FragCoord.xy) - 0.5) / 255.0;
  outColor = vec4(max(rgb + n, 0.0), clamp(a + n, 0.0, 1.0));
}
`;
