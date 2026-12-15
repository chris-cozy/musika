import { expect, it } from 'vitest'
import { Animator, pose } from './motion'
import { Hair } from './hair'
import { curlWeights, fingerPath } from './fingers'
import source from './musika.svg?raw'
const rest = pose({ mode: 'idle', variant: 0, start: 0, end: 5000 }, 0, 1, 0, 0)
it('keeps strand roots fixed, damps independent tips and resets after hiding', () => {
  const hair = new Hair()
  const neutral = hair.follow(rest, 16, false)
  const moving = hair.follow({ ...rest, y: 4, x: 5, hair: 3 }, 16, false)
  expect(new Set(Object.values(moving)).size).toBe(6)
  expect(moving.sideL).toBeGreaterThan(moving.sideR)
  for (let i = 0; i < 125; i++) hair.follow(rest, 16, false)
  for (const angle of Object.values(hair.follow(rest, 16, false))) expect(angle).toBeCloseTo(0, 4)
  expect(hair.follow({ ...rest, y: 14 }, 510, false)).toEqual(neutral)
  expect(hair.follow({ ...rest, hair: 6 }, 16, true)).toEqual(neutral)
})
it('stops idle breathing and hair simulation with motion disabled', () => {
  for (const config of [{ idle: false }, { reduced: true }, { intensity: 0 }]) {
    const a = new Animator()
    const input = {
      idle: true,
      reduced: false,
      intensity: 100,
      playing: false,
      loading: false,
      energy: 0,
      reactions: true,
      ...config,
    }
    const f = a.frame(1500, input)
    expect(f.inhale).toBe(0)
    expect(a.frame(1590, input).locks).toEqual(f.locks)
  }
})
it('bends the fingertips in sequence while keeping the grip seam fixed', () => {
  const path = source.split('<g id="m-cup-grip"')[1].match(/<path d="([^"]+)/)![1]
  const flex = fingerPath(path, 'grip')!
  const loose = flex(curlWeights(0.2))
  expect(loose).toMatch(/^M32 212\s+C32 /)
  expect(loose.endsWith('56 197.23 56 212')).toBe(true)
  const half = curlWeights(0.68)
  expect(half.every((n, i) => !i || n > half[i - 1])).toBe(true)
  expect(flex(half)).not.toBe(loose)
  expect(
    flex(curlWeights(1))
      .match(/[\d.]+/g)!
      .map(Number),
  ).toEqual(path.match(/[\d.]+/g)!.map(Number))
})
