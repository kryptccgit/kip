import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import type { Action } from '@shared/character';

// Kip: one original character built from simple shapes, toon shading with ink
// outlines (from Krypt Marketo). Every frame is a pure function of the time.

const D = Math.PI / 180;

export interface CharFrame {
  action: Action;
  /** Seconds into the action. */
  local: number;
  /** Time that runs on, for idle motion that should not restart with every action. */
  t: number;
  /** Mouth open 0..1. */
  talk: number;
  /** 0 = wide, 1 = close. */
  zoom: number;
  accent: string;
  /** Body colour. */
  color: string;
  /** Where he looks, -1..1 each way (x right, y down): the head turns a little and the eyes follow. */
  look?: { x: number; y: number };
}

// ── Pose ───────────────────────────────────────────────────────────────────
interface Pose {
  lean: number;
  twist: number;
  tilt: number;
  lift: number;
  headPitch: number;
  headYaw: number;
  headRoll: number;
  /** [out to the side, forward, elbow bend], degrees. */
  lArm: [number, number, number];
  rArm: [number, number, number];
  eyeOpen: number;
  eyeScale: number;
  eyeUp: number;
  happy: number;
  brow: number;
  browLift: number;
  smile: number;
  mouth: number;
  spread: number;
}

const NEUTRAL: Pose = { lean: 0, twist: 0, tilt: 0, lift: 0, headPitch: 0, headYaw: 0, headRoll: 0, lArm: [12, 5, 18], rArm: [12, 5, 18], eyeOpen: 1, eyeScale: 1, eyeUp: 0, happy: 0, brow: 0, browLift: 0, smile: 0.45, mouth: 0, spread: 0 };

const s = Math.sin;

/** The pose an action settles into at u seconds (it springs in from neutral). */
function actionPose(a: Action, u: number, talking: number): Partial<Pose> {
  switch (a) {
    case 'point':
      return { rArm: [118, 28, 4], lArm: [14, 0, 40], headYaw: -14, headPitch: -12, twist: -10, smile: 0.6 };
    case 'present':
      return { lArm: [72, 42, 14], rArm: [14, 4, 22], headYaw: 22, headPitch: -6, twist: 12, smile: 0.7 };
    case 'shrug':
      return { lArm: [42, 32, 95], rArm: [42, 32, 95], lift: 0.04 + 0.015 * s(u * 3), headRoll: 13, brow: 10, browLift: 0.05, smile: -0.25, eyeOpen: 0.85 };
    case 'shock': {
      const jump = u < 0.45 ? 0.32 * s((Math.PI * u) / 0.45) : 0;
      return { lArm: [150, 18, 32], rArm: [150, 18, 32], lean: -12, lift: jump, eyeScale: 1.55, mouth: 0.95, browLift: 0.09, brow: 6, smile: 0, headRoll: 3 * s(u * 40) * Math.max(0, 1 - u * 2) };
    }
    case 'cheer': {
      const pump = s(u * 9);
      return { lArm: [158 + 12 * pump, 8, 12], rArm: [158 - 12 * pump, 8, 12], lift: 0.12 * Math.abs(s(u * 5.2)), happy: 1, smile: 1, mouth: Math.max(talking, 0.55), headRoll: 6 * s(u * 5.2) };
    }
    case 'think':
      return { rArm: [18, 72, 138], lArm: [28, 48, 108], headPitch: -12, headYaw: 14, headRoll: 9, eyeUp: 0.05, brow: -8, smile: 0, mouth: 0 };
    case 'wave':
      return { rArm: [142, 14, 22 + 28 * s(u * 10)], lArm: [12, 4, 20], headRoll: 8, smile: 0.9, happy: talking > 0.05 ? 0 : 1 };
    case 'facepalm':
      return { rArm: [20, 88, 152], lArm: [10, 0, 12], headPitch: 26, lean: 10, smile: -0.5, eyeOpen: 0.1, lift: -0.02 };
    case 'sad':
      return { lean: 14, headPitch: 24, lArm: [4, 0, 6], rArm: [4, 0, 6], eyeOpen: 0.6, brow: 22, smile: -0.85, lift: -0.04 + 0.01 * s(u * 1.4) };
    case 'laugh': {
      const shake = s(u * 18);
      return { lean: -10, tilt: 4 * shake, lArm: [26, 34, 72], rArm: [26, 34, 72], happy: 1, smile: 1, mouth: 0.65 + 0.3 * Math.abs(shake), lift: 0.03 * Math.abs(shake) };
    }
    default:
      // talk: hands move with the words.
      return {
        rArm: [20, 24 + 10 * s(u * 1.7), 48 + 22 * s(u * 2.3) * Math.min(1, talking * 3 + 0.3)],
        lArm: [15, 10, 26 + 12 * s(u * 1.9 + 1)],
        headYaw: 7 * s(u * 0.8),
        headRoll: 3 * s(u * 1.1),
        smile: 0.5,
      };
  }
}

function mix(a: Pose, b: Partial<Pose>, k: number): Pose {
  const out = { ...a } as Pose;
  for (const key of Object.keys(b) as Array<keyof Pose>) {
    const bv = b[key]!;
    const av = a[key];
    if (Array.isArray(av)) (out[key] as unknown as number[]) = (av as number[]).map((x, i) => x + ((bv as number[])[i] - x) * k);
    else (out[key] as number) = (av as number) + ((bv as number) - (av as number)) * k;
  }
  return out;
}

/** Springy 0→1 with a little overshoot. */
const spring = (x: number): number => (x >= 1 ? 1 : 1 - Math.exp(-6 * x) * Math.cos(9 * x));

function hash(n: number): number {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
}

function poseAt(f: Pick<CharFrame, 'action' | 'local' | 't' | 'talk'>): Pose {
  const k = spring(Math.max(0, f.local) / 0.45);
  let p = mix(NEUTRAL, actionPose(f.action, f.local, f.talk), Math.min(1.08, k));
  // Breathing, a nod on the words, blinks.
  p.lift += 0.012 * s(f.t * 2.1);
  p.headPitch += f.talk * 4 * s(f.t * 7);
  const slot = Math.floor(f.t / 3.2);
  const blinkAt = slot * 3.2 + 0.4 + hash(slot) * 2.2;
  if (Math.abs(f.t - blinkAt) < 0.07) p = { ...p, eyeOpen: 0.08 };
  return p;
}

// ── Rig ────────────────────────────────────────────────────────────────────
interface Rig {
  root: THREE.Group;
  hips: THREE.Group;
  torso: THREE.Group;
  head: THREE.Group;
  lShoulder: THREE.Group;
  rShoulder: THREE.Group;
  lElbow: THREE.Group;
  rElbow: THREE.Group;
  lLeg: THREE.Group;
  rLeg: THREE.Group;
  eyes: THREE.Mesh[];
  happyEyes: THREE.Mesh[];
  brows: THREE.Mesh[];
  mouthOpen: THREE.Mesh;
  smile: THREE.Mesh;
  antenna: THREE.Mesh;
  body: THREE.Material[];
  limbs: THREE.Material[];
  glow: THREE.MeshBasicMaterial[];
}

function outlineMaterial(width: number): THREE.Material {
  const m = new THREE.MeshBasicMaterial({ color: 0x0b0b10, side: THREE.BackSide });
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>\n  transformed += normalize(normal) * ${width.toFixed(4)};`);
  };
  return m;
}

const SEG = 16;

function buildRig(mat: (color: string) => THREE.Material, ink: THREE.Material): Rig {
  const seg = SEG;
  const body: THREE.Material[] = [];
  const limbs: THREE.Material[] = [];
  const glow: THREE.MeshBasicMaterial[] = [];
  const mk = (geo: THREE.BufferGeometry, mat: THREE.Material, outline = true): THREE.Mesh => {
    const m = new THREE.Mesh(geo, mat);
    if (outline) m.add(new THREE.Mesh(geo, ink));
    return m;
  };
  const bodyMat = mat('#8B5CF6');
  const headMat = mat('#A78BFA');
  const limbMat = mat('#7C3AED');
  body.push(bodyMat, headMat);
  limbs.push(limbMat);
  const bellyMat = mat('#EDE9FE');
  const darkMat = mat('#1A1626');
  const handMat = mat('#F5F3FF');
  const footMat = mat('#2A2340');
  const badgeMat = mat('#FACC15');
  const eyeMat = new THREE.MeshBasicMaterial({ color: '#7DF9E9' });
  const antMat = new THREE.MeshBasicMaterial({ color: '#C084FC' });
  glow.push(eyeMat, antMat);

  const root = new THREE.Group();
  const hips = new THREE.Group();
  hips.position.y = 0.62;
  root.add(hips);

  // Legs and feet.
  const legs = [-1, 1].map((side) => {
    const leg = new THREE.Group();
    leg.position.set(0.2 * side, 0, 0);
    const thigh = mk(new THREE.CapsuleGeometry(0.13, 0.26, Math.max(2, seg / 2), seg), limbMat);
    thigh.position.y = -0.25;
    const foot = mk(new RoundedBoxGeometry(0.3, 0.16, 0.4, Math.max(1, seg / 4), 0.07), footMat);
    foot.position.set(0, -0.54, 0.06);
    leg.add(thigh, foot);
    hips.add(leg);
    return leg;
  });

  const torso = new THREE.Group();
  hips.add(torso);
  const trunk = mk(new THREE.CapsuleGeometry(0.4, 0.36, seg / 2, seg * 1.5), bodyMat);
  trunk.position.y = 0.38;
  // Tummy patch: a thin disc just proud of the body, so its edge stays clean.
  const belly = mk(new THREE.CylinderGeometry(0.25, 0.25, 0.05, seg * 2), bellyMat);
  belly.rotation.x = Math.PI / 2;
  belly.scale.set(1, 1, 1.18);
  belly.position.set(0, 0.3, 0.395);
  const badge = mk(new THREE.CylinderGeometry(0.075, 0.075, 0.04, seg * 1.5), badgeMat);
  badge.rotation.x = Math.PI / 2;
  badge.position.set(0.17, 0.66, 0.36);
  torso.add(trunk, belly, badge);

  const neck = new THREE.Group();
  neck.position.y = 0.95;
  torso.add(neck);
  const head = new THREE.Group();
  head.position.y = 0.04;
  neck.add(head);
  const skull = mk(new RoundedBoxGeometry(1.16, 0.96, 0.96, Math.max(2, seg / 2), 0.3), headMat);
  skull.position.y = 0.48;
  head.add(skull);
  const face = mk(new RoundedBoxGeometry(0.92, 0.62, 0.12, Math.max(1, seg / 4), 0.06), darkMat, false);
  face.position.set(0, 0.46, 0.44);
  head.add(face);
  for (const side of [-1, 1]) {
    const ear = mk(new THREE.CylinderGeometry(0.15, 0.15, 0.12, seg * 1.5), darkMat);
    ear.rotation.z = Math.PI / 2;
    ear.position.set(0.6 * side, 0.46, 0);
    head.add(ear);
  }
  const stalk = mk(new THREE.CylinderGeometry(0.025, 0.03, 0.26, Math.max(5, seg)), darkMat);
  stalk.position.y = 1.07;
  const antenna = new THREE.Mesh(new THREE.SphereGeometry(0.08, seg, seg), antMat);
  antenna.position.y = 1.23;
  head.add(stalk, antenna);

  // Face: glowing eyes on the screen, brows, mouth.
  const fz = 0.505;
  const eyes = [-1, 1].map((side) => {
    const e = new THREE.Mesh(new THREE.SphereGeometry(0.1, seg, seg), eyeMat);
    e.position.set(0.2 * side, 0.53, fz);
    head.add(e);
    return e;
  });
  const happyEyes = [-1, 1].map((side) => {
    const e = new THREE.Mesh(new THREE.TorusGeometry(0.085, 0.026, 6, Math.max(8, seg * 1.5), Math.PI), eyeMat);
    e.position.set(0.2 * side, 0.5, fz);
    e.visible = false;
    head.add(e);
    return e;
  });
  const brows = [-1, 1].map((side) => {
    const b = new THREE.Mesh(new THREE.BoxGeometry(0.19, 0.04, 0.02), eyeMat);
    b.position.set(0.2 * side, 0.69, fz);
    head.add(b);
    return b;
  });
  const mouthOpen = new THREE.Mesh(new THREE.SphereGeometry(0.1, seg, seg), eyeMat);
  mouthOpen.position.set(0, 0.31, fz);
  const smile = new THREE.Mesh(new THREE.TorusGeometry(0.1, 0.024, 6, Math.max(8, seg * 1.5), Math.PI), eyeMat);
  smile.position.set(0, 0.35, fz);
  head.add(mouthOpen, smile);

  // Arms: shoulder → elbow → mitten hand, hanging down -y.
  const arm = (side: number): [THREE.Group, THREE.Group] => {
    const sh = new THREE.Group();
    sh.position.set(0.5 * side, 0.74, 0);
    sh.rotation.order = 'XYZ';
    const upper = mk(new THREE.CapsuleGeometry(0.11, 0.2, Math.max(2, seg / 2), seg), limbMat);
    upper.position.y = -0.19;
    const el = new THREE.Group();
    el.position.y = -0.38;
    const fore = mk(new THREE.CapsuleGeometry(0.1, 0.18, Math.max(2, seg / 2), seg), limbMat);
    fore.position.y = -0.17;
    const hand = mk(new THREE.SphereGeometry(0.155, seg, seg), handMat);
    hand.position.y = -0.4;
    el.add(fore, hand);
    sh.add(upper, el);
    torso.add(sh);
    return [sh, el];
  };
  const [lShoulder, lElbow] = arm(1);
  const [rShoulder, rElbow] = arm(-1);
  return { root, hips, torso, head, lShoulder, rShoulder, lElbow, rElbow, lLeg: legs[1], rLeg: legs[0], eyes, happyEyes, brows, mouthOpen, smile, antenna, body, limbs, glow };
}

function applyPose(r: Rig, p: Pose, talk: number): void {
  r.hips.position.y = 0.62 + p.lift;
  r.torso.rotation.set(p.lean * D, p.twist * D, p.tilt * D);
  r.head.rotation.set(p.headPitch * D, p.headYaw * D, p.headRoll * D);
  const arm = (sh: THREE.Group, el: THREE.Group, a: [number, number, number], side: number): void => {
    sh.rotation.set(-a[1] * D, 0, side * a[0] * D);
    el.rotation.x = -a[2] * D;
  };
  arm(r.lShoulder, r.lElbow, p.lArm, 1);
  arm(r.rShoulder, r.rElbow, p.rArm, -1);
  r.lLeg.rotation.z = p.spread * D;
  r.rLeg.rotation.z = -p.spread * D;
  // Legs stay planted when the body lifts a little; a real jump lifts the feet.
  const happy = p.happy > 0.5;
  r.eyes.forEach((e, i) => {
    e.visible = !happy;
    e.scale.set(0.82 * p.eyeScale, 1.25 * p.eyeScale * Math.max(0.06, p.eyeOpen), 0.32);
    e.position.y = 0.53 + p.eyeUp;
    r.happyEyes[i].visible = happy;
  });
  r.brows.forEach((b, i) => {
    const side = i === 0 ? -1 : 1;
    b.rotation.z = -side * p.brow * D;
    b.position.y = 0.69 + p.browLift + (p.eyeScale - 1) * 0.08;
  });
  const open = Math.max(talk, p.mouth);
  if (open > 0.08) {
    r.mouthOpen.visible = true;
    r.smile.visible = false;
    r.mouthOpen.scale.set(1.25 - 0.35 * open, 0.25 + 0.95 * open, 0.3);
  } else if (Math.abs(p.smile) > 0.15) {
    r.mouthOpen.visible = false;
    r.smile.visible = true;
    r.smile.rotation.z = p.smile > 0 ? Math.PI : 0;
    r.smile.position.y = p.smile > 0 ? 0.35 : 0.27;
    r.smile.scale.set(0.7 + 0.5 * Math.abs(p.smile), 0.5 + 0.6 * Math.abs(p.smile), 1);
  } else {
    r.mouthOpen.visible = true;
    r.smile.visible = false;
    r.mouthOpen.scale.set(1, 0.16, 0.3);
  }
}

// ── Stage ──────────────────────────────────────────────────────────────────
interface Stage {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  rig: Rig;
  /** The picture's size; it only grows. */
  w: number;
  h: number;
}

// One WebGL context for every Kip on the page. Most of what it costs is its picture (four samples a pixel, colour and
// depth), so that is only as big as the biggest Kip shown.
let stage: Stage | null = null;
let users = 0;
let closing: ReturnType<typeof setTimeout> | undefined;
/** Long enough that going into a thread and back does not build him again. */
const KEEP_MS = 20_000;

/** Every Kip holds the stage while he is on the page. Some time after the last one left, its context goes. */
export function holdStage(): () => void {
  users++;
  clearTimeout(closing);
  return () => {
    if (--users) return;
    closing = setTimeout(() => {
      stage?.renderer.dispose();
      stage?.renderer.forceContextLoss();
      stage = null;
    }, KEEP_MS);
  };
}

function toonRamp(): THREE.DataTexture {
  const tex = new THREE.DataTexture(new Uint8Array([90, 175, 255]), 3, 1, THREE.RedFormat);
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.needsUpdate = true;
  return tex;
}

function blobShadow(): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.CircleGeometry(0.75, 20), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.18, depthWrite: false }));
  m.rotation.x = -Math.PI / 2;
  m.position.y = 0.005;
  m.scale.set(1, 0.8, 1);
  return m;
}

function buildStage(): Stage {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(32, 9 / 16, 0.1, 200);
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  const ramp = toonRamp();
  const rig = buildRig((color) => new THREE.MeshToonMaterial({ color, gradientMap: ramp }), outlineMaterial(0.028));
  const key = new THREE.DirectionalLight(0xffffff, 2.6);
  key.position.set(-2.5, 4, 5);
  scene.add(rig.root, blobShadow(), key, new THREE.AmbientLight(0xffffff, 1.1));
  return { renderer, scene, camera, rig, w: 0, h: 0 };
}

// ── Frame ──────────────────────────────────────────────────────────────────
/** Draws him over the whole of a 9:16 canvas. */
export function drawCharacter(to: CanvasRenderingContext2D, f: CharFrame): void {
  const { width: w, height: h } = to.canvas;
  const st = (stage ??= buildStage());
  const { rig, camera, renderer, scene } = st;
  if (w > st.w || h > st.h) renderer.setSize((st.w = Math.max(w, st.w)), (st.h = Math.max(h, st.h)), false);
  const pose = poseAt(f);
  if (f.look) {
    pose.headYaw += 18 * f.look.x;
    pose.headPitch += 10 * f.look.y;
  }
  applyPose(rig, pose, f.talk);
  // The eyes move on his screen face toward what he looks at.
  const lx = f.look ? f.look.x : 0;
  const ly = f.look ? f.look.y : 0;
  rig.eyes.forEach((e) => {
    const home = (e.userData.home ??= { x: e.position.x }) as { x: number };
    e.position.x = home.x + 0.045 * lx;
    e.position.y -= 0.035 * ly;
  });
  rig.happyEyes.forEach((e) => {
    const home = (e.userData.home ??= { x: e.position.x, y: e.position.y }) as { x: number; y: number };
    e.position.set(home.x + 0.045 * lx, home.y - 0.035 * ly, e.position.z);
  });
  // The brand colour: body as given, head a little lighter, limbs a little darker.
  const base = new THREE.Color(f.color);
  (rig.body[0] as THREE.MeshToonMaterial).color.copy(base);
  (rig.body[1] as THREE.MeshToonMaterial).color.copy(base).lerp(new THREE.Color('#ffffff'), 0.22);
  (rig.limbs[0] as THREE.MeshToonMaterial).color.copy(base).multiplyScalar(0.82);
  rig.glow[1].color.set(f.accent);
  rig.antenna.position.y = 1.23 + 0.03 * s(f.t * 3);

  // Camera: wide shows the whole body, close is head and shoulders. It drifts and pushes in a little.
  const visible = 5.6 - 2.2 * f.zoom;
  const focusY = 1.2 + 0.8 * f.zoom;
  const push = 1 - 0.06 * Math.min(1, f.local / 4);
  const dist = ((visible / 2) / Math.tan((camera.fov * D) / 2)) * push;
  const orbit = 0.06 * s(f.t * 0.35);
  camera.position.set(Math.sin(orbit) * dist, focusY + 0.25, Math.cos(orbit) * dist);
  camera.lookAt(0, focusY, 0);
  // His middle stands about two thirds down the picture.
  camera.setViewOffset(w, h, 0, -0.16 * h, w, h);
  renderer.setViewport(0, 0, w, h);
  renderer.render(scene, camera);
  to.clearRect(0, 0, w, h);
  // WebGL counts from the bottom: a smaller picture sits in the lower left corner.
  to.drawImage(renderer.domElement, 0, st.h - h, w, h, 0, 0, w, h);
}
