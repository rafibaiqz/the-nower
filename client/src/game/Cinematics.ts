/** In-engine camera sequences: the skippable opening and the personal endings. */
import * as THREE from 'three';
import type { EscapeRoute } from '@nower/shared';

export interface Shot {
  pos: THREE.Vector3;
  look: THREE.Vector3;
  fade: number; // 0 clear .. 1 black
  flash: number;
  shake: number; // 0..1 violent camera shake (jumpscare)
  fov: number; // offset added to the player's FOV (0 = unchanged)
  title: string | null;
  subtitle: string | null;
  cue?: 'metal' | 'thunder' | 'distant' | 'wake';
}

/** Where the Nower stood (and which way he faced) at the moment of the capture. */
export interface ScareData {
  pos: THREE.Vector3;
  yaw: number;
}

/**
 * How far the Nower lunges toward the player during the jumpscare, in metres: a fast
 * attack lunge in the first half-second, then a slow advancing creep while he holds you.
 * Shared by the camera path here and the enemy placement in Game so they stay in sync.
 */
export function scareLunge(t: number): number {
  const k = Math.max(0, Math.min(1, (t - 0.05) / 0.38));
  const easeOut = 1 - Math.pow(1 - k, 3);
  const creep = Math.max(0, Math.min(1, (t - 0.9) / 1.2)) * 0.08;
  return 0.55 * easeOut + creep;
}

const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const ease = (t: number) => t * t * (3 - 2 * t);

export class Cinematic {
  t = 0;
  private fired = new Set<string>();
  constructor(
    readonly kind: 'intro' | EscapeRoute | 'captured' | 'eliminated',
    readonly start: THREE.Vector3,
    readonly startYaw: number,
    readonly startPitch = 0,
    readonly scare?: ScareData,
  ) {}

  get duration() {
    // the capture cinematic is timed to the server's captured->caged transition (2.3 s):
    // it fades fully to black just as you wake in the cage
    return this.kind === 'intro' ? 13 : this.kind === 'captured' || this.kind === 'eliminated' ? 2.5 : 9;
  }

  get done() {
    return this.t >= this.duration;
  }

  private once(id: string, cond: boolean) {
    if (cond && !this.fired.has(id)) {
      this.fired.add(id);
      return true;
    }
    return false;
  }

  update(dt: number): Shot {
    this.t += dt;
    const t = this.t;
    const s: Shot = { pos: v(0, 0, 0), look: v(0, 0, 0), fade: 0, flash: 0, shake: 0, fov: 0, title: null, subtitle: null };
    switch (this.kind) {
      case 'intro': {
        if (this.once('metal', t > 0.4)) s.cue = 'metal';
        if (t < 6.5) {
          const k = ease(Math.min(1, Math.max(0, (t - 1) / 5.5)));
          s.pos = v(46 + k * 4, 1.6 + k * 0.6, 95 - k * 10);
          s.look = v(48.5, 7 - k, 40);
          s.fade = t < 1.5 ? 1 - (t - 0.5) : t > 5.8 ? (t - 5.8) / 0.7 : 0;
          if (t > 3.4 && t < 3.6) s.flash = 0.9;
          if (t > 3.75 && t < 3.85) s.flash = 0.5;
          if (this.once('thunder', t > 3.5)) s.cue = 'thunder';
          if (t > 2 && t < 5.8) {
            s.title = 'THE NOWER';
            s.subtitle = 'ESCAPE BEFORE HE FINDS YOU';
          }
        } else if (t < 8) {
          s.pos = this.start.clone().setY(this.start.y + 0.35);
          s.look = this.start.clone().add(v(0, 3, 0));
          s.fade = 1;
          s.title = '3:17 A.M.';
        } else {
          // waking up: lying down, blinking, then sitting up
          const k = ease(Math.min(1, (t - 8) / 4));
          const fwd = v(-Math.sin(this.startYaw), 0, -Math.cos(this.startYaw));
          s.pos = this.start.clone().setY(this.start.y + 0.35 + k * 1.25);
          s.look = s.pos.clone().add(fwd.multiplyScalar(1 + k * 2)).add(v(0, 2.5 * (1 - k), 0));
          const blink = Math.max(0, Math.sin((t - 8) * 3.2));
          s.fade = t < 9.5 ? 1 - blink * 0.85 : t < 10.5 ? 0.3 * (1 - blink) : 0;
          if (this.once('wake', t > 8.2)) s.cue = 'wake';
          if (this.once('distant', t > 11.2)) s.cue = 'distant';
        }
        break;
      }
      case 'front': {
        const k = ease(Math.min(1, t / 9));
        s.pos = v(48.5 + Math.sin(t * 0.2) * 2, 1.8 + k * 3, 84 + k * 14);
        s.look = v(48.5, 4, 56);
        s.title = t > 1.5 ? 'YOU ESCAPED' : null;
        s.subtitle = t > 2.5 ? 'THROUGH THE MAIN ENTRANCE' : null;
        s.fade = t < 0.6 ? 1 - t / 0.6 : t > 8 ? t - 8 : 0;
        break;
      }
      case 'garage': {
        const k = ease(Math.min(1, t / 9));
        s.pos = v(84 - k * 40, 3 + k * 4, 92);
        s.look = v(84 - k * 60, 0.5, 84);
        s.title = t > 1.5 ? 'YOU ESCAPED' : null;
        s.subtitle = t > 2.5 ? 'IN THE NOWER’S OLD CAR' : null;
        s.fade = t < 0.6 ? 1 - t / 0.6 : t > 8 ? t - 8 : 0;
        break;
      }
      case 'sewer': {
        const k = ease(Math.min(1, t / 9));
        s.pos = v(11.5, -7.2 + k * 10, 2.5 - k * 6);
        s.look = v(11.5, 4 + k * 6, -30);
        s.title = t > 1.5 ? 'YOU ESCAPED' : null;
        s.subtitle = t > 2.5 ? 'THROUGH THE SEWERS' : null;
        s.fade = t < 0.6 ? 1 - t / 0.6 : t > 8 ? t - 8 : 0;
        break;
      }
      case 'captured':
      case 'eliminated': {
        // Jumpscare as a physical struggle, not a rail dolly: the grab recoils the camera,
        // he lunges in (scareLunge, mirrored by the enemy placement in Game) and drags you
        // toward his face, you thrash against his grip with decaying force, then collapse
        // into black as he hauls you away. Shake/FOV are envelopes over smooth noise.
        const cp = Math.cos(this.startPitch);
        const fwd = v(-Math.sin(this.startYaw) * cp, Math.sin(this.startPitch), -Math.cos(this.startYaw) * cp);
        const toPlayer = this.scare ? this.start.clone().sub(this.scare.pos).setY(0) : fwd.clone().setY(0);
        if (toPlayer.lengthSq() < 1e-6) toPlayer.set(-Math.sin(this.startYaw), 0, -Math.cos(this.startYaw));
        toPlayer.normalize();
        const head0 = this.scare
          ? this.scare.pos.clone().add(toPlayer.clone().multiplyScalar(0.28)).add(v(0, 1.58, 0))
          : this.start.clone().add(fwd.clone().multiplyScalar(1.6));
        const headNow = head0.clone().add(toPlayer.clone().multiplyScalar(scareLunge(t)));
        // recoil from the grab, then pulled in close as he hauls you toward him
        const recoil = 0.14 * Math.exp(-4.5 * t);
        const base = this.start.clone().add(fwd.clone().multiplyScalar(-recoil));
        base.y -= 0.05 * Math.exp(-4.5 * t);
        const grabK = ease(Math.min(1, Math.max(0, (t - 0.18) / 0.65)));
        const grabPoint = headNow.clone().add(toPlayer.clone().multiplyScalar(0.52)).add(v(0, -0.1, 0));
        s.pos.lerpVectors(base, grabPoint, grabK);
        if (grabK > 0.99) {
          // slow thrash drift against his grip (fast shake is layered on top in Game)
          const right = v(-toPlayer.z, 0, toPlayer.x);
          s.pos.add(right.multiplyScalar(Math.sin(t * 1.9) * 0.03));
          s.pos.y += Math.sin(t * 2.6 + 1.2) * 0.018;
        }
        // consciousness going: sink while fading out
        const collapse = ease(Math.min(1, Math.max(0, (t - 1.55) / 0.8)));
        s.pos.y -= collapse * 0.28;
        s.look.copy(headNow).add(v(0, -0.02, 0));
        s.shake = t < 1.9 ? 0.35 + 0.65 * Math.exp(-1.6 * t) : 0.35 * Math.max(0, 1 - (t - 1.9) / 0.5);
        s.fov = 13 * Math.exp(-2.4 * t) + 8 * grabK * (1 - collapse * 0.6);
        if (t < 0.06) s.flash = 0.4;
        if (Math.abs(t - 0.92) < 0.05) s.flash = Math.max(s.flash, 0.18);
        s.fade = ease(Math.min(1, Math.max(0, (t - 1.85) / 0.6)));
        s.title = this.kind === 'eliminated' && t > 1.5 ? 'THE HOUSE KEEPS YOU' : null;
        break;
      }
    }
    return s;
  }
}
