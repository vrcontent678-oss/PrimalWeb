// Free-flying spectator camera: mouse + keyboard on PC, two-thumb touch controls on mobile.
import * as THREE from 'three';

const SENS = 0.0022, KEYS = { KeyW: [2, -1], ArrowUp: [2, -1], KeyS: [2, 1], ArrowDown: [2, 1], KeyA: [0, -1], ArrowLeft: [0, -1], KeyD: [0, 1], ArrowRight: [0, 1], KeyE: [1, 1], Space: [1, 1], KeyQ: [1, -1], KeyC: [1, -1] };

export class Spectator {
  constructor(camera, canvas, mobile, ui) {
    Object.assign(this, { camera, canvas, mobile, enabled: false, speed: 6, keys: new Set(), onNext: null, onPress: null, onLook: null, onWheel: null, moving: true });
    this.velocity = new THREE.Vector3(); this.yaw = 0; this.pitch = 0; this.tYaw = 0; this.tPitch = 0;
    this.stick = { x: 0, y: 0 }; this.lift = 0;
    this.place(new THREE.Vector3(9, 6, 19), new THREE.Vector3(0, 5, 0));

    addEventListener('keydown', (e) => {
      if (!this.enabled || e.target.closest?.('input, select')) return;
      this.keys.add(e.code); if (KEYS[e.code]) e.preventDefault();
      if (e.code === 'KeyF' && !e.repeat) this.onNext?.();
    });
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('blur', () => this.keys.clear());
    if (mobile) this.touch(ui); else this.mouse();
  }

  place(pos, look) {
    this.camera.position.copy(pos); const d = look.clone().sub(pos).normalize();
    this.yaw = this.tYaw = Math.atan2(-d.x, -d.z); this.pitch = this.tPitch = Math.asin(THREE.MathUtils.clamp(d.y, -1, 1)); this.velocity.set(0, 0, 0);
  }
  look(dx, dy) { if (this.onLook?.(dx, dy)) return; this.tYaw -= dx; this.tPitch = THREE.MathUtils.clamp(this.tPitch - dy, -1.55, 1.55); }

  press(e) { const locked = document.pointerLockElement === this.canvas; return !!this.onPress?.(locked ? 0 : e.clientX / innerWidth * 2 - 1, locked ? 0 : 1 - e.clientY / innerHeight * 2); }

  mouse() {
    let drag = false;
    this.canvas.addEventListener('mousedown', (e) => { if (!this.enabled || this.press(e)) return; drag = true; if (!document.pointerLockElement) { const p = this.canvas.requestPointerLock?.(); p?.catch?.(() => {}); } });
    addEventListener('mouseup', () => { drag = false; });
    addEventListener('mousemove', (e) => { if (this.enabled && (drag || document.pointerLockElement === this.canvas)) this.look(e.movementX * SENS, e.movementY * SENS); });
    this.canvas.addEventListener('wheel', (e) => { if (!this.enabled) return; e.preventDefault(); if (this.onWheel?.(e.deltaY)) return; this.speed = THREE.MathUtils.clamp(this.speed * Math.exp(-e.deltaY * 0.0012), 0.5, 40); }, { passive: false });
  }

  touch({ stick, knob, up, down }) {
    let move = null, look = null, ox = 0, oy = 0, lx = 0, ly = 0;
    const home = () => { move = null; this.stick.x = this.stick.y = 0; knob.style.transform = ''; stick.style.left = stick.style.top = ''; stick.classList.remove('on'); };
    this.canvas.addEventListener('pointerdown', (e) => {
      if (!this.enabled || this.press(e)) return;
      this.canvas.setPointerCapture(e.pointerId);
      if (e.clientX < innerWidth * 0.45 && move === null) { move = e.pointerId; ox = e.clientX; oy = e.clientY; stick.style.left = ox + 'px'; stick.style.top = oy + 'px'; stick.classList.add('on'); }
      else if (look === null) { look = e.pointerId; lx = e.clientX; ly = e.clientY; }
    });
    this.canvas.addEventListener('pointermove', (e) => {
      if (e.pointerId === move) {
        let x = e.clientX - ox, y = e.clientY - oy; const l = Math.hypot(x, y), R = 52; if (l > R) { x *= R / l; y *= R / l; }
        knob.style.transform = `translate(${x}px,${y}px)`; this.stick.x = x / R; this.stick.y = y / R;
      } else if (e.pointerId === look) { this.look((e.clientX - lx) * 0.0055, (e.clientY - ly) * 0.0055); lx = e.clientX; ly = e.clientY; }
    });
    const end = (e) => { if (e.pointerId === move) home(); if (e.pointerId === look) look = null; };
    this.canvas.addEventListener('pointerup', end); this.canvas.addEventListener('pointercancel', end);
    for (const [b, d] of [[up, 1], [down, -1]]) {
      b.addEventListener('pointerdown', (e) => { e.preventDefault(); b.setPointerCapture(e.pointerId); this.lift = d; });
      for (const n of ['pointerup', 'pointercancel']) b.addEventListener(n, () => { this.lift = 0; });
    }
  }

  update(dt) {
    if (!this.enabled || !this.moving) return;
    const w = [this.stick.x, this.lift, this.stick.y];
    for (const k of this.keys) if (KEYS[k]) w[KEYS[k][0]] += KEYS[k][1];
    const s = 1 - Math.exp(-dt * 22); this.yaw += (this.tYaw - this.yaw) * s; this.pitch += (this.tPitch - this.pitch) * s;
    this.camera.quaternion.setFromEuler(new THREE.Euler(this.pitch, this.yaw, 0, 'YXZ'));
    const boost = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') ? 3 : 1;
    const dir = new THREE.Vector3(w[0], 0, w[2]).applyQuaternion(this.camera.quaternion); dir.y += w[1]; if (dir.length() > 1) dir.normalize();
    this.velocity.lerp(dir.multiplyScalar(this.speed * boost), 1 - Math.exp(-dt * 7));
    this.camera.position.addScaledVector(this.velocity, dt);
    this.camera.position.clamp(new THREE.Vector3(-150, -5, -150), new THREE.Vector3(150, 90, 150));
  }
}
