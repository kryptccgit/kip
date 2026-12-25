import { useEffect, useRef, useState } from 'react';
import { Camera, Expand, Minus, Orbit, Pause, Play, Plus, Shrink, Type } from 'lucide-react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { resolver, YOU, type BrainNote } from '@shared/brain';
import { useAppActive } from '../lib/appActive';
import { cls } from '../lib/format';
import { useLookNow } from '../lib/look';
import { useApp } from '../state/store';
import { FACE, GLOW, LINE, PLANET, RING, SKY } from './brainShaders';

// The Brain as a small galaxy in 3D: Kip is the planet in the middle, with the notes about the
// person round him; each project a smaller planet with its notes round it; every [[link]] a thread of light. Places are
// worked out, not simulated, so nothing overlaps. It turns slowly while somebody is at the page (over the whole window: always), holds still under the
// pointer, and is a still picture when motion is turned down.

type Kind = 'kip' | 'hub' | 'note';
interface Star {
  key: string;
  label: string;
  kind: Kind;
  color: string;
  id?: string;
  note?: BrainNote;
  /** What it goes round; none: Kip and the suns stay put. */
  hub?: Star;
  orbit: number;
  angle: number;
  speed: number;
  /** A sun's whole system. */
  reach: number;
  /** x and y lie on the disc, h is the height over it. */
  x: number;
  y: number;
  h: number;
  /** The lean of the orbits round it. */
  lean?: THREE.Quaternion;
  r: number;
  bright: number;
  born: number;
}
interface Thread {
  a: Star;
  b: Star;
  /** Where the light on it is, so they don't all move together. */
  phase: number;
}
interface Sky {
  stars: Map<string, Star>;
  threads: Thread[];
}

const CORE = 34;
/** Kip's rings end at 2.2 of him: the first orbit is outside them. */
const FIRST = 92;
const BLUE = '96,165,250';
const CYAN = '103,232,249';
const rgbOf = (name: string): string => getComputedStyle(document.documentElement).getPropertyValue(name).trim().split(/[\s,]+/).join(',') || '168,85,247';
/** The same number for the same name, 0 to 1. */
const seed = (s: string): number => {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return ((h >>> 0) % 10007) / 10007;
};

function layOut(notes: BrainNote[], projects: string[], old: Map<string, Star>): Sky {
  const [c1, c2, c3] = ['--k-a1', '--k-a2', '--k-a3'].map(rgbOf);
  const now = performance.now();
  const stars = new Map<string, Star>();
  const put = (s: Omit<Star, 'born'>): Star => {
    const full = { ...s, born: old.get(s.key)?.born ?? now + (old.size ? 0 : 150 + seed(s.key) * 900) };
    stars.set(s.key, full);
    return full;
  };

  const groups = new Map<string, BrainNote[]>([[YOU, []], ...projects.map((p): [string, BrainNote[]] => [p, []])]);
  for (const n of notes) {
    const h = n.folder.split('/')[0] || 'Loose notes';
    groups.set(h, [...(groups.get(h) ?? []), n]);
  }
  const placed: Star[] = [];
  const order = [...groups].sort((a, b) => Number(b[0] === YOU) - Number(a[0] === YOU) || b[1].length - a[1].length || a[0].localeCompare(b[0]));
  order.forEach(([name, mine], i) => {
    const me = name === YOU;
    const color = me ? CYAN : [c3, BLUE, c1][i % 3];
    // Rings filled from the inside; the name under the sun keeps the first one clear.
    const spots: Array<{ orbit: number; angle: number; ring: number }> = [];
    for (let ring = 0; spots.length < mine.length; ring++) {
      const orbit = (me ? FIRST : 46) + ring * 30;
      const room = Math.min(Math.floor((orbit * 2 * Math.PI) / 44), mine.length - spots.length);
      for (let k = 0; k < room; k++) spots.push({ orbit: orbit + (seed(`${name}${ring}${k}`) - 0.5) * 9, angle: (k / room) * 2 * Math.PI + ring * 0.7 + seed(name) * 6, ring });
    }
    const reach = mine.length ? spots[spots.length - 1].orbit + 34 : me ? 90 : 44;
    // Outward along a spiral until there is room.
    const turn = i * 2.4 - 0.9;
    let far = 95 + reach;
    let [x, y] = [0, 0];
    for (; !me; far += 8) {
      const a = turn + far * 0.0016;
      x = Math.cos(a) * far;
      y = Math.sin(a) * far;
      if (placed.every((p) => Math.hypot(p.x - x, p.y - y) > p.reach + reach)) break;
    }
    const tip = new THREE.Quaternion().setFromEuler(me ? new THREE.Euler(0.16, 0, -0.2) : new THREE.Euler((seed(`${name}x`) - 0.5) * 0.7, 0, (seed(`${name}z`) - 0.5) * 0.7));
    const hub = put({ key: me ? 'kip' : `hub:${name}`, label: me ? 'Kip' : name, kind: me ? 'kip' : 'hub', color: me ? c2 : color, orbit: 0, angle: 0, speed: 0, reach, x, y, h: me ? 0 : (seed(`${name}h`) - 0.5) * 90, lean: tip, r: me ? CORE : 10 + Math.min(8, Math.sqrt(mine.length) * 1.4), bright: 1 });
    placed.push(hub);
    [...mine]
      .sort((a, b) => a.id.localeCompare(b.id))
      .forEach((n, k) => {
        const s = spots[k];
        // Changed lately, or read by many threads: brighter.
        const days = (Date.now() - n.at) / 864e5;
        const bright = Math.min(1, 0.55 + (days < 7 ? 0.3 : days < 30 ? 0.12 : 0) + Math.min(0.25, (n.threads ?? 0) * 0.05));
        put({ key: `note:${n.id}`, label: n.title, kind: 'note', color, id: n.id, note: n, hub, orbit: s.orbit, angle: s.angle, speed: 0.000016 / (1 + s.ring * 0.45), reach: 0, x: 0, y: 0, h: 0, r: 2.4 + Math.min(1.6, (n.threads ?? 0) * 0.3), bright });
      });
  });

  const threads: Thread[] = [];
  const seen = new Set<string>();
  const find = resolver(notes);
  for (const n of notes)
    for (const l of n.links) {
      const to = find(l, n.folder);
      if (!to || to === n) continue;
      const k = [n.id, to.id].sort().join('\n');
      if (seen.has(k)) continue;
      seen.add(k);
      const [a, b] = [stars.get(`note:${n.id}`)!, stars.get(`note:${to.id}`)!];
      threads.push({ a, b, phase: seed(k) });
      a.r = Math.min(6, a.r + 0.45);
      b.r = Math.min(6, b.r + 0.45);
    }
  return { stars, threads };
}

const vec = (rgb: string): THREE.Vector3 => new THREE.Vector3(...(rgb.split(',').map((n) => Number(n) / 255) as [number, number, number]));
const BALL = new THREE.SphereGeometry(1, 64, 48);
const LENS = 40;
function grain(): THREE.Data3DTexture {
  const t = new THREE.Data3DTexture(new Uint8Array(32 ** 3).map((_, i) => seed(`n${i}`) * 255), 32, 32, 32);
  t.format = THREE.RedFormat;
  t.wrapS = t.wrapT = t.wrapR = THREE.RepeatWrapping;
  t.minFilter = t.magFilter = THREE.LinearFilter;
  t.unpackAlignment = 1;
  t.needsUpdate = true;
  return t;
}
/** Points of one curved link. */
const BEND = 14;

/** Points with a colour, a size in the world and a brightness each: stars, dust, the lights on the links. */
class Lights {
  geo = new THREE.BufferGeometry();
  mesh: THREE.Points;
  at: Float32Array;
  tint: Float32Array;
  size: Float32Array;
  glow: Float32Array;
  constructor(n: number, u: Record<string, THREE.IUniform>, sky = false) {
    [this.at, this.tint, this.size, this.glow] = [new Float32Array(n * 3), new Float32Array(n * 3), new Float32Array(n), new Float32Array(n)];
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.at, 3));
    this.geo.setAttribute('tint', new THREE.BufferAttribute(this.tint, 3));
    this.geo.setAttribute('size', new THREE.BufferAttribute(this.size, 1));
    this.geo.setAttribute('glow', new THREE.BufferAttribute(this.glow, 1));
    this.mesh = new THREE.Points(this.geo, new THREE.ShaderMaterial({ ...(sky ? SKY : GLOW), uniforms: u, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, premultipliedAlpha: true }));
    this.mesh.frustumCulled = false;
  }
  set(i: number, x: number, y: number, z: number, tint: THREE.Vector3, size: number, glow: number): void {
    this.at.set([x, y, z], i * 3);
    this.tint.set([tint.x, tint.y, tint.z], i * 3);
    this.size[i] = size;
    this.glow[i] = glow;
  }
  sent(): void {
    for (const a of Object.values(this.geo.attributes)) (a as THREE.BufferAttribute).needsUpdate = true;
  }
}

/** Where the person left it, for the moment it moves between the page and the whole window. */
let left: { at: number; pos: THREE.Vector3; target: THREE.Vector3; drift: number } | null = null;

interface Hover {
  title: string;
  where: string;
  text: string;
  x: number;
  y: number;
  left: boolean;
}
interface Calls {
  build(): void;
  fit(): void;
  zoom(by: number): void;
  again(): void;
  /** Moves again, for a moment or for as long as somebody is there. */
  wake(): void;
  picture(): HTMLCanvasElement | null;
}
const NONE: Calls = { build: () => undefined, fit: () => undefined, zoom: () => undefined, again: () => undefined, wake: () => undefined, picture: () => null };

export function BrainMap({
  notes,
  projects,
  selected,
  onOpen,
  match,
  quiet,
  wide,
  onWide,
}: {
  notes: BrainNote[];
  projects: string[];
  selected: string | null;
  onOpen: (id: string) => void;
  /** Ids a search found; null: no search. */
  match: Set<string> | null;
  /** Behind the first page: nothing to press. */
  quiet?: boolean;
  /** Over the whole window. */
  wide?: boolean;
  onWide?: (v: boolean) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const sky = useRef<Sky>({ stars: new Map(), threads: [] });
  const calls = useRef<Calls>(NONE);
  const [names, setNames] = useState(true);
  const [spin, setSpin] = useState(true);
  const [idle, setIdle] = useState(false);
  const [broken, setBroken] = useState(false);
  // Filling the window it is there to be watched or filmed, so it goes on by itself.
  const turns = useAppActive() || !!wide;
  const live = useRef({ selected, match, onOpen, names, spin, turns });
  live.current = { selected, match, onOpen, names, spin, turns };
  const [card, setCard] = useState<Hover | null>(null);
  const [links, setLinks] = useState(0);

  useEffect(() => {
    sky.current = layOut(notes, projects, sky.current.stars);
    setLinks(sky.current.threads.length);
    calls.current.build();
  }, [notes, projects]);
  // A search brings what it found into view; clearing it goes back to everything.
  const first = useRef(true);
  useEffect(() => {
    if (first.current) first.current = false;
    else calls.current.fit();
  }, [match]);
  useEffect(() => {
    calls.current.again();
  }, [names, selected]);
  useEffect(() => {
    if (turns) calls.current.wake();
  }, [turns, spin]);

  // Over the whole window the buttons and the pointer go away by themselves, so it can be filmed.
  useEffect(() => {
    if (!wide) return setIdle(false);
    let t = 0;
    const seen = (): void => {
      setIdle(false);
      clearTimeout(t);
      t = window.setTimeout(() => setIdle(true), 2600);
    };
    seen();
    window.addEventListener('pointermove', seen);
    window.addEventListener('keydown', seen);
    return () => {
      clearTimeout(t);
      window.removeEventListener('pointermove', seen);
      window.removeEventListener('keydown', seen);
    };
  }, [wide]);

  useEffect(() => {
    const host = box.current!;
    let gl: THREE.WebGLRenderer;
    try {
      gl = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    } catch {
      return setBroken(true);
    }
    const el = gl.domElement;
    const over = document.createElement('canvas');
    for (const c of [el, over]) c.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;touch-action:none';
    over.style.pointerEvents = 'none';
    if (quiet) el.style.pointerEvents = 'none';
    el.setAttribute('aria-label', 'A map of the notes. The list on the left opens the same notes.');
    host.prepend(el, over);
    const g = over.getContext('2d')!;
    gl.setClearColor(0, 0);

    const still = document.documentElement.classList.contains('look-still') || matchMedia('(prefers-reduced-motion: reduce)').matches;
    const [c1, c2, c3] = ['--k-a1', '--k-a2', '--k-a3'].map((n) => vec(rgbOf(n)));
    const white = new THREE.Vector3(1, 1, 1);
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(LENS, 1, 4, 30000);
    const hands = new OrbitControls(camera, el);
    Object.assign(hands, { enableDamping: !still, dampingFactor: 0.07, zoomToCursor: true, minDistance: 75, maxDistance: 9000, maxPolarAngle: Math.PI * 0.86, autoRotateSpeed: 0.22, zoomSpeed: 0.8 });

    // Shared by everything that is drawn.
    const cube = grain();
    const u = { grain: { value: cube }, scale: { value: 1 }, time: { value: 0 }, light: { value: new THREE.Vector3() }, X: { value: new THREE.Vector3() }, Y: { value: new THREE.Vector3() }, Z: { value: new THREE.Vector3() }, look: { value: new THREE.Vector2() }, open: { value: 1 } };

    // Far away: stars that never move, and the dust of the disc.
    const far = new Lights(1500, u, true);
    for (let i = 0; i < 1500; i++) {
      const [z, a] = [seed(`z${i}`) * 2 - 1, seed(`a${i}`) * 7];
      const k = Math.sqrt(1 - z * z);
      const big = seed(`b${i}`);
      far.set(i, k * Math.cos(a) * 14000, z * 14000, k * Math.sin(a) * 14000, i % 6 ? white : i % 4 ? c1 : c3, big > 0.985 ? 3.4 : 1 + big * 1.1, 0.16 + seed(`g${i}`) * 0.6);
    }
    scene.add(far.mesh);
    const DUST = 6500;
    const dust = new Lights(DUST, u);
    for (let i = 0; i < DUST; i++) {
      const t = Math.pow(seed(`d${i}`), 0.62);
      const loose = (seed(`w${i}`) + seed(`v${i}`) + seed(`q${i}`) - 1.5) * (0.55 + t * 0.5);
      const a = (i % 2) * Math.PI + t * 4.4 + loose;
      const d = 0.12 + t;
      dust.set(i, Math.cos(a) * d, (seed(`y${i}`) + seed(`k${i}`) - 1) * 0.07 * (1.3 - t), Math.sin(a) * d, i % 7 === 0 ? white : [c1, c2, c3][i % 3], 1.5 + seed(`s${i}`) * 3.4, (0.5 * (1 - t) + 0.1) * (0.3 + seed(`b${i}`)));
    }
    scene.add(dust.mesh);

    // Made again when the notes change.
    let made = new THREE.Group();
    scene.add(made);
    let list: Star[] = [];
    let place3: THREE.Vector3[] = [];
    let index = new Map<Star, number>();
    let stars = new Lights(1, u);
    let runs = new Lights(1, u);
    let lines: { geo: THREE.BufferGeometry; at: Float32Array; tint: Float32Array } | null = null;
    let planets: Array<{ s: Star; mats: THREE.ShaderMaterial[]; body: THREE.Group }> = [];
    let wideDisc = 420;
    const drop = (o: THREE.Object3D): void =>
      o.traverse((x) => {
        const m = x as THREE.Mesh;
        if (m.geometry && m.geometry !== BALL) m.geometry.dispose();
        (m.material as THREE.Material | undefined)?.dispose?.();
      });
    const v = new THREE.Vector3();

    const build = (): void => {
      scene.remove(made);
      drop(made);
      made = new THREE.Group();
      scene.add(made);
      const { threads } = sky.current;
      list = [...sky.current.stars.values()];
      place3 = list.map((s) => new THREE.Vector3(s.x, s.h, s.y));
      index = new Map(list.map((s, i) => [s, i]));
      planets = [];
      const rings: number[] = [];
      const ringTint: number[] = [];
      for (const s of list) {
        if (s.kind === 'note') continue;
        const kip = s.kind === 'kip';
        const own = vec(s.color);
        const colors = kip ? [c1, c2, c3] : [own.clone().multiplyScalar(0.45), own, own.clone().lerp(white, 0.45)];
        const mine = { ...u, dark: { value: colors[0] }, mid: { value: colors[1] }, pale: { value: colors[2] }, seed: { value: seed(s.key) * 40 }, shown: { value: 1 }, bands: { value: kip ? 1 : 0.6 + seed(`${s.key}b`) } };
        const body = new THREE.Group();
        body.position.set(s.x, s.h, s.y);
        const ball = new THREE.ShaderMaterial({ vertexShader: PLANET.vertexShader, fragmentShader: (kip ? FACE : PLANET).fragmentShader, uniforms: mine });
        const air = new THREE.ShaderMaterial({ vertexShader: PLANET.vertexShader, fragmentShader: PLANET.air, uniforms: mine, side: THREE.BackSide, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, premultipliedAlpha: true });
        const shell = new THREE.Mesh(BALL, air);
        shell.scale.setScalar(1.24);
        body.add(new THREE.Mesh(BALL, ball), shell);
        const mats = [ball, air];
        // Kip has rings; so does a project now and then.
        if (kip || seed(`${s.key}r`) > 0.66) {
          const mat = new THREE.ShaderMaterial({ ...RING, uniforms: mine, side: THREE.DoubleSide, transparent: true, depthWrite: false, premultipliedAlpha: true });
          const ring = new THREE.Mesh(new THREE.RingGeometry(1.42, 2.2, 160, 1), mat);
          ring.quaternion.copy(s.lean!).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI / 2));
          body.add(ring);
          mats.push(mat);
        }
        made.add(body);
        planets.push({ s, mats, body });
        // Orbits, hardly there.
        for (let o = kip ? FIRST : 46; o < s.reach && s.reach > (kip ? 90 : 44); o += 30)
          for (let k = 0; k < 96; k++)
            for (const e of [k, k + 1]) {
              const a = (e / 96) * 2 * Math.PI;
              v.set(Math.cos(a) * o, 0, Math.sin(a) * o).applyQuaternion(s.lean!);
              rings.push(s.x + v.x, s.h + v.y, s.y + v.z);
              ringTint.push(own.x * 0.17, own.y * 0.17, own.z * 0.17);
            }
      }
      const lineOf = (at: Float32Array, tint: Float32Array): THREE.LineSegments => {
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.BufferAttribute(at, 3));
        geo.setAttribute('tint', new THREE.BufferAttribute(tint, 3));
        const m = new THREE.LineSegments(geo, new THREE.ShaderMaterial({ ...LINE, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, premultipliedAlpha: true }));
        m.frustumCulled = false;
        made.add(m);
        return m;
      };
      lineOf(new Float32Array(rings), new Float32Array(ringTint));
      const [at, tint] = [new Float32Array(threads.length * BEND * 6), new Float32Array(threads.length * BEND * 6)];
      lines = { geo: lineOf(at, tint).geometry, at, tint };
      stars = new Lights(list.length, u);
      runs = new Lights(threads.length, u);
      made.add(stars.mesh, runs.mesh);
      wideDisc = Math.max(420, ...planets.map(({ s }) => Math.hypot(s.x, s.y) + s.reach * 0.7));
      dust.mesh.scale.setScalar(wideDisc);
    };

    let [w, h] = [0, 0];
    let frame = 0;
    let last = 0;
    let drift = 0;
    let glance = 0;
    /** Where the camera is going; null: the person holds it. */
    let aim: { target: THREE.Vector3; far: number; way?: THREE.Vector3 } | null = null;
    let hover: Star | null = null;
    let held: { s: Star | null; x: number; y: number } | null = null;
    let holding = false;
    const eye = { x: 0, y: 0 };
    const tones = new Map<string, THREE.Vector3>();
    const tone = (c: string): THREE.Vector3 => tones.get(c) ?? (tones.set(c, vec(c)), tones.get(c)!);

    const place = (): void => {
      list.forEach((s, i) => {
        if (!s.hub) return;
        const a = s.angle + drift * s.speed;
        v.set(Math.cos(a) * s.orbit, 0, Math.sin(a) * s.orbit).applyQuaternion(s.hub.lean!);
        place3[i].set(s.hub.x + v.x, s.hub.h + v.y, s.hub.y + v.z);
      });
    };
    /** The nearest the camera can be, looking this way, with all of these in the picture. */
    const framed = (of: Star[], way: THREE.Vector3): { target: THREE.Vector3; far: number } => {
      const all = new THREE.Box3();
      const reach = (s: Star): number => (s.kind === 'note' ? 60 : s.reach);
      for (const s of of) {
        const p = place3[index.get(s)!];
        all.expandByPoint(v.copy(p).addScalar(reach(s)));
        all.expandByPoint(v.copy(p).addScalar(-reach(s)));
      }
      const target = all.getCenter(new THREE.Vector3());
      if (of.length > 1 && of[0].kind === 'kip') target.y = 0;
      const x = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), way).normalize();
      const y = new THREE.Vector3().crossVectors(way, x);
      const ty = Math.tan((LENS * Math.PI) / 360) * 0.94;
      const tx = ty * camera.aspect;
      let need = 150;
      for (const s of of) {
        v.copy(place3[index.get(s)!]).sub(target);
        // A system is a disc: wide, but not tall.
        const e = reach(s);
        const tall = s.kind === 'note' ? e : Math.max(s.r * 1.5, e * (Math.abs(way.y) + 0.12));
        need = Math.max(need, v.dot(way) + Math.max((Math.abs(v.dot(x)) + e) / tx, (Math.abs(v.dot(y)) + tall) / ty));
      }
      return { target, far: Math.min(need, 8800) };
    };
    const WAY = new THREE.Vector3(0.3, 0.7, 1).normalize();
    const wanted = (): Star[] => {
      const found = live.current.match;
      const hits = found?.size ? list.filter((s) => s.id && found.has(s.id)) : [];
      return hits.length ? hits : list.filter((s) => s.kind !== 'note');
    };
    const go = (to: typeof aim): void => {
      aim = to;
      wake();
      if (still) paint();
    };
    const fit = (only?: Star): void => {
      const way = camera.position.clone().sub(hands.target).normalize();
      if (!only && way.y < 0.25) way.copy(WAY);
      go({ ...framed(only ? [only] : wanted(), way), way });
    };
    const steer = (jump: boolean, dt: number): void => {
      if (!aim) return;
      const by = jump ? 1 : 1 - Math.exp(-dt / 260);
      const off = camera.position.clone().sub(hands.target);
      const dist = off.length();
      const way = off.divideScalar(dist);
      if (aim.way) way.lerp(aim.way, by).normalize();
      const next = dist + (aim.far - dist) * by;
      hands.target.lerp(aim.target, by);
      camera.position.copy(hands.target).addScaledVector(way, next);
      if (hands.target.distanceTo(aim.target) < next * 0.0008 && Math.abs(next - aim.far) < next * 0.0008) aim = null;
    };

    /** On the screen: x, y and how many pixels one unit is there; null: behind the camera or behind Kip. */
    const seenAt = (i: number, W: number, H: number): { x: number; y: number; px: number } | null => {
      const p = place3[i];
      const deep = -v.copy(p).applyMatrix4(camera.matrixWorldInverse).z;
      if (deep < 5) return null;
      if (list[i].kind !== 'kip') {
        const ray = v.copy(p).sub(camera.position);
        const len = ray.length();
        ray.divideScalar(len);
        const along = -camera.position.dot(ray);
        if (along > 0 && along < len && camera.position.lengthSq() - along * along < CORE * CORE) return null;
      }
      v.copy(p).project(camera);
      return { x: ((v.x + 1) / 2) * W, y: ((1 - v.y) / 2) * H, px: H / (2 * Math.tan((LENS * Math.PI) / 360)) / deep };
    };

    const draw = (now: number, W: number, H: number, ratio: number, ink: CanvasRenderingContext2D, big = 1): void => {
      const { selected: sel, match: found, names: named } = live.current;
      const { threads, stars: byKey } = sky.current;
      const focus = hover;
      const opened = sel ? byKey.get(`note:${sel}`) : undefined;
      const near = new Set<Star>();
      if (focus) {
        near.add(focus);
        if (focus.hub) near.add(focus.hub);
        for (const t of threads) {
          if (t.a === focus) near.add(t.b);
          if (t.b === focus) near.add(t.a);
        }
        if (focus.kind === 'hub') for (const s of list) if (s.hub === focus) near.add(s);
      }
      const lit = (s: Star): number => (found && s.kind === 'note' ? (found.has(s.id!) ? 1 : 0.1) : focus && focus.kind !== 'kip' && s.kind !== 'kip' && !near.has(s) ? 0.3 : 1);
      const grown = (s: Star): number => (still ? 1 : 1 - Math.pow(1 - Math.max(0, Math.min(1, (now - s.born) / 900)), 3));

      camera.updateMatrixWorld();
      u.scale.value = (H * ratio) / (2 * Math.tan((LENS * Math.PI) / 360));
      u.time.value = drift / 1000;
      camera.matrixWorld.extractBasis(u.X.value, u.Y.value, u.Z.value);
      // Lit from over the viewer's left shoulder, wherever they stand.
      u.light.value.set(0, 0, 0).addScaledVector(u.X.value, -0.62).addScaledVector(u.Y.value, 0.55).addScaledVector(u.Z.value, 0.56).normalize();
      // Kip faces the viewer from where he is, not from the middle of the picture.
      u.Z.value.copy(camera.position).normalize();
      u.X.value.crossVectors(u.Y.value, u.Z.value).normalize();
      u.Y.value.crossVectors(u.Z.value, u.X.value);
      u.look.value.x += (eye.x - u.look.value.x) * 0.08;
      u.look.value.y += (eye.y - u.look.value.y) * 0.08;
      u.open.value = !still && drift % 5200 < 140 ? 0.12 : 1;
      dust.mesh.rotation.y = -drift * 0.000006;

      for (const { s, mats, body } of planets) {
        body.scale.setScalar(Math.max(0.001, s.r * grown(s) * (s === focus && s.kind === 'hub' ? 1.12 : 1)));
        mats[0].uniforms.shown.value = 0.35 + 0.65 * lit(s);
      }
      list.forEach((s, i) => {
        const p = place3[i];
        // A planet's own light is its air; a note is a star.
        if (s.kind !== 'note') return stars.set(i, p.x, p.y, p.z, tone(s.color), s.r * (s.kind === 'kip' ? 9 : 7), 0.16 * lit(s) * grown(s));
        stars.set(i, p.x, p.y, p.z, tone(s.color), s.r * grown(s) * (s === focus ? 11 : 8), lit(s) * s.bright);
      });
      stars.sent();

      // Links bow over the disc, higher the further they go.
      const many = threads.length > 300;
      const l = lines!;
      threads.forEach((t, n) => {
        const mine = !!focus && (t.a === focus || t.b === focus);
        const a = place3[index.get(t.a)!];
        const b = place3[index.get(t.b)!];
        const same = t.a.hub === t.b.hub;
        const lift = a.distanceTo(b) * (same ? 0.1 : 0.2);
        let [mx, my, mz] = [(a.x + b.x) / 2, (a.y + b.y) / 2 + lift, (a.z + b.z) / 2];
        // Round Kip, never through him or across his face.
        const off = Math.hypot(mx, mz);
        if (off < CORE * 3) {
          const push = (CORE * 5.4 - off) / (off || 1);
          [mx, mz] = off ? [mx + mx * push, mz + mz * push] : [CORE * 5, 0];
        }
        const shine = Math.min(lit(t.a), lit(t.b)) * Math.min(grown(t.a), grown(t.b)) * (mine ? 0.9 : many ? 0.2 : same ? 0.36 : 0.3);
        const [ca, cb] = mine ? [white, white] : [tone(t.a.color), tone(t.b.color)];
        const spot = (p: number): [number, number, number] => {
          const q = 1 - p;
          return [q * q * a.x + 2 * q * p * mx + p * p * b.x, q * q * a.y + 2 * q * p * my + p * p * b.y, q * q * a.z + 2 * q * p * mz + p * p * b.z];
        };
        let [x0, y0, z0] = [a.x, a.y, a.z];
        for (let k = 0; k < BEND; k++) {
          const o = (n * BEND + k) * 6;
          const p = (k + 1) / BEND;
          const [x1, y1, z1] = spot(p);
          l.at[o] = x0;
          l.at[o + 1] = y0;
          l.at[o + 2] = z0;
          l.at[o + 3] = x1;
          l.at[o + 4] = y1;
          l.at[o + 5] = z1;
          for (let e = 0; e < 2; e++) {
            const m = (k + e) / BEND;
            l.tint[o + e * 3] = (ca.x + (cb.x - ca.x) * m) * shine;
            l.tint[o + e * 3 + 1] = (ca.y + (cb.y - ca.y) * m) * shine;
            l.tint[o + e * 3 + 2] = (ca.z + (cb.z - ca.z) * m) * shine;
          }
          [x0, y0, z0] = [x1, y1, z1];
        }
        // Now and then a light runs along it.
        const p = ((drift * 0.00007 + t.phase) % 1) * 4;
        const on = !still && p <= 1 && (!many || mine);
        const [x, y, z] = on ? spot(p) : [0, 0, 0];
        runs.set(n, x, y, z, white, on ? 13 : 0, on ? Math.sin(p * Math.PI) * Math.min(1, shine * 3) : 0);
      });
      l.geo.attributes.position.needsUpdate = true;
      l.geo.attributes.tint.needsUpdate = true;
      runs.sent();
      gl.render(scene, camera);

      // Names over it at one size on the screen, each only where no other is. Kip needs none.
      ink.setTransform(ratio, 0, 0, ratio, 0, 0);
      if (big === 1) ink.clearRect(0, 0, W, H);
      ink.textAlign = 'center';
      ink.textBaseline = 'top';
      const taken: Array<[number, number, number, number]> = [];
      // His face stays clear.
      const kipAt = list.length ? seenAt(0, W, H) : null;
      if (kipAt) taken.push([kipAt.x - CORE * 0.8 * kipAt.px, kipAt.y - CORE * 0.8 * kipAt.px, kipAt.x + CORE * 0.8 * kipAt.px, kipAt.y + CORE * 0.8 * kipAt.px]);
      const rankOf = (s: Star): number => (s === focus ? 0 : s === opened ? 1 : s.kind === 'hub' ? 1 : near.has(s) || found?.has(s.id!) ? 2 : 3);
      const texts = named ? list.map((s, i) => ({ s, at: s.kind === 'kip' ? null : seenAt(i, W, H) })).filter((t) => t.at && (rankOf(t.s) < 3 || t.at.px > 0.8 * big)) : [];
      texts.sort((a, b) => rankOf(a.s) - rankOf(b.s) || b.at!.px * b.s.r - a.at!.px * a.s.r);
      for (const { s, at } of texts) {
        const hub = s.kind === 'hub';
        const { x, px } = at!;
        const y = at!.y + s.r * px * (hub ? 1.15 : 1) + 6 * big;
        if (x < -80 || x > W + 80 || y < -20 || y > H + 20) continue;
        const label = s.label.length > 30 ? `${s.label.slice(0, 28)}…` : s.label;
        ink.font = `${hub ? 700 : 500} ${(hub ? 13 : 11) * big}px "Chakra Petch", system-ui, sans-serif`;
        const half = ink.measureText(label).width / 2 + 4;
        const tall = (hub ? 17 : 14) * big;
        // In a picture a name cut off at the edge looks like a mistake.
        if (big > 1 && (x - half < 12 || x + half > W - 12)) continue;
        if (s !== focus && taken.some((t) => x - half < t[2] && x + half > t[0] && y < t[3] && y + tall > t[1])) continue;
        taken.push([x - half, y, x + half, y + tall]);
        ink.globalAlpha = lit(s) * grown(s);
        ink.lineWidth = 3 * big;
        ink.strokeStyle = 'rgba(7,7,12,0.7)';
        ink.strokeText(label, x, y);
        ink.fillStyle = hub || s === focus ? '#fff' : 'rgba(255,255,255,0.75)';
        ink.fillText(label, x, y);
      }
      ink.globalAlpha = 1;
      const ringed = opened && opened !== focus ? seenAt(index.get(opened)!, W, H) : null;
      if (ringed) {
        // The one opened last.
        ink.strokeStyle = 'rgba(255,255,255,0.7)';
        ink.lineWidth = 1.3 * big;
        ink.beginPath();
        ink.arc(ringed.x, ringed.y, Math.max(6, opened!.r * ringed.px + 5), 0, 7);
        ink.stroke();
      }
    };

    // The shaders are built in the graphics process. Drawing before they are done makes the whole window wait for them,
    // a quarter of a second on the first visit: until then nothing is drawn and the page answers.
    let ready = false;
    // Nobody at the app: it holds still. A frame of it costs more than all the rest of the window at rest. What moves it
    // again (new notes, a search, a size, the pointer over it) gets as long as a new star takes to grow.
    let until = 0;
    const wake = (): void => {
      if (still || !w) return;
      until = performance.now() + 1500;
      if (!frame) frame = requestAnimationFrame(tick);
    };
    const tick = (now: number): void => {
      if (ready && !live.current.turns && !aim && !holding && now > until) return void (frame = 0);
      frame = requestAnimationFrame(tick);
      if (!ready && !(ready = (gl.info.programs as unknown as Array<{ isReady(): boolean }>).every((p) => p.isReady()))) return;
      // Behind the first page it is only a backdrop.
      if (quiet && now - last < 31) return;
      const dt = Math.min(60, now - last);
      last = now;
      const turning = live.current.spin && !hover && !holding;
      if (turning) drift += dt;
      // Without anyone at it he looks about now and then.
      if (now > glance) [eye.x, eye.y, glance] = [(Math.random() - 0.5) * 0.9, (Math.random() - 0.4) * 0.4, now + 2500 + Math.random() * 3000];
      place();
      steer(false, dt);
      hands.autoRotate = turning && !aim;
      hands.update(dt / 1000);
      draw(now, w, h, gl.getPixelRatio(), g);
    };
    const paint = (): void => {
      if (!w) return;
      place();
      steer(true, 0);
      hands.update();
      draw(performance.now(), w, h, gl.getPixelRatio(), g);
    };

    const size = new ResizeObserver(([e]) => {
      const first = !w;
      const all = !!aim || first;
      w = Math.round(e.contentRect.width);
      h = Math.round(e.contentRect.height);
      if (!w || !h) return void (w = 0);
      const ratio = Math.min(2, window.devicePixelRatio || 1);
      gl.setPixelRatio(ratio);
      gl.setSize(w, h, false);
      over.width = w * ratio;
      over.height = h * ratio;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      if (first) {
        place();
        const whole = framed(wanted(), WAY);
        if (left && performance.now() - left.at < 1500) {
          camera.position.copy(left.pos);
          hands.target.copy(left.target);
          drift = left.drift;
          for (const s of list) s.born = 0;
          aim = { ...whole, way: left.pos.clone().sub(left.target).normalize() };
        } else {
          // Comes in from further out.
          hands.target.copy(whole.target);
          camera.position.copy(whole.target).addScaledVector(WAY, whole.far * (still ? 1 : 1.7));
          aim = { ...whole, way: WAY.clone() };
        }
        left = null;
        cancelAnimationFrame(frame);
        if (!still) frame = requestAnimationFrame(tick);
      } else if (all) fit();
      if (still) paint();
      wake();
    });

    const under = (e: PointerEvent): Star | null => {
      const b = el.getBoundingClientRect();
      // The page can be zoomed: the pointer is told in the window's pixels, the map is laid out in the page's.
      const [x, y] = [((e.clientX - b.left) / b.width) * w, ((e.clientY - b.top) / b.height) * h];
      let best: Star | null = null;
      let d = Infinity;
      list.forEach((s, i) => {
        const p = seenAt(i, w, h);
        if (!p) return;
        const q = Math.hypot(p.x - x, p.y - y);
        // A note in front of a planet is the one meant.
        const score = q + (s.kind === 'note' ? 0 : 14);
        if (q < Math.max(s.r * p.px + 3, 13) && score < d) [best, d] = [s, score];
      });
      return best;
    };
    const point = (s: Star | null): void => {
      if (s === hover) return;
      hover = s;
      el.style.cursor = s ? 'pointer' : 'grab';
      const p = s ? seenAt(index.get(s)!, w, h) : null;
      setCard(s?.note && p ? { title: s.label, where: s.note.folder, text: s.note.excerpt, x: p.x, y: Math.max(70, Math.min(h - 90, p.y)), left: p.x > w - 300 } : null);
      if (still) paint();
    };
    const down = (e: PointerEvent): void => {
      wake();
      held = { s: under(e), x: e.clientX, y: e.clientY };
    };
    const move = (e: PointerEvent): void => {
      wake();
      const b = el.getBoundingClientRect();
      // His eyes follow the pointer.
      [eye.x, eye.y, glance] = [((e.clientX - b.left) / b.width) * 2 - 1, 1 - ((e.clientY - b.top) / b.height) * 2, performance.now() + 4000];
      if (!holding) point(under(e));
      else if (held && Math.hypot(e.clientX - held.x, e.clientY - held.y) > 4) {
        point(null);
        el.style.cursor = 'grabbing';
      }
    };
    const up = (e: PointerEvent): void => {
      const s = held && Math.hypot(e.clientX - held.x, e.clientY - held.y) <= 4 ? held.s : null;
      held = null;
      if (e.button || !s) return;
      if (s.id) return live.current.onOpen(s.id);
      hover = null;
      fit(s);
    };
    const leave = (): void => {
      wake();
      point(null);
    };
    el.style.cursor = 'grab';
    el.addEventListener('pointerdown', down);
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointerleave', leave);
    hands.addEventListener('start', () => {
      holding = true;
      aim = null;
    });
    hands.addEventListener('end', () => {
      wake();
      holding = false;
      el.style.cursor = hover ? 'pointer' : 'grab';
    });
    if (still) hands.addEventListener('change', () => w && draw(performance.now(), w, h, gl.getPixelRatio(), g));

    calls.current = {
      build: () => {
        hover = null;
        setCard(null);
        build();
        wake();
        if (still) paint();
      },
      fit: () => fit(),
      wake,
      again: () => {
        wake();
        if (still) paint();
      },
      zoom: (by) => {
        const from = aim?.far ?? camera.position.distanceTo(hands.target);
        go({ target: (aim?.target ?? hands.target).clone(), far: Math.max(hands.minDistance, Math.min(hands.maxDistance, from * by)) });
      },
      // As tall as a phone, whatever the window is.
      picture: () => {
        const [W, H] = [1080, 1920];
        const out = document.createElement('canvas');
        [out.width, out.height] = [W, H];
        const ink = out.getContext('2d')!;
        const back = ink.createRadialGradient(W / 2, H * 0.47, 0, W / 2, H * 0.47, H * 0.62);
        back.addColorStop(0, '#130d22');
        back.addColorStop(1, '#050509');
        ink.fillStyle = back;
        ink.fillRect(0, 0, W, H);
        const [pos, target, ratio, was] = [camera.position.clone(), hands.target.clone(), gl.getPixelRatio(), hover];
        hover = null;
        gl.setPixelRatio(1);
        gl.setSize(W, H, false);
        camera.aspect = W / H;
        camera.updateProjectionMatrix();
        // From higher up, so the disc fills a tall picture, and close enough that Kip is the first thing seen. Gone
        // nearer than that already: that view.
        const way = pos.clone().sub(target);
        const near = way.length();
        way.normalize();
        way.y = Math.max(way.y, 1.05);
        way.normalize();
        const whole = framed(list.filter((s) => s.kind !== 'note'), way);
        const close = near < whole.far * 0.45;
        const aimAt = close ? target.clone() : new THREE.Vector3(0, -10, 0);
        camera.position.copy(aimAt).addScaledVector(way, close ? near * 1.25 : whole.far * 0.62);
        camera.lookAt(aimAt);
        const layer = document.createElement('canvas');
        [layer.width, layer.height] = [W, H];
        draw(performance.now() + 5000, W, H, 1, layer.getContext('2d')!, 2.1);
        ink.drawImage(el, 0, 0);
        ink.drawImage(layer, 0, 0);
        ink.textAlign = 'center';
        ink.fillStyle = '#fff';
        ink.font = '700 54px "Chakra Petch", system-ui, sans-serif';
        ink.fillText('Kip Brain', W / 2, H - 172);
        ink.fillStyle = 'rgba(255,255,255,0.6)';
        ink.font = '500 30px "Chakra Petch", system-ui, sans-serif';
        ink.fillText('Kip Agent', W / 2, H - 122);
        camera.position.copy(pos);
        camera.lookAt(target);
        hover = was;
        gl.setPixelRatio(ratio);
        gl.setSize(w, h, false);
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        draw(performance.now(), w, h, ratio, g);
        return out;
      },
    };
    build();
    gl.compile(scene, camera);
    size.observe(host);
    return () => {
      cancelAnimationFrame(frame);
      size.disconnect();
      if (!quiet && w) left = { at: performance.now(), pos: camera.position.clone(), target: hands.target.clone(), drift };
      calls.current = NONE;
      hands.dispose();
      drop(scene);
      cube.dispose();
      gl.dispose();
      gl.forceContextLoss();
      el.remove();
      over.remove();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const picture = async (): Promise<void> => {
    const c = calls.current.picture();
    if (!c) return;
    const f = await window.krypt.saveImage(c.toDataURL('image/png'), 'kip-brain.png');
    if (f) useApp.getState().toast('ok', 'Picture saved, 1080 by 1920.');
  };
  const tool = (label: string, Icon: typeof Plus, act: () => void, on?: boolean) => (
    <button key={label} title={label} aria-label={label} aria-pressed={on} onClick={act} className={cls('flex h-8 w-8 items-center justify-center rounded-lg hover:bg-white/10 hover:text-white', on === false ? 'text-white/30' : 'text-white/70')}>
      <Icon className="h-4 w-4" />
    </button>
  );
  const light = useLookNow((s) => s.light);
  const away = wide && idle;
  return (
    <div ref={box} className={cls('k-dark relative h-full w-full overflow-hidden', light && !wide && 'rounded-xl bg-[#0b0912]', away && 'cursor-none [&_canvas]:!cursor-none')} style={wide ? { background: 'radial-gradient(circle at 50% 48%, #130d22, #050509 70%)' } : undefined} data-brain-map={notes.length}>
      {broken && <div className="flex h-full items-center justify-center px-8 text-center text-sm text-krypt-muted">{quiet ? '' : "This computer can't draw the map. The list on the left opens the same notes."}</div>}
      {card && !quiet && !away && (
        <div
          className="pointer-events-none absolute z-10 w-60 rounded-xl border border-white/15 bg-[#0c0c14]/90 px-3 py-2.5 shadow-2xl backdrop-blur"
          style={{ left: card.x, top: card.y, transform: card.left ? 'translate(calc(-100% - 22px), -50%)' : 'translate(22px, -50%)' }}
        >
          <div className="truncate text-sm font-semibold text-white">{card.title}</div>
          <div className="truncate text-[11px] text-krypt-muted">{card.where}</div>
          {card.text && <div className="mt-1.5 line-clamp-3 text-xs leading-relaxed text-white/70">{card.text}</div>}
        </div>
      )}
      {!quiet && !broken && (
        <>
          <div data-brain-tools className={cls('absolute right-4 z-10 flex items-center gap-0.5 rounded-xl border border-white/10 bg-black/50 p-1 backdrop-blur transition-opacity duration-500', wide ? 'top-12' : 'top-3', away && 'opacity-0')}>
            {tool('Zoom out', Minus, () => calls.current.zoom(1.45))}
            {tool('Zoom in', Plus, () => calls.current.zoom(1 / 1.45))}
            {tool('See it all', Orbit, () => calls.current.fit())}
            <div className="mx-1 h-4 w-px bg-white/15" />
            {tool(spin ? 'Stop turning' : 'Turn', spin ? Pause : Play, () => setSpin(!spin))}
            {tool(names ? 'Hide names' : 'Show names', Type, () => setNames(!names), names)}
            {tool('Save a picture for your story', Camera, () => void picture())}
            {onWide && tool(wide ? 'Back to the page' : 'Fill the window', wide ? Shrink : Expand, () => onWide(!wide))}
          </div>
          <div className={cls('pointer-events-none absolute bottom-3 left-4 text-[11px] text-white/45 transition-opacity duration-500', away && 'opacity-0')}>
            {notes.length} {notes.length === 1 ? 'note' : 'notes'}, {links} {links === 1 ? 'link' : 'links'}
          </div>
        </>
      )}
    </div>
  );
}
