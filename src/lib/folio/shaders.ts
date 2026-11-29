/**
 * GLSL ES 3.00 sources.
 *
 * Two contexts share COMMON:
 *   under  — opaque canvas below the DOM: tabletop, light, resting paper,
 *            drop shadows, gutter and stitches.
 *   over   — transparent canvas above the DOM: the lifted part of a turning
 *            leaf and the shadow it casts.
 * All geometry arrives in CSS pixels (positions) or logical page units
 * (the 420 × 588 design grid); uUnit converts logical units to CSS pixels.
 */

const HEADER = /* glsl */ `#version 300 es
precision highp float;
precision highp sampler2D;
`;

const COMMON = /* glsl */ `
const float PI = 3.14159265359;
// Morning light from the upper left, above the table.
const vec3 LIGHT = vec3(-0.30406, -0.39093, 0.86876);
const vec3 OAT = vec3(0.93725, 0.91765, 0.87843);    // #EFEAE0
const vec3 SNOW = vec3(0.98039, 0.97255, 0.95686);   // #FAF8F4
const vec3 INK = vec3(0.12157, 0.11373, 0.10588);    // #1F1D1B

uniform vec2 uView;      // canvas size, device px
uniform float uDpr;      // device px per CSS px
uniform float uTime;     // seconds
uniform float uDrift;    // 0 freezes the window light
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
float ign(vec2 p) {
  return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715))));
}

// Soft window light through slatted blinds, swaying very slowly.
// Returns a brightness multiplier within about ±1.5 %.
float roomLight(vec2 css) {
  vec2 vp = uView / uDpr;
  vec2 q = css / vp.y;
  float t = uTime * uDrift;
  float warp = vnoise(q * 1.7 + vec2(t * 0.011, -t * 0.007)) - 0.5;
  float s = dot(q, vec2(0.866, 0.5)) * 6.2 + t * 0.016 + warp * 0.55;
  float slats = smoothstep(0.18, 0.82, 0.5 + 0.5 * sin(s * 2.0 * PI));
  float window = smoothstep(1.35, 0.1, length((q - vec2(0.05, -0.05)) * vec2(0.75, 1.0)));
  float sway = 0.75 + 0.5 * vnoise(q * 2.1 + vec2(-t * 0.017, t * 0.013));
  return 1.0 + (slats - 0.5) * 0.03 * window * sway + (window - 0.5) * 0.012;
}

// Bare sheet, linear colour. p: face coordinates in logical units.
// kind 0 = oat card (a touch more tooth), 1 = snow leaf (smoother).
vec3 paperSheet(float kind, vec2 p, float seed) {
  vec2 uv = p / 236.0 + vec2(seed * 0.318, seed * 0.537);
  vec4 f = texture(uFiber, uv);
  vec2 slope = (f.xy * 2.0 - 1.0) * mix(0.095, 0.065, kind);
  vec3 n = normalize(vec3(slope, 1.0));
  float lit = dot(n, LIGHT) / LIGHT.z;
  float albedo = 1.0 + (f.z - 0.5) * mix(0.018, 0.011, kind);
  return toLinear(mix(OAT, SNOW, kind)) * albedo * lit;
}

// Gutter of an open spread: soft crease shadow and the faint lift beside it.
float gutterShade(float dist, float open) {
  float ao = 0.075 * exp(-dist / 9.0) + 0.05 * exp(-dist / 1.3);
  float lift = 0.012 * exp(-pow((dist - 15.0) / 8.0, 2.0));
  return 1.0 - open * (ao - lift);
}

// Rounded spine fold of the closed folio.
float foldShade(float dist, float closed) {
  return 1.0 - closed * (0.05 * exp(-dist / 1.4) - 0.014 * exp(-pow((dist - 3.2) / 2.0, 2.0)));
}

// Cut edge of a sheet: about one device pixel of slightly darker paper.
float edgeShade(float edgeLogical) {
  return 1.0 - 0.04 * exp(-edgeLogical * uUnit * uDpr / 0.9);
}
`;

export const FULLSCREEN_VS = HEADER + /* glsl */ `
in vec2 aPos;
out vec2 vUV;
void main() {
  vUV = aPos * 0.5 + 0.5;
  gl_Position = vec4(aPos, 0.0, 1.0);
}
`;

/* ------------------------------------------------------------------ under */

export const UNDER_FS = HEADER + COMMON + /* glsl */ `
uniform vec4 uGeo;     // spine x, top y (CSS px), page W, H (logical)
uniform vec4 uRight;   // present, paper, seed, sheets below
uniform vec4 uLeft;    // present, paper, seed, sheets below
uniform vec4 uFold;    // fold point (logical, canonical), normal
uniform vec4 uCurl;    // active, side (+1 right / -1 left), paper, seed of its upper face
uniform float uOpen;   // gutter amount
uniform float uClosed; // spine fold amount
uniform vec2 uDrop;    // drop shadow strength (left, right)
uniform float uAlpha;  // folio opacity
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
float dropShadow(vec2 p, vec4 r, float u) {
  float a = 0.075 * boxShadow(p, r + vec4(3.0, 10.0, 3.0, 10.0) * u, 17.0 * u);
  float b = 0.06 * boxShadow(p, r + vec4(1.0, 3.0, 1.0, 3.0) * u, 4.5 * u);
  float c = 0.1 * boxShadow(p, r + vec4(0.2, 0.7, 0.2, 0.7) * u, 0.9 * u);
  return a + b + c;
}
float coverage(vec2 p, vec4 r) {
  vec2 lo = p - r.xy;
  vec2 hi = r.zw - p;
  float e = min(min(lo.x, lo.y), min(hi.x, hi.y)) * uDpr;
  return clamp(e + 0.5, 0.0, 1.0);
}

vec3 tableColor(vec2 css) {
  vec2 vp = uView / uDpr;
  vec2 q = css / vp;
  float g = clamp(dot(q, vec2(0.58, 0.42)), 0.0, 1.0);
  vec3 lightC = toLinear(vec3(0.94118, 0.92549, 0.89412)); // #F0ECE4
  vec3 baseC = toLinear(vec3(0.90588, 0.88627, 0.85098));  // #E7E2D9
  vec3 shadeC = toLinear(vec3(0.86667, 0.84314, 0.80392)); // #DDD7CD
  vec3 c = g < 0.5 ? mix(lightC, baseC, smoothstep(0.0, 0.5, g)) : mix(baseC, shadeC, smoothstep(0.5, 1.0, g));
  float stone = (vnoise(css / 210.0) - 0.5) * 0.012 + (vnoise(css / 9.0 + 17.0) - 0.5) * 0.006;
  return c * (1.0 + stone);
}

// Sheets lying under the top page show as hairline edges at the foot and outer side.
vec3 stackEdges(vec3 col, vec2 p, vec4 r, float side, float below, float u, float light) {
  vec3 edge = toLinear(mix(OAT, SNOW, 0.4)) * 0.955 * light;
  for (int k = 4; k >= 1; k--) {
    float fk = float(k);
    if (fk > below) continue;
    vec2 off = vec2(side * 0.42 * fk, 0.62 * fk) * u;
    vec4 rk = r + vec4(off, off);
    float cv = coverage(p, rk);
    if (cv > 0.0) {
      float line = 1.0 - 0.07 * (1.0 - clamp(min(rk.w - p.y, side > 0.0 ? rk.z - p.x : p.x - rk.x) * uDpr, 0.0, 1.0));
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
  float light = roomLight(css);
  vec3 table = tableColor(css) * light;
  vec3 col = table;

  vec4 rr = vec4(spine, top, spine + W, top + H);
  vec4 rl = vec4(spine - W, top, spine, top + H);
  float sh = max(uDrop.y * dropShadow(css, rr, u), uDrop.x * dropShadow(css, rl, u));
  col *= 1.0 - sh;

  bool curlR = uCurl.x > 0.5 && uCurl.y > 0.0;
  bool curlL = uCurl.x > 0.5 && uCurl.y < 0.0;
  if (uRight.x > 0.5 || curlR) col = stackEdges(col, css, rr, 1.0, uRight.w, u, light);
  if (uLeft.x > 0.5 || curlL) col = stackEdges(col, css, rl, -1.0, uLeft.w, u, light);

  float covR = coverage(css, rr);
  float covL = coverage(css, rl);
  if (covR > 0.0 || covL > 0.0) {
    float side = covR > 0.0 ? 1.0 : -1.0;
    vec4 info = side > 0.0 ? uRight : uLeft;
    float cov = side > 0.0 ? covR : covL;
    float present = info.x;
    float kind = info.y;
    float seed = info.z;
    vec2 pc = vec2((css.x - spine) * side, css.y - top) / u;
    if (uCurl.x > 0.5 && side == uCurl.y) {
      float d = dot(pc - uFold.xy, uFold.zw);
      if (d <= 0.0) {
        present = 1.0;
        kind = uCurl.z;
        seed = uCurl.w;
      }
    }
    if (present > 0.5) {
      vec2 fp = vec2(side > 0.0 ? pc.x : uGeo.z - pc.x, pc.y);
      vec3 pcol = paperSheet(kind, fp, seed) * light;
      pcol *= gutterShade(pc.x, uOpen) * foldShade(pc.x, uClosed);
      float edge = min(min(uGeo.z - pc.x, pc.y), uGeo.w - pc.y);
      edge = uClosed > 0.5 ? min(edge, pc.x) : edge;
      pcol *= edgeShade(edge);

      // Saddle stitch: two short runs of bare thread along the crease.
      if (uOpen > 0.0 && pc.x < 1.6) {
        float yl = pc.y;
        float a0 = 0.245 * uGeo.w, b0 = 0.385 * uGeo.w;
        float a1 = 0.615 * uGeo.w, b1 = 0.755 * uGeo.w;
        float seg = smoothstep(a0 - 0.5, a0 + 0.5, yl) * (1.0 - smoothstep(b0 - 0.5, b0 + 0.5, yl))
                  + smoothstep(a1 - 0.5, a1 + 0.5, yl) * (1.0 - smoothstep(b1 - 0.5, b1 + 0.5, yl));
        float across = 1.0 - smoothstep(0.38, 0.8, pc.x);
        vec3 thread = toLinear(vec3(0.72157, 0.69020, 0.64314)) * light * (0.93 + 0.07 * cos(pc.x * 2.2));
        pcol = mix(pcol, thread, seg * across * uOpen);
        float hole = 0.0;
        hole = max(hole, exp(-(pow(pc.x, 2.0) + pow(yl - a0, 2.0)) / 0.45));
        hole = max(hole, exp(-(pow(pc.x, 2.0) + pow(yl - b0, 2.0)) / 0.45));
        hole = max(hole, exp(-(pow(pc.x, 2.0) + pow(yl - a1, 2.0)) / 0.45));
        hole = max(hole, exp(-(pow(pc.x, 2.0) + pow(yl - b1, 2.0)) / 0.45));
        pcol *= 1.0 - 0.28 * hole * uOpen;
      }
      col = mix(col, pcol, cov);
    }
  }

  col = mix(table, col, uAlpha);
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
  vec3 c = paperSheet(face.x, fp, face.y) * roomLight(vCss);
  float dist = abs(vCss.x - uGeo.x) / uUnit;
  c *= mix(1.0, gutterShade(dist, uOpen), flatness);
  float edge = min(min(fp.x, uGeo.z - fp.x), min(fp.y, uGeo.w - fp.y));
  c *= edgeShade(edge);

  vec3 s = toSrgb(c);
  vec4 ink = up ? (uFaceA.z > 0.5 ? texture(uInkA, uvA) : vec4(0.0))
                : (uFaceB.z > 0.5 ? texture(uInkB, uvB) : vec4(0.0));
  s = s * (1.0 - ink.a) + ink.rgb;
  // Faint show-through of the print on the other side once the sheet is lifted.
  vec4 other = up ? (uFaceB.z > 0.5 ? texture(uInkB, uvB) : vec4(0.0))
                  : (uFaceA.z > 0.5 ? texture(uInkA, uvA) : vec4(0.0));
  s *= 1.0 - 0.018 * other.a * lifted;

  float lam0 = 0.55 + 0.45 * LIGHT.z;
  float lam = 0.55 + 0.45 * dot(nv, LIGHT);
  vec3 hv = normalize(LIGHT + vec3(0.0, 0.0, 1.0));
  float sheen = max(pow(max(dot(nv, hv), 0.0), 28.0) - pow(hv.z, 28.0), 0.0) * 0.05;
  float glow = 0.032 * lifted * (1.0 - abs(nv.z));
  vec3 lin = toLinear(s) * (lam / lam0) + sheen + vec3(1.0, 0.972, 0.925) * glow;
  outColor = vec4(toSrgb(lin), 1.0) * uAlpha;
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
  outColor = vec4(vec3(0.12157, 0.11373, 0.10588) * a, a);
}
`;
