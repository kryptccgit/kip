// How the Brain's map is painted (BrainMap.tsx). Colours are the screen's own: nothing here is converted after.

// Noise comes from a small cube of random numbers (`grain` in BrainMap.tsx): worked out in the shader it took seconds
// to compile on Windows, with the window frozen meanwhile.
const NOISE = /* glsl */ `
precision highp sampler3D; uniform sampler3D grain;
float noise(vec3 x){ vec3 i = floor(x), f = fract(x); f = f*f*(3.-2.*f); return texture(grain, (i + f + .5) / 32.).r; }
float fbm(vec3 p){ return noise(p) * .5 + noise(p * 2.03 + 7.1) * .25 + noise(p * 4.12 + 21.5) * .125 + noise(p * 8.36 + 50.7) * .0625 + noise(p * 16.98 + 110.1) * .031; }`;

const UNI = /* glsl */ `
uniform vec3 dark, mid, pale, light, X, Y, Z; uniform float seed, time, shown, bands, open; uniform vec2 look;
varying vec3 vN, vW, vO;`;

const vertexShader = /* glsl */ `
varying vec3 vN, vW, vO;
void main(){ vO = position; vN = normalize(mat3(modelMatrix) * normal); vec4 w = modelMatrix * vec4(position, 1.); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`;

/** Bands of cloud that bend round each other, a night side, and a bright rim. */
const SURFACE = /* glsl */ `
vec3 surface(vec3 n, vec3 v){
  float a = time * .035; vec3 o = vO; o.xz = mat2(cos(a), -sin(a), sin(a), cos(a)) * o.xz;
  vec3 warp = vec3(fbm(o * 1.7 + seed), fbm(o * 1.7 + seed + 9.), fbm(o * 1.7 + seed + 21.)) - .5;
  float flow = fbm(vec3(o.x * 1.3, o.y * 4.6, o.z * 1.3) * bands + warp * 2.4 + seed);
  float lane = .5 + .5 * sin(o.y * 9. * bands + warp.y * 7. + flow * 5.);
  vec3 c = mix(dark * .62, mid, smoothstep(.2, .85, lane * .6 + flow * .55));
  c = mix(c, pale, smoothstep(.58, .82, flow) * .62);
  c *= .8 + .42 * fbm(o * 9. + warp * 3.);
  float day = smoothstep(-.32, .95, dot(n, light));
  c *= mix(.07, 1.38, day);
  c += pow(max(dot(reflect(-light, n), v), 0.), 26.) * .2;
  float rim = pow(1. - max(dot(n, v), 0.), 2.7);
  return c + mix(mid, pale, .5) * rim * (.22 + .95 * day);
}`;

export const PLANET = {
  vertexShader,
  fragmentShader: `${UNI}${NOISE}${SURFACE}
void main(){ gl_FragColor = vec4(surface(normalize(vN), normalize(cameraPosition - vW)) * shown, 1.); }`,
  /** The air round it, brightest where it meets the ground. */
  air: `${UNI}
void main(){ vec3 n = normalize(vN), v = normalize(cameraPosition - vW);
  float a = pow(clamp(-dot(n, v) * 1.62, 0., 1.), 3.4) * (.2 + .8 * smoothstep(-.7, .8, dot(n, light)));
  gl_FragColor = vec4(mix(mid, pale, .35) * a * shown, a * .5); }`,
};

/** Kip: the same planet with his visor on the side that faces the viewer. */
export const FACE = {
  vertexShader,
  fragmentShader: `${UNI}${NOISE}${SURFACE}
float pill(vec2 p, vec2 b, float r){ vec2 q = abs(p) - b + r; return min(max(q.x, q.y), 0.) + length(max(q, 0.)) - r; }
void main(){
  vec3 n = normalize(vN), v = normalize(cameraPosition - vW);
  vec3 c = surface(n, v);
  if (dot(n, Z) > 0.) {
    vec2 p = vec2(dot(n, X), dot(n, Y)) - look * vec2(.09, .06) - vec2(0., .06);
    float d = pill(p, vec2(.62, .36), .33), e = fwidth(d) + .002;
    // A soft shadow where the visor sits in the clouds, its edge, then the glass.
    c *= 1. - .55 * exp(-max(d, 0.) * 22.);
    vec3 glass = mix(vec3(.012, .012, .028), vec3(.07, .06, .13), smoothstep(-.35, .4, p.y));
    glass += pale * .24 * smoothstep(.16, 0., abs(p.y - .5 * p.x - .3)) * smoothstep(0., -.1, d);
    glass += mix(mid, vec3(1.), .55) * smoothstep(.035, 0., abs(d + .012)) * .75;
    vec2 q = p - look * vec2(.075, .05);
    q.x = abs(q.x) - .235;
    float eye = pill(q, vec2(.082, .155 * open + .006), min(.08, .155 * open));
    vec3 cyan = vec3(.62, .97, .95);
    glass += cyan * exp(-max(eye, 0.) * 17.) * .42;
    glass = mix(glass, mix(cyan, vec3(1.), .35), smoothstep(e, -e, eye));
    c = mix(c, glass, smoothstep(e, -e, d));
  }
  gl_FragColor = vec4(c * shown, 1.);
}`,
};

/** Rings of ice, with gaps, and the planet's shadow across them. */
export const RING = {
  vertexShader: /* glsl */ `
varying float vR; varying vec3 vP; uniform float seed;
void main(){ vR = length(position.xy); vP = mat3(modelMatrix) * position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`,
  fragmentShader: /* glsl */ `
varying float vR; varying vec3 vP; uniform vec3 mid, pale, light; uniform float seed, shown;
float h(float x){ return fract(sin(x * 91.7 + seed) * 4375.5); }
float n1(float x){ float i = floor(x), f = fract(x); return mix(h(i), h(i + 1.), f*f*(3.-2.*f)); }
void main(){
  float t = (vR - 1.42) / .78;
  float a = (.35 + .65 * n1(t * 26.)) * (.5 + .5 * n1(t * 90.)) * smoothstep(0., .07, t) * smoothstep(1., .72, t);
  a *= 1. - .85 * smoothstep(.035, .0, abs(t - .56));
  float unit = length(vP) / vR; vec3 p = vP / unit; float along = dot(p, light);
  float shade = along < 0. ? smoothstep(.93, 1.06, length(p - light * along)) : 1.;
  vec3 c = mix(mid, mix(pale, vec3(1.), .45), n1(t * 11. + 3.)) * mix(.1, 1.1, shade);
  a *= .72;
  gl_FragColor = vec4(c * a * shown, a);
}`,
};

/** A light with a white heart. */
export const GLOW = {
  vertexShader: /* glsl */ `
attribute vec3 tint; attribute float size, glow; uniform float scale; varying vec3 vC; varying float vA;
void main(){ vC = tint; vec4 p = modelViewMatrix * vec4(position, 1.); gl_Position = projectionMatrix * p;
  float s = size * scale / max(1., -p.z); gl_PointSize = clamp(s, 1.3, 900.); vA = glow * clamp(s / 1.3, .12, 1.); if (size <= 0.) gl_PointSize = 0.; }`,
  fragmentShader: /* glsl */ `
varying vec3 vC; varying float vA;
void main(){ float d = length(gl_PointCoord - .5) * 2.; if (d > 1.) discard;
  float core = smoothstep(.27, .15, d), halo = pow(1. - d, 2.7) * .7;
  gl_FragColor = vec4((mix(vC, vec3(1.), .85) * core * step(.3, vA) + vC * halo) * vA, max(core, halo) * vA * .5); }`,
};
/** Far stars: the same size however near one goes. */
export const SKY = {
  vertexShader: /* glsl */ `
attribute vec3 tint; attribute float size, glow; uniform float scale; varying vec3 vC; varying float vA;
void main(){ vC = tint; vA = glow; vec4 p = projectionMatrix * mat4(mat3(viewMatrix)) * vec4(position, 1.); gl_Position = p; gl_PointSize = size * max(1., scale / 1100.); }`,
  fragmentShader: /* glsl */ `
varying vec3 vC; varying float vA;
void main(){ float a = smoothstep(1., .1, length(gl_PointCoord - .5) * 2.) * vA; gl_FragColor = vec4(vC * a, a * .5); }`,
};
export const LINE = {
  vertexShader: /* glsl */ `attribute vec3 tint; varying vec3 vC; void main(){ vC = tint; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`,
  fragmentShader: /* glsl */ `varying vec3 vC; void main(){ gl_FragColor = vec4(vC, max(vC.r, max(vC.g, vC.b)) * .5); }`,
};
