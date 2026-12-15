import { it, expect } from 'vitest'
import { Animator, pose, type Input } from './motion'
import { skeleton, gestures } from './rig'
import { drowsiness, sharedScene } from './expressions'
import {
  HeadPat,
  adjustment,
  currentRhythm,
  hash,
  headsetPhase,
  variantAt,
  type PortraitState,
  type Reaction,
  type RhythmFrame,
  moodAt,
} from './personality'

const resting: PortraitState = {
  seed: 12,
  now: 0,
  revision: 1,
  generation: 1,
  received: 0,
  quietSince: 0,
  listeningSince: null,
  wakeAt: null,
  shortNap: false,
  naps: 0,
  reaction: null,
  headset: { from: 0, at: 0, removeAt: 0 },
  mood: { at: 0, contentment: 0, annoyance: 0, curiosity: 0 },
}
const playing: PortraitState = {
  ...resting,
  quietSince: null,
  listeningSince: 0,
  headset: { from: 0, at: 0, removeAt: null },
}
const idle: Input = {
  playing: false,
  loading: false,
  idle: true,
  reactions: true,
  reduced: false,
  intensity: 100,
  energy: 0,
}
const play: Input = { ...idle, playing: true, energy: 0.42, shared: playing }
const rhythm: RhythmFrame = {
  periodMs: 500,
  phase: 0,
  confidence: 1,
  energy: 0.65,
  accent: 0.2,
  sustain: 0,
}
const pat: Reaction = { id: 1, kind: 'pat', at: 400, until: 2750, variant: 0, level: 0, x: 1, y: 0 }
const sample = (t: number, options: Partial<Input>) =>
  new Animator(() => 0.5).frame(t, { ...idle, ...options })

it('keeps native reaction and headset timing across independent clocks and hidden intervals', () => {
  const first = new Animator(() => 0.12)
  const later = new Animator(() => 0.79)
  first.frame(0, play)
  for (const t of [300, 670, 1240, 1500, 12345, 120000, 350000]) {
    const a = first.frame(t, play)
    const b = later.frame(20, { ...play, shared: { ...playing, now: t, received: 20 } })
    expect(b.phones).toBeCloseTo(a.phones)
    expect(b.variant).toBe(a.variant)
  }
  const cue = { ...pat, kind: 'click' as const, level: 3, variant: 1 }
  const hidden = { ...resting, now: 950, received: 50, reaction: cue }
  expect(sample(120, { shared: hidden })).toMatchObject({
    mode: 'clicked',
    variant: 1,
    reaction: 'click',
  })
  expect(sample(3200, { shared: hidden }).mode).toBe('idle')
  expect(sample(50, { shared: { ...hidden, now: 340000 } }).mode).toBe('sleeping')
})
it('restores the collar and releases both hands on either clock, even without idle motion', () => {
  const headset = { from: 0, at: 0, removeAt: 2400, neck: true, stowAt: 61000 }
  const shared = { ...resting, headset, quietSince: 2400 }
  const options = { shared, idle: false, sleepMinutes: 1 }
  const late = { ...options, shared: { ...shared, now: 6000, received: 50 } }
  const parked = sample(6000, options)
  expect(sample(50, late)).toEqual(parked)
  expect(parked).toMatchObject({ phones: 0, neck: true, stow: 0 })
  expect(gestures(parked).reach).toBe(0)
  expect(gestures({ ...parked, chin: 1 }).support).toBe(1)
  expect(gestures(sample(3100, options)).reach).toBe(1)
  expect(gestures(sample(61700, options)).reach).toBe(1)
  expect(sample(62400, options)).toMatchObject({ neck: false, mode: 'sleeping' })
  expect(sample(3100, { ...options, reduced: true })).toMatchObject({ phones: 0, neck: true })
  expect(sample(61700, { ...options, intensity: 0 }).neck).toBe(false)
})
it('uses the same pause choices in the browser preview', () => {
  for (const headphoneRest of ['neck', 'away'] as const) {
    const a = new Animator()
    const input = { ...idle, headphoneRest, headphoneDelay: 0 }
    a.frame(0, { ...input, playing: true })
    a.frame(1500, { ...input, playing: true })
    a.frame(1500, input)
    expect(a.frame(3000, input).neck).toBe(headphoneRest === 'neck')
    a.frame(3100, { ...input, playing: true })
    expect(a.frame(4700, { ...input, playing: true }).phones).toBe(1)
  }
})
it('cycles through complete non-repeating shared variation sets', () => {
  for (let seed = 0; seed < 20; seed++) {
    const choices = Array.from({ length: 24 }, (_, slot) => variantAt(seed, slot))
    for (let i = 0; i < 24; i += 4) expect(new Set(choices.slice(i, i + 4)).size).toBe(4)
    expect(choices.every((v, i) => !i || v !== choices[i - 1])).toBe(true)
  }
})
it('holds only seated headphones, and reverses from the current position', () => {
  const h = { at: 0, from: 0, removeAt: 11000 }
  expect(headsetPhase(h, 10999, 1400)).toBe(1)
  expect(headsetPhase(h, 11700, 1400)).toBeCloseTo(0.5)
  expect(headsetPhase({ ...h, at: 11700, from: 0.5, removeAt: null }, 12050, 1400)).toBeCloseTo(
    0.75,
  )
  expect(headsetPhase({ ...h, removeAt: 700 }, 1050, 1400)).toBeCloseTo(0.25)
  expect(sample(13000, { ...play, loading: true }).phones).toBe(1)
  const preview = new Animator()
  preview.frame(0, { ...idle, playing: true })
  preview.frame(1500, { ...idle, playing: true })
  preview.frame(1600, idle)
  expect(preview.frame(9200, idle).phones).toBe(1)
  expect(preview.frame(9300, { ...idle, playing: true }).phones).toBe(1)
})
it('predicts the next beat and relaxes when confidence falls, synchronization is off or data is stale', () => {
  const scene = { mode: 'listening' as const, variant: 0, start: 0, end: 5000 }
  const move = (signal: RhythmFrame) => pose(scene, 1600, 1, 0.67, 0, false, signal)
  const off = currentRhythm(rhythm, 250, false)!
  expect(currentRhythm(rhythm, 300, true)).toBeUndefined()
  expect(off.confidence).toBe(0)
  expect(currentRhythm(rhythm, 100, true)!.phase).toBeCloseTo(0.2)
  expect(move(rhythm).y - move({ ...rhythm, phase: 0.5 }).y).toBeGreaterThan(4)
  expect(move(off).y).toBe(move({ ...off, phase: 0 }).y)
  expect(move({ ...rhythm, sustain: 1 })).toMatchObject({ shut: 1, happy: 1 })
  expect(move({ ...rhythm, accent: 1 }).bounce).toBeGreaterThan(move(rhythm).bounce)
})
// Measure the travel the rig actually renders over several listening variations.
// The pulse arrives on the audio clock, independently of animation frames.
function nods(energy: number, confidence: number, jitter = false, intensity = 100) {
  const animator = new Animator(() => 0.5)
  const samples: number[] = []
  for (let i = 0; i < 26 * 60; i++) {
    const now = i * (1000 / 60)
    const at = Math.floor(now / 43) * 43
    const signal = currentRhythm(
      {
        ...rhythm,
        periodMs: 400,
        energy,
        accent: 0,
        confidence: jitter ? 0.5 + Math.sin(at / 250) * 0.28 : confidence,
        phase: (at / 400 + (jitter ? 0.23 * Math.cos(at / 70) : 0)) % 2,
      },
      now - at,
      true,
    )
    const frame = animator.frame(now, { ...play, rhythm: signal, energy, intensity })
    if (now >= 2000) samples.push(skeleton(frame).y)
  }
  return samples
}

it('keeps loud nods visible through weak beat estimates and changes of pose', () => {
  for (const confidence of [0.15, 1]) {
    const y = nods(0.9, confidence)
    for (let i = 0; i <= y.length - 60; i += 12) {
      const second = y.slice(i, i + 60)
      expect(Math.max(...second) - Math.min(...second)).toBeGreaterThan(9)
    }
  }
  const quiet = nods(0.05, 0)
  expect(Math.max(...quiet) - Math.min(...quiet)).toBeLessThan(7)
  expect(new Set(nods(1, 1, false, 0)).size).toBe(1)
})

it('reaches the downstroke on each confident beat even across the scene boundary', () => {
  const y = nods(0.9, 1)
  // 400 ms at 60 fps is 24 display frames per beat.
  for (let i = 0; i + 12 < y.length; i += 24) {
    expect(y[i] - y[i + 12]).toBeGreaterThan(7)
  }
})

it('steers through late phase corrections without jerks or clipping at high intensity', () => {
  const y = nods(0.93, 0, true)
  const acceleration = y.slice(2).map((v, i) => Math.abs(v - 2 * y[i + 1] + y[i]))
  expect(Math.max(...acceleration)).toBeLessThan(1.2)
  const strong = nods(1, 1, false, 160)
  expect(Math.max(...strong)).toBeLessThan(13)
  expect(Math.min(...strong)).toBeGreaterThan(-6)
})

it('recognizes deliberate hair strokes with cooldown, rejects flyovers, jitter and timeouts', () => {
  const p = new HeadPat()
  const path = (points: number[], at: number, y = 55, step = 110) =>
    points.map((x, i) => p.sample(x, y, at + i * step)).filter(Boolean)
  expect(path([90, 120, 170, 210], 0)).toEqual([])
  expect(path([120, 195, 120, 195], 1500, 112)).toEqual([])
  expect(path([130, 137, 124, 140, 130], 2200)).toEqual([])
  expect(path([125, 198, 125, 198], 3000, 55, 600)).toEqual([])
  expect(path([115, 201, 110, 193], 6000)).toEqual(['patRight'])
  expect(path([195, 112, 203, 111], 6700)).toEqual([])
  expect(path([195, 112, 203, 111], 9000)).toEqual(['patLeft'])
})
it('renders four pats, cancelable context and direction-sensitive drag poses', () => {
  const frame = (reaction: Reaction, t = 1300, settings: Partial<Input> = {}) =>
    sample(t, { shared: { ...resting, reaction }, ...settings })
  const pats = [0, 1, 2, 3].map((variant) => frame({ ...pat, variant }))
  expect(new Set(pats.map((f) => f.tilt)).size).toBe(4)
  expect(pats.every((f) => f.happy > 0.9)).toBe(true)
  expect(frame(pat, 1300, { headPats: false }).reaction).toBeUndefined()
  const star = { ...pat, kind: 'favorite' as const }
  expect(frame(star).glimmer).toBeGreaterThan(0.5)
  expect(frame(star, 1300, { contextual: false }).reaction).toBeUndefined()
  const drag = { ...pat, kind: 'drag' as const, level: 2 }
  expect(frame(drag, 500).tilt).toBeLessThan(frame({ ...drag, x: -1 }, 500).tilt)
  expect(frame(drag, 500, { dragReactions: false }).reaction).toBeUndefined()
  expect(frame(drag, 500, { reduced: true }).tilt).toBe(0)
  expect(frame({ ...pat, kind: 'track' }).up).toBeGreaterThan(2)
})
it('responds to repeated clicks with stronger expressions and decays toward neutral', () => {
  const click = (level: number) =>
    sample(1350, { shared: { ...resting, reaction: { ...pat, kind: 'click', level, variant: 1 } } })
  expect(click(1).puff).toBeLessThan(click(2).puff)
  expect(click(3).fold).toBeGreaterThan(0.8)
  expect(click(4).annoyed).toBe(1)
  const m = moodAt({ at: 0, annoyance: 1, contentment: 1, curiosity: 1 }, 15000)
  expect(m.annoyance).toBe(0)
  expect(m.curiosity).toBeLessThan(m.contentment)
})
it('scales the pre-sleep progression, differentiates short naps, and respects Never', () => {
  for (const m of [1, 3, 5, 10, 15, 30, 60]) {
    const end = m * 60000
    expect(drowsiness(29999, m)).toBe(0)
    expect(drowsiness(end - 1200, m)).toBeGreaterThan(0.9)
    expect(sample(end - 800, { shared: resting, sleepMinutes: m }).shut).toBeGreaterThan(0.76)
    expect(sharedScene(resting, end, { ...idle, sleepMinutes: m }).mode).toBe('sleeping')
  }
  expect(drowsiness(700000, 0)).toBe(0)
  const wake = {
    ...resting,
    wakeAt: 1000,
    quietSince: 1000,
    naps: 1,
    reaction: { ...pat, until: 8000 },
  }
  const grumpy = sample(4730, { shared: { ...wake, shortNap: true } })
  expect(grumpy.mode).toBe('waking')
  expect(grumpy.frown).toBeGreaterThan(sample(4730, { shared: wake }).frown)
})
it('alternates independent hands every 60–150 seconds and maintains wrist contact on the rail', () => {
  const first = 60000 + (hash(playing.seed) % 90001)
  const hands = []
  for (const t of [first + 825, 210825]) {
    const f = sample(t, play)
    const s = skeleton(f)
    const left = f.adjustL > 0
    hands.push(left)
    const hand = left ? s.left : s.right
    expect(hand.amount).toBe(1)
    expect(hand.nudge).toBeLessThan(-2)
    expect((left ? s.right : s.left).amount).toBe(0)
    const cut = gestures({ ...f, fold: 1, phones: 0.42 })
    expect(cut.reach).toBe(1)
    expect(cut.adjust).toBe(0)
    expect(sample(t, { ...play, contextual: false }).adjustL).toBe(0)
  }
  expect(hands[0]).not.toBe(hands[1])
  let last = 0
  for (let t = 0; t < 2100000; t += 50) {
    const offset = adjustment(t, 80)
    if (offset && offset.ms < 50) {
      const start = t - offset.ms
      expect(start - last).toBeGreaterThanOrEqual(60000)
      expect(start - last).toBeLessThanOrEqual(150000)
      last = start
    }
  }
})
