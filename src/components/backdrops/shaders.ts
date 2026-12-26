import type { LiveBackdrop } from '@shared/look';

// The moving backdrops, one fragment shader each (particles is drawn on a canvas instead: particles.ts). Each is a
// function of the place and the time alone, so a still frame, a small preview and the full window are the same picture.
//   uv  0..1 across the picture, from the bottom left
//   p   the same place from the middle, 1 high whatever the shape
//   c0..c3  the backdrop's colours: one to four, repeated to fill (gl.ts)

const HEAD = `
precision highp float;
uniform vec2 u_res;
uniform float u_t;
uniform vec3 c0, c1, c2, c3;
#define TAU 6.2831853

float hash1(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * .1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
vec2 hash2(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * vec3(.1031, .1030, .0973));
  q += dot(q, q.yzx + 33.33);
  return fract((q.xx + q.yz) * q.zy);
}
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * f * (f * (f * 6. - 15.) + 10.);
  return mix(mix(hash1(i), hash1(i + vec2(1, 0)), f.x), mix(hash1(i + vec2(0, 1)), hash1(i + vec2(1, 1)), f.x), f.y);
}
float fbm(vec2 p) {
  float a = .5, s = 0.;
  for (int i = 0; i < 4; i++) { s += a * noise(p); p = mat2(1.6, 1.2, -1.2, 1.6) * p + 7.3; a *= .5; }
  return s / .9375;
}
/* The colours as a loop: 0 is the first, 1 is the first again. */
vec3 pal(float x) {
  x = fract(x) * 4.;
  vec3 c = mix(c0, c1, clamp(x, 0., 1.));
  c = mix(c, c2, clamp(x - 1., 0., 1.));
  c = mix(c, c3, clamp(x - 2., 0., 1.));
  return mix(c, c0, clamp(x - 3., 0., 1.));
}
/* A colour brought down to a night sky's darkness, its hue kept. */
vec3 deep(vec3 c, float most) { return c * min(1., most / max(.001, max(c.r, max(c.g, c.b)))); }
mat2 rot(float a) { float s = sin(a), c = cos(a); return mat2(c, -s, s, c); }
`;

// A little noise in the last bit: a dark, soft gradient shows its steps without it.
const TAIL = `
void main() {
  vec2 uv = gl_FragCoord.xy / u_res;
  vec3 c = scene(uv, (gl_FragCoord.xy - .5 * u_res) / u_res.y);
  gl_FragColor = vec4(clamp(c, 0., 1.) + (hash1(gl_FragCoord.xy) - .5) / 200., 1.);
}`;

const SCENES: Record<Exclude<LiveBackdrop, 'particles'>, string> = {
  // Curtains of light: a bright hem that folds along the sky, and rays that fade up from it.
  aurora: `
vec3 scene(vec2 uv, vec2 p) {
  vec3 col = mix(deep(c0, .055), deep(c2, .02), smoothstep(0., .9, uv.y));
  for (int i = 0; i < 4; i++) {
    float f = float(i);
    float x = p.x * (.75 + .2 * f) + f * 3.7;
    float w = fbm(vec2(x * .8 + u_t * .035 * (1. + f * .35), u_t * .03 + f * 7.));
    float hem = -.42 + .16 * f + (w - .5) * .9;
    float d = p.y - hem;
    float rays = .35 + .65 * noise(vec2(x * 8. + w * 7. + u_t * .12, u_t * .09 + f * 3.));
    rays *= .65 + .35 * noise(vec2(x * 34. + w * 14., u_t * .22 + f));
    float body = smoothstep(-.035, .05, d) * exp(-max(d, 0.) * (3.4 - f * .35));
    float fold = smoothstep(.22, .8, noise(vec2(x * 1.15 - u_t * .05, f * 5. + u_t * .025)));
    vec3 c = mix(pal(f * .25 + .08), pal(f * .25 + .42), clamp(d * 1.9, 0., 1.));
    c = mix(c, vec3(1.), .22 * exp(-abs(d) * 22.));
    col += c * body * rays * (.12 + .88 * fold) * (.95 - .13 * f);
  }
  return 1. - exp(-col * vec3(1.9));
}`,
  // Four pools of colour that run into each other.
  mesh: `
vec3 scene(vec2 uv, vec2 p) {
  vec2 q = p * 1.15; float t = u_t * .16;
  for (int i = 1; i < 4; i++) {
    float f = float(i);
    q += .26 / f * vec2(sin(q.y * 2.1 * f + t * 1.3 + f * 1.7), cos(q.x * 1.8 * f - t + f * 2.3));
  }
  vec2 a = vec2(-.75 + .25 * sin(t * .9), .38 + .16 * cos(t * 1.1));
  vec2 b = vec2(.72 + .22 * cos(t * .8), .34 + .2 * sin(t * .7));
  vec2 c = vec2(-.55 + .28 * cos(t * .6 + 2.), -.42 + .15 * sin(t));
  vec2 d = vec2(.66 + .24 * sin(t * .75 + 1.), -.36 + .2 * cos(t * .9 + 3.));
  float wa = 1. / pow(.06 + dot(q - a, q - a), 1.6), wb = 1. / pow(.06 + dot(q - b, q - b), 1.6);
  float wc = 1. / pow(.06 + dot(q - c, q - c), 1.6), wd = 1. / pow(.06 + dot(q - d, q - d), 1.6);
  vec3 col = sqrt((c0 * c0 * wa + c1 * c1 * wb + c2 * c2 * wc + c3 * c3 * wd) / (wa + wb + wc + wd));
  float fold = fbm(q * 1.3 + 4.);
  return col * (.72 + .5 * fold) + .035 * smoothstep(.55, .9, fold);
}`,
  // A slow night sky: the first colour is the night, the others tint the cloud and the stars.
  stars: `
vec3 scene(vec2 uv, vec2 p) {
  vec3 col = deep(c0, .1) * mix(1.2, .35, uv.y);
  vec2 q = rot(.55) * p;
  float band = exp(-q.y * q.y * 6.);
  float n = fbm(q * 2. + vec2(u_t * .005, 3.)), m = fbm(q * 5.5 + 9. - vec2(u_t * .004, 0.));
  col += (c1 * .1 + mix(c1, c2, smoothstep(.35, .65, m)) * smoothstep(.38, .85, n) * .34) * band;
  col *= 1. - band * smoothstep(.5, .78, m) * .6;
  float px = 1. / u_res.y;
  for (int i = 0; i < 5; i++) {
    float f = float(i), s = 6. + f * f * 3.2;
    vec2 g = (p + vec2(u_t * .0022 * (5. - f), u_t * .0006 * (5. - f))) * s + f * 17.;
    vec2 id = floor(g), h = hash2(id + f * 31.);
    float b = hash1(id * 1.7 + f * 5.), near = .56 + .05 * f - .22 * band * step(2., f);
    if (b < near) continue;
    vec2 d = fract(g) - .5 - (h - .5) * (f < 3. ? .5 : .8);
    float l = length(d) / s, mag = pow((b - near) / (1. - near), 5.);
    // Smaller than a pixel it gets dimmer, not bigger: a small preview would be all stars.
    float real = .00045 + .002 * mag, r = max(real, px * .6), faint = min(1., real * real / (r * r) * 1.6);
    float blink = .78 + .22 * sin(u_t * (.5 + 1.6 * h.x) + h.y * 40.);
    vec3 tint = mix(vec3(1.), mix(c1, c2, h.x), .5 * h.y + .15);
    float halo = smoothstep(.25, 0., length(d));
    float ray = exp(-abs(d.x) * 46.) + exp(-abs(d.y) * 46.);
    col += tint * (smoothstep(r * 1.7, r * .2, l) * (.3 + .9 * mag) * faint + mag * halo * halo * halo * (.32 + .5 * ray)) * blink;
  }
  return col;
}`,
  // Flying through stars: each leaves a streak that grows as it nears.
  warp: `
vec3 scene(vec2 uv, vec2 p) {
  float r = length(p), a = atan(p.y, p.x) / TAU + .5, px = 1. / u_res.y;
  vec3 col = deep(c0, .05) * smoothstep(1.1, .1, r);
  col += (mix(c1, c2, .5 + .5 * sin(a * TAU * 2. + u_t * .2)) * .16 + .03) * exp(-r * 7.);
  col += pal(a * 2. + r) * .07 * fbm(vec2(a * 2. < 1. ? a * 12. : 12. - a * 12., r * 2. - u_t * .4)) * smoothstep(.05, .6, r);
  for (int i = 0; i < 5; i++) {
    float f = float(i), n = 46. + f * 26.;
    float s = a * n + f * .37, id = mod(floor(s), n);
    vec2 h = hash2(vec2(id, f * 13. + 2.));
    float z = u_t * (.1 + .16 * h.x) + h.y * 7.;
    float lap = floor(z); z -= lap;
    float turn = hash1(vec2(id + lap * 7., f + 40.));
    if (turn < .35) continue;
    float head = .035 + pow(z, 2.4) * 1.35, tail = head * (.86 - .4 * z);
    float along = smoothstep(tail, head, r) * smoothstep(head + .006 + .02 * z, head, r);
    float off = (fract(s) - .5 - (turn - .67) * .9) * TAU / n * r;
    float w = max(.0006 + .0026 * z * h.x, px * .6);
    vec3 c = mix(pal(h.x + f * .2), vec3(1.), .35 + .4 * along * along);
    col += c * along * smoothstep(w * 1.6, w * .1, abs(off)) * smoothstep(0., .25, z) * 1.15;
  }
  return col;
}`,
  // Hills of water, the nearest in front, each with light along its crest.
  waves: `
vec3 scene(vec2 uv, vec2 p) {
  float px = 1. / u_res.y;
  vec3 col = mix(pal(.12) * .3, deep(c0, .09), smoothstep(-.1, .6, p.y));
  float moon = length(p - vec2(.42, .3));
  col += pal(.3) * (.2 * exp(-moon * 3.) + .1 * exp(-moon * 9.));
  for (int i = 0; i < 7; i++) {
    float f = float(i), k = 2.7 - f * .24, t = u_t * (.16 + f * .035);
    float y = .27 - f * .125;
    y += .075 * sin(p.x * k + t + f * 1.9) + .035 * sin(p.x * k * 2.1 - t * 1.4 + f * 4.1) + .012 * sin(p.x * k * 5.3 + t * 2.1 + f);
    float slope = cos(p.x * k + t + f * 1.9);
    float d = y - p.y, in_ = smoothstep(-px, px, d);
    vec3 body = pal(f * .11 + .05) * (.62 - .055 * f);
    vec3 w = body * mix(1.12, .26, smoothstep(0., .34, d)) * (.88 + .18 * slope);
    w += pal(f * .11 + .3) * exp(-max(d, 0.) * 32.) * (.2 + .16 * slope);
    w += mix(pal(f * .11 + .2), vec3(1.), .5) * smoothstep(px * 3. + .0025, 0., abs(d - .001)) * (.14 + .13 * slope);
    col = mix(col, w, in_ * .9);
  }
  return col;
}`,
  // A window at night: lights out of focus behind it, drops that run down and bend them.
  rain: `
vec3 street(vec2 p) {
  vec3 col = mix(pal(.1) * .13, deep(c1, .035), smoothstep(-.6, .5, p.y));
  col += pal(.4) * .1 * exp(-abs(p.y + .2) * 5.);
  for (int i = 0; i < 14; i++) {
    float f = float(i); vec2 h = hash2(vec2(f, 7.)), k = hash2(vec2(f, 19.));
    vec2 at = vec2((h.x - .5) * 2.3 + .05 * sin(u_t * .06 + f), (h.y - .62) * .8);
    float r = .05 + .085 * k.x, d = length(p - at);
    float disc = smoothstep(r, r * .82, d) * (.55 + .45 * smoothstep(r * .4, r, d));
    col += mix(pal(f * .27), vec3(1.), .12) * disc * (.16 + .42 * k.y) * (.88 + .12 * sin(u_t * .5 * k.x + f * 3.));
  }
  return col;
}
/* xy how far the light is bent, z how much of a drop is here. */
vec3 runs(vec2 p, float s, float seed) {
  vec2 cell = vec2(1., .42) * s, u = p * cell;
  float col = floor(u.x), hc = hash1(vec2(col, seed));
  u.y += u_t * (.05 + .06 * hc) + hc * 9.;
  vec2 id = vec2(col, floor(u.y)), h = hash2(id + seed);
  if (h.x < .3) return vec3(0.);
  vec2 f = fract(u) - .5;
  float t = fract(u_t * (.07 + .09 * h.y) + h.x * 5.);
  float y = .35 - .7 * smoothstep(.12, .95, t) * (.75 + .25 * sin(t * 9.));
  float sway = p.y * 13. + h.y * 9.;
  float x = (h.y - .5) * .55 + .07 * sin(sway) * sin(sway * .43);
  vec2 d = (f - vec2(x, y)) / cell;
  d.y *= d.y > 0. ? .72 : 1.;
  float r = (.11 + .1 * h.x) / s, m = smoothstep(r, r * .6, length(d));
  float above = smoothstep(y, y + .05, f.y) * smoothstep(.5, y, f.y);
  float path = smoothstep(r * .62, r * .2, abs(d.x)) * above;
  vec2 b = vec2(f.x - x, fract(f.y * 9.) - .5) / vec2(cell.x, cell.y * 9.);
  float bead = smoothstep(r * .42, r * .1, length(b)) * above * step(.35, hash1(vec2(floor(f.y * 9.), h.x * 90.)));
  float in_ = smoothstep(0., .06, t) * smoothstep(1., .94, t);
  return vec3(d * m + b * bead * 1.4 + vec2(d.x * path * .6, 0.), max(max(m, bead), path * .5)) * in_;
}
vec3 mist(vec2 p, float s) {
  vec2 u = p * s, id = floor(u), h = hash2(id + 71.);
  vec2 d = (fract(u) - .5 - (h - .5) * .6) / s;
  float t = fract(u_t * .035 + h.x * 3.), r = (.05 + .15 * h.y) / s;
  float m = smoothstep(r, r * .3, length(d)) * step(.45, hash1(id + 5.)) * smoothstep(0., .1, t) * smoothstep(1., .6, t);
  return vec3(d * m, m);
}
vec3 scene(vec2 uv, vec2 p) {
  vec3 w = runs(p, 8., 3.) + runs(p + .31, 13., 11.) + mist(p, 24.) + mist(p + .4, 41.) * .8;
  float wet = clamp(w.z, 0., 1.);
  vec3 col = mix(street(p) * .8, street(p - w.xy * 22.) * 2.1 + pal(.35) * .035, wet);
  vec2 l = normalize(w.xy + 1e-5);
  float edge = smoothstep(0., .012, length(w.xy)) * wet;
  col += mix(c0, vec3(1.), .6) * edge * (.34 * pow(max(0., dot(l, vec2(-.5, .86))), 3.) + .035);
  for (int i = 0; i < 3; i++) {
    float f = float(i), s = 22. + f * 16.;
    vec2 u = vec2(p.x + p.y * .06, p.y) * vec2(s, 1.1 + f * .5);
    float c = floor(u.x), h = hash1(vec2(c, f * 9.));
    u.y += u_t * (1.5 + h * .9) + h * 20.;
    float k = hash1(vec2(c, floor(u.y) + f * 50.)), y = fract(u.y);
    col += pal(.2 + k) * smoothstep(.16, 0., abs(fract(u.x) - .5)) * step(.72, k) * smoothstep(.1, .16, y) * smoothstep(.6, .16, y) * (.13 - .03 * f);
  }
  return col;
}`,
  // A neon floor to the horizon under a low sun.
  grid: `
vec3 scene(vec2 uv, vec2 p) {
  float px = 1. / u_res.y, hz = -.02, d = hz - p.y;
  vec3 sky = mix(deep(c2, .2), deep(c2, .05), smoothstep(hz, .5, p.y));
  if (d < 0.) {
    vec2 g = p * 30.; vec2 id = floor(g), h = hash2(id);
    float star = step(.86, h.x) * smoothstep(.1, 0., length(fract(g) - .3 - h.yx * .4)) * smoothstep(.05, .3, p.y);
    vec3 col = sky + star * (.35 + .3 * sin(u_t * (.6 + h.y) + h.y * 40.));
    vec2 s = p - vec2(0., .165);
    float l = length(s), r = .225, y = (s.y + r) / (2. * r);
    float slit = y < .56 ? smoothstep(0., .1, abs(fract(y * 11. - u_t * .06) - .5) - .5 * (.62 - y)) : 1.;
    float disc = smoothstep(r + px, r - px, l) * slit;
    vec3 sun = mix(c0, mix(c1, vec3(1.), .1), smoothstep(.1, 1., y));
    col = mix(col, sun, disc * .92);
    col += c0 * (.3 * exp(-max(l - r, 0.) * 7.) * (1. - disc) + .5 * exp(d * 26.));
    float ridge = .035 + .09 * smoothstep(.18, .9, abs(p.x)) * (.45 + noise(vec2(p.x * 7. + 3., 1.))) + .012 * noise(vec2(p.x * 30., 5.));
    float up = p.y - hz - ridge * smoothstep(.12, .4, abs(p.x));
    if (up < 0.) col = mix(deep(c2, .06), c1 * .5, smoothstep(-.012, 0., up) * .6);
    return col;
  }
  float z = .16 / (d + .0008);
  vec2 w = vec2(p.x * z * 5.5, z * 3.2 + u_t * .55);
  vec2 fw = vec2(z * 5.5 + abs(p.x) * z * z * 34., z * z * 20.) * px;
  vec2 g = abs(fract(w - .5) - .5);
  vec2 line = clamp(1.25 - g / max(fw, .018), 0., 1.) * clamp(.36 / fw, 0., 1.);
  vec2 glow = exp(-g * 11.) * .22 * clamp(.4 / fw, 0., 1.);
  float far = smoothstep(26., 1., z);
  vec3 col = mix(sky * .9, deep(c2, .035), smoothstep(0., .3, d));
  vec3 tone = mix(c0, c1, smoothstep(.02, .42, d));
  col += tone * (max(line.x, line.y) * .95 + glow.x + glow.y) * far;
  col += c0 * (.55 * exp(-d * 24.) + .1 * exp(-abs(p.x) * 3.) * exp(-d * 5.));
  return col;
}`,
  // Sparks off a fire that is just out of sight.
  embers: `
vec3 scene(vec2 uv, vec2 p) {
  float px = 1. / u_res.y;
  float smoke = fbm(vec2(p.x * 1.8 + u_t * .02, p.y * 1.5 - u_t * .09) + fbm(p * 2.2 - vec2(0., u_t * .06)) * 1.1);
  float heat = exp(-uv.y * 3.1) * (.45 + smoke * .95);
  vec3 col = deep(c1, .03) + c1 * heat * .42 + c0 * heat * heat * .4 + c2 * pow(heat, 4.) * .16;
  col += c1 * smoothstep(.45, .85, smoke) * .055 * (1. - uv.y * .6);
  for (int i = 0; i < 6; i++) {
    float f = float(i), s = 3.4 + f * 1.9, v = .085 + .012 * f;
    vec2 g = p;
    g.x += .05 * sin(p.y * 4.5 + u_t * .45 + f * 2.) + .02 * sin(p.y * 13. - u_t * .8 + f);
    g.y -= u_t * v;
    g = g * s + f * 23.;
    vec2 id = floor(g), h = hash2(id + f * 11.);
    float k = hash1(id * 1.3 + f);
    if (k < .5) continue;
    vec2 d = fract(g) - .5 - (h - .5) * .5;
    d += .06 * vec2(sin(u_t * (1. + h.x) + h.y * 20.), 0.);
    d.y *= .72;
    float l = length(d), life = smoothstep(.62 + .5 * h.y, .05, uv.y + .12 * h.x);
    float r = max((.012 + .034 * h.x) * (1. - f * .07), px * s * .8);
    float flick = .68 + .32 * sin(u_t * (3. + 5. * h.y) + h.x * 50.);
    float halo = smoothstep(.24, 0., l);
    vec3 c = mix(mix(c1, c0, h.y), c2, k * k * .7);
    col += (mix(c, vec3(1., .95, .85), .55) * smoothstep(r, r * .3, l) + c * halo * halo * halo * .42) * life * flick;
  }
  return 1. - exp(-col * 1.3);
}`,
  // Soap bubbles on their way up, the far ones soft.
  bubbles: `
vec3 scene(vec2 uv, vec2 p) {
  vec3 col = mix(deep(c1, .22), deep(c0, .06), smoothstep(-.1, 1., uv.y + .25 * (fbm(p * 1.3 + u_t * .02) - .5)));
  col += pal(.6) * .13 * exp(-length(p - vec2(-.5, .55)) * 2.2);
  float px = 1. / u_res.y;
  for (int i = 0; i < 5; i++) {
    float f = float(4 - i), s = 1.7 + f * 1.25;
    vec2 g = p;
    g.x += .03 * sin(u_t * .3 + f * 2.) + f * .37;
    g *= s;
    float column = floor(g.x), hc = hash1(vec2(column, f));
    g.y += hc * 13. - u_t * (.1 + .07 * hc + .02 * f);
    vec2 id = vec2(column, floor(g.y)), h = hash2(id + f * 41.);
    float k = hash1(id * 2.1 + f * 3.);
    if (k < .42) continue;
    float r = .11 + .17 * h.x, room = .47 - r;
    vec2 d = fract(g) - .5 - (h - .5) * 2. * room * vec2(.75, 1.);
    d.x += room * .22 * sin(u_t * (.5 + h.y) + h.x * 20.);
    float a = atan(d.y, d.x), l = length(d) * (1. + .018 * sin(a * 2. + u_t * 1.3 + k * 9.)) / r;
    float soft = max(px * s / r, .012 + .05 * abs(f - 1.));
    float in_ = smoothstep(1. + soft, 1. - soft, l);
    if (in_ <= 0.) continue;
    float rim = pow(min(l, 1.), 7.), film = pow(min(l, 1.), 2.5);
    vec3 iris = pal(a / TAU + l * .5 + k + u_t * .02);
    vec3 b = iris * (rim * .85 + film * .13) + .03;
    b += mix(iris, vec3(1.), .8) * rim * .3 * max(0., sin(a - .6));
    vec2 e = d / r;
    b += vec3(1.) * .75 * smoothstep(.2, .02, length((e - vec2(-.42, .5)) * vec2(1., 1.5) * rot(.7)));
    b += vec3(1.) * .22 * smoothstep(.13, .02, length(e - vec2(.45, -.5)));
    col = mix(col, col * .92 + b, in_ * (.95 - f * .13));
  }
  return col;
}`,
  // A temple in dark stone: fluted columns at both sides, a key pattern over them, veins that hardly move. On a light page
  // it is turned over like the others, and is white marble there.
  marble: `
float key(vec2 g) {
  float x = floor(mod(g.x, 8.)), y = floor(g.y);
  if (y < 0. || y > 6.) return 0.;
  if (y == 0.) return 1.;
  if (x == 0. || (y == 6. && x < 7.)) return 1.;
  if (x == 6. && y > 1.) return 1.;
  if (y == 2. && x > 1. && x < 7.) return 1.;
  if (x == 2. && y > 1. && y < 5.) return 1.;
  return y == 4. && x > 1. && x < 5. ? 1. : 0.;
}
float vein(vec2 q, float thin) { return pow(1. - abs(2. * noise(q) - 1.), thin); }
vec3 stone(vec2 p, float seed) {
  vec2 q = rot(.55) * p * 1.5 + seed;
  q += .55 * vec2(fbm(q * 1.1 + u_t * .006), fbm(q * 1.1 + 8.3 - u_t * .005));
  float n = fbm(q * 1.4), a = vein(q * vec2(1.1, 2.3) + n, 22.), b = vein(q * vec2(2.6, 4.7) + n * 2., 30.);
  vec3 col = deep(c0, .105) * (.72 + .62 * n);
  col += c1 * (.13 * min(a, .8) * smoothstep(.3, .7, n) + .08 * b + .03 * a);
  return col + c2 * .1 * vein(q * vec2(.9, 1.9) + 4. + n, 60.) * smoothstep(.45, .65, n);
}
float box(vec2 d, vec2 r, float e) { return smoothstep(e, -e, max(abs(d.x) - r.x, abs(d.y) - r.y)); }
vec3 scene(vec2 uv, vec2 p) {
  float px = 1. / u_res.y, side = .5 * u_res.x / u_res.y;
  vec3 col = stone(p, 0.) * (1. - .28 * smoothstep(.3, 1.1, length(p * vec2(.75, 1.))));
  /* light that falls in from the upper left */
  col += c1 * .035 * smoothstep(.35, 0., abs(p.x * .8 + p.y * .6 + .25)) * smoothstep(-.6, .5, p.y);
  float top = .3, foot = -.44;
  for (int i = 0; i < 2; i++) {
    float f = float(i), at = side - .105 - f * .235, w = .058 - f * .006;
    vec2 d = vec2(abs(p.x) - at, p.y);
    float fade = 1. - f * .45, bulge = w * (1. - .1 * smoothstep(foot, top, p.y));
    float u = d.x / bulge;
    col *= 1. - .35 * fade * smoothstep(w * 2.6, w, abs(d.x + w * .35)) * step(foot, p.y) * step(p.y, top);
    if (abs(u) < 1. && p.y < top - .03 && p.y > foot + .03) {
      float turn = asin(clamp(u, -1., 1.));
      float flute = pow(abs(cos(turn * 7.)), .55), round_ = cos(turn - .45 * sign(p.x) * -1.);
      vec3 body = mix(stone(p * 1.4, 3. + f), deep(c0, .105), .55) * 1.15 + c1 * .1 * max(round_, 0.) * (.35 + .65 * flute);
      col = mix(col, body * (.55 + .45 * flute), fade * smoothstep(1., 1. - px * 2. / bulge, abs(u)));
    }
    float e = px * .8;
    if (abs(d.x) > w * 1.6 || (p.y < top - .05 && p.y > foot + .05)) continue;
    vec3 slab = stone(p * 1.3, 6.) * 1.2 + c1 * .075;
    float cap = max(box(d - vec2(0., top - .008), vec2(w * 1.5, .009), e), max(box(d - vec2(0., top - .024), vec2(w * 1.24, .008), e), max(box(d - vec2(0., foot + .024), vec2(w * 1.2, .009), e), box(d - vec2(0., foot + .007), vec2(w * 1.45, .009), e))));
    col = mix(col, slab, cap * fade);
    float curl = length(vec2(abs(d.x) - w * 1.12, d.y - top + .024));
    float volute = smoothstep(.0165 + e, .0165 - e, curl);
    col = mix(col, slab * (.7 + .5 * smoothstep(-.4, .4, sin(curl * 900. + atan(d.y - top + .024, abs(d.x) - w * 1.12)))), volute * fade);
  }
  /* the beam the columns carry, and the step they stand on */
  float beam = box(p - vec2(0., .34), vec2(9., .034), px);
  if (beam > 0.) col = mix(col, stone(p * 1.2, 11.) * 1.1 + c1 * .03, beam * .85);
  float unit = .0056;
  vec2 g = vec2(abs(p.x) / unit + 3.5, (.3596 - p.y) / unit);
  float soft = clamp(unit / (px * 2.5), .25, 1.);
  col = mix(col, c2 * .74, key(g) * .62 * soft);
  float line = max(max(smoothstep(px * 1.4, 0., abs(p.y - .3715)), smoothstep(px * 1.4, 0., abs(p.y - .3085))), smoothstep(px * 1.4, 0., abs(p.y - foot + .004)));
  col = mix(col, c2 * .7, line * .75);
  return col * (p.y < foot - .004 ? .8 : 1.);
}`,
  // An evening in spring, drawn flat like a cartoon: a low sun, clouds with hard edges, a gate, petals on the wind.
  blossom: `
float puff(vec2 p, float seed) {
  float d = 0.;
  for (int i = 0; i < 9; i++) {
    float f = float(i); vec2 h = hash2(vec2(f, seed));
    vec2 c = vec2((h.x - .5) * .62, .02 + .085 * h.y * (1. - 2.2 * abs(h.x - .5)));
    d = max(d, (.05 + .07 * h.y) * (1.15 - 1.5 * abs(h.x - .5)) - length(p - c));
  }
  return d;
}
vec3 scene(vec2 uv, vec2 p) {
  float px = 1. / u_res.y, hz = -.24;
  float y = clamp((p.y - hz) / .74, 0., 1.);
  vec3 col = mix(mix(c0, c1, smoothstep(0., .42, y)), deep(c2, .34), smoothstep(.3, 1., y));
  vec2 s = p - vec2(.34, .0);
  float l = length(s);
  col += mix(c0, c3, .5) * .28 * exp(-max(l - .15, 0.) * 5.);
  col = mix(col, mix(c3, vec3(1.), .35), smoothstep(.15 + px, .15 - px, l));
  vec2 sg = p * 26.; vec2 sh = hash2(floor(sg));
  col += step(.9, sh.x) * smoothstep(.09, .02, length(fract(sg) - .5 - (vec2(hash1(floor(sg) + 9.), sh.y) - .5) * .8)) * smoothstep(.55, .95, y) * (.6 + .4 * sin(u_t + sh.y * 40.));
  for (int i = 0; i < 6; i++) {
    float f = float(i), k = hash1(vec2(f, 3.)), z = 1.75 - f * .16;
    vec2 q = p * z; q.x += u_t * .0045 * (1. + f * .4) + f * 1.13 + k;
    float wide = 3.1; q.x = mod(q.x, wide) - wide * .5;
    q.y -= (.3 - f * .085 + .05 * k) * z;
    if (abs(q.x) > .46 || q.y > .26 || q.y < -.05) continue;
    float d = puff(q, f * 7. + 2.);
    if (d <= 0.) continue;
    float in_ = smoothstep(0., px * z * 1.5, d), under = smoothstep(-.035, -.028, q.y);
    float lit = smoothstep(0., px * 3., puff(q - vec2(-.02, .022), f * 7. + 2.) - .004);
    vec3 shade = mix(mix(c1, c2, .32), c0, .25), face = mix(c0, vec3(1.), .42);
    vec3 cl = mix(face, mix(shade, c0, .35), lit * .75);
    cl = mix(shade, cl, smoothstep(-.012, .03, q.y));
    col = mix(col, cl, in_ * under);
  }
  for (int i = 0; i < 3; i++) {
    float f = float(i), x = p.x * (1.5 + f * .7) + f * 5.;
    float h = hz + .1 - f * .075 + .11 * (noise(vec2(x, f)) - .4) * (1.6 - f * .3) + .018 * noise(vec2(x * 7., f + 4.)) * f;
    if (i == 0) h = max(h, hz + .28 - .62 * abs(p.x + .47) - .05 * smoothstep(.05, 0., abs(p.x + .47)));
    vec3 hill = mix(mix(c1, c0, .3), deep(c2, .13), .42 + f * .28);
    if (i == 0 && abs(p.x + .47) < .2 && p.y > hz + .185 + .018 * sin(p.x * 120.) * noise(vec2(p.x * 40., 2.))) hill = mix(c0, vec3(1.), .5);
    col = mix(col, hill, smoothstep(px, -px, p.y - h));
  }
  /* the gate */
  vec2 g = p - vec2(.52, -.2); float ax = abs(g.x);
  float bend = .22 * ax * ax;
  float gate = max(step(abs(ax - .1 - .06 * (.12 - g.y) * .5), .0085) * step(-.3, g.y) * step(g.y, .125), step(abs(g.y - .137 - bend), .012) * step(ax, .175));
  gate = max(gate, step(abs(g.y - .082), .0065) * step(ax, .137));
  gate = max(gate, step(abs(g.x), .008) * step(abs(g.y - .108), .02));
  col = mix(col, deep(mix(c2, c0, .3), .17), gate);
  for (int i = 0; i < 5; i++) {
    float f = float(i), z = 3. + f * 1.8;
    vec2 q = p; q.x += u_t * (.05 + .008 * f) + .04 * sin(p.y * 5. + u_t * .5 + f); q.y += u_t * (.038 + .006 * f);
    q = q * z + f * 13.;
    vec2 id = floor(q), h = hash2(id + f * 17.);
    if (hash1(id * 1.9 + f) < .56) continue;
    vec2 d = rot(u_t * (.4 + h.x) + h.y * 30.) * (fract(q) - .5 - (h - .5) * .5);
    d.x /= .35 + .65 * abs(cos(u_t * (.7 + h.y) + h.x * 20.));
    float r = .05 + .035 * h.x, a = d.y / r;
    float w = r * .62 * sqrt(max(0., 1. - a * a)) * (1. - .28 * a), notch = smoothstep(.12, 0., a - .74 - 1.5 * abs(d.x) / r);
    float e = px * z + (i == 0 ? .012 : 0.);
    float leaf = smoothstep(e, -e, abs(d.x) - w) * step(abs(a), 1.) * notch;
    vec3 pink = mix(mix(c0, vec3(1.), .55), c0, .5 * smoothstep(-.2, -1., a) + .3 * h.y);
    col = mix(col, pink, leaf * (.9 - f * .1));
  }
  return col;
}`,
  // A city at night in the rain: towers in smog, lit windows, signs, traffic in the air. Every few seconds the picture slips.
  city: `
vec3 scene(vec2 uv, vec2 p) {
  float px = 1. / u_res.y, beat = floor(u_t * 9.), slip = step(.93, hash1(vec2(floor(u_t * .45), 3.))) * step(.5, hash1(vec2(beat, 8.)));
  float row = floor(p.y * 26.);
  p.x += slip * step(.8, hash1(vec2(row, beat))) * (hash1(vec2(beat, row + 5.)) - .5) * .06;
  float up = clamp(p.y + .5, 0., 1.);
  float smog = fbm(p * vec2(1.6, 3.) + vec2(u_t * .02, -u_t * .008));
  vec3 col = mix(c0 * .3 + c2 * .12, deep(c3, .07), smoothstep(.05, .85, up + .3 * (smog - .5)));
  col += c1 * .05 * smoothstep(.4, .9, smog);
  for (int i = 0; i < 2; i++) {
    float f = float(i), a = .35 * sin(u_t * .11 + f * 2.4) + (f - .5) * .5;
    vec2 q = rot(a) * (p - vec2(-.35 + f * .85, -.4));
    col += mix(c1, c0, f) * .09 * smoothstep(.018 + .1 * max(q.y, 0.), 0., abs(q.x)) * step(0., q.y) * exp(-q.y * 1.8);
  }
  for (int i = 0; i < 5; i++) {
    float f = float(i), z = 1. - f * .15;
    float wide = .075 + .028 * f, x = p.x / wide + f * 7.3, id = floor(x), fx = fract(x) - .5;
    vec2 h = hash2(vec2(id, f * 9. + 1.));
    float tall = -.36 + (.62 - f * .115) * (.25 + .75 * h.x * h.x) + .1 * h.y, half_ = .34 + .16 * h.y;
    /* a step back near the top, and a mast on some */
    float at = step(p.y, tall) * step(abs(fx), half_);
    at = max(at, step(p.y, tall + .035 + .03 * h.y) * step(abs(fx), half_ * .55));
    float mast = step(.62, h.y) * step(p.y, tall + .13) * step(abs(fx) * wide, .0014 + px * .5);
    vec3 wall = mix(mix(c0 * .2 + c2 * .1, deep(c3, .13), .35 + .1 * f), deep(c3, .022), f / 4.);
    vec2 cell = vec2(.0085, .0125) * (1. + f * .28), w = vec2(fx * wide, p.y) / cell, wi = floor(w), wf = fract(w) - .5;
    float on = hash1(wi + id * 13. + f * 31.), big = clamp(cell.x / (px * 3.), 0., 1.);
    float pane = smoothstep(.36, .3, abs(wf.x)) * smoothstep(.32, .26, abs(wf.y)) * step(.67, on) * step(abs(fx), half_ - .07) * step(p.y, tall - .012);
    vec3 glow = on > .93 ? c1 : on > .88 ? c2 : mix(c0, vec3(1., .85, .6), .45);
    wall += glow * pane * (.2 + .5 * hash1(wi + 3.)) * (.5 + .12 * f) * big;
    wall += (c0 * .2 + c2 * .1) * smoothstep(-.05, -.5, p.y) * (1. - f * .2);
    if (h.x > .42 && i > 0) {
      /* a sign down the side of a tower: bars that could be letters */
      float sx = (fx - half_ * .45 * (h.y > .5 ? 1. : -1.)) * wide, sy = p.y - tall + .11 + .06 * h.x, long_ = .05 + .035 * h.y;
      vec3 neon = h.y > .66 ? c0 : h.y > .33 ? c1 : c2;
      float in_ = step(abs(sx), .0105) * step(abs(sy), long_), frame = in_ * (1. - step(abs(sx), .009) * step(abs(sy), long_ - .0015));
      vec2 b = vec2(sx / .0042, sy / .0042); vec2 bi = floor(b);
      float ink = in_ * step(abs(sx), .0066) * step(.42, hash1(bi + id * 5.)) * step(.22, fract(sy / .021));
      float live = .8 + .2 * step(.08, hash1(vec2(floor(u_t * 7.), id + f)));
      wall = mix(wall, neon * .1, in_);
      wall += neon * (ink * .95 + frame * .6) * live;
      wall += neon * .2 * exp(-length(vec2(max(abs(sx) - .008, 0.), max(abs(sy) - long_, 0.))) * 42.) * live;
    }
    col = mix(col, wall, max(at, mast));
    col += c2 * step(.62, h.y) * smoothstep(.006, 0., length(vec2(fx * wide, p.y - tall - .13))) * (.4 + .6 * step(0., sin(u_t * 2. + id)));
    col += (c0 * .055 + c2 * .02) * smoothstep(.2, -.45, p.y) * smoothstep(.3, .75, smog);
    /* traffic between the rows of towers */
    float lane = -.02 - f * .062 + .012 * sin(p.x * 2. + f), dir = mod(f, 2.) * 2. - 1.;
    float cx = p.x * 5. * z + dir * u_t * (.32 + .05 * f), ci = floor(cx);
    vec2 c = vec2((fract(cx) - .5) / (5. * z), p.y - lane - .012 * (hash1(vec2(ci, f)) - .5));
    float car = step(.45, hash1(vec2(ci, f + 60.)));
    float trail = smoothstep(.05, 0., dir * c.x) * step(0., dir * c.x);
    col += car * (dir > 0. ? c2 : mix(c1, vec3(1.), .4)) * (smoothstep(.0035, .0005, length(c)) + .35 * trail * smoothstep(.0018, 0., abs(c.y)));
  }
  for (int i = 0; i < 2; i++) {
    float f = float(i); vec2 u = vec2(p.x + p.y * .11, p.y) * vec2(70. + f * 45., 1.6 + f);
    float c = floor(u.x), h = hash1(vec2(c, f * 9.)); u.y += u_t * (2.1 + h) + h * 20.;
    float k = hash1(vec2(c, floor(u.y))), y = fract(u.y);
    col += mix(c1, vec3(1.), .5) * smoothstep(.12, 0., abs(fract(u.x) - .5)) * step(.7, k) * smoothstep(0., .05, y) * smoothstep(.4, .05, y) * .1;
  }
  col += slip * step(.88, hash1(vec2(row, beat + 2.))) * mix(c1, c2, hash1(vec2(row, 1.))) * .16;
  return col * (.95 + .05 * sin(gl_FragCoord.y * 2.1));
}`,
};

export const shaderFor = (id: Exclude<LiveBackdrop, 'particles'>): string => HEAD + SCENES[id] + TAIL;

/** Soft pictures are drawn at half size and stretched: nobody sees it, and it is a quarter of the work. Aurora's stars go on top at full size (particles.ts). */
export const HALF = new Set<LiveBackdrop>(['aurora', 'mesh']);
/** Fifteen frames a second do for a picture that moves a few pixels in one. */
export const CALM = new Set<LiveBackdrop>(['stars', 'marble']);
