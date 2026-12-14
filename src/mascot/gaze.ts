import type { Frame } from './motion'

export type Cursor = readonly [number, number]
type Target = { look: number; up: number; strength: number }

// Solve the direction in the same (rotated) coordinate system as the irises.
// Distance stays in CSS pixels so tiny sidebar portraits are easy to approach.
export function gazeTarget(
  point: Cursor,
  matrix: Pick<DOMMatrix, 'a' | 'b' | 'c' | 'd' | 'e' | 'f'>,
): Target | null {
  const { a, b, c, d, e, f } = matrix
  const dx = point[0] - (a * 160 + c * 150 + e)
  const dy = point[1] - (b * 160 + d * 150 + f)
  const distance = Math.hypot(dx, dy)
  const det = a * d - b * c
  if (Math.abs(det) < 1e-7 || !Number.isFinite(distance)) return null
  const radius = Math.min(284, Math.max(114, 370 * Math.sqrt(Math.abs(det))))
  if (distance >= radius) return null
  const t = Math.min(1, (radius - distance) / (radius * 0.34))
  const x = (d * dx - c * dy) / det
  const y = (-b * dx + a * dy) / det
  const length = Math.hypot(x, y, 53)
  return { look: (4.65 * x) / length, up: (3.95 * y) / length, strength: t * t * (3 - 2 * t) }
}

export class Gaze {
  private look = 0
  private up = 0
  private weight = 0
  private last?: number
  settling = false
  reset() {
    this.weight = this.look = this.up = 0
    this.last = undefined
    this.settling = false
  }
  apply(q: Frame, now: number, target: Target | null): Frame {
    // The expression controller has exclusive control of the eyelids.
    if (q.shut >= 0.62) {
      this.reset()
      return q
    }
    if (!target && !this.weight) return q
    const dt = Math.max(0, Math.min(55, now - (this.last ?? now - 33)))
    this.last = now
    this.settling = false
    const approach = (v: number, dest: number, tau: number) => {
      const delta = (v - dest) * Math.exp(-dt / tau)
      if (Math.abs(delta) < 0.004) return dest
      this.settling = true
      return dest + delta
    }
    if (target) {
      this.look = approach(this.look, target.look, 53)
      this.up = approach(this.up, target.up, 53)
    }
    this.weight = approach(this.weight, target?.strength ?? 0, target ? 65 : 135)
    if (!this.weight && !target) this.reset()
    const blend = this.weight * Math.min(1, (0.62 - q.shut) / 0.22)
    return {
      ...q,
      look: q.look + (this.look - q.look) * blend,
      up: q.up + (this.up - q.up) * blend,
    }
  }
  track(q: Frame, now: number, point: Cursor | null, face: SVGGraphicsElement): Frame {
    const m = point && q.shut < 0.62 ? face.getScreenCTM() : null
    return this.apply(q, now, m && point ? gazeTarget(point, m) : null)
  }
}
