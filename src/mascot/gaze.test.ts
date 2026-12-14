import { expect, it } from 'vitest'
import { Gaze, gazeTarget } from './gaze'
import { pose, type Frame } from './motion'

const face = { a: 1, b: 0, c: 0, d: 1, e: -160, f: -150 }
const resting: Frame = {
  ...pose({ mode: 'idle', variant: 0, start: 0, end: 4000 }, 1500, 1, 0, 0),
  phones: 0,
  mode: 'idle',
  variant: 0,
}
it('approaches the cursor in face coordinates without overshooting', () => {
  const left = gazeTarget([-130, 0], face)!
  expect(left.look).toBeLessThan(-3.8)
  expect(left.look).toBeGreaterThan(-4.65)
  expect(gazeTarget([0, 90], face)!.up).toBeGreaterThan(2)
  expect(gazeTarget([0, -90], face)!.up).toBeLessThan(-2)
  const rotated = { a: 0, b: 0.5, c: -0.5, d: 0, e: 75, f: -80 }
  expect(gazeTarget([0, 65], rotated)!.look).toBeCloseTo(-left.look)
  expect(gazeTarget([0, 0], face)!.look).toBe(0)
})
it('fades toward the edge and ignores distant cursors and hidden geometry', () => {
  const small = { a: 0.15, b: 0, c: 0, d: 0.15, e: -24, f: -22.5 }
  expect(gazeTarget([72, 0], small)!.strength).toBe(1)
  expect(gazeTarget([104, 0], small)!.strength).toBeGreaterThan(0)
  expect(gazeTarget([104, 0], small)!.strength).toBeLessThan(0.4)
  expect(gazeTarget([115, 0], small)).toBeNull()
  expect(gazeTarget([300, 0], face)).toBeNull()
  expect(gazeTarget([0, 0], { ...small, a: 0 })).toBeNull()
})
it('lets a blink, yawn or closed-eye listening expression override tracking', () => {
  const gaze = new Gaze(),
    right = gazeTarget([130, 23], face)
  expect(gaze.apply(resting, 20, right).look).toBeGreaterThan(0)
  for (const shut of [0.65, 0.85, 1]) {
    const q = { ...resting, shut, look: -1 }
    expect(gaze.apply(q, 70, right)).toBe(q)
    expect(gaze.settling).toBe(false)
  }
  expect(gaze.apply(resting, 110, right).look).toBeGreaterThan(0)
  expect(resting.look).toBe(0)
})
it('eases out to the original gaze, then stops requesting frames', () => {
  const gaze = new Gaze(),
    right = gazeTarget([120, 15], face)!
  const expression = { ...resting, look: -1.8, up: -0.4 }
  for (let t = 0; t < 600; t += 34) gaze.apply(expression, t, right)
  expect(gaze.settling).toBe(false)
  const first = gaze.apply(expression, 630, null)
  expect(first.look).toBeLessThan(right.look)
  expect(first.look).toBeGreaterThan(expression.look)
  for (let t = 660; t < 1700; t += 34) gaze.apply(expression, t, null)
  expect(gaze.settling).toBe(false)
  expect(gaze.apply(expression, 1700, null)).toBe(expression)
  gaze.apply(expression, 1740, right)
  gaze.reset()
  expect(gaze.apply(expression, 1800, null)).toBe(expression)
})
