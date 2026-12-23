// Keyboard, mouse, gamepad and touch, reduced to: a move vector, look deltas, jump and sprint.

export class Input {
  constructor(el) {
    this.el = el; this.keys = new Set(); this.dx = this.dy = 0; this.locked = false; this.active = false;
    this.touch = matchMedia('(pointer: coarse)').matches; this.stick = [0, 0]; this.tJump = false; this.mouseJump = false; this.device = this.touch ? 'touch' : 'keys';
    this.onPause = () => {}; this.onAny = () => {};
    addEventListener('keydown', (e) => {
      if (!this.active) return;
      if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab'].includes(e.code)) e.preventDefault();
      if ((e.code === 'Escape' || e.code === 'KeyP') && !e.repeat) { this.onPause(); return; }
      this.device = 'keys'; this.keys.add(e.code); this.onAny();
    });
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('blur', () => this.clear());
    document.addEventListener('pointerlockchange', () => { const on = document.pointerLockElement === el; if (this.locked && !on && this.active) this.onPause(); this.locked = on; });
    addEventListener('mousemove', (e) => { if (this.active && this.locked) { this.dx += e.movementX; this.dy += e.movementY; } });
    el.addEventListener('mousedown', () => { if (this.active && !this.touch && !this.locked) this.lock(); });
    this.#touch();
  }
  clear() { this.keys.clear(); this.dx = this.dy = 0; this.stick = [0, 0]; this.tJump = false; }
  lock() { try { const p = this.el.requestPointerLock?.({ unadjustedMovement: true }); p?.catch?.(() => { try { this.el.requestPointerLock()?.catch?.(() => {}); } catch {} }); } catch {} }
  release() { if (document.pointerLockElement) document.exitPointerLock(); }

  #touch() {
    let move = null, look = null, o = [0, 0], last = [0, 0];
    this.pad = { origin: null, pos: null };
    const el = this.el;
    el.addEventListener('touchstart', (e) => { if (!this.active) return; e.preventDefault(); this.touch = true; this.device = 'touch'; this.onAny();
      for (const t of e.changedTouches) { if (t.clientX < innerWidth * .45 && move === null) { move = t.identifier; o = [t.clientX, t.clientY]; this.pad = { origin: o, pos: o }; } else if (look === null) { look = t.identifier; last = [t.clientX, t.clientY]; } } }, { passive: false });
    el.addEventListener('touchmove', (e) => { if (!this.active) return; e.preventDefault();
      for (const t of e.changedTouches) {
        if (t.identifier === move) { let x = (t.clientX - o[0]) / 56, y = (t.clientY - o[1]) / 56; const l = Math.hypot(x, y); if (l > 1) { x /= l; y /= l; } this.stick = [x, -y]; this.pad.pos = [o[0] + x * 56, o[1] + y * 56]; }
        else if (t.identifier === look) { this.dx += (t.clientX - last[0]) * 2.1; this.dy += (t.clientY - last[1]) * 2.1; last = [t.clientX, t.clientY]; }
      } }, { passive: false });
    const end = (e) => { for (const t of e.changedTouches) { if (t.identifier === move) { move = null; this.stick = [0, 0]; this.pad = { origin: null, pos: null }; } if (t.identifier === look) look = null; } };
    el.addEventListener('touchend', end); el.addEventListener('touchcancel', end);
  }

  /** @returns {{x:number,y:number,jump:boolean,sprint:boolean,lx:number,ly:number}} move is right/forward; look is radians before sensitivity. */
  read(dt) {
    const k = this.keys, on = (...c) => c.some((x) => k.has(x));
    let x = (on('KeyD', 'ArrowRight') ? 1 : 0) - (on('KeyA', 'ArrowLeft') ? 1 : 0), y = (on('KeyW', 'ArrowUp') ? 1 : 0) - (on('KeyS', 'ArrowDown') ? 1 : 0);
    let jump = on('Space') || this.tJump, sprint = on('ShiftLeft', 'ShiftRight'), lx = this.dx * .0022, ly = this.dy * .0022;
    this.dx = this.dy = 0;
    if (this.stick[0] || this.stick[1]) { [x, y] = this.stick; sprint = Math.hypot(x, y) > .93; }
    const gp = navigator.getGamepads?.() ?? [];
    for (const g of gp) {
      if (!g?.connected || g.mapping !== 'standard') continue;
      const dz = (a) => { const m = Math.abs(a); return m < .14 ? 0 : Math.sign(a) * (m - .14) / .86; };
      const gx = dz(g.axes[0]), gy = -dz(g.axes[1]), rx = dz(g.axes[2]), ry = dz(g.axes[3]);
      if (gx || gy || rx || ry || g.buttons.some((b) => b.pressed)) this.device = 'pad';
      if (gx || gy) { x = gx; y = gy; }
      jump ||= g.buttons[0].pressed || g.buttons[5]?.pressed; sprint ||= g.buttons[2]?.pressed || g.buttons[7]?.pressed || g.buttons[10]?.pressed;
      lx += rx * Math.abs(rx) * 3.4 * dt; ly += ry * Math.abs(ry) * 2.5 * dt;
      const st = g.buttons[9]?.pressed; if (st && !this.wasStart && this.active) this.onPause(); this.wasStart = st;
    }
    const l = Math.hypot(x, y); if (l > 1) { x /= l; y /= l; }
    return { x, y, jump, sprint, lx, ly };
  }
  rumble(strong, weak, ms) { for (const g of navigator.getGamepads?.() ?? []) g?.vibrationActuator?.playEffect?.('dual-rumble', { duration: ms, strongMagnitude: strong, weakMagnitude: weak }).catch?.(() => {}); if (this.touch) navigator.vibrate?.(Math.min(60, ms * strong)); }
}
