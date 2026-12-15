import type { Pose } from './motion'

// Damped angular deflection about each root, measured in degrees. Integrate
// in short steps so sleeping and high-refresh portraits settle the same way.
export class Hair {
  private locks = [19, 16, 14, 24].map((rate) => ({ rate, angle: 0, velocity: 0 }))
  private last?: Pick<Pose, 'x' | 'y' | 'tilt'>

  follow(q: Pose, elapsed: number, still: boolean) {
    const prev = this.last
    this.last = still ? undefined : q
    if (!prev || still || elapsed > 150) {
      for (const lock of this.locks) lock.velocity = lock.angle = 0
    } else if (elapsed > 0) {
      const speed = 1000 / (60 * elapsed)
      const drive = 0.43 * q.hair + (0.85 * (q.x - prev.x) - 1.6 * (q.tilt - prev.tilt)) * speed
      const lift = (q.y - prev.y) * 1.9 * speed
      const forces = [drive, drive + lift, drive - lift, 0.44 * drive - 0.3 * lift]
      const steps = Math.ceil(elapsed / 9)
      const dt = elapsed / (1000 * steps)
      this.locks.forEach((lock, i) => {
        const k = lock.rate,
          target = 6 * Math.tanh(forces[i] / 6)
        for (let j = 0; j < steps; j++) {
          lock.velocity += (k * k * (target - lock.angle) - 1.35 * k * lock.velocity) * dt
          lock.angle += lock.velocity * dt
        }
      })
    }
    const [s, l, r, f] = this.locks.map((lock) => lock.angle)
    return {
      fringeL: f * 1.5 + s * 0.42,
      fringeR: f * 0.86 + r * 0.52,
      sideL: l * 1.15 + s * 0.6,
      sideR: r * 1.32 + s * 0.42,
      napeL: l * 1.42 + s,
      napeR: r * 1.52 + s,
    }
  }
}
