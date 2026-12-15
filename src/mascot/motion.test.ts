import { it, expect } from 'vitest'
import {
  Animator,
  bass,
  pose,
  needsSpectrum,
  headsetDuration,
  wakeDuration,
  type Input,
  type Mode,
} from './motion'
import { rig, skeleton } from './rig'
import source from './musika.svg?raw'
const quiet: Input = {
  playing: false,
  loading: false,
  idle: true,
  reactions: true,
  intensity: 100,
  reduced: false,
  energy: 0,
}
const play = { ...quiet, playing: true }
const modes: Mode[] = ['idle', 'listening', 'bored', 'clicked']
const frame = (mode: Mode, variant: number, t: number) =>
  pose({ mode, variant, start: 0, end: 5000 }, t, 1, 0.44, 0)

it.each(modes)('%s has four distinct moving poses wired to the actual SVG', (mode) => {
  const nodes = Array.from(source.matchAll(/data-part="([^"]+)"/g), (m) => ({
    dataset: { part: m[1] },
    getAttribute: () => '',
    setAttribute: (_: string, value: string) => expect(value).not.toMatch(/NaN|undefined|Infinity/),
  }))
  const render = rig({ querySelectorAll: () => nodes, dataset: {} } as unknown as HTMLElement)
  const poses = new Set()
  for (let variant = 0; variant < 4; variant++) {
    const a = frame(mode, variant, 1850)
    expect(a).not.toEqual(frame(mode, variant, 2460))
    poses.add(JSON.stringify(a))
    render({ ...a, mode, variant, phones: mode === 'listening' ? 1 : 0.45 })
  }
  expect(poses.size).toBe(4)
})
it('poses move individual features and gestures at the expected times', () => {
  expect(frame('idle', 1, 1850).shut).toBe(1)
  expect(frame('idle', 2, 2500).tilt).toBeGreaterThan(5)
  expect(frame('idle', 3, 1200).look).toBeGreaterThan(0)
  expect(frame('listening', 2, 2500).happy).toBe(1)
  expect(frame('listening', 3, 2500).bounce).toBeGreaterThan(frame('listening', 0, 2500).bounce)
  expect(frame('bored', 0, 2500).yawn).toBe(1)
  expect(frame('bored', 1, 2500).chin).toBe(1)
  expect(frame('bored', 2, 2500).sleep).toBe(1)
  expect(frame('bored', 3, 2500).puff).toBe(1)
  expect(frame('clicked', 0, 2500).annoyed).toBe(1)
  expect(frame('clicked', 1, 2500).fold).toBe(1)
  expect(frame('clicked', 2, 2500).turn).toBeLessThan(-5)
  expect(frame('clicked', 3, 2500).blush).toBe(1)
})
it('waits 30 seconds after playback and defers boredom during buffering', () => {
  const a = new Animator()
  expect(a.frame(0, quiet).mode).toBe('idle')
  expect(a.frame(29999, quiet).mode).toBe('idle')
  expect(a.frame(30000, quiet).mode).toBe('bored')
  expect(a.frame(30200, play).mode).toBe('listening')
  expect(a.frame(30300, quiet).mode).toBe('idle')
  expect(a.frame(60300, { ...play, loading: true }).mode).toBe('idle')
  expect(a.frame(60800, play).mode).toBe('listening')
})
it('holds the cups, blinks under the band and seats them before releasing', () => {
  const a = new Animator(() => 0.16)
  const at = (phase: number) => a.frame(phase * headsetDuration, play)
  expect(at(0).phones).toBe(0)
  const pickup = at(0.26)
  expect(pickup.up).toBeGreaterThan(0)
  expect(skeleton(pickup).bandY).toBeGreaterThan(100)
  const lift = at(0.41)
  expect(lift.shut).toBe(1)
  expect(skeleton(lift).reach).toBe(1)
  expect(skeleton(at(0.69))).toMatchObject({ bandY: 0, reach: 1, extension: 0 })
  expect(skeleton(at(0.85)).reach).toBeCloseTo(0.5)
  expect(at(1).phones).toBe(1)
  expect(a.frame(headsetDuration + 50, { ...play, loading: true }).phones).toBe(1)
  a.frame(headsetDuration + 60, { ...quiet, headphoneDelay: 0 })
  expect(a.frame(2 * headsetDuration + 60, quiet).phones).toBe(0)
})
it('reverses in place during pickup, fitting or release and resumes without a jump', () => {
  for (const phase of [0.16, 0.41, 0.58, 0.84]) {
    const a = new Animator()
    a.frame(0, play)
    const t = headsetDuration * phase
    const before = skeleton(a.frame(t, play))
    a.click(t)
    expect(a.frame(t, { ...quiet, headphoneDelay: 0 }).phones).toBeCloseTo(phase)
    expect(a.frame(t + 30, quiet).phones).toBeLessThan(phase)
    const after = skeleton(a.frame(t + 60, play))
    expect(after.bandY).toBeCloseTo(before.bandY)
    expect(after.extension).toBeCloseTo(before.extension)
    expect(a.frame(t + headsetDuration, play).phones).toBe(1)
  }
})
it('cycles through all variants without immediate repeats even across bags', () => {
  for (const mode of modes) {
    const a = new Animator(() => 0.5)
    a.frame(0, quiet)
    const variants = []
    for (let i = 0; i < 8; i++) {
      const now = (mode === 'bored' ? 31000 : 0) + i * 7500
      if (mode === 'idle' && i > 0) a.frame(now - 100, play)
      if (mode === 'clicked') a.click(now)
      const f = a.frame(now, mode === 'listening' ? play : quiet)
      expect(f.mode).toBe(mode)
      expect(f.variant).not.toBe(variants.at(-1))
      variants.push(f.variant)
    }
    expect(new Set(variants.slice(0, 4)).size).toBe(4)
  }
})
it('rapid clicks replace the current reaction and recover to actual playback', () => {
  const a = new Animator()
  a.frame(0, play)
  for (let t = 20; t <= 1500; t += 20) {
    a.click(t)
    expect(a.frame(t, t % 3 ? quiet : play).mode).toBe('clicked')
    expect(a.reactionEnd - t).toBeGreaterThanOrEqual(2000)
    expect(a.reactionEnd - t).toBeLessThanOrEqual(4000)
  }
  const end = a.reactionEnd
  expect(a.frame(end - 1, { ...play, loading: true }).mode).toBe('clicked')
  expect(a.frame(end, play).mode).toBe('listening')
  a.click(end + 100)
  expect(a.frame(end + 5000, quiet).mode).toBe('idle')
})
it('respects static, disabled and reduced motion settings', () => {
  const a = new Animator()
  a.click(20)
  expect(a.frame(50, { ...quiet, reactions: false }).mode).toBe('idle')
  expect(a.frame(40000, { ...quiet, idle: false }).mode).toBe('idle')
  const still = { ...play, reduced: true }
  const seated = a.frame(45000, still)
  expect(seated.phones).toBe(1)
  expect(skeleton(seated).reach).toBe(0)
  expect(seated).toEqual(a.frame(46000, still))
  expect(a.frame(47000, { ...quiet, intensity: 0 }).phones).toBe(1)
  expect(a.removalTime).toBe(55000)
  expect(a.frame(55000, { ...quiet, intensity: 0 }).phones).toBe(0)
})
it('uses fresh low bins for bobbing even without a spectrum component', () => {
  const preferences = { spectrum: false, mascot: true, reactive: true, intensity: 100 }
  expect(needsSpectrum(preferences, true, false)).toBe(true)
  expect(needsSpectrum(preferences, true, true)).toBe(false)
  expect(needsSpectrum({ ...preferences, reactive: false }, true, false)).toBe(false)
  expect(needsSpectrum({ ...preferences, spectrum: true }, false, false)).toBe(false)
  expect(bass([...Array(10).fill(0), 1], 0)).toBe(0)
  expect(bass([1, 1], 301)).toBe(0)
  const energy = bass([0.55, 0.45], 10)
  const a = new Animator(() => 0.5)
  a.frame(0, play)
  expect(a.frame(700, { ...play, energy }).bounce).toBeGreaterThan(1)
  expect(a.frame(2500, play).bounce).toBeLessThan(0.01)
})
it('goes from bored to a sustained, closed-eye sleep after five quiet minutes', () => {
  const a = new Animator()
  a.frame(0, quiet)
  expect(a.sleepAt).toBe(300000)
  expect(a.frame(299999, quiet).mode).toBe('bored')
  expect(a.frame(300000, quiet).mode).toBe('sleeping')
  const settled = a.frame(303000, quiet)
  expect(settled.shut).toBe(1)
  expect(settled.dream).toBe(1)
  expect(a.frame(304111, quiet).shoulders).not.toBe(settled.shoulders)
  expect(a.frame(3600000, quiet)).toMatchObject({ mode: 'sleeping', shut: 1, phones: 0 })
})
it('wakes on interaction even when pouts are off, ignores repeated taps, and can nap again', () => {
  const a = new Animator()
  const input = { ...quiet, reactions: false, sleepMinutes: 1 }
  a.frame(0, input)
  const resting = a.frame(64000, input)
  a.click(64000)
  const start = a.frame(64000, input)
  expect(start.mode).toBe('waking')
  expect(start.tilt).toBeCloseTo(resting.tilt)
  expect(start.shut).toBe(1)
  for (let dt = 1; dt < wakeDuration; dt += 40) {
    a.click(64000 + dt)
    expect(a.frame(64000 + dt, input).mode).toBe('waking')
  }
  expect(a.frame(64000 + wakeDuration, input).mode).toBe('idle')
  expect(a.frame(123999, input).mode).toBe('bored')
  expect(a.frame(124000, input).mode).toBe('sleeping')
})
it('waits for actual playback then raises the headset after the yawn', () => {
  const a = new Animator()
  a.frame(0, quiet)
  a.frame(304000, quiet)
  expect(a.frame(305000, { ...play, loading: true }).mode).toBe('sleeping')
  expect(a.frame(306000, play).mode).toBe('waking')
  expect(a.frame(306385, play).shut).toBeLessThan(0.65)
  const rub = a.frame(306960, play)
  expect(rub.shut).toBe(1)
  expect(Math.max(rub.rubL, rub.rubR)).toBeGreaterThan(0.9)
  expect(rub.phones).toBe(0)
  const stretch = a.frame(308600, play)
  expect(stretch.yawn).toBeGreaterThan(0.5)
  expect(stretch.phones).toBe(0)
  expect(a.frame(309410, play).glimmer).toBeGreaterThan(0.8)
  const grip = a.frame(309840, play)
  expect(skeleton(grip).reach).toBe(1)
  expect(skeleton(grip).bandY).toBeGreaterThan(100)
  const listening = a.frame(310400, play)
  expect(listening.mode).toBe('listening')
  expect(skeleton(listening)).toMatchObject({ bandY: 0, reach: 1 })
  expect(a.frame(310900, play).phones).toBe(1)
})
it('recovers from buffering and pausing during wake-up without a second wake', () => {
  const a = new Animator()
  a.frame(0, quiet)
  a.frame(400000, quiet)
  a.frame(401000, play)
  expect(a.frame(402000, { ...play, loading: true }).mode).toBe('waking')
  expect(a.frame(402500, quiet).phones).toBe(0)
  expect(a.frame(405500, quiet).mode).toBe('idle')
  expect(a.frame(405600, play).mode).toBe('listening')
})
it('shares elapsed silence across a newly opened window, hidden playback and interactions', () => {
  const sidebar = new Animator(),
    desktop = new Animator()
  sidebar.frame(0, quiet)
  expect(sidebar.frame(314000, quiet).mode).toBe('sleeping')
  expect(desktop.frame(100, { ...quiet, quietSince: -313900 })).toMatchObject({
    mode: 'sleeping',
    shut: 1,
  })
  expect(desktop.frame(500, { ...quiet, quietSince: 500 }).mode).toBe('waking')
  expect(sidebar.frame(314400, { ...quiet, quietSince: 314400 }).mode).toBe('waking')
  expect(sidebar.frame(700000, { ...quiet, quietSince: 699800 }).mode).toBe('idle')
})
it('allows Never, and renders static sleep and instant wake when motion is reduced', () => {
  for (const config of [{ reduced: true }, { intensity: 0 }]) {
    const a = new Animator()
    const still = { ...quiet, ...config }
    a.frame(0, still)
    const nap = a.frame(300001, still)
    expect(nap).toMatchObject({ mode: 'sleeping', shut: 1, dream: 1 })
    expect(a.frame(330000, still)).toEqual(nap)
    a.click(340000)
    expect(a.frame(340000, still).mode).toBe('idle')
  }
  const a = new Animator()
  a.frame(0, quiet)
  expect(a.frame(9000000, { ...quiet, sleepMinutes: 0 }).mode).toBe('bored')
  expect(a.sleepAt).toBe(Infinity)
})
it('animates all sleeping and waking variants through the real named layers', () => {
  const nodes = Array.from(source.matchAll(/data-part="([^"]+)"/g), ([, part]) => ({
    dataset: { part },
    getAttribute: () => '',
    setAttribute: (_: string, value: string) => expect(value).not.toMatch(/NaN|undefined|Infinity/),
  }))
  const render = rig({ querySelectorAll: () => nodes, dataset: {} } as unknown as HTMLElement)
  for (const mode of ['sleeping', 'waking'] as const) {
    const samples = new Set()
    for (let variant = 0; variant < 4; variant++) {
      const scene = { mode, variant, start: 0, end: mode === 'sleeping' ? Infinity : wakeDuration }
      const stamp = mode === 'sleeping' ? 5170 : 935
      const f = pose(scene, stamp, 1, 0, 0)
      render({ ...f, mode, variant, phones: 0 })
      samples.add(JSON.stringify(f))
    }
    expect(samples.size).toBe(4)
  }
})
it('cycles through all four eye rubs and hand covers independently across naps', () => {
  const a = new Animator(() => 0.37)
  const rubs: number[] = [],
    covers: string[] = []
  a.frame(0, quiet)
  for (let i = 1; i <= 12; i++) {
    const now = 310000 * i
    expect(a.frame(now, quiet).mode).toBe('sleeping')
    a.click(now)
    rubs.push(a.frame(now, quiet).variant)
    const yawn = a.frame(now + 2600, quiet)
    covers.push((yawn.coverL ? 'left' : 'right') + (yawn.cupped ? 'cupped' : 'open'))
    expect(a.frame(now + wakeDuration + 1, quiet).mode).toBe('idle')
  }
  for (const sequence of [rubs, covers]) {
    for (let i = 0; i < sequence.length; i += 4)
      expect(new Set<string | number>(sequence.slice(i, i + 4)).size).toBe(4)
    for (let i = 1; i < sequence.length; i++) expect(sequence[i]).not.toBe(sequence[i - 1])
  }
})
