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
precision highp usampler2D;
`;

const COMMON = /* glsl */ `
const float PI = 3.14159265359;
// Afternoon sun from the window at the upper left, above the table.
const vec3 LIGHT = vec3(-0.30406, -0.39093, 0.86876);
const vec3 LATTE = vec3(0.85098, 0.80000, 0.72549);  // #D9CCB9 cover card
const vec3 OAT = vec3(0.95686, 0.92941, 0.88627);    // #F4EDE2 pages 01, 10
const vec3 IVORY = vec3(0.98039, 0.96471, 0.93333);  // #FAF6EE pages 02 to 09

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
// Shade is a warm vintage-film sepia veil, paired with soft creamy-gold sun bloom
// and a subtle warm-hour wash (35mm Japanese cinema komorebi). Strictly R > G > B.
const vec3 UMBER = vec3(0.305, 0.168, 0.038);
const vec3 SUN_BLOOM = vec3(1.0, 0.932, 0.788);
const vec3 WARM_WASH = vec3(1.0, 0.862, 0.628);
const float VEIL = 0.35;

// Shared 9-tap optical halation kernel & glow curves so LIGHT_FS (flat DOM pages)
// and LEAF_FS (3D curling pages) match bit-for-bit with zero brightness pop on landing.
float sampleBloom(sampler2D tex, vec2 uv, float center) {
  vec2 step1 = (uUnit * 10.5) / (uView / uDpr);
  vec2 step2 = step1 * 2.15;
  return center * 0.36
    + (texture(tex, uv + vec2( step1.x,  step1.y)).g
     + texture(tex, uv + vec2(-step1.x,  step1.y)).g
     + texture(tex, uv + vec2( step1.x, -step1.y)).g
     + texture(tex, uv + vec2(-step1.x, -step1.y)).g) * 0.10
    + (texture(tex, uv + vec2( step2.x, 0.0)).g
     + texture(tex, uv + vec2(-step2.x, 0.0)).g
     + texture(tex, uv + vec2(0.0,  step2.y)).g
     + texture(tex, uv + vec2(0.0, -step2.y)).g) * 0.06;
}
float komorebiGlowA(float bloom, float shade, float spared) {
  return clamp(bloom * mix(0.34, 0.125, spared) + (1.0 - shade) * mix(0.098, 0.044, spared), 0.0, 0.50);
}
vec3 komorebiGlowCol(float bloom) {
  return mix(WARM_WASH, SUN_BLOOM, clamp(bloom * 1.42, 0.0, 1.0));
}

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

// Gutter of an open spread. The pages rise out of the binding in a shallow
// arch: a soft trough at the fold and, beside it, the swell of the paper,
// which turns to the window on the right page and away from it on the left.
// A thick stack climbs higher and comes down later than a thin one, so the
// arch of each page follows the leaves that lie under it.
// dist: logical units from the spine; side: +1 right page, -1 left page;
// own: the stack under this page, 0 (one leaf) .. 1 (the whole block);
// other: the same for the stack across the spine.
float gutterShade(float dist, float side, float open, float own, float other) {
  float k = clamp(own, 0.0, 1.0);
  float rise = 0.7 + 0.66 * k;
  float span = 0.82 + 0.44 * k;
  float trough = 0.075 * exp(-dist / (9.0 * span)) + 0.045 * exp(-dist / 2.4);
  float swell = exp(-pow((dist - 13.0 * span) / (9.0 * span), 2.0));
  float lean = side > 0.0 ? 0.86 : 1.12;
  float tilt = side > 0.0 ? 0.02 : -0.012;
  // Past its crest the left page still faces the window a little; the right one turns from it.
  float crest = exp(-pow((dist - 34.0 * span) / (15.0 * span), 2.0));
  float reach = side > 0.0 ? -0.005 : 0.007;
  // The stack by the window throws its shade across the valley, onto the foot of the right page.
  float o = clamp(other, 0.0, 1.0);
  float thrown = side > 0.0 ? 0.034 * o * exp(-dist / (3.0 + 5.0 * o)) : 0.0;
  // The sewn fold itself: a fine dark line where the two pages meet.
  float crease = 0.062 * exp(-pow(dist / 1.25, 2.0));
  return 1.0 - open * (rise * (trough * lean - (0.012 + tilt) * swell - reach * crest) + thrown + crease);
}

// The spine of the cover card is bound in bookcloth: a band wrapped round the
// back of the block, rounded where it turns under, with the hinge scored into
// the card just past its edge. It is part of the card, so it lies under the
// label and turns with the cover.
const vec3 CLOTH = vec3(0.79608, 0.73725, 0.65098);  // #CBBCA6
const float BAND = 15.0;    // width of the cloth on the card, logical units
const float ROUND = 9.5;    // run of the rounded back
const float GROOVE = 16.1;  // the scored hinge, from the spine edge
const float TURN_IN = 2.5;  // cloth turned in over the head and the tail of the card

// card: the card as paperSheet drew it. x: logical units from the spine edge;
// y: down the cover; h: its height; side: +1 when the cover lies right of the
// spine (the rounded back turned to the window), -1 when it lies left of it.
vec3 spineBand(vec3 card, float x, float y, float h, float side) {
  if (x > GROOVE + 6.0) return card;
  float px = uUnit * uDpr;
  // Plain weave, no finer than the screen can hold, with the slubs of the thread.
  float pitch = max(1.2, 2.5 / px);
  vec2 q = vec2(x, y) / pitch * 2.0 * PI;
  float weave = sin(q.x) * sin(q.y);
  float slub = vnoise(vec2(x * 1.1, y * 0.06) + 7.3) + vnoise(vec2(x * 0.07, y * 1.3) + 3.1) - 1.0;
  float fleck = hash12(floor(vec2(x, y) * px) + 19.0) - 0.5;
  vec3 cloth = toLinear(CLOTH) * (1.0 + 0.03 * weave + 0.035 * slub + 0.014 * fleck);
  float onCloth = clamp((BAND - x) * px + 0.5, 0.0, 1.0);
  vec3 c = mix(card, cloth, onCloth);
  // The cloth stands a hair proud of the card: a fine shade along its edge.
  c *= 1.0 - 0.07 * exp(-pow((x - BAND - 0.25) / 0.5, 2.0));
  // At the head and the tail the cloth is turned in over the edge of the
  // card: for 2.5 units it lies double and rolls off to the edge, and a
  // faint line shows where the turned-in part ends under it.
  float cap = min(y, h - y);
  float roll = 1.0 - smoothstep(0.0, TURN_IN, cap);
  c *= 1.0 - onCloth * (0.1 * roll * roll + 0.035 * exp(-pow((cap - TURN_IN) / 0.4, 2.0)));

  // The rounded back: the normal leans out over the edge, towards the window
  // on the front cover and away from it on the back cover.
  float t = clamp(1.0 - x / ROUND, 0.0, 1.0);
  float lean = 0.93 * pow(t, 1.35);
  vec3 n = vec3(-side * lean, 0.0, sqrt(1.0 - lean * lean));
  // Head and foot of the back are eased over as well.
  float ends = exp(-y / 2.0) - exp(-(h - y) / 2.0);
  n = normalize(n + vec3(0.0, -0.6 * ends * step(x, BAND), 0.0));
  float lambert = max(dot(n, LIGHT), 0.0) / LIGHT.z;
  c *= 0.3 + 0.7 * lambert;
  // Cloth has a soft sheen: it gathers on the shoulder that faces the window
  // and is gone from the part that has turned away.
  vec3 hv = normalize(LIGHT + vec3(0.0, 0.0, 1.0));
  c *= 1.0 + 0.3 * (pow(max(dot(n, hv), 0.0), 24.0) - pow(hv.z, 24.0)) * onCloth;
  // The table sends a little light back up under the shaded side.
  c *= 1.0 + 0.08 * t * t * step(side, 0.0);

  // The hinge: a narrow groove pressed into the card, dark on the side that
  // faces away from the window, with a lit lip on the other.
  float g = (x - GROOVE) / 0.95;
  float dip = exp(-g * g);
  c *= 1.0 - 0.15 * dip - side * 0.11 * g * dip;
  return c;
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

/* -------------------------------------------------------------------- oak */

/*
 * The table does not move, and its grain is the costliest thing on it: seven
 * lattices of noise at every pixel. So the grain is drawn once for a size of
 * window (OAK_FS, into a texture as large as the view) and UNDER_FS reads it
 * back, one texel a pixel. What is kept is the tone of the wood and the sheen
 * of its finish, sixteen bits each: far finer than the eight the screen shows.
 */
const OAK = /* glsl */ `
const float BOARD = 292.0;
const float OAK_TONE = 32768.0;   // tone 0 .. 2 in sixteen bits
const float OAK_SHEEN = 524288.0; // sheen 0 .. 0.125 in sixteen bits

// Boards run across the view, a touch off square, sized in page units.
vec2 oakPlane(vec2 css) {
  vec2 c = css - 0.5 * (uView / uDpr);
  return vec2(c.x * 0.99966 + c.y * 0.02618, -c.x * 0.02618 + c.y * 0.99966) / uUnit;
}
// The row of boards a point lies in.
float oakRow(vec2 css) {
  return floor(oakPlane(css).y / BOARD + 0.41);
}

// x: the tone of the wood (rings, fibres, pores, the joints between boards);
// y: the sheen its oil finish adds towards the window.
vec2 oakGrain(vec2 css) {
  vec2 vp = uView / uDpr;
  vec2 w = oakPlane(css);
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

  // Joints between boards: a hairline and the slight ease of its edges.
  float dy = min(fy, 1.0 - fy) * BOARD;
  float dx = min(fx, 1.0 - fx) * len;
  float joint = 0.12 * exp(-dy / 0.55) + 0.028 * exp(-dy / 2.8) + 0.08 * exp(-dx / 0.55) + 0.02 * exp(-dx / 2.4);

  float toWindow = 1.0 - smoothstep(-0.1, 1.15, dot(css / vp, vec2(0.6, 0.8)));
  return vec2(tone * (1.0 - joint), toWindow * (0.012 + 0.03 * (fibre - 0.4)));
}
`;

/** The grain of the table for every pixel of the view, drawn once for a size of window. */
export const OAK_FS = HEADER + COMMON + OAK + /* glsl */ `
out uvec4 outGrain;
void main() {
  vec2 css = vec2(gl_FragCoord.x, uView.y - gl_FragCoord.y) / uDpr;
  vec2 grain = clamp(oakGrain(css), vec2(0.0), vec2(1.9999, 0.12499));
  outGrain = uvec4(uvec2(grain * vec2(OAK_TONE, OAK_SHEEN) + 0.5), 0u, 1u);
}
`;

/* ------------------------------------------------------------------ under */

/**
 * baked: the grain of the oak comes from the texture OAK_FS drew. Without it
 * (a context that cannot draw into that texture) it is worked out here, at
 * every pixel of every frame.
 */
export const underFs = (baked: boolean) => HEADER + (baked ? "#define OAK_BAKED\n" : "") + COMMON + OAK + /* glsl */ `
uniform highp usampler2D uOak; // grain of the table, as OAK_FS drew it
uniform vec4 uGeo;     // spine x, top y (CSS px), page W, H (logical)
uniform vec4 uRight;   // present, paper, seed, leaves in the stack
uniform vec4 uLeft;    // present, paper, seed, leaves in the stack
uniform vec4 uFold;    // fold point (logical, canonical), normal
uniform vec4 uCurl;    // active, side (+1 right / -1 left), paper, seed of its upper face
uniform float uCurlR;  // curl radius (logical)
uniform float uOpen;   // gutter amount
uniform float uClosed; // 1 while the folio is shut: the cut edge of the card shows along the spine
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
// Shadow of the folio on the table, thrown away from the window: a tight
// contact shadow, a near one, the cast shadow of the block itself and a wide
// soft one. lift: 0 a single leaf .. 1 the whole block, some nine
// millimetres of paper and card; a thicker stack stands higher, so its cast
// shadow reaches farther along the light and all of them deepen.
float dropShadow(vec2 p, vec4 r, float u, float lift) {
  float far = 0.6 + 0.6 * lift;
  float near = 0.5 + 0.9 * lift;
  float a = (0.13 + 0.07 * lift) * boxShadow(p, r + vec4(10.0, 13.0, 10.0, 13.0) * far * u, (14.0 + 10.0 * lift) * u);
  float b = (0.14 + 0.06 * lift) * boxShadow(p, r + vec4(3.0, 4.0, 3.0, 4.0) * near * u, (3.2 + 3.0 * lift) * u);
  float c = 0.34 * boxShadow(p, r + vec4(0.9, 1.2, 0.9, 1.2) * u, 1.0 * u);
  // The block, as tall as it stands, along -LIGHT.xy / LIGHT.z.
  vec2 reach = vec2(0.35, 0.45) * (4.0 + 21.0 * lift) * u;
  float d = 0.27 * lift * boxShadow(p, r + reach.xyxy, (1.2 + 2.0 * lift) * u);
  return a + b + c + d;
}
float coverage(vec2 p, vec4 r) {
  vec2 lo = p - r.xy;
  vec2 hi = r.zw - p;
  float cx = clamp(min(lo.x, hi.x) * uDpr + 0.5, 0.0, 1.0);
  float cy = clamp(min(lo.y, hi.y) * uDpr + 0.5, 0.0, 1.0);
  return cx * cy;
}

// Pale oak boards with a matte oil finish, in full sun, linear colour: the
// grain as OAK_FS baked it for this pixel, in the tint of its row of boards.
vec3 oakTable(vec2 css) {
#ifdef OAK_BAKED
  uvec2 baked = texelFetch(uOak, ivec2(gl_FragCoord.xy), 0).rg;
  vec2 grain = vec2(baked) / vec2(OAK_TONE, OAK_SHEEN);
#else
  vec2 grain = oakGrain(css);
#endif
  float h1 = hash12(vec2(oakRow(css), 7.31));
  vec3 col = toLinear(vec3(0.89804, 0.84706, 0.77255)); // #E5D8C5
  col *= vec3(1.0 + (h1 - 0.5) * 0.02, 1.0, 1.0 - (h1 - 0.5) * 0.03) * grain.x;
  // The oil finish answers the window with a faint sheen along the grain.
  col += vec3(1.0, 0.965, 0.9) * grain.y;
  return col;
}

// Seen from straight above, the block of leaves hides its own fore-edge:
// thickness reads from the spine and from the shadow, not from sheets that
// stand out past the cover. What does show beside an open page is the cover
// card under the block, a little larger than the sheets (the square), and
// inside that the foot of the block, in the shade of the pages above it.
// A closed folio shows neither: the card on top covers its twin.
// Nothing is offset along the page, so head and foot stay flush with the top
// page and with the page across the spine.
const float SQUARE = 2.25;  // the cover card past the sheets, logical units
const float FOOT = 1.0;     // the foot of a full block inside the square

// layers: leaves in the stack (it may be fractional while a leaf arrives or leaves).
float stackWidth(float layers) {
  return SQUARE * clamp(layers, 0.0, 1.0) * clamp(6.0 - layers, 0.0, 1.0);
}

vec3 stackEdges(vec3 col, vec2 p, vec4 r, float side, float layers, float u, float mask) {
  float total = stackWidth(layers);
  float e = side > 0.0 ? p.x - r.z : r.x - p.x;  // CSS px past the outer edge of the top page
  float cov = clamp(e * uDpr + 0.5, 0.0, 1.0) * clamp((total * u - e) * uDpr + 0.5, 0.0, 1.0)
            * clamp(min(p.y - r.y, r.w - p.y) * uDpr + 0.5, 0.0, 1.0) * mask;
  if (cov <= 0.0) return col;
  float el = max(e, 0.0) / u;
  float px = u * uDpr;
  float foot = FOOT * clamp((layers - 1.0) / 4.0, 0.0, 1.0) * total / SQUARE;
  // The card: the same stock as the cover, the left rim turned to the window.
  vec3 card = paperSheet(0.0, vec2(el + 3.0, (p.y - r.y) / u), 5.0) * (side < 0.0 ? 1.0 : 0.94);
  // The pages above shade the card at their foot; the cut edge of the card catches or loses the light.
  card *= 1.0 - (side < 0.0 ? 0.1 : 0.2) * exp(-max(el - foot, 0.0) * px / 1.6);
  card *= 1.0 + (side < 0.0 ? 0.035 : -0.05) * exp(-(total - el) * px / 0.9);
  // The foot of the block: cut sheets, close-packed, in their own shade.
  vec3 sheets = toLinear(mix(OAT, IVORY, 0.45)) * (side < 0.0 ? 0.86 : 0.74);
  sheets *= 1.0 + 0.04 * (hash12(vec2(floor(p.y * uDpr / 2.0), 3.0)) - 0.5);
  vec3 c = mix(card, sheets, clamp((foot - el) * px + 0.5, 0.0, 1.0) * step(0.02, foot));
  return mix(col, c, cov);
}

void main() {
  vec2 css = vec2(gl_FragCoord.x, uView.y - gl_FragCoord.y) / uDpr;
  float u = uUnit;
  float spine = uGeo.x;
  float top = uGeo.y;
  float W = uGeo.z * u;
  float H = uGeo.w * u;

  vec4 rr = vec4(spine, top, spine + W, top + H);
  vec4 rl = vec4(spine - W, top, spine, top + H);
  float covR = coverage(css, rr);
  float covL = coverage(css, rl);

  // The paper first. Both sides of the spine are composited by exact
  // separable sub-pixel coverage, so a moving or fractional spine never drops
  // the left page and exposes dark oak/shadow as a 1-pixel crack along the
  // centre crease.
  vec3 pageCol = vec3(0.0);
  float pageCov = 0.0;
  float pageUnder = 0.0;
  if (covR > 0.0 || covL > 0.0) {
    vec2 stacks = vec2(uLeft.w, uRight.w) / 6.0;
    float ek = uUnit * uDpr / 0.9;
    for (int si = 0; si < 2; si++) {
      float side = si == 0 ? -1.0 : 1.0;
      float cov = si == 0 ? covL : covR;
      if (cov <= 0.0) continue;
      vec4 info = side > 0.0 ? uRight : uLeft;
      float present = info.x;
      float kind = info.y;
      float seed = info.z;
      vec2 pc = vec2(max((css.x - spine) * side, 0.0), css.y - top) / u;
      float under = 0.0;
      if (uCurl.x > 0.5 && side == uCurl.y) {
        float d = dot(pc - uFold.xy, uFold.zw);
        if (d <= 0.0) {
          present = 1.0;
          kind = uCurl.z;
          seed = uCurl.w;
        } else {
          // The page a lifted leaf uncovers lies in its shade, deepest by the
          // fold. The shade vanishes smoothly as the curl flattens (uCurlR -> 0),
          // so the spine never flashes from dark to light when the turn finishes.
          // Bare table gets none of this: it would end on the outline of a page
          // that is no longer there, as a hard line across the oak.
          under = info.x * 0.2 * smoothstep(0.0, 9.0, uCurlR) * exp(-max(d - 0.7 * uCurlR, 0.0) / (0.75 * uCurlR + 7.0));
        }
      }
      if (present > 0.5) {
        vec2 fp = vec2(side > 0.0 ? pc.x : uGeo.z - pc.x, pc.y);
        vec3 pcol = paperSheet(kind, fp, seed);
        // Only the outside of the cover card is latte: it carries the cloth of the spine.
        if (kind < 0.5) pcol = spineBand(pcol, pc.x, pc.y, uGeo.w, side);
        pcol *= gutterShade(pc.x, side, uOpen, side > 0.0 ? stacks.y : stacks.x, side > 0.0 ? stacks.x : stacks.y);
        // Cut edges, about one device pixel: those turned to the window catch
        // the sun, the others fall away from it.
        float eOuter = exp(-(uGeo.z - pc.x) * ek);
        float eSpine = uClosed > 0.5 ? exp(-pc.x * ek) : 0.0;
        float sunny = exp(-pc.y * ek) + (side < 0.0 ? eOuter : eSpine);
        float away = exp(-(uGeo.w - pc.y) * ek) + (side < 0.0 ? eSpine : eOuter);
        pcol *= 1.0 + 0.05 * min(sunny, 1.0) - 0.06 * min(away, 1.0);
        pageCol += pcol * cov;
        pageCov += cov;
      }
      pageUnder += under * cov;
    }
  }

  vec3 col;
  if (pageCov >= 1.0) {
    // Paper covers the whole pixel: the table and the shadows on it are out of sight.
    col = pageCol / pageCov;
  } else {
    col = oakTable(css);
    bool curlR = uCurl.x > 0.5 && uCurl.y > 0.0;
    bool curlL = uCurl.x > 0.5 && uCurl.y < 0.0;
    bool bareR = uRight.x < 0.5;
    bool bareL = uLeft.x < 0.5;
    // Signed distance past the fold of a lifting leaf, in its own frame.
    vec2 pcTurn = vec2((css.x - spine) * (curlL ? -1.0 : 1.0), css.y - top) / u;
    float foldD = dot(pcTurn - uFold.xy, uFold.zw);

    // The folio's shadow follows the paper that still rests. A side with no
    // paper casts none. When the last leaf of a stack lifts, its shadow keeps
    // to the part that lies flat, inside the page and past its edges alike.
    float wR = stackWidth(uRight.w) * step(uGeo.z - 0.5, uExtent.y);
    float wL = stackWidth(uLeft.w) * step(uGeo.z - 0.5, uExtent.x);
    float shR = uDrop.y * dropShadow(css, vec4(spine, top, spine + (uExtent.y + wR) * u, top + H), u, uRight.w / 6.0);
    float shL = uDrop.x * dropShadow(css, vec4(spine - (uExtent.x + wL) * u, top, spine, top + H), u, uLeft.w / 6.0);
    if (bareR) shR *= curlR ? smoothstep(2.0, -10.0, foldD) : 0.0;
    if (bareL) shL *= curlL ? smoothstep(2.0, -10.0, foldD) : 0.0;
    // Where the open spine arches off the table, at its head and its foot, the
    // oak under it is a little darker: more so at the foot, away from the window.
    vec2 arch = (css - vec2(spine, top)) / u;
    float thick = (uLeft.w + uRight.w) / 6.0;
    float archSh = exp(-pow(arch.x / (10.0 + 5.0 * thick), 2.0))
                 * (0.1 * exp(-pow((arch.y - uGeo.w - 2.2) / 3.4, 2.0)) + 0.045 * exp(-pow((arch.y + 1.2) / 2.2, 2.0)));
    // The two halves of an open folio are one object: their shadows add up to
    // one shadow, with no gap under the spine where each of them ends.
    // A shadow on oak stays warm: it takes more blue than red.
    col *= 1.0 - min(shR + shL + archSh * uOpen * min(uDrop.x, uDrop.y), 0.8) * vec3(0.9, 1.0, 1.12);

    // The rim of the card comes and goes with the shadow of its stack, and the
    // rim of a last leaf that is lifting stays with the part of it that lies flat.
    if (uRight.w > 0.0 && (!bareR || curlR)) {
      col = stackEdges(col, css, rr, 1.0, uRight.w, u, uDrop.y * (bareR ? smoothstep(1.0, -1.0, foldD) : 1.0));
    }
    if (uLeft.w > 0.0 && (!bareL || curlL)) {
      col = stackEdges(col, css, rl, -1.0, uLeft.w, u, uDrop.x * (bareL ? smoothstep(1.0, -1.0, foldD) : 1.0));
    }
    if (pageCov > 0.0) col = mix(col, pageCol / pageCov, min(pageCov, 1.0));
  }
  if (covR > 0.0 || covL > 0.0) col *= 1.0 - min(pageUnder, 1.0) * vec3(0.92, 1.0, 1.1);

  vec3 outc = toSrgb(col) + (ign(gl_FragCoord.xy) - 0.5) / 255.0;
  outColor = vec4(outc, 1.0);
}
`;

/* ------------------------------------------------------------------- over */

/**
 * Strips of the cylinder between the fold and the far side of the curl. The
 * number is even, so one line of vertices lies on the crest (see below).
 */
export const CURL_STRIPS = 64;

/*
 * The lifted leaf is meshed in the frame of its fold, not of the page: lines
 * of vertices run along the fold, and strips of triangles lie between them.
 * A line along the fold is straight on the cylinder, so the outline of the
 * curl, which is one of those lines, is straight on the screen at any angle
 * of the fold and any radius. (A grid laid along the page is cut askew by
 * the crest, and its triangles show there as a row of teeth.)
 *
 * aGrid.x counts the lines across the fold:
 *   0                   the skirt, d = -skirt (flat paper over the DOM seam)
 *   1 .. 1 + STRIPS     the cylinder, d = 0 .. PI * R in equal steps
 *   2 + STRIPS          the far end of the part that lies turned over, d = dMax
 * aGrid.y runs 0 .. 1 along the fold, over the reach of the page.
 * The mesh covers more than the page; the fragment shaders cut it to the sheet.
 */
const CURL_VS_BODY = /* glsl */ `
in vec2 aGrid;
uniform vec4 uGeo;   // spine x, top y (CSS px), page W, H (logical)
uniform vec4 uFold;  // fold point, normal (logical, canonical)
uniform vec4 uSpan;  // reach of the page along the fold (from, to), past it (dMax), skirt; logical
uniform float uR;    // curl radius (logical)
uniform float uDir;  // +1 leaf lifts from the right stack, -1 from the left
uniform float uFocal;// eye height above the table, CSS px
uniform float uShift;// 1 = cast along the light, 0 = straight down (ambient)
const float STRIPS = ${CURL_STRIPS}.0;

// The point of the page (canonical, logical) at a vertex, and its distance past the fold.
vec2 pagePoint(out float d) {
  float k = aGrid.x;
  d = k < 0.5 ? -uSpan.w : (k > STRIPS + 1.5 ? uSpan.z : (k - 1.0) / STRIPS * PI * uR);
  vec2 N = uFold.zw;
  return uFold.xy + N * d + vec2(-N.y, N.x) * mix(uSpan.x, uSpan.y, aGrid.y);
}

void curl(vec2 p, float d, out vec3 pos, out vec3 n) {
  vec2 N = uFold.zw;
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
out vec2 vP;
out float vD;
out float vZ;
out vec2 vCss;
void main() {
  vec3 pos; vec3 n; float d;
  vec2 p = pagePoint(d);
  curl(p, d, pos, n);
  vec2 css = uGeo.xy + pos.xy * uUnit;
  vec2 centre = uView / uDpr * 0.5;
  float k = uFocal / max(uFocal - pos.z * uUnit, 1.0);
  vec2 proj = centre + (css - centre) * k;
  vP = p;
  vD = d;
  vZ = pos.z;
  vCss = proj;
  gl_Position = vec4(toNdc(proj), -pos.z / 4096.0, 1.0);
}
`;

export const LEAF_FS = HEADER + COMMON + /* glsl */ `
in vec2 vP;     // point of the page, canonical, logical
in float vD;
in float vZ;
in vec2 vCss;
uniform vec4 uGeo;
uniform vec4 uFold;
uniform float uR;
uniform float uDir;
uniform sampler2D uInkA;  // face up when the leaf rests on its own side
uniform sampler2D uInkB;  // face down
uniform vec4 uFaceA;      // paper, seed, has ink
uniform vec4 uFaceB;
uniform float uSkirt;     // logical units of flat paper drawn over the DOM seam
uniform float uOpen;
uniform float uProgress;    // turn progress 0 .. 1
uniform vec2 uStacks;     // leaves resting on the left, right of the spine, as a share of the block
uniform float uBleed;     // show-through of the print on the far side
uniform sampler2D uShade; // room and leaf shade, as drawn by SHADE_FS
uniform vec2 uSpare;      // how much of the shade face A, face B is spared
uniform sampler2D uCast;  // the blurred shadow the leaf casts, as laid on the page by COMPOSITE_FS
uniform float uCastGain;
uniform vec2 uOrigin;     // where the target this is drawn into starts on the canvas, device px
out vec4 outColor;

// Share of a pixel that lies past an edge, from the distance to it and how fast that distance changes.
float past(float e) {
  return clamp(e / max(length(vec2(dFdx(e), dFdy(e))), 1e-4) + 0.5, 0.0, 1.0);
}

void main() {
  if (vD < -uSkirt) discard;
  // The mesh is larger than the sheet: its four cut edges are drawn here, each over one pixel.
  float sheet = min(past(min(vP.x, uGeo.z - vP.x)), past(min(vP.y, uGeo.w - vP.y)));
  if (sheet <= 0.01) discard;
  vec2 pageUV = vP / uGeo.zw;
  // The seam with the flat part of the leaf (native DOM) is softened over one pixel.
  float seam = clamp((vD + uSkirt) / max(fwidth(vD), 1e-4), 0.0, 1.0);
  // The normal of the cylinder at this fragment, from its distance past the
  // fold: exact at every pixel, where one interpolated between the vertices
  // of a triangle that straddles the crest is not.
  // When a genuinely skewed diagonal drag near a spine corner pinches uR -> 0,
  // blend a soft cotton-paper bend over a fixed width (fading the bend angle,
  // never collapsing its width) so diagonal creases separate cleanly without
  // creating a hard tube along the spine on near-vertical landings.
  bool up = gl_FrontFacing;
  float diagAir = smoothstep(0.14, 0.34, abs(uFold.w));
  float pinch = 1.0 - smoothstep(2.0, 9.0, uR);
  vec3 n = vec3(0.0, 0.0, 1.0);
  if (vD > 0.0) {
    if (vD < PI * uR) {
      float th = vD / uR;
      n = vec3(-uFold.zw * sin(th), cos(th));
    } else if (!up && pinch > 0.001 && diagAir > 0.001) {
      float uRoll = clamp((vD - PI * uR) / 11.0, 0.0, 1.0);
      float bend = 0.55 * pinch * diagAir;
      float th = mix(PI * (1.0 - 0.5 * bend), PI, uRoll);
      n = vec3(-uFold.zw * sin(th), cos(th));
    } else {
      n = vec3(0.0, 0.0, -1.0);
    }
  }
  n.x *= uDir;
  // Which face shows is a property of the triangle, not of a shaded normal:
  // over.ts sets the winding so that the front of a triangle is face A.
  vec2 uvA = uDir > 0.0 ? pageUV : vec2(1.0 - pageUV.x, pageUV.y);
  vec2 uvB = uDir > 0.0 ? vec2(1.0 - pageUV.x, pageUV.y) : pageUV;
  vec4 face = up ? uFaceA : uFaceB;
  vec2 uv = up ? uvA : uvB;
  vec3 nv = up ? n : -n;
  nv.z = abs(nv.z);

  float lifted = smoothstep(0.0, 4.0, vZ);
  vec2 fp = uv * uGeo.zw;
  vec3 c = paperSheet(face.x, fp, face.y);
  // The outside of the cover card keeps its cloth spine as it turns. It was
  // shaded for the side it rests on: face A on the leaf's own side, face B across.
  if (face.x < 0.5) c = spineBand(c, pageUV.x * uGeo.z, fp.y, uGeo.w, up ? uDir : -uDir);
  // Gutter crease belongs strictly to the leaf's own sewn spine edge (vP.x = 0):
  // - Face A (lifting side): only on the flat skirt resting on the home stack
  //   (vD <= 0), fading out immediately past the fold so a tight diagonal curl
  //   (uR -> 0) never stamps a vertical seam across lifted paper.
  // - Face B (landing side): absent throughout the mid-turn arc, easing in only
  //   as the leaf finishes aligning with the spine (uFold.w -> 0) and settling
  //   flat onto the destination stack (uProgress -> 1), matching UNDER_FS at
  //   hand-off without ever slicing across a tilted sheet or past the book head.
  float flatZ = 1.0 - smoothstep(0.5, 6.0, vZ);
  float gutterMask = up
    ? (1.0 - smoothstep(0.0, 3.0, max(vD, 0.0))) * flatZ
    : smoothstep(0.86, 0.995, uProgress) * smoothstep(0.28, 0.05, abs(uFold.w)) * flatZ;
  float gSide = up ? uDir : -uDir;
  float own = gSide > 0.0 ? uStacks.y : uStacks.x;
  c *= mix(1.0, gutterShade(vP.x, gSide, uOpen, own, uStacks.x + uStacks.y - own), gutterMask);
  // Open sheets are sewn along vP.x = 0, so only the three cut edges darken (matching UNDER_FS).
  float spineEdge = uOpen < 0.5 ? vP.x : uGeo.z;
  float edge = min(min(spineEdge, uGeo.z - vP.x), min(vP.y, uGeo.w - vP.y));
  c *= edgeShade(edge);
  // Subtle physical paper-ridge shading right along a pinched diagonal crease so identical
  // ivory sheets still separate cleanly even when the fold faces straight into the window light.
  if (!up && pinch > 0.001 && diagAir > 0.001) {
    float ridge = 1.0 - smoothstep(0.0, 3.6, max(vD - PI * uR, 0.0));
    c *= 1.0 - 0.04 * ridge * pinch * diagAir;
  }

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
  // The leaf takes its own share of the shade and warm komorebi bloom, matching LIGHT_FS identically.
  vec2 screen = (gl_FragCoord.xy + uOrigin) / uView;
  vec2 sh = texture(uShade, screen).rg;
  float bloom = sampleBloom(uShade, screen, sh.g);
  float leafSpare = up ? uSpare.x : uSpare.y;
  float veil = VEIL * sh.r * (1.0 - leafSpare);
  vec3 rgb = toSrgb(lin) * (1.0 - veil) + UMBER * veil;
  float glowA = komorebiGlowA(bloom, sh.r, leafSpare);
  vec3 glowCol = komorebiGlowCol(bloom);
  rgb = rgb * (1.0 - glowA) + glowCol * glowA;
  // Just past the fold the paper still lies under the part that has curled
  // over it, in the same shadow as the flat part beside it; it comes out of
  // that shadow as it rises to the crest. Without this the fold shows as a
  // step from shaded to sunlit paper.
  float under = (up && vD < 0.5 * PI * uR) ? 1.0 - smoothstep(0.1, 1.25, vD / max(uR, 1e-4)) : (vD <= 0.0 ? 1.0 : 0.0);
  float dim = texture(uCast, screen).r * uCastGain * under;
  rgb = rgb * (1.0 - dim) + vec3(0.12157, 0.09804, 0.07059) * dim;
  outColor = vec4(rgb, 1.0) * (seam * sheet);
}
`;

export const SHADOW_VS = HEADER + COMMON + CURL_VS_BODY + /* glsl */ `
uniform float uProgress;
out vec2 vP;
out float vD;
out float vZ;
void main() {
  vec3 pos; vec3 n; float d;
  vec2 p = pagePoint(d);
  curl(p, d, pos, n);
  // Steep diagonal drags can pinch the curl radius uR toward zero where the fold
  // meets a spine corner. Apply the contact height floor uniformly on ALL lifted
  // vertices (d >= 0) so linear vertex interpolation across the single turned-over
  // strip (k = 65 -> 66) never ramps vZ down to zero along the fold crease.
  float air = max(1.0 - smoothstep(0.90, 0.99, uProgress), smoothstep(0.08, 0.24, abs(uFold.w)));
  float pinch = 1.0 - smoothstep(2.0, 12.0, uR);
  float zCast = d >= 0.0 ? max(pos.z, 5.4 * air * pinch) : pos.z;
  // Project onto the table along the light direction.
  vec2 ground = pos.xy + vec2(-LIGHT.x, -LIGHT.y) / LIGHT.z * zCast * uShift;
  vec2 css = uGeo.xy + ground * uUnit;
  vP = p;
  vD = d;
  vZ = zCast;
  gl_Position = vec4(toNdc(css), 0.0, 1.0);
}
`;

export const SHADOW_FS = HEADER + /* glsl */ `
in vec2 vP;
in float vD;
in float vZ;
uniform vec4 uGeo;
uniform float uGain;
out vec4 outColor;
void main() {
  if (vD < 0.0) discard;
  if (vP.x < 0.0 || vP.x > uGeo.z || vP.y < 0.0 || vP.y > uGeo.w) discard;
  float a = smoothstep(0.0, 5.0, vZ) * (1.0 - 0.5 * smoothstep(6.0, 150.0, vZ)) * smoothstep(0.0, 2.0, vD);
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

/**
 * The lifted leaf, as resolved from its own multisampled target, laid over
 * the canvas texel for pixel.
 */
export const PASTE_FS = HEADER + /* glsl */ `
uniform sampler2D uSrc;
uniform vec2 uOrigin;  // where the target starts on the canvas, device px
out vec4 outColor;
void main() {
  outColor = texelFetch(uSrc, ivec2(gl_FragCoord.xy - uOrigin), 0);
}
`;

/* ------------------------------------------------------------------ light */

/**
 * Afternoon komorebi light map (quarter resolution, RG8):
 *   .r = shade (0 full sun .. 1 deep canopy/room shade)
 *   .g = sunlit bokeh bloom source (optically blurred by LIGHT_FS for soft film halation)
 *
 * Uses a 3-plane baked botanical branch-and-leaf gobo (uCanopy: R near, G mid,
 * B far) animated with rigid pendulum sway & multi-layer depth parallax — zero
 * domain-warped fluid noise — convolved by a circular solar-aperture kernel so
 * penumbra softens naturally with optical distance from the window.
 */
export const SHADE_FS = HEADER + COMMON + /* glsl */ `
uniform sampler2D uCanopy;
out vec4 outColor;

// Rigid rotation around an off-screen upper-left tree pivot plus gentle breeze translation.
vec2 rigidSway(vec2 uv, vec2 pivot, float ang, vec2 drift) {
  vec2 d = uv - pivot;
  float c = cos(ang), s = sin(ang);
  return pivot + vec2(c * d.x - s * d.y, s * d.x + c * d.y) - drift;
}

// 5-tap circular solar-disk penumbra convolution on one channel of uCanopy.
vec3 sampleSolarPenumbra(vec2 uv, float radius, float lod) {
  vec2 r1 = vec2(radius * 0.866, radius * 0.5);
  vec2 r2 = vec2(-radius * 0.5, radius * 0.866);
  return textureLod(uCanopy, uv, lod).rgb * 0.28
    + (textureLod(uCanopy, uv + r1, lod).rgb
     + textureLod(uCanopy, uv - r1, lod).rgb
     + textureLod(uCanopy, uv + r2, lod).rgb
     + textureLod(uCanopy, uv - r2, lod).rgb) * 0.18;
}

void main() {
  vec2 css = vec2(gl_FragCoord.x, uView.y - gl_FragCoord.y) / uDpr;
  vec2 vp = uView / uDpr;
  // Page heights from the middle of the view: the light keeps its scale to the folio.
  vec2 q = (css - 0.5 * vp) / (uUnit * 588.0);
  // Held still, the light rests on one chosen moment.
  float t = mix(STILL, uTime, uDrift);

  // The room: warm golden sun pouring from the upper-left window, deepening toward lower right.
  float along = dot(q, vec2(0.76, 0.65));
  float room = smoothstep(-0.28, 1.16, along);

  // Shared afternoon gust curve (synced with desk.ts petals & coffee steam).
  float gust = pow(0.5 + 0.5 * sin(t * 0.42 + 0.6 * sin(t * 0.17)), 2.2);
  vec2 gustVec = vec2(0.78, 0.62) * gust;

  // Physical solar-aperture penumbra (theta_sun = 0.53 deg -> penumbra radius ~ D * 0.0046)
  // over 3 real botanical silhouette plates (R near ~1.4 m, G mid ~2.6 m, B far ~4.5 m)
  // packed into public/textures/canopy.png. Keeps the entire viewport inside one unique
  // botanical frame from mobile portrait through 32:9 ultrawide with large sunlit pools.
  // On portrait phones, rigidly rotate the sampling frame by -90 deg and stagger the 3
  // planes across the width so branches drape naturally top-to-bottom instead of piling
  // up at the top edge; on desktop (vp.x >= vp.y) portrait is strictly 0.
  float focus = smoothstep(0.75, -0.6, q.y + 0.28 * q.x);
  float portrait = smoothstep(0.95, 0.72, vp.x / max(vp.y, 1.0));
  float rot = -portrait * 1.5707963;
  float rc = cos(rot), rs = sin(rot);
  vec2 qp = vec2(rc * q.x - rs * q.y, rs * q.x + rc * q.y);
  float halfLong = (0.5 * max(vp.x, vp.y)) / (uUnit * 588.0);
  float sx = mix(min(0.42, 0.43 / max(halfLong, 0.001)), min(0.46, 0.43 / max(halfLong, 0.001)), portrait);
  float sy = mix(min(0.50, sx * 1.18), sx * 1.08, portrait);

  // Plane 0 (R): closer courtyard boughs (D ~ 1.4 m) — realistic ~6-8 cm leaves & ~6.5 mm penumbra.
  float ang0 = 0.022 * sin(t * 0.52) + 0.013 * sin(t * 1.04 + 0.5) * (0.35 + 0.65 * gust);
  vec2 drift0 = gustVec * 0.020 + vec2(0.006 * sin(t * 0.44), 0.0045 * cos(t * 0.37));
  vec2 c0 = mix(vec2(0.50, 0.43), vec2(0.48, 0.36), portrait);
  vec2 uv0 = rigidSway(qp * vec2(sx, sy) + c0, vec2(-0.10, -0.08), ang0, drift0);
  float near = sampleSolarPenumbra(uv0, mix(0.0115, 0.0058, focus), mix(1.75, 0.95, focus)).r;

  // Plane 1 (G): midground canopy (D ~ 2.6 m) — distinct pivot, slower period, ~12 mm penumbra.
  float ang1 = 0.015 * sin(t * 0.36 + 1.9) + 0.008 * sin(t * 0.74 + 2.3) * (0.3 + 0.7 * gust);
  vec2 drift1 = gustVec * 0.012 + vec2(0.0042 * sin(t * 0.30 + 2.1), 0.0032 * cos(t * 0.26 + 1.2));
  vec2 c1 = mix(vec2(0.50, 0.50), vec2(0.52, 0.60), portrait);
  vec2 uv1 = rigidSway(qp * vec2(sx * 0.97, sy * 0.98) + c1, vec2(1.12, -0.14), ang1, drift1);
  float mid = sampleSolarPenumbra(uv1, mix(0.018, 0.0105, focus), mix(2.45, 1.70, focus)).g;

  // Plane 2 (B): far outer crown (D ~ 4.5 m) — slowest gentle parallax, ~21 mm bokeh penumbra.
  float ang2 = 0.009 * sin(t * 0.23 + 4.1);
  vec2 drift2 = gustVec * 0.0065 + vec2(0.003 * sin(t * 0.19 + 3.7), 0.0024 * cos(t * 0.17 + 2.5));
  vec2 c2 = mix(vec2(0.50, 0.52), vec2(0.50, 0.48), portrait);
  vec2 uv2 = rigidSway(qp * vec2(sx * 0.94, sy * 0.95) + c2, vec2(-0.18, 1.10), ang2, drift2);
  float far = sampleSolarPenumbra(uv2, mix(0.028, 0.0185, focus), mix(3.10, 2.45, focus)).b;

  // Physical multiplicative light transmission (~1.3 stops dynamic range on oak after film curve,
  // cushioned to ~0.55 stops on open reading paper via SHADE_EASE).
  float t0 = 1.0 - smoothstep(0.06, 0.68, near) * mix(0.38, 0.65, focus);
  float t1 = 1.0 - smoothstep(0.06, 0.68, mid) * mix(0.42, 0.58, focus);
  float t2 = 1.0 - smoothstep(0.08, 0.70, far) * 0.48;
  float foliageSun = t0 * t1 * t2;

  float sun = (1.0 - room * 0.74) * foliageSun;
  float shade = clamp(1.0 - sun, 0.0, 1.0);
  // Bright aligned openings through the leaves produce warm golden-hour optical bloom.
  float bloom = clamp(pow(sun, 1.5) * 1.42, 0.0, 1.0);
  outColor = vec4(shade, bloom, 0.0, 1.0);
}
`;

/**
 * The light layer, over everything but the lifted leaf, which shades itself
 * and is drawn over this layer afterwards. Premultiplied: the shade is the
 * umber veil, and the cup on the table adds the gold of the light it gathers.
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
uniform vec4 uCup;     // centre of the cup on the table (CSS px), amount, radius of its coaster (logical)
out vec4 outColor;

float inside(vec2 p, vec4 r) {
  vec2 lo = p - r.xy;
  vec2 hi = r.zw - p;
  float cx = clamp(min(lo.x, hi.x) * uDpr + 0.5, 0.0, 1.0);
  float cy = clamp(min(lo.y, hi.y) * uDpr + 0.5, 0.0, 1.0);
  return cx * cy;
}

// The cup on the table gathers a little of the sun: the glaze of its rim
// and the dark mirror of the coffee send a thin gold crescent and a faint
// pool of light onto the oak, past the far end of its shadow.
// l: from the centre of the cup, in units of the coaster's radius.
float cupGlow(vec2 l, float t) {
  // s runs away from the window along the cast shadow, v across it.
  vec2 dir = normalize(vec2(-LIGHT.x, -LIGHT.y));
  float s = dot(l, dir);
  float v = dot(l, vec2(-dir.y, dir.x));
  if (s < 0.64 || s > 3.2 || abs(v) > 1.36) return 0.0;
  float ripple = fbm(vec2(v * 2.35 + t * 0.05, s * 1.65 - t * 0.04) + 3.0) - 0.5;
  // The crescent lies just outside the coaster, on the far side of it.
  float arc = length(vec2(s - 0.64, v * 1.12)) - 1.0 + ripple * 0.085;
  float crescent = (exp(-pow(arc / 0.05, 2.0)) + 0.3 * exp(-pow(arc / 0.15, 2.0))) * (1.0 - smoothstep(0.17, 0.64, abs(v)));
  float pool = exp(-pow((s - 2.04) / 0.43, 2.0) - pow((v + ripple * 0.19) / 0.19, 2.0));
  return crescent * 0.5 + pool * 0.2;
}

void main() {
  vec2 css = vec2(gl_FragCoord.x, uView.y - gl_FragCoord.y) / uDpr;
  vec2 sh0 = texture(uShade, vUV).rg;
  float shade = sh0.r;
  float bloom = sampleBloom(uShade, vUV, sh0.g);

  float W = uGeo.z * uUnit;
  float H = uGeo.w * uUnit;
  float covR = inside(css, vec4(uGeo.x, uGeo.y, uGeo.x + W, uGeo.y + H));
  float covL = inside(css, vec4(uGeo.x - W, uGeo.y, uGeo.x, uGeo.y + H));
  float spared = 0.0;
  if (covL > 0.0) {
    float share = uEase.x;
    if (uCurl.x > 0.5 && uCurl.y < 0.0) {
      vec2 pc = vec2(max(uGeo.x - css.x, 0.0), css.y - uGeo.y) / uUnit;
      if (dot(pc - uFold.xy, uFold.zw) <= 0.0) share = uCurl.z;
    }
    spared += share * covL;
  }
  if (covR > 0.0) {
    float share = uEase.y;
    if (uCurl.x > 0.5 && uCurl.y > 0.0) {
      vec2 pc = vec2(max(css.x - uGeo.x, 0.0), css.y - uGeo.y) / uUnit;
      if (dot(pc - uFold.xy, uFold.zw) <= 0.0) share = uCurl.z;
    }
    spared += share * covR;
  }
  if (uCup.w > 0.5 && uCup.z > 0.0) {
    // The stoneware mug & handle sit physically above the book: suppress white-paper
    // shade sparing across the mug silhouette so the sharp page corner never reads
    // as shining through the dark coffee mirror.
    float cupScale = (uCup.w / 78.0) * uUnit;
    vec2 dCup = css - uCup.xy;
    float dBody = length(dCup) - 53.0 * cupScale;
    vec2 hDir = vec2(0.52337, 0.85211);
    float hProj = clamp(dot(dCup, hDir), 46.0 * cupScale, 72.8 * cupScale);
    float dHandle = length(dCup - hDir * hProj) - 7.5 * cupScale;
    float overMug = 1.0 - smoothstep(-0.75, 0.75, min(dBody, dHandle));
    spared *= 1.0 - overMug;
  }
  // Composite warm soft-focus bloom over the sepia-umber shade veil.
  // Strictly valid premultiplied RGBA (0 <= rgb <= a <= 1) so no browser clamps
  // highlights and flat DOM handoff matches LEAF_FS bit-for-bit.
  float aS = VEIL * shade * (1.0 - spared);
  vec3 cS = UMBER * aS;
  float aB = komorebiGlowA(bloom, shade, spared);
  vec3 cB = komorebiGlowCol(bloom) * aB;
  vec3 rgb = cB + cS * (1.0 - aB);
  float a = aB + aS * (1.0 - aB);

  if (uCup.z > 0.0) {
    float t = mix(STILL, uTime, uDrift);
    // The cup stands in the sun: its light fades with the shade.
    float g = cupGlow((css - uCup.xy) / (uUnit * max(uCup.w, 1.0)), t) * uCup.z * (1.0 - shade);
    rgb += vec3(1.0, 0.84, 0.54) * g * 0.36;
  }

  float n = (ign(gl_FragCoord.xy) - 0.5) / 255.0;
  outColor = vec4(max(rgb + n, 0.0), clamp(a + n, 0.0, 1.0));
}
`;
