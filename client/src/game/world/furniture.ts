/**
 * Procedural furniture models. Static parts are merged through the MeshBuilder; the moving
 * parts of containers (drawers, cupboard doors, lids) are separate animated objects.
 */
import * as THREE from 'three';
import { Rng, furnSpec, type Container, type Furniture, type HideKind, type Level } from '@nower/shared';
import { MeshBuilder, pk, resolveMat } from './MeshBuilder';

const ROT_ANGLE = [0, Math.PI / 2, Math.PI, -Math.PI / 2];

const BRASS = pk(0x8a6a2a, 0.35, 0.8);
const IRON = pk(0x222222, 0.5, 0.7);
const DARK = pk(0x0a0806, 1);
const BLACK_LACQUER = pk(0x080706, 0.25, 0.1);
const CREAM = pk(0xcbbf9f, 0.6);
const BOOK_COLORS = [0x3a1010, 0x10203a, 0x1e3018, 0x3a2a10, 0x2a1a2a, 0x403a30, 0x201810];

interface P {
  box(mat: string, x: number, y: number, z: number, sx: number, sy: number, sz: number, ry?: number): void;
  cyl(mat: string, x: number, y: number, z: number, r0: number, r1: number, h: number, seg?: number, rx?: number, rz?: number): void;
  sphere(mat: string, x: number, y: number, z: number, r: number, sy?: number, seg?: number): void;
  torus(mat: string, x: number, y: number, z: number, r: number, tube: number, rx?: number): void;
  w: number;
  d: number;
  t: string;
  rng: Rng;
  zone: string;
}

/**
 * Geometry of the (single) drawer of each drawer-furniture type, shared by the static carcass
 * builders (which leave a real opening + dark cavity) and the animated drawer assembly, so the
 * front always sits flush in its opening. `frontZ` is the local z of the carcass front face.
 */
export interface DrawerLayout {
  y: number;
  frontZ: number;
  dw: number;
  fh: number;
  trayD: number;
}

export function drawerLayout(t: string): DrawerLayout {
  switch (t) {
    case 'nightstand':
      return { y: 0.42, frontZ: 0.245, dw: 0.52, fh: 0.19, trayD: 0.44 };
    case 'desk':
      return { y: 0.62, frontZ: 0.345, dw: 0.96, fh: 0.18, trayD: 0.52 };
    case 'toolchest':
      return { y: 0.82, frontZ: 0.295, dw: 0.72, fh: 0.2, trayD: 0.5 };
    default: // dresser
      return { y: 0.7, frontZ: 0.335, dw: 1.74, fh: 0.24, trayD: 0.52 };
  }
}

export interface ContainerView {
  index: number;
  kind: Container['kind'];
  part: THREE.Object3D;
  target: number;
  t: number;
  update(dt: number): void;
}

/**
 * A hiding place as seen from inside: where the hidden player's camera sits (inside the hollow
 * furniture, behind the door gap / louvres / under the frame), how far it may turn, and the
 * animated door leaves (ajar for the occupant, flung open when the Nower checks it).
 */
export interface HideView {
  index: number;
  kind: HideKind;
  cam: THREE.Vector3;
  yaw: number;
  yawRange: number;
  pitchRange: [number, number];
  fov: number;
  leaves: { pivot: THREE.Object3D; sign: number; angle: number; target: number; ajar: number }[];
  searchedUntil: number;
  occupiedByMe: boolean;
  update(dt: number, now: number): void;
}

const HIDE_CAM: Record<HideKind, { pos: [number, number, number]; yawRange: number; pitch: [number, number]; fov: number }> = {
  wardrobe: { pos: [0, 1.55, 0.27], yawRange: 0.55, pitch: [-0.35, 0.3], fov: 62 },
  locker: { pos: [0.03, 1.55, 0.2], yawRange: 0.5, pitch: [-0.3, 0.25], fov: 62 },
  bed: { pos: [0, 0.17, 0.45], yawRange: 1.05, pitch: [-0.3, 0.22], fov: 70 },
  niche: { pos: [0, 1.25, -0.08], yawRange: 0.8, pitch: [-0.35, 0.35], fov: 66 },
};

function hideView(level: Level, fu: Furniture, world: THREE.Matrix4, zone: string): { view: HideView; holder: THREE.Object3D } {
  const h = level.hides[fu.hide!];
  const cfg = HIDE_CAM[h.kind];
  const holder = new THREE.Group();
  holder.matrixAutoUpdate = false;
  holder.matrix.copy(world);
  const leaves: HideView['leaves'] = [];
  const wood = resolveMat(h.kind === 'locker' && !(zone === 'mansion' || zone === 'attic') ? 'rust' : 'wood_dark');
  const brass = resolveMat(BRASS);
  const piece = (parent: THREE.Object3D, w: number, hgt: number, d: number, x: number, y: number, z: number, mat = wood) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, hgt, d), mat);
    m.position.set(x, y, z);
    m.castShadow = true;
    m.receiveShadow = true;
    parent.add(m);
    return m;
  };
  if (h.kind === 'wardrobe') {
    // two leaves hinged at the outer edges, 4 cm apart in the middle
    for (const side of [-1, 1]) {
      const pivot = new THREE.Group();
      pivot.position.set(side * 0.93, 0, 0.375);
      const w = 0.905;
      const cx = -side * (w / 2);
      piece(pivot, w, 1.95, 0.03, cx, 1.075, 0);
      piece(pivot, w * 0.72, 0.7, 0.012, cx, 0.6, 0.02, resolveMat('trim'));
      piece(pivot, w * 0.72, 0.7, 0.012, cx, 1.55, 0.02, resolveMat('trim'));
      piece(pivot, 0.025, 0.12, 0.03, -side * (w - 0.06), 1.12, 0.03, brass);
      holder.add(pivot);
      leaves.push({ pivot, sign: side, angle: 0, target: 0, ajar: side > 0 ? 0.36 : 0.06 });
    }
  } else if (h.kind === 'locker') {
    // one door with a louvred vent at eye height: slats with real gaps between them
    const pivot = new THREE.Group();
    pivot.position.set(-0.43, 0, 0.375);
    const w = 0.85;
    piece(pivot, w, 1.32, 0.03, w / 2, 0.68, 0);
    piece(pivot, w, 0.2, 0.03, w / 2, 1.9, 0);
    piece(pivot, 0.1, 0.48, 0.03, 0.05, 1.56, 0);
    piece(pivot, 0.1, 0.48, 0.03, w - 0.05, 1.56, 0);
    for (let i = 0; i < 5; i++) piece(pivot, w - 0.2, 0.025, 0.05, w / 2, 1.36 + i * 0.1, 0.005, wood).rotation.x = -0.35;
    piece(pivot, 0.025, 0.12, 0.03, w - 0.1, 1.0, 0.03, brass);
    holder.add(pivot);
    leaves.push({ pivot, sign: -1, angle: 0, target: 0, ajar: 0.05 });
  }
  const view: HideView = {
    index: h.index,
    kind: h.kind,
    cam: new THREE.Vector3(...cfg.pos).applyMatrix4(world),
    yaw: h.yaw,
    yawRange: cfg.yawRange,
    pitchRange: cfg.pitch,
    fov: cfg.fov,
    leaves,
    searchedUntil: 0,
    occupiedByMe: false,
    update(dt, now) {
      const searched = now < this.searchedUntil;
      for (const l of this.leaves) {
        l.target = searched ? 1.55 : this.occupiedByMe ? l.ajar : 0;
        const k = Math.min(1, dt * (searched ? 9 : 4));
        l.angle += (l.target - l.angle) * k;
        // left leaf extends +x from its hinge, right leaf -x: both swing outwards (+z)
        l.pivot.rotation.y = l.sign > 0 ? l.angle : -l.angle;
      }
    },
  };
  return { view, holder };
}

export function buildFurniture(level: Level, mb: MeshBuilder): { containers: ContainerView[]; hides: HideView[]; dynamic: THREE.Group } {
  const dynamic = new THREE.Group();
  const containers: ContainerView[] = [];
  const hides: HideView[] = [];
  for (const fu of level.furniture) {
    const spec = furnSpec(fu.t);
    const base = level.floors[fu.f].base;
    const world = new THREE.Matrix4().makeRotationY(ROT_ANGLE[fu.rot]).setPosition(fu.center[0], base, fu.center[2]);
    const tmp = new THREE.Matrix4();
    const zone = fu.room >= 0 ? level.rooms[fu.room].spec.zone : 'basement';
    const p: P = {
      w: spec.w,
      d: spec.d,
      t: fu.t,
      rng: new Rng(fu.index * 7919 + 13),
      zone,
      box: (mat, x, y, z, sx, sy, sz, ry = 0) => {
        tmp.makeRotationY(ry).setPosition(x, y, z);
        mb.boxM(mat, fu.f, world.clone().multiply(tmp), sx, sy, sz);
      },
      cyl: (mat, x, y, z, r0, r1, h, seg = 12, rx = 0, rz = 0) => {
        const g = new THREE.CylinderGeometry(r0, r1, h, seg);
        tmp.makeRotationFromEuler(new THREE.Euler(rx, 0, rz)).setPosition(x, y, z);
        mb.geom(mat, fu.f, g, world.clone().multiply(tmp));
        g.dispose();
      },
      sphere: (mat, x, y, z, r, sy = 1, seg = 10) => {
        const g = new THREE.SphereGeometry(r, seg, Math.max(6, seg - 2));
        tmp.makeScale(1, sy, 1).setPosition(x, y, z);
        mb.geom(mat, fu.f, g, world.clone().multiply(tmp));
        g.dispose();
      },
      torus: (mat, x, y, z, r, tube, rx = Math.PI / 2) => {
        const g = new THREE.TorusGeometry(r, tube, 6, 16);
        tmp.makeRotationX(rx).setPosition(x, y, z);
        mb.geom(mat, fu.f, g, world.clone().multiply(tmp));
        g.dispose();
      },
    };
    const builder = BUILDERS[fu.t];
    builder?.(p);
    if (fu.hide !== undefined) {
      const { view, holder } = hideView(level, fu, world, zone);
      if (view.leaves.length) dynamic.add(holder);
      holder.updateMatrixWorld(true);
      hides.push(view);
    }
    if (fu.container !== undefined) {
      const c = level.containers[fu.container];
      const view = containerPart(c, fu, spec.w, spec.d, spec.h, world, zone);
      dynamic.add(view.part.parent ?? view.part);
      containers.push(view);
    }
  }
  hides.sort((a, b) => a.index - b.index);
  return { containers, hides, dynamic };
}

/** Moving part of a container in local furniture space. */
function containerPart(c: Container, fu: Furniture, w: number, d: number, h: number, world: THREE.Matrix4, zone: string): ContainerView {
  const holder = new THREE.Group();
  holder.matrixAutoUpdate = false;
  holder.matrix.copy(world);
  const wood = resolveMat(zone === 'basement' || zone === 'garage' || zone === 'sewer' ? 'metal' : 'trim');
  const part = new THREE.Group();
  let update: (t: number) => void;
  if (c.kind === 'drawer') {
    // A proper drawer assembly: framed raised-panel front with a bail/bar handle, a shadow gap
    // behind it, and a hollow tray (bottom, sides, back, inner front, rim rails, metal slides
    // with rollers) that slides out of the dark cavity left in the carcass.
    const L = drawerLayout(fu.t);
    const { dw, fh, trayD } = L;
    const isMetal = fu.t === 'toolchest' || zone === 'basement' || zone === 'garage' || zone === 'sewer';
    const frontMat = resolveMat(isMetal ? pk(0x6e1c11, 0.45, 0.45) : 'wood_dark');
    const panelMat = resolveMat(isMetal ? pk(0x7d2617, 0.5, 0.4) : 'trim');
    const frameMat = resolveMat(isMetal ? pk(0x3d0d07, 0.6, 0.3) : 'wood_rough');
    const trayMat = resolveMat('wood_rough');
    const trayDark = resolveMat('trim');
    const slideMat = resolveMat(pk(0x2e3033, 0.35, 0.75));
    const brassM = resolveMat(BRASS);
    const add = (geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z);
      m.rotation.set(rx, ry, rz);
      m.castShadow = true;
      m.receiveShadow = true;
      part.add(m);
      return m;
    };
    // shadow gap behind the front, then the slab and its raised panel with a bevel frame
    add(new THREE.BoxGeometry(dw + 0.02, fh + 0.02, 0.012), resolveMat(DARK), 0, 0, -0.024);
    add(new THREE.BoxGeometry(dw, fh, 0.036), frontMat, 0, 0, 0);
    add(new THREE.BoxGeometry(dw - 0.17, fh - 0.09, 0.02), panelMat, 0, 0, 0.026);
    const fy = fh / 2 - 0.055;
    const fx2 = dw / 2 - 0.065;
    add(new THREE.BoxGeometry(dw - 0.11, 0.022, 0.014), frameMat, 0, fy, 0.032);
    add(new THREE.BoxGeometry(dw - 0.11, 0.022, 0.014), frameMat, 0, -fy, 0.032);
    add(new THREE.BoxGeometry(0.022, fh - 0.11, 0.014), frameMat, -fx2, 0, 0.032);
    add(new THREE.BoxGeometry(0.022, fh - 0.11, 0.014), frameMat, fx2, 0, 0.032);
    // keyhole escutcheon above the handle
    add(new THREE.CylinderGeometry(0.011, 0.011, 0.006, 10), brassM, 0, fh * 0.24, 0.039, Math.PI / 2);
    add(new THREE.CylinderGeometry(0.005, 0.005, 0.008, 8), resolveMat(DARK), 0, fh * 0.24, 0.041, Math.PI / 2);
    if (isMetal) {
      // label holder + long pull bar (toolchest style)
      add(new THREE.BoxGeometry(dw * 0.34, 0.05, 0.008), brassM, 0, 0.014, 0.04);
      add(new THREE.BoxGeometry(dw * 0.3, 0.032, 0.01), resolveMat(DARK), 0, 0.014, 0.041);
      for (const sx of [-1, 1]) add(new THREE.BoxGeometry(0.03, 0.045, 0.032), slideMat, sx * dw * 0.26, -0.055, 0.048);
      add(new THREE.CylinderGeometry(0.011, 0.011, dw * 0.58, 10), brassM, 0, -0.055, 0.064, 0, 0, Math.PI / 2);
    } else {
      // brass bail pull: two mounts, a bar, and the hanging loop with a drop pendant
      for (const sx of [-1, 1]) add(new THREE.CylinderGeometry(0.011, 0.013, 0.026, 8), brassM, sx * 0.11, 0.005, 0.046, Math.PI / 2);
      add(new THREE.CylinderGeometry(0.0085, 0.0085, 0.26, 8), brassM, 0, 0.005, 0.062, 0, 0, Math.PI / 2);
      add(new THREE.TorusGeometry(0.075, 0.0075, 6, 18, Math.PI), brassM, 0, 0.005, 0.062, 0, 0, Math.PI);
      add(new THREE.SphereGeometry(0.011, 8, 6), brassM, 0, -0.072, 0.062);
    }
    // hollow tray behind the front
    const tz = -0.03 - trayD / 2;
    const bottomY = -fh / 2 + 0.05;
    const sideH = fh - 0.08;
    const sideY = bottomY + 0.01 + sideH / 2;
    add(new THREE.BoxGeometry(dw - 0.04, 0.02, trayD), trayMat, 0, bottomY, tz);
    for (const sx of [-1, 1]) {
      add(new THREE.BoxGeometry(0.018, sideH, trayD), trayDark, sx * (dw / 2 - 0.045), sideY, tz);
      add(new THREE.BoxGeometry(0.034, 0.016, trayD), frameMat, sx * (dw / 2 - 0.045), sideY + sideH / 2 + 0.004, tz);
      // metal slide + rear roller, revealed as the drawer opens
      add(new THREE.BoxGeometry(0.014, 0.028, trayD + 0.04), slideMat, sx * (dw / 2 - 0.018), -0.01, tz + 0.01);
      add(new THREE.CylinderGeometry(0.016, 0.016, 0.012, 10), slideMat, sx * (dw / 2 - 0.018), -0.01, -0.03 - trayD + 0.03, 0, 0, Math.PI / 2);
    }
    add(new THREE.BoxGeometry(dw - 0.07, sideH, 0.018), trayDark, 0, sideY, -0.03 - trayD + 0.009);
    add(new THREE.BoxGeometry(dw - 0.07, sideH, 0.016), trayDark, 0, sideY, -0.042);
    if (dw > 1.1) add(new THREE.BoxGeometry(0.014, sideH - 0.02, trayD - 0.05), trayDark, 0, sideY, tz);
    part.position.set(0, L.y, L.frontZ);
    const z0 = part.position.z;
    update = (t) => (part.position.z = z0 + t * 0.42);
  } else if (c.kind === 'chest') {
    const lid = new THREE.Mesh(new THREE.BoxGeometry(w * 0.92, 0.08, d * 0.8), resolveMat(fu.t === 'toychest' ? 'trim' : 'leather'));
    lid.position.set(0, 0.04, d * 0.4);
    part.add(lid);
    part.position.set(0, h - 0.02, -d * 0.4);
    update = (t) => (part.rotation.x = -t * 1.6);
  } else {
    // cupboard / fridge door hinged on the left
    const dw = c.kind === 'fridge' ? 0.8 : Math.min(w * 0.45, 0.9);
    const dh = c.kind === 'fridge' ? 1.75 : h * 0.75;
    const door = new THREE.Mesh(new THREE.BoxGeometry(dw, dh, 0.04), c.kind === 'fridge' ? resolveMat('porcelain') : wood);
    door.position.set(dw / 2, dh / 2, 0);
    const handle = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.12, 0.04), resolveMat(BRASS));
    handle.position.set(dw - 0.08, dh * 0.6, 0.03);
    part.add(door, handle);
    part.position.set(-dw / 2 - (c.kind === 'fridge' ? 0 : 0.02), c.kind === 'fridge' ? 0.1 : 0.06, d / 2 + 0.01);
    update = (t) => (part.rotation.y = -t * 1.75);
  }
  holder.add(part);
  holder.updateMatrixWorld(true);
  const view: ContainerView = {
    index: c.index,
    kind: c.kind,
    part,
    target: 0,
    t: 0,
    update(dt) {
      if (this.t === this.target) return;
      this.t += Math.sign(this.target - this.t) * Math.min(Math.abs(this.target - this.t), dt * 3.5);
      update(this.t);
    },
  };
  return view;
}

const BUILDERS: Record<string, (p: P) => void> = {
  bed: (p) => {
    // raised on legs with an open foot end, so the space underneath is a usable hiding view
    const W = 1.9;
    const L = 1.95;
    for (const [x, z] of [
      [-W / 2 + 0.05, -L / 2 + 0.05],
      [W / 2 - 0.05, -L / 2 + 0.05],
      [-W / 2 + 0.05, L / 2 - 0.05],
      [W / 2 - 0.05, L / 2 - 0.05],
    ])
      p.box('trim', x, 0.21, z, 0.08, 0.42, 0.08);
    p.box('trim', 0, 0.42, 0, W, 0.12, L);
    // slats seen from underneath
    for (let i = 0; i < 6; i++) p.box('wood_rough', 0, 0.355, -L / 2 + 0.2 + i * 0.31, W - 0.1, 0.02, 0.08);
    p.box('trim', 0, 0.88, -L / 2 + 0.04, W, 1.05, 0.08);
    // the footboard is a rail above the frame: open below it
    p.box('trim', 0, 0.62, L / 2 - 0.04, W, 0.28, 0.06);
    p.box('sheet', 0, 0.58, 0.02, W - 0.1, 0.2, L - 0.12);
    p.box('sheet', -0.45, 0.74, -L / 2 + 0.3, 0.7, 0.14, 0.35);
    p.box('sheet', 0.45, 0.74, -L / 2 + 0.3, 0.7, 0.14, 0.35);
    p.box(p.rng.chance(0.5) ? 'fabric' : 'fabric_green', 0, 0.7, 0.35, W - 0.05, 0.06, L * 0.6);
    // the blanket hangs over the sides but stops above the frame's underside
    p.box('fabric', -W / 2 + 0.01, 0.55, 0.35, 0.03, 0.3, L * 0.6);
    p.box('fabric', W / 2 - 0.01, 0.55, 0.35, 0.03, 0.3, L * 0.6);
  },
  wardrobe: (p) => {
    // hollow carcass (the doors are animated separately); a camera inside sees real inner faces
    p.box('trim', 0, 1.1, -0.43, 1.9, 2.2, 0.04);
    p.box('trim', -0.93, 1.1, -0.04, 0.04, 2.2, 0.82);
    p.box('trim', 0.93, 1.1, -0.04, 0.04, 2.2, 0.82);
    p.box('trim', 0, 2.18, -0.04, 1.9, 0.04, 0.82);
    p.box('trim', 0, 2.25, -0.04, 2.0, 0.1, 0.9);
    p.box('trim', 0, 0.05, -0.04, 1.86, 0.1, 0.82);
    p.cyl(pk(0x5a4a30, 0.4, 0.7), 0, 1.95, -0.12, 0.015, 0.015, 1.8, 6, 0, Math.PI / 2);
    // old coats hanging at the sides, leaving room in the middle
    p.box('fabric', -0.62, 1.38, -0.12, 0.42, 1.1, 0.12);
    p.box('fabric_green', 0.66, 1.42, -0.14, 0.36, 1.0, 0.1);
  },
  locker: (p) => {
    const m = p.zone === 'mansion' || p.zone === 'attic' ? 'trim' : 'metal';
    p.box(m, 0, 1.0, -0.43, 0.9, 2.0, 0.04);
    p.box(m, -0.43, 1.0, -0.04, 0.04, 2.0, 0.8);
    p.box(m, 0.43, 1.0, -0.04, 0.04, 2.0, 0.8);
    p.box(m, 0, 1.98, -0.04, 0.9, 0.04, 0.8);
    p.box(m, 0, 0.04, -0.04, 0.86, 0.08, 0.8);
  },
  dresser: (p) => {
    // hollow carcass: the real drawer (see drawerLayout) slides out of the upper opening;
    // below it are two static framed cupboard fronts
    const L = drawerLayout('dresser');
    p.box('trim', 0, 0.05, -0.03, 1.9, 0.1, 0.72); // plinth
    for (const sx of [-1, 1]) p.box('trim', sx * 0.925, 0.52, -0.03, 0.05, 0.84, 0.72);
    p.box('trim', 0, 0.52, -0.37, 1.8, 0.84, 0.04); // back
    p.box('wood_dark', 0, 0.13, -0.03, 1.8, 0.04, 0.68); // bottom shelf
    p.box('wood_dark', 0, 0.96, -0.03, 1.96, 0.05, 0.78); // top slab
    p.box('wood_dark', 0, 0.885, 0.315, 1.8, 0.11, 0.03); // rail above the drawer
    p.box('wood_dark', 0, L.y - L.fh / 2 - 0.025, 0.315, 1.8, 0.05, 0.03); // rail below it
    p.box(DARK, 0, L.y, L.frontZ - 0.28, L.dw + 0.1, L.fh + 0.06, 0.52); // dark cavity
    for (const sx of [-1, 1]) {
      p.box('trim', sx * 0.44, 0.32, 0.325, 0.82, 0.38, 0.02);
      p.box('wood_dark', sx * 0.44, 0.32, 0.337, 0.62, 0.24, 0.012);
      p.sphere(BRASS, -sx * 0.08, 0.32, 0.35, 0.018);
    }
    p.box('trim', 0, 0.32, 0.322, 0.07, 0.42, 0.025); // center stile between the cupboard fronts
    // dressing mirror on a backing board rising from the back of the carcass
    p.box('trim', 0, 1.45, -0.375, 1.3, 1.02, 0.03);
    p.box(pk(0x141a20, 0.55, 0.15), 0, 1.45, -0.345, 1.16, 0.88, 0.02);
  },
  nightstand: (p) => {
    const L = drawerLayout('nightstand');
    p.box('trim', 0, 0.04, -0.04, 0.62, 0.08, 0.56); // plinth
    for (const sx of [-1, 1]) p.box('trim', sx * 0.285, 0.33, -0.04, 0.05, 0.5, 0.56);
    p.box('trim', 0, 0.33, -0.3, 0.52, 0.5, 0.04); // back
    p.box('wood_dark', 0, 0.6, -0.04, 0.66, 0.045, 0.62); // top
    p.box('wood_dark', 0, 0.548, 0.225, 0.52, 0.07, 0.03); // rail above the drawer
    p.box('wood_dark', 0, L.y - L.fh / 2 - 0.02, 0.225, 0.52, 0.04, 0.03); // rail below it
    p.box(DARK, 0, L.y, L.frontZ - 0.25, L.dw + 0.08, L.fh + 0.05, 0.46); // dark cavity
    p.box('trim', 0, 0.17, 0.225, 0.48, 0.22, 0.025); // static lower front
    p.box('wood_dark', 0, 0.17, 0.24, 0.34, 0.12, 0.012);
    p.cyl(BRASS, -0.15, 0.68, -0.1, 0.05, 0.07, 0.12);
    p.cyl(CREAM, -0.15, 0.82, -0.1, 0.08, 0.13, 0.16);
  },
  desk: (p) => {
    // top, panel legs and a drawer housing under the top (the drawer front sits in it);
    // the pedestal on the right keeps its own static front
    const L = drawerLayout('desk');
    p.box('wood_dark', 0, 0.76, -0.05, 1.9, 0.05, 0.8);
    for (const x of [-0.9, 0.9]) p.box('trim', x, 0.38, -0.04, 0.08, 0.76, 0.78);
    p.box('trim', 0, 0.45, -0.39, 1.72, 0.55, 0.04); // back modesty panel
    for (const sx of [-1, 1]) p.box('trim', sx * 0.52, 0.62, -0.05, 0.04, 0.24, 0.62); // drawer hangers
    p.box('wood_dark', 0, L.y - L.fh / 2 - 0.02, 0.325, 1.0, 0.05, 0.03); // rail below the drawer
    p.box(DARK, 0, L.y, L.frontZ - 0.28, L.dw + 0.08, L.fh + 0.05, 0.52); // dark cavity
    p.box('trim', 0.55, 0.45, -0.1, 0.65, 0.5, 0.6); // pedestal
    p.box('wood_dark', 0.55, 0.45, 0.205, 0.55, 0.42, 0.02);
    p.box('trim', 0.55, 0.45, 0.217, 0.4, 0.28, 0.012);
    p.box('paper', -0.3, 0.79, 0.05, 0.4, 0.01, 0.3, 0.2);
    p.box('paper', -0.5, 0.795, -0.1, 0.3, 0.01, 0.4, -0.3);
    p.cyl(IRON, 0.7, 0.85, -0.25, 0.06, 0.08, 0.16);
  },
  table: (p) => {
    p.box('wood_dark', 0, 0.76, 0, 1.9, 0.05, 0.9);
    for (const [x, z] of [
      [-0.85, -0.38],
      [0.85, -0.38],
      [-0.85, 0.38],
      [0.85, 0.38],
    ])
      p.box('trim', x, 0.37, z, 0.07, 0.74, 0.07);
    if (p.rng.chance(0.5)) p.box('sheet', 0, 0.79, 0, 1.2, 0.01, 0.95);
  },
  bigtable: (p) => {
    p.box('wood_dark', 0, 0.76, 0, 3.8, 0.07, 1.7);
    for (const x of [-1.7, 0, 1.7])
      for (const z of [-0.7, 0.7]) p.box('trim', x, 0.37, z, 0.09, 0.74, 0.09);
    p.box('sheet', 0, 0.8, 0, 3.2, 0.01, 1.1);
    for (const x of [-1.2, -0.4, 0.4, 1.2]) {
      p.cyl(CREAM, x, 0.82, -0.45, 0.13, 0.13, 0.02, 14);
      p.cyl(CREAM, x, 0.82, 0.45, 0.13, 0.13, 0.02, 14);
    }
    p.cyl(BRASS, 0, 0.95, 0, 0.03, 0.08, 0.3);
    for (const dx of [-0.15, 0, 0.15]) p.cyl(CREAM, dx, 1.15, 0, 0.015, 0.015, 0.16);
  },
  sidetable: (p) => {
    p.box('wood_dark', 0, 0.74, -0.04, 0.92, 0.04, 0.8);
    for (const [x, z] of [
      [-0.41, -0.39],
      [0.41, -0.39],
      [-0.41, 0.31],
      [0.41, 0.31],
    ])
      p.box('trim', x, 0.36, z, 0.05, 0.72, 0.05);
    p.box('trim', 0, 0.62, -0.04, 0.86, 0.1, 0.74);
    if (p.rng.chance(0.5)) {
      p.cyl(pk(0x30402a, 0.4), 0.2, 0.86, -0.15, 0.05, 0.08, 0.22);
      p.sphere(DARK, 0.2, 1.02, -0.15, 0.08, 0.6);
    }
  },
  chair: (p) => {
    // a high-backed chair that fills its cell (the whole cell blocks movement)
    p.box('trim', 0, 0.45, 0, 0.62, 0.05, 0.62);
    for (const [x, z] of [
      [-0.28, -0.28],
      [0.28, -0.28],
      [-0.28, 0.28],
      [0.28, 0.28],
    ])
      p.box('trim', x, 0.22, z, 0.05, 0.45, 0.05);
    p.box('trim', 0, 0.85, -0.29, 0.62, 0.8, 0.05, 0.0);
    p.box('fabric', 0, 0.49, 0, 0.58, 0.05, 0.58);
  },
  armchair: (p) => {
    p.box('fabric', 0, 0.25, 0, 0.85, 0.5, 0.8);
    p.box('fabric', 0, 0.75, -0.3, 0.85, 0.7, 0.2);
    p.box('fabric', -0.38, 0.55, 0, 0.12, 0.3, 0.75);
    p.box('fabric', 0.38, 0.55, 0, 0.12, 0.3, 0.75);
  },
  sofa: (p) => {
    p.box('fabric', 0, 0.25, 0, 2.8, 0.5, 0.85);
    p.box('fabric', 0, 0.7, -0.33, 2.8, 0.6, 0.2);
    p.box('fabric', -1.35, 0.55, 0, 0.15, 0.3, 0.8);
    p.box('fabric', 1.35, 0.55, 0, 0.15, 0.3, 0.8);
    if (p.rng.chance(0.6)) p.box('sheet', 0.3, 0.75, 0, 2.2, 0.08, 0.8, 0.05);
  },
  bench: (p) => {
    const m = p.zone === 'garden' ? 'stone' : 'trim';
    p.box(m, 0, 0.45, 0, 1.8, 0.08, 0.45);
    p.box(m, -0.75, 0.22, 0, 0.12, 0.44, 0.4);
    p.box(m, 0.75, 0.22, 0, 0.12, 0.44, 0.4);
  },
  bookshelf: (p) => {
    p.box('trim', 0, 1.15, -0.32, 1.9, 2.3, 0.04);
    p.box('trim', -0.93, 1.15, -0.12, 0.04, 2.3, 0.45);
    p.box('trim', 0.93, 1.15, -0.12, 0.04, 2.3, 0.45);
    for (let i = 0; i < 6; i++) {
      const y = 0.05 + i * 0.45;
      p.box('trim', 0, y, -0.12, 1.86, 0.04, 0.45);
      if (i === 5) continue;
      let x = -0.9;
      while (x < 0.86) {
        const bw = 0.04 + p.rng.next() * 0.05;
        const bh = 0.25 + p.rng.next() * 0.13;
        if (p.rng.chance(0.08)) {
          x += 0.12;
          continue;
        }
        const tilt = p.rng.chance(0.1) ? 0.3 : 0;
        p.box(pk(p.rng.pick(BOOK_COLORS), 0.9), x + bw / 2, y + 0.02 + bh / 2, -0.15, bw, bh, 0.28, tilt);
        x += bw + 0.003;
      }
    }
  },
  trophycase: (p) => {
    p.box('trim', 0, 1.0, -0.1, 1.9, 2.0, 0.55);
    p.box('glass_window', 0, 1.1, 0.19, 1.8, 1.6, 0.02);
    for (let i = 0; i < 3; i++) {
      p.sphere(CREAM, -0.5 + i * 0.5, 1.4, -0.1, 0.09, 1.2);
      p.box(DARK, -0.5 + i * 0.5, 1.4, -0.02, 0.06, 0.03, 0.02);
    }
    p.box(BRASS, 0.2, 0.75, -0.1, 0.2, 0.25, 0.1);
  },
  fireplace: (p) => {
    p.box('stone', 0, 0.7, -0.15, 2.8, 1.4, 0.7);
    p.box(DARK, 0, 0.5, 0.18, 1.3, 0.9, 0.06);
    p.box('trim', 0, 1.45, -0.1, 3.0, 0.08, 0.8);
    p.box(pk(0x3a1206, 1, 0, 0.6), 0, 0.12, 0.05, 0.9, 0.06, 0.4);
    p.cyl(BRASS, -1.1, 1.62, -0.2, 0.04, 0.06, 0.25);
    p.cyl(BRASS, 1.1, 1.62, -0.2, 0.04, 0.06, 0.25);
  },
  piano: (p) => {
    p.box(BLACK_LACQUER, 0, 0.75, -0.55, 1.9, 1.3, 0.75);
    p.box(BLACK_LACQUER, 0, 0.72, 0.0, 1.9, 0.08, 0.5);
    p.box(CREAM, 0, 0.77, 0.05, 1.7, 0.03, 0.18);
    for (let i = 0; i < 24; i++) p.box(DARK, -0.8 + i * 0.07, 0.8, 0.0, 0.03, 0.03, 0.1);
    for (const x of [-0.85, 0.85]) p.box(BLACK_LACQUER, x, 0.35, 0.1, 0.08, 0.7, 0.08);
    p.box('trim', 0, 0.25, 0.65, 0.9, 0.5, 0.4);
  },
  gclock: (p) => {
    p.box('trim', 0, 1.1, -0.1, 0.5, 2.2, 0.38);
    p.box('trim', 0, 2.2, -0.1, 0.58, 0.12, 0.44);
    p.cyl(CREAM, 0, 1.78, 0.1, 0.17, 0.17, 0.02, 16, Math.PI / 2);
    // hands frozen at 3:17
    p.box(DARK, 0.05, 1.78, 0.115, 0.1, 0.012, 0.005, 0);
    p.box(DARK, 0, 1.72, 0.115, 0.01, 0.13, 0.005, 0);
    p.box('glass_window', 0, 0.95, 0.1, 0.3, 0.9, 0.01);
    p.cyl(BRASS, 0, 0.75, 0.05, 0.07, 0.07, 0.01, 12, Math.PI / 2);
  },
  cabinet: (p) => {
    p.box('trim', 0, 0.45, -0.05, 1.9, 0.9, 0.7);
    p.box('wood_dark', 0, 0.92, -0.05, 1.96, 0.04, 0.75);
    p.box('wood_dark', 0.47, 0.45, 0.3, 0.88, 0.68, 0.03);
    p.cyl(CREAM, -0.5, 1.02, -0.1, 0.07, 0.05, 0.16);
  },
  counter: (p) => {
    p.box(p.zone === 'mansion' ? 'trim' : 'metal', 0, 0.45, -0.05, 1.9, 0.9, 0.7);
    p.box('tile_dirty', 0, 0.92, -0.05, 1.96, 0.05, 0.75);
    p.box('wood_dark', 0.47, 0.45, 0.3, 0.88, 0.68, 0.03);
    if (p.rng.chance(0.6)) p.cyl(IRON, -0.5, 1.0, -0.1, 0.13, 0.11, 0.12);
  },
  stove: (p) => {
    p.box(IRON, 0, 0.47, -0.05, 0.85, 0.94, 0.7);
    for (const [x, z] of [
      [-0.2, -0.2],
      [0.2, -0.2],
      [-0.2, 0.12],
      [0.2, 0.12],
    ])
      p.cyl(DARK, x, 0.95, z, 0.1, 0.1, 0.02);
    p.box(DARK, 0, 0.45, 0.3, 0.6, 0.45, 0.02);
    p.box(BRASS, 0, 0.7, 0.32, 0.5, 0.03, 0.03);
  },
  fridge: (p) => {
    p.box('porcelain', 0, 0.95, -0.08, 0.85, 1.9, 0.68);
  },
  sink: (p) => {
    p.box('trim', 0, 0.42, -0.05, 0.85, 0.84, 0.7);
    p.box('porcelain', 0, 0.88, -0.05, 0.85, 0.08, 0.72);
    p.box(DARK, 0, 0.9, 0.0, 0.55, 0.03, 0.42);
    p.cyl(BRASS, 0, 1.05, -0.3, 0.02, 0.02, 0.25);
    p.box(BRASS, 0, 1.15, -0.2, 0.03, 0.03, 0.2);
  },
  pantryshelf: (p) => shelfUnit(p, 'trim', true),
  shelf: (p) => shelfUnit(p, p.zone === 'mansion' || p.zone === 'attic' ? 'trim' : 'metal', false),
  crate: (p) => {
    p.box('wood_rough', 0, 0.4, 0, 0.8, 0.8, 0.8, p.rng.next() * 0.3);
    p.box('trim', 0, 0.4, 0.405, 0.82, 0.08, 0.02);
    p.box('trim', 0, 0.4, -0.405, 0.82, 0.08, 0.02);
  },
  barrel: (p) => {
    const m = p.zone === 'mansion' || p.zone === 'attic' ? 'wood_rough' : p.rng.chance(0.5) ? 'rust' : 'metal';
    p.cyl(m, 0, 0.5, 0, 0.36, 0.33, 1.0, 14);
    p.torus(IRON, 0, 0.2, 0, 0.345, 0.015);
    p.torus(IRON, 0, 0.8, 0, 0.345, 0.015);
  },
  workbench: (p) => {
    p.box('wood_rough', 0, 0.88, -0.05, 1.9, 0.08, 0.75);
    for (const x of [-0.85, 0.85]) for (const z of [-0.35, 0.25]) p.box('trim', x, 0.42, z, 0.08, 0.84, 0.08);
    p.box('wood_rough', 0, 0.25, -0.05, 1.8, 0.04, 0.7);
    p.box(IRON, 0.75, 0.98, 0.2, 0.18, 0.12, 0.2);
    p.box('wood_planks', 0, 1.5, -0.37, 1.9, 1.0, 0.04);
    for (let i = 0; i < 5; i++) p.box(IRON, -0.7 + i * 0.32, 1.55, -0.33, 0.04, 0.3, 0.02, p.rng.next() * 0.4);
  },
  toolchest: (p) => {
    // red steel chest: the top drawer is the real (animated) one, the two below are static
    // fronts with recessed pulls and label holders
    const L = drawerLayout('toolchest');
    const red = pk(0x6a1a12, 0.5, 0.4);
    const redDark = pk(0x4d120b, 0.55, 0.4);
    p.box(redDark, 0, 0.04, -0.04, 0.85, 0.08, 0.66); // plinth
    for (const sx of [-1, 1]) p.box(red, sx * 0.4, 0.52, -0.04, 0.05, 0.94, 0.66);
    p.box(red, 0, 0.52, -0.35, 0.75, 0.94, 0.04); // back
    p.box(redDark, 0, 0.985, -0.04, 0.88, 0.05, 0.7); // top
    p.box(redDark, 0, 0.95, 0.285, 0.72, 0.06, 0.03); // rail above the drawer
    p.box(redDark, 0, L.y - L.fh / 2 - 0.02, 0.285, 0.72, 0.05, 0.03); // rail below it
    p.box(DARK, 0, L.y, L.frontZ - 0.27, L.dw + 0.08, L.fh + 0.05, 0.5); // dark cavity
    for (const y of [0.28, 0.56]) {
      p.box(redDark, 0, y, 0.285, 0.72, 0.22, 0.025);
      p.box(red, 0, y, 0.297, 0.56, 0.13, 0.012);
      p.box(DARK, 0, y, 0.305, 0.3, 0.035, 0.008); // recessed pull shadow
      p.box(BRASS, 0, y + 0.065, 0.3, 0.2, 0.03, 0.006); // label holder
    }
  },
  bathtub: (p) => {
    p.box('porcelain', 0, 0.35, 0, 1.8, 0.55, 0.8);
    p.box(pk(0x2a2618, 0.2, 0.2), 0, 0.6, 0, 1.6, 0.02, 0.6);
    for (const x of [-0.75, 0.75]) for (const z of [-0.3, 0.3]) p.sphere(BRASS, x, 0.05, z, 0.06);
  },
  toilet: (p) => {
    p.cyl('porcelain', 0, 0.22, 0.1, 0.18, 0.2, 0.44);
    p.box('porcelain', 0, 0.45, 0.1, 0.42, 0.06, 0.5);
    p.box('porcelain', 0, 0.75, -0.25, 0.5, 0.6, 0.2);
  },
  vanity: (p) => {
    p.box('trim', 0, 0.4, -0.1, 0.85, 0.8, 0.5);
    p.box(pk(0x0c1014, 0.05, 0.9), 0, 1.35, -0.33, 0.6, 0.8, 0.03);
    p.box('trim', 0, 1.35, -0.35, 0.7, 0.9, 0.03);
  },
  crib: (p) => {
    p.box('trim', 0, 0.35, 0, 1.6, 0.06, 0.75);
    for (let i = 0; i < 14; i++) {
      const x = -0.78 + i * 0.12;
      p.box('trim', x, 0.65, 0.36, 0.03, 0.6, 0.03);
      p.box('trim', x, 0.65, -0.36, 0.03, 0.6, 0.03);
    }
    p.box('trim', 0, 0.97, 0.36, 1.62, 0.04, 0.05);
    p.box('trim', 0, 0.97, -0.36, 1.62, 0.04, 0.05);
    p.box('sheet', 0, 0.42, 0, 1.5, 0.08, 0.66);
    p.sphere(pk(0x8a7a6a, 1), 0.4, 0.55, 0, 0.12);
  },
  toychest: (p) => {
    p.box(pk(0x5a3a3a, 0.8), 0, 0.28, -0.05, 0.85, 0.56, 0.6);
  },
  rockinghorse: (p) => {
    p.box(pk(0x6a4a30, 0.8), 0, 0.55, 0, 0.18, 0.25, 0.6);
    p.box(pk(0x6a4a30, 0.8), 0, 0.75, 0.32, 0.14, 0.3, 0.12, 0);
    p.box('trim', 0.1, 0.05, 0, 0.04, 0.06, 0.8);
    p.box('trim', -0.1, 0.05, 0, 0.04, 0.06, 0.8);
    for (const z of [-0.2, 0.2]) {
      p.box('trim', 0.1, 0.3, z, 0.04, 0.45, 0.04);
      p.box('trim', -0.1, 0.3, z, 0.04, 0.45, 0.04);
    }
  },
  trunk: (p) => {
    p.box('leather', 0, 0.33, 0, 1.6, 0.66, 0.75);
    p.box(BRASS, 0, 0.5, 0.38, 0.12, 0.12, 0.02);
    for (const x of [-0.6, 0.6]) p.box(IRON, x, 0.33, 0, 0.05, 0.68, 0.78);
  },
  sheeted: (p) => {
    p.sphere('sheet', 0, 0.55, 0, 0.45, 1.3, 10);
    p.box('sheet', 0, 0.25, 0, 0.8, 0.5, 0.8, p.rng.next());
  },
  sheeted2: (p) => {
    p.box('sheet', 0, 0.4, 0, 1.8, 0.8, 0.8);
    p.sphere('sheet', -0.4, 0.8, 0, 0.45, 0.6, 10);
    p.sphere('sheet', 0.5, 0.75, 0.1, 0.4, 0.7, 10);
  },
  mannequin: (p) => {
    p.cyl(IRON, 0, 0.02, 0, 0.2, 0.25, 0.04);
    p.cyl(IRON, 0, 0.6, 0, 0.02, 0.02, 1.0);
    p.sphere(p.rng.chance(0.5) ? 'sheet' : 'fabric', 0, 1.35, 0, 0.22, 1.7);
    p.sphere(CREAM, 0, 1.78, 0, 0.11, 1.2);
  },
  sewingmachine: (p) => {
    p.box('wood_dark', 0, 0.76, 0, 0.9, 0.05, 0.55);
    for (const x of [-0.4, 0.4]) p.box(IRON, x, 0.38, 0, 0.05, 0.76, 0.5);
    p.box(BLACK_LACQUER, 0, 0.9, 0, 0.4, 0.2, 0.18);
    p.box(BLACK_LACQUER, 0.15, 1.02, 0, 0.12, 0.25, 0.14);
  },
  elcabinet: (p) => {
    p.box('metal', 0, 1.0, -0.05, 1.9, 2.0, 0.6);
    for (let i = 0; i < 6; i++) p.cyl(CREAM, -0.7 + i * 0.28, 1.5, 0.26, 0.07, 0.07, 0.02, 12, Math.PI / 2);
    for (let i = 0; i < 8; i++) p.box(pk(i % 3 ? 0x111111 : 0x5a1010, 0.6), -0.7 + i * 0.2, 1.0, 0.26, 0.06, 0.12, 0.04);
  },
  mechpress: (p) => {
    p.box(IRON, 0, 0.1, 0, 1.8, 0.2, 1.8);
    for (const x of [-0.75, 0.75]) p.box('rust', x, 1.0, 0, 0.2, 2.0, 0.3);
    p.box('rust', 0, 1.95, 0, 1.8, 0.25, 0.4);
    p.cyl('metal', 0, 1.2, 0, 0.12, 0.12, 1.4);
    p.cyl('rust', 0.95, 1.4, 0.3, 0.45, 0.45, 0.12, 20, 0, Math.PI / 2);
    p.cyl(IRON, -0.95, 0.8, 0.3, 0.3, 0.3, 0.1, 16, 0, Math.PI / 2);
  },
  coalpile: (p) => {
    p.sphere(pk(0x0a0a0a, 0.9), 0, 0.1, 0, 0.9, 0.5, 10);
    p.sphere(pk(0x0d0d0d, 0.9), 0.3, 0.15, 0.3, 0.5, 0.6, 8);
  },
  tirestack: (p) => {
    for (let i = 0; i < 4; i++) p.torus(pk(0x0e0e0e, 0.95), (p.rng.next() - 0.5) * 0.06, 0.1 + i * 0.2, 0, 0.32, 0.1);
  },
  boiler: (p) => {
    p.cyl('rust', 0, 1.2, 0, 0.8, 0.8, 2.3, 20);
    p.sphere('rust', 0, 2.35, 0, 0.8, 0.4, 16);
    p.box(IRON, 0, 0.35, 0.75, 0.5, 0.45, 0.12);
    p.cyl(CREAM, 0.4, 1.5, 0.78, 0.1, 0.1, 0.03, 12, Math.PI / 2);
    p.cyl('metal', 0.6, 2.7, -0.4, 0.1, 0.1, 1.5);
    p.cyl('metal', -0.6, 1.6, -0.8, 0.08, 0.08, 3.2);
  },
  generator: () => {
    /* drawn by the generator mechanism view (animated) */
  },
  pump: (p) => {
    p.box(pk(0x2a4a3a, 0.6, 0.4), 0, 0.5, 0, 1.4, 1.0, 1.0);
    p.cyl('metal', 0.8, 0.7, 0, 0.25, 0.25, 0.6, 14, 0, Math.PI / 2);
    p.cyl('rust', -0.2, 1.3, 0, 0.12, 0.12, 0.8);
    p.cyl('rust', -0.2, 1.7, -0.6, 0.12, 0.12, 1.2, 10, Math.PI / 2);
  },
  niche: (p) => {
    // a recess in the wall behind iron bars: hollow, so the view out between the bars is real
    p.box('sewer_brick', 0, 1.0, -0.45, 0.9, 2.0, 0.06);
    p.box('sewer_brick', -0.45, 1.0, -0.1, 0.06, 2.0, 0.8);
    p.box('sewer_brick', 0.45, 1.0, -0.1, 0.06, 2.0, 0.8);
    p.box('sewer_brick', 0, 2.0, -0.1, 0.9, 0.06, 0.8);
    p.box('rust', 0, 2.0, 0.3, 1.0, 0.08, 0.1);
    for (let i = 0; i < 5; i++) p.box(IRON, -0.36 + i * 0.18, 1.0, 0.32, 0.03, 2.0, 0.03);
  },
  plant: (p) => {
    p.cyl(pk(0x5a3020, 0.9), 0, 0.2, 0, 0.22, 0.16, 0.4);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      p.box(pk(0x1a2410, 1), Math.cos(a) * 0.12, 0.7, Math.sin(a) * 0.12, 0.04, 0.7, 0.04, a);
    }
    p.sphere('leaves', 0, 1.1, 0, 0.32, 0.8, 8);
  },
  tree: (p) => {
    const h = 5 + p.rng.next() * 4;
    p.cyl('bark', 0, h / 2, 0, 0.18, 0.32, h, 8);
    for (let i = 0; i < 4; i++) {
      const a = p.rng.next() * Math.PI * 2;
      p.cyl('bark', Math.cos(a) * 0.6, h * (0.55 + i * 0.1), Math.sin(a) * 0.6, 0.04, 0.09, 1.8, 6, Math.cos(a) * 0.9, Math.sin(a) * 0.9);
    }
    if (p.rng.chance(0.55)) {
      p.sphere('leaves', 0, h * 0.85, 0, 1.8 + p.rng.next(), 0.8, 8);
      p.sphere('leaves', 0.8, h * 0.7, 0.4, 1.2, 0.8, 7);
    }
  },
  deadbush: (p) => {
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI * 2 + p.rng.next();
      p.cyl('bark', Math.cos(a) * 0.2, 0.4, Math.sin(a) * 0.2, 0.01, 0.03, 0.9, 4, Math.cos(a) * 0.6, Math.sin(a) * 0.6);
    }
    p.sphere('leaves', 0, 0.35, 0, 0.4, 0.7, 6);
  },
  grave: (p) => {
    p.box('stone', 0, 0.45, -0.25, 0.6, 0.9, 0.14, (p.rng.next() - 0.5) * 0.15);
    p.box('dirt', 0, 0.05, 0.15, 0.7, 0.1, 0.9);
  },
  well: (p) => {
    p.cyl('stone', 0, 0.45, 0, 0.9, 0.95, 0.9, 16);
    p.cyl(DARK, 0, 0.91, 0, 0.7, 0.7, 0.02, 16);
    for (const x of [-0.8, 0.8]) p.box('trim', x, 1.3, 0, 0.1, 1.8, 0.1);
    p.box('roof', 0, 2.25, 0, 2.0, 0.08, 1.2);
    p.cyl('trim', 0, 1.8, 0, 0.06, 0.06, 1.6, 8, 0, Math.PI / 2);
  },
  watertank: (p) => {
    for (const [x, z] of [
      [-0.7, -0.7],
      [0.7, -0.7],
      [-0.7, 0.7],
      [0.7, 0.7],
    ])
      p.box(IRON, x, 0.6, z, 0.1, 1.2, 0.1);
    p.cyl('rust', 0, 2.0, 0, 0.95, 0.95, 1.6, 18);
  },
  fountain: (p) => {
    p.cyl('stone', 0, 0.3, 0, 1.45, 1.5, 0.6, 20);
    p.cyl(pk(0x14180f, 0.1, 0.3), 0, 0.55, 0, 1.25, 1.25, 0.04, 20);
    p.cyl('stone', 0, 0.9, 0, 0.18, 0.25, 1.2, 10);
    p.sphere('stone', 0, 1.7, 0, 0.3, 1.4, 10);
  },
  rubble: (p) => {
    for (let i = 0; i < 6; i++) p.box('stone', (p.rng.next() - 0.5) * 1.4, 0.2 + p.rng.next() * 0.3, (p.rng.next() - 0.5) * 0.6, 0.4, 0.3, 0.35, p.rng.next() * 3);
  },
};

function shelfUnit(p: P, mat: string, pantry: boolean) {
  for (const x of [-0.93, 0.93]) p.box(mat, x, 1.0, -0.1, 0.05, 2.0, 0.5);
  for (let i = 0; i < 4; i++) {
    const y = 0.1 + i * 0.5;
    p.box(mat, 0, y, -0.1, 1.9, 0.04, 0.5);
    if (i === 3) continue;
    let x = -0.85;
    while (x < 0.8) {
      const r = p.rng.next();
      if (r < 0.3) {
        x += 0.15;
        continue;
      }
      if (pantry) {
        const hh = 0.12 + p.rng.next() * 0.12;
        p.cyl(pk(p.rng.pick([0x3a3020, 0x5a2a1a, 0x2a3a2a, 0x8a8070]), 0.4), x + 0.06, y + 0.02 + hh / 2, -0.12, 0.05, 0.05, hh, 8);
        x += 0.13;
      } else {
        const bw = 0.15 + p.rng.next() * 0.2;
        const bh = 0.1 + p.rng.next() * 0.25;
        p.box(p.rng.chance(0.5) ? 'wood_rough' : 'rust', x + bw / 2, y + 0.02 + bh / 2, -0.1, bw, bh, 0.3, (p.rng.next() - 0.5) * 0.3);
        x += bw + 0.05;
      }
    }
  }
}
