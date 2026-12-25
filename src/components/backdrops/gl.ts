import type { LiveBackdrop } from '@shared/look';
import { shaderFor } from './shaders';

// One WebGL context for every backdrop and every preview tile: a page may hold only a few, and ten tiles on the settings
// page would push out the backdrop itself. A frame is drawn here and copied onto the canvas that asked for it.

type Shader = Exclude<LiveBackdrop, 'particles'>;
interface Program {
  p: WebGLProgram;
  res: WebGLUniformLocation | null;
  t: WebGLUniformLocation | null;
  c: Array<WebGLUniformLocation | null>;
}
interface Room {
  canvas: HTMLCanvasElement;
  gl: WebGLRenderingContext;
  /** Drawn by the processor, not a graphics card: one frame is fine, thirty a second are not. */
  slow: boolean;
  programs: Map<Shader, Program | null>;
}

let room: Room | null = null;
/** No WebGL here: not asked again until the app starts anew. */
let none = false;
let users = 0;
let closing: ReturnType<typeof setTimeout> | null = null;
const changed = new Set<() => void>();
const tell = (): void => changed.forEach((f) => f());

function open(): Room | null {
  if (room) return room;
  if (none) return null;
  const canvas = document.createElement('canvas');
  const how: WebGLContextAttributes = { alpha: false, antialias: false, depth: false, stencil: false, powerPreference: 'low-power' };
  const fast = canvas.getContext('webgl', { ...how, failIfMajorPerformanceCaveat: true });
  const gl = fast ?? canvas.getContext('webgl', how);
  if (!gl) {
    none = true;
    return null;
  }
  const mine: Room = { canvas, gl, slow: !fast, programs: new Map() };
  canvas.addEventListener('webglcontextlost', (e) => {
    // Kept, so the browser may give it back; until then the views show their gradient.
    e.preventDefault();
    mine.programs.clear();
    if (room === mine) tell();
  });
  canvas.addEventListener('webglcontextrestored', () => {
    if (room !== mine) return;
    prepare(gl);
    tell();
  });
  prepare(gl);
  room = mine;
  return mine;
}

/** One triangle that covers the picture. */
function prepare(gl: WebGLRenderingContext): void {
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
}

function programFor(r: Room, id: Shader): Program | null {
  const had = r.programs.get(id);
  if (had !== undefined) return had;
  const { gl } = r;
  const p = gl.createProgram();
  let out: Program | null = null;
  if (p) {
    const parts: Array<[number, string]> = [
      [gl.VERTEX_SHADER, 'attribute vec2 a; void main() { gl_Position = vec4(a, 0., 1.); }'],
      [gl.FRAGMENT_SHADER, shaderFor(id)],
    ];
    for (const [kind, source] of parts) {
      const s = gl.createShader(kind);
      if (!s) continue;
      gl.shaderSource(s, source);
      gl.compileShader(s);
      gl.attachShader(p, s);
      gl.deleteShader(s);
    }
    gl.bindAttribLocation(p, 0, 'a');
    gl.linkProgram(p);
    if (gl.getProgramParameter(p, gl.LINK_STATUS)) out = { p, res: gl.getUniformLocation(p, 'u_res'), t: gl.getUniformLocation(p, 'u_t'), c: [0, 1, 2, 3].map((i) => gl.getUniformLocation(p, `c${i}`)) };
    else gl.deleteProgram(p);
  }
  if (!gl.isContextLost()) r.programs.set(id, out);
  return out;
}

/** Every view holds the context while it is on the page. The last one gone lets go of it, unless another comes at once. */
export function holdGl(onChange: () => void): () => void {
  users++;
  changed.add(onChange);
  if (closing) clearTimeout(closing);
  closing = null;
  return () => {
    changed.delete(onChange);
    if (--users) return;
    closing = setTimeout(() => {
      const r = room;
      room = null;
      closing = null;
      r?.gl.getExtension('WEBGL_lose_context')?.loseContext();
    }, 3000);
  };
}

/** Whether this computer can draw these many times a second. */
export const canAnimate = (): boolean => {
  const r = open();
  return !!r && !r.slow;
};

/** One frame onto `to`, which is w by h. False: it could not be drawn, show something else. */
export function paintShader(to: CanvasRenderingContext2D, id: Shader, w: number, h: number, t: number, colors: string[], half = false): boolean {
  const r = open();
  if (!r || r.gl.isContextLost()) return false;
  const [tw, th] = [w, h];
  if (half) [w, h] = [Math.ceil(w / 2), Math.ceil(h / 2)];
  const { gl, canvas } = r;
  const prog = programFor(r, id);
  if (!prog) return false;
  // Only ever grows: a tile and the window take turns, and resizing between them would cost more than the drawing.
  if (canvas.width < w) canvas.width = w;
  if (canvas.height < h) canvas.height = h;
  gl.viewport(0, 0, w, h);
  gl.useProgram(prog.p);
  gl.uniform2f(prog.res, w, h);
  gl.uniform1f(prog.t, t);
  prog.c.forEach((at, i) => {
    const c = colors[i % colors.length];
    gl.uniform3f(at, parseInt(c.slice(1, 3), 16) / 255, parseInt(c.slice(3, 5), 16) / 255, parseInt(c.slice(5, 7), 16) / 255);
  });
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  to.drawImage(canvas, 0, canvas.height - h, w, h, 0, 0, tw, th);
  return true;
}

/** Whether painting this one costs no compiling. */
export const made = (id: LiveBackdrop): boolean => id === 'particles' || !!room?.programs.has(id);

const line: Array<() => void> = [];
let next = 0;
const step = (): void => {
  next = 0;
  line.shift()?.();
  if (line.length) next = requestAnimationFrame(step);
};
/** Preview tiles whose program is not made yet: one a frame, so a page of them does not hold the window. */
export function inTurn(paint: () => void): () => void {
  line.push(paint);
  next ||= requestAnimationFrame(step);
  return () => {
    const i = line.indexOf(paint);
    if (i >= 0) line.splice(i, 1);
  };
}
