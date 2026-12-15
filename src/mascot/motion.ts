import {
  cueEnabled,
  headsetPhase,
  type PersonalityOptions,
  type Reaction,
  type RhythmFrame,
} from './personality'
import { personality, sharedScene } from './expressions'
import { Hair } from './hair'
export type Mode = 'idle' | 'listening' | 'bored' | 'clicked' | 'sleeping' | 'waking'
export const sleepOptions = [1, 3, 5, 10, 15, 30, 60, 0]
export const defaultSleepMinutes: number = 5
export const wakeDuration = 4400
const headsetDelay = 3420
export const headsetDuration = 1400
export type Input = PersonalityOptions & {
  playing: boolean
  loading: boolean
  idle: boolean
  reactions: boolean
  intensity: number
  reduced: boolean
  energy: number
  sleepMinutes?: number
  quietSince?: number
}
export type Scene = {
  mode: Mode
  variant: number
  coverVariant?: number
  start: number
  end: number
}
const clamp = (n: number) => Math.min(1, Math.max(0, n))
const smooth = (x: number) => clamp(x) ** 2 * (3 - 2 * clamp(x))
const pulse = (x: number, c: number, w: number) => smooth(1 - Math.abs(x - c) / w)
export function needsSpectrum(
  prefs: { spectrum: boolean; mascot: boolean; reactive: boolean; intensity: number },
  visible: boolean,
  reduced: boolean,
) {
  return (
    visible &&
    (prefs.spectrum || (prefs.mascot && prefs.reactive && prefs.intensity > 0 && !reduced))
  )
}
export function bass(bins: number[], age: number) {
  if (age > 300 || bins.length === 0) return 0
  const n = Math.min(10, bins.length)
  let sum = 0
  for (let i = 0; i < n; i++) sum += bins[i] ** 2
  return clamp(Math.sqrt(sum / n) * 1.7) * clamp((300 - age) / 180)
}

const relaxedRate = (energy: number) => 1 / (1100 - 340 * clamp(energy))

// Keep a continuous phase between FFT messages. Late or revised estimates
// can speed up or slow down the nod, but cannot reverse it mid-stroke.
class ListeningPulse {
  private phase = 0
  private speed = 0
  private generation?: number

  advance(now: number, dt: number, energy: number, signal?: RhythmFrame, generation?: number) {
    const lock = signal && signal.periodMs > 0 ? smooth((signal.confidence - 0.24) / 0.5) : 0
    const free = relaxedRate(energy)
    const target = signal && lock > 0 ? 1 / signal.periodMs : free
    if (!this.speed || dt > 300 || this.generation !== generation) {
      this.generation = generation
      this.speed = lock > 0.5 ? target : free
      this.phase = lock > 0.5 && signal ? signal.phase : (now * free) % 2
    } else {
      const rate = free + lock * (target - free)
      this.speed += (rate - this.speed) * (1 - Math.exp(-dt / (lock > 0.5 ? 135 : 750)))
      let step = dt * this.speed
      if (signal && lock) {
        const error = signal.phase - (this.phase + step)
        const nearest = error - Math.round(error)
        const correction = nearest * lock * (1 - Math.exp(-dt / 135))
        step += Math.max(-step * 0.42, Math.min(step * 0.42, correction))
      }
      this.phase = (this.phase + step) % 2
    }
    // Lead the pose filter so the low point falls near the detected onset.
    return this.phase + 40 * this.speed
  }
}

// Pose channels use continuous weights, allowing interrupted gestures to blend out.
export function pose(
  scene: Scene,
  now: number,
  power: number,
  beat: number,
  blink: number,
  still = false,
  rhythm?: RhythmFrame,
  expression = 1,
  beatPhase = rhythm?.confidence ? rhythm.phase : now * relaxedRate(beat),
) {
  const { mode, variant: v, start, end } = scene
  const s = still ? 0 : (now - start) / 1000
  const p = still ? 0.45 : clamp((now - start) / (end - start))
  const a = still ? 1 : smooth((now - start) / 350) * smooth((end - now) / 430)
  const wave = Math.sin(s * 3.35),
    cycle = Math.sin(s * 6.7)
  const breath = still ? 0 : Math.sin(now / 610)
  const m = still ? 0 : power
  const q = {
    x: 0,
    y: breath * 1.8 * m,
    tilt: 0,
    shoulders: breath * 2.7 * m,
    inhale: still
      ? 0
      : -Math.sin(now / 610 - 0.22) * Math.min(1.3, m) * (mode === 'listening' ? 0.43 : 1),
    surprise: 0,
    curious: 0,
    delight: 0,
    turn: 0,
    look: 0,
    up: 0,
    shut: blink,
    happy: 0,
    frown: 0,
    brow: 0,
    blush: 0,
    puff: 0,
    yawn: 0,
    rubR: 0,
    rubL: 0,
    sweepR: 0,
    sweepL: 0,
    rollR: 0,
    rollL: 0,
    coverR: 0,
    coverL: 0,
    coverAngle: 0,
    cupped: 0,
    fold: 0,
    nudge: 0,
    adjustR: 0,
    adjustL: 0,
    chin: 0,
    sleep: 0,
    dream: 0,
    drift: 0,
    glimmer: 0,
    annoyed: 0,
    fluster: 0,
    bounce: 0,
    hair: still ? 0 : Math.sin(now / 480) * m,
  }
  // A right or left palm, held upright or swept across the lips. Choose
  // separately from the mood so repeated bored yawns don't all use one hand.
  const coverStyle = scene.coverVariant ?? v
  const coverSide = coverStyle % 2 ? -1 : 1
  function coverMouth(weight: number) {
    if (still || weight <= 0) return
    if (coverSide === 1) q.coverR = weight
    else q.coverL = weight
    q.coverAngle = ([17, 29, 32, 42][coverStyle] + 3 * q.yawn) * weight
    q.cupped = coverStyle >= 2 ? weight : 0
    q.tilt += coverSide * [3, 5, -4, -6][coverStyle] * weight
    q.turn += coverSide * (coverStyle < 2 ? 1.5 : -2.7) * weight
    q.blush += 0.19 * weight
  }
  if (mode === 'idle') {
    if (v === 0) {
      q.shoulders += 2.5 * breath * m * a
      q.tilt = 1.8 * wave * m * a
    }
    if (v === 1) {
      q.shut = Math.max(blink, pulse(p, 0.37, 0.03), pulse(p, 0.44, 0.03))
      q.y += a * 2 * m
    }
    if (v === 2) {
      q.curious = a
      q.tilt = 10 * a * m
      q.up = -3 * a
      q.brow = -4 * a
      q.turn = 2 * a
    }
    if (v === 3) {
      q.look = (smooth((p - 0.14) / 0.06) - 2 * smooth((p - 0.48) / 0.08)) * 4 * a
      q.turn = q.look * 1.4 * m
      q.tilt = q.look * m
    }
  }
  if (mode === 'listening') {
    const energy = clamp(beat)
    const accent = rhythm?.accent ?? 0
    const sustained = smooth(((rhythm?.sustain ?? 0) - 0.32) / 0.53)
    const sway = still ? 0 : Math.sin(now / 1070)
    const nod = Math.cos(beatPhase * 2 * Math.PI)
    const side = still ? 0 : Math.sin(beatPhase * Math.PI)
    // Energy controls travel even while the tempo is uncertain. Only the
    // variation rides the scene envelope, so every change keeps the pulse.
    const motion = m * expression
    const strength = motion * energy
    const lift = v === 3 ? 1.6 : v === 1 ? -0.7 : 0
    q.bounce = motion * ((2.7 + v * 0.28 * a) * energy + 1.35 * accent)
    q.y += q.bounce + (7.9 + lift * a) * strength * nod + (1 - energy) * motion * 1.3 * sway
    q.tilt = (4.3 + (v === 1 ? 4.8 : 0) * a) * strength * side + 2 * motion * sway
    q.shoulders += strength * (nod + 0.4 * accent) * (2.4 + (v === 3 ? 2.3 : 0) * a)
    q.hair += strength * Math.sin(beatPhase * 2 * Math.PI - 0.9) * 2.3 + accent * motion
    if (v === 1) {
      q.x = 5 * a * (side * strength + 0.4 * motion * sway)
      q.look = 1.6 * sway * a
    }
    const enjoy = Math.max(sustained, v === 2 ? 1 : 0)
    q.happy = a * Math.max(enjoy, v === 3 ? 0.35 + 0.6 * energy : 0.12 + 0.23 * (1 - energy))
    q.shut = Math.max(blink, a * enjoy)
    q.blush = 0.55 * a * enjoy
    if (v === 3) q.fluster = 0.55 * a * energy * accent
    if (v === 3) q.delight = 0.68 * a * energy
  }
  if (mode === 'bored') {
    if (v === 0) {
      q.yawn = a * smoothYawn(p)
      coverMouth(smooth(p / 0.122) * smooth((1 - p) / 0.16))
      q.shut = Math.max(blink, q.yawn)
      q.y -= 7 * q.yawn * m
      q.brow = -3 * a
      q.shoulders -= 5 * q.yawn * m
    }
    if (v === 1) {
      // The palm arrives first. Shift the weight onto it a moment later,
      // then lift the cheek before lowering the wrist.
      const lean = still ? 1 : smooth((now - start - 115) / 430) * smooth((end - now - 165) / 420)
      q.chin = a
      q.tilt = -14 * lean
      q.x = -6 * lean
      q.turn = -3 * lean
      q.y += 5 * lean
      q.look = -3 * a
      q.up = -2 * a
      q.shut = Math.max(blink, 0.35 * a)
      q.frown = 0.65 * a
    }
    if (v === 2) {
      q.shut = Math.max(blink, a * (0.48 + 0.52 * pulse(p, 0.5, 0.32)))
      q.y += a * (6 - 3 * wave) * m
      q.tilt = 8 * a * m
      q.sleep = a
    }
    if (v === 3) {
      q.puff = a
      q.brow = 8 * a
      q.look = 3 * a
      q.turn = 4 * a
      q.tilt = -5 * a * m
      q.shoulders += cycle * 3 * a * m
    }
  }
  if (mode === 'sleeping') {
    // The first nod almost wakes her. The second settles into a long, slow breath.
    const settle = still ? 1 : smooth((s - 0.38) / 1.64)
    const nod = still ? 0 : pulse(s, 0.53, 0.52)
    const phase = (s * Math.PI * 2) / [4.8, 5.5, 5.1, 4.5][v]
    const inhale = Math.sin(phase) * Math.min(m, 1.35)
    q.shut = still ? 1 : Math.max(blink, 0.86 * nod, smooth((s - 0.58) / 0.86))
    q.dream = still ? 1 : smooth((s - 1.12) / 0.96)
    q.drift = Math.sin(phase - 0.45) * Math.min(m, 1.2)
    q.tilt = [14, 10, 17, 12][v] * settle + 1.45 * inhale * settle
    q.y = 4.8 * nod + (10.1 - 1.7 * inhale) * settle
    q.x = 5 * settle
    q.turn = 3 * settle
    q.shoulders = (4 - 3.2 * inhale) * settle
    q.inhale = Math.sin(phase - 0.22) * Math.min(1.35, m) * settle
    q.hair = 1.9 * q.drift * settle
    q.brow = -2.7 * settle
    // Cover the soft yawn before settling, then return both hands to rest.
    q.yawn = still ? 0 : 0.48 * pulse(s, 0.67, 0.27)
    q.shut = Math.max(q.shut, q.yawn * 1.9)
    coverMouth(smooth(s / 0.36) * smooth((1.45 - s) / 0.44))
    q.blush = 0.2 * settle
    q.happy = 0.09 * settle
  }
  if (mode === 'waking' && !still) {
    // Keep the lids closed through contact. Each hand approaches, makes
    // small elliptical strokes, then withdraws before the palm comes up.
    const rubWindow = (from: number, to: number) =>
      smooth((s - from) / 0.39) * smooth((to - s) / 0.36)
    const rubbing = smooth((s - 0.3) / 0.35) * smooth((1.92 - s) / 0.33)
    const rubPower = Math.min(1.3, m)
    const pathR = (s - 0.7) * [11, 10, 9, 12][v]
    const pathL = (s - 0.75) * [10, 13, 9, 11][v] + (v === 2 ? 0.85 : 0)
    q.rubR = v === 1 ? 0 : rubWindow(0.28, v === 3 ? 1.41 : 1.91)
    q.rubL = v === 0 ? 0 : rubWindow(v === 3 ? 0.85 : v === 2 ? 0.38 : 0.27, 1.94)
    q.sweepR = Math.sin(pathR) * rubPower * q.rubR
    q.sweepL = Math.sin(pathL) * rubPower * q.rubL
    q.rollR = Math.cos(pathR) * rubPower * q.rubR
    q.rollL = (v === 1 ? -1 : 1) * Math.cos(pathL) * rubPower * q.rubL

    const lift = smooth(s / 1.74)
    const stretch = pulse(s, [2.58, 2.63, 2.55, 2.61][v], 0.49)
    const peek = pulse(s, 0.385, 0.23)
    const smile = pulse(s, 3.73, 0.67)
    const flick = pulse(s, 3.27, 0.31)
    q.shut = Math.max(
      1 - smooth((s - 2.9) / 0.42) - 0.54 * peek - 0.41 * pulse(s, 2.06, 0.3),
      pulse(s, 3.55, 0.115),
      v % 2 ? pulse(s, 3.86, 0.105) : 0,
    )
    q.dream = 1 - smooth(s / 0.46)
    q.glimmer = pulse(s, 3.41, 0.49)
    q.surprise = flick * 0.55
    q.inhale = stretch
    q.y = 10 * (1 - lift) + 3 * rubbing - 5 * stretch + 2 * flick
    q.x = 5 * (1 - lift) + 1.7 * (q.rubL - q.rubR)
    q.tilt =
      12 * (1 - lift) +
      6 * (q.rubL - q.rubR) +
      1.5 * (q.sweepL - q.sweepR) -
      4 * stretch +
      3 * flick
    q.turn = 3 * (1 - lift) + (v % 2 ? 3 : -3) * smile
    q.shoulders = 4 * (1 - lift) - 4 * rubbing - (11 + v) * stretch + 3 * flick
    q.hair = (-4 * stretch + 4 * flick + (q.rollR - q.rollL) * 0.85) * m
    q.brow = -2 * (1 - lift) + 3 * rubbing - 5 * stretch - 9 * flick
    q.up = 2.7 * peek - 2 * flick
    q.blush = 0.2 * (1 - lift) + 0.2 * rubbing + 0.48 * smile
    q.yawn = pulse(s, [2.6, 2.65, 2.54, 2.62][v], 0.38) * [0.9, 0.76, 0.98, 0.81][v]
    q.happy = 0.92 * smile
    coverMouth(smooth((s - 1.86) / 0.41) * smooth((3.4 - s) / 0.37))
  }
  if (mode === 'clicked') {
    q.frown = a
    q.brow = 11 * a
    q.blush = 0.65 * a
    if (v === 0) {
      q.puff = a
      q.annoyed = a
      q.y += 5 * a
      q.x = 2 * cycle * a * m
    }
    if (v === 1) {
      q.fold = a
      q.tilt = 6 * a
      q.shoulders -= 5 * a
      q.annoyed = a
      q.shut = Math.max(blink, 0.35 * a)
    }
    if (v === 2) {
      q.turn = -12 * a
      q.look = -4 * a
      q.tilt = -11 * a
      q.x = -4 * a
      q.shut = Math.max(blink, a)
      q.puff = a * 0.6
    }
    if (v === 3) {
      q.blush = a
      q.brow = -7 * a
      q.up = 4 * a
      q.tilt = -5 * a
      q.y += 7 * a
      q.fluster = a
      q.look = 2 * a * wave * m
      q.shoulders -= 6 * a
    }
  }
  return q
}
function smoothYawn(p: number) {
  return smooth((p - 0.14) / 0.2) * smooth((0.8 - p) / 0.24)
}
export type Pose = ReturnType<typeof pose>
// phones is linear progress along the reversible pickup, fitting and release.
export type Frame = Pose & {
  neck?: boolean
  stow?: number
  locks?: ReturnType<Hair['follow']>
  phones: number
  mode: Mode
  variant: number
  reaction?: Reaction['kind']
}

type Variation = Mode | 'wakingCover' | 'sleepingCover' | 'boredCover'
export class Animator {
  private bags = new Map<Variation, number[]>()
  private last = new Map<Variation, number>()
  private scene: Scene = { mode: 'idle', variant: 0, start: 0, end: 0 }
  private quietSince?: number
  private deadline = Infinity
  private wakeFrom?: Pose
  private lastFrame?: number
  private blinkAt = -Infinity
  private glanceAt = -Infinity
  private glance = 0
  private phase = 0
  private pulse = new ListeningPulse()
  private neck = false
  private stowAt = Infinity
  private hair = new Hair()
  private beat = 0
  private previous?: Pose
  private wearing = false
  private removeAt = -Infinity
  private clockOffset = 0
  private session?: number
  private preview?: Reaction
  private taps: number[] = []
  private effectEnd = 0
  constructor(private random = Math.random) {}
  private pick(mode: Variation) {
    let bag = this.bags.get(mode)
    if (!bag?.length) {
      bag = [0, 1, 2, 3]
      for (let i = 3; i > 0; i--) {
        const j = Math.floor(this.random() * (i + 1))
        ;[bag[i], bag[j]] = [bag[j], bag[i]]
      }
      if (bag[3] === this.last.get(mode)) [bag[0], bag[3]] = [bag[3], bag[0]]
      this.bags.set(mode, bag)
    }
    const variant = bag.pop()!
    this.last.set(mode, variant)
    return variant
  }
  private select(mode: Mode, now: number) {
    const variant = this.pick(mode)
    // Each kind of yawn cycles independently, even when every nap ends in a wake.
    let coverVariant: number | undefined
    if (mode === 'sleeping' || mode === 'waking' || (mode === 'bored' && variant === 0)) {
      coverVariant = this.pick(`${mode}Cover`)
    }
    const duration =
      mode === 'sleeping'
        ? Infinity
        : mode === 'waking'
          ? wakeDuration
          : mode === 'clicked'
            ? 2000 + 2000 * this.random()
            : mode === 'bored'
              ? 3600 + 2100 * this.random()
              : 4300 + 3000 * this.random()
    this.scene = { mode, variant, coverVariant, start: now, end: now + duration }
  }
  click(now: number) {
    if (this.scene.mode === 'waking' && now < this.scene.end) return
    this.quietSince = now
    if (this.scene.mode === 'sleeping') {
      this.wake(now)
      return
    }
    this.select('clicked', now)
    this.taps = this.taps.filter((t) => now - t <= 4000).slice(-3)
    this.taps.push(now)
    this.preview = {
      kind: 'click',
      at: now,
      until: this.scene.end,
      level: this.taps.length,
      id: now,
      x: 0,
      y: 0,
      variant: this.scene.variant,
    }
  }
  pat(now: number, x: number) {
    if (this.scene.mode === 'sleeping' || this.scene.mode === 'waking') return
    this.taps = []
    this.preview = {
      kind: 'pat',
      at: now,
      until: now + 2350,
      id: now,
      level: 0,
      x,
      y: 0,
      variant: this.pick('clicked'),
    }
    if (this.scene.mode === 'clicked') this.scene.end = now
  }
  private wake(now: number) {
    this.wakeFrom = this.previous
    this.select('waking', now)
  }
  get reactionEnd() {
    return (
      Math.max(this.effectEnd, this.scene.mode === 'clicked' ? this.scene.end : 0) -
      this.clockOffset
    )
  }
  get removalTime() {
    return this.removeAt - this.clockOffset
  }
  get stowTime() {
    return this.stowAt - this.clockOffset
  }
  get sleepAt() {
    return this.deadline - this.clockOffset
  }
  private localScene(now: number, input: Input, still: boolean, dt: number) {
    const { playing, loading, idle, reactions } = input
    const active = playing && !loading
    const wasWearing = this.wearing
    if (active) {
      this.wearing = true
      this.removeAt = -Infinity
    } else if (!playing && this.wearing) {
      if (this.removeAt === -Infinity) {
        if (this.phase >= 0.68) this.neck = input.headphoneRest !== 'away'
        this.removeAt = now + (this.phase >= 0.68 ? (input.headphoneDelay ?? 8) * 1000 : 0)
      }
      if (now >= this.removeAt) this.wearing = false
    }
    // The standalone preview runs without native events.
    if (active) this.quietSince = undefined
    else this.quietSince = input.quietSince ?? this.quietSince ?? now
    const minutes = input.sleepMinutes ?? defaultSleepMinutes
    this.deadline =
      this.quietSince !== undefined && minutes > 0 ? this.quietSince + minutes * 60_000 : Infinity
    const asleep = this.scene.mode === 'sleeping'
    const due = now >= this.deadline && (asleep || !loading)
    if (asleep && !due && !still && minutes > 0) this.wake(now)
    const waking = this.scene.mode === 'waking' && now < this.scene.end && !still
    const reacting = reactions && this.scene.mode === 'clicked' && now < this.scene.end
    if (!reacting && !waking) {
      this.wakeFrom = undefined
      const bored =
        idle &&
        !still &&
        !loading &&
        this.quietSince !== undefined &&
        now - this.quietSince >= 30000
      const mode = active ? 'listening' : due ? 'sleeping' : bored ? 'bored' : 'idle'
      if (this.scene.mode !== mode || now >= this.scene.end)
        this.select(mode, mode === 'sleeping' ? this.deadline : now)
    }

    const wearAt = this.scene.start + headsetDelay
    const target =
      this.wearing && this.scene.mode !== 'sleeping' && (!waking || now >= wearAt) ? 1 : 0
    const step = wasWearing !== this.wearing ? Math.min(40, dt) : dt
    const travel = waking && target ? Math.min(step, now - wearAt) : step
    this.stowAt = this.neck && !target ? this.deadline - headsetDuration : Infinity
    const stow =
      this.neck &&
      !target &&
      (input.headphoneRest === 'away' || now >= this.stowAt || this.phase < 0)
    const floor = stow ? -1 : 0
    this.phase = still
      ? target || floor
      : Math.max(floor, Math.min(1, this.phase + (target ? travel : -travel) / headsetDuration))
    if (this.phase <= -1 || due) {
      this.phase = 0
      this.neck = false
    }
  }
  frame(localNow: number, input: Input): Frame {
    const { playing, loading, idle, intensity, reduced, energy, shared } = input
    this.clockOffset = shared ? shared.now - shared.received : 0
    const now = localNow + this.clockOffset
    if (this.session !== shared?.seed) {
      this.session = shared?.seed
      this.pulse = new ListeningPulse()
      this.hair = new Hair()
      this.previous = this.wakeFrom = undefined
      this.beat = 0
      this.lastFrame = undefined
      this.blinkAt = this.glanceAt = -Infinity
    }
    const dt = Math.max(0, now - (this.lastFrame ?? now))
    this.lastFrame = now
    const still = reduced || intensity <= 0
    const active = playing && !loading
    const signal = shared ? shared.reaction : this.preview
    let cue =
      signal && now >= signal.at && now < signal.until && cueEnabled(signal, input)
        ? signal
        : undefined
    if (shared) {
      this.quietSince = shared.quietSince ?? undefined
      const minutes = input.sleepMinutes ?? defaultSleepMinutes
      this.deadline =
        minutes > 0 && this.quietSince !== undefined ? this.quietSince + minutes * 60000 : Infinity
      const h = shared.headset
      this.removeAt = h.removeAt ?? Infinity
      this.stowAt = h.stowAt ?? Infinity
      this.neck = !!h.neck
      this.phase = still
        ? h.removeAt === null || now < h.removeAt
          ? 1
          : now >= this.stowAt
            ? -1
            : 0
        : headsetPhase(h, now, headsetDuration)
      if (Math.abs(this.phase) > 0 && Math.abs(this.phase) < 1) cue = undefined
      const next = sharedScene(shared, now, input, cue)
      if (next.mode === 'waking' && this.scene.mode !== 'waking') this.wakeFrom = this.previous
      if (next.mode !== 'waking') this.wakeFrom = undefined
      this.scene = next
    } else this.localScene(now, input, still, dt)
    const waking = this.scene.mode === 'waking',
      sleeping = this.scene.mode === 'sleeping'
    if (waking || sleeping) cue = undefined
    const reacting = !!cue || this.scene.mode === 'clicked'
    this.effectEnd = cue?.until ?? 0
    if (now > this.blinkAt + 270) this.blinkAt = now + 1700 + this.random() * 3800
    if (now > this.glanceAt + 650) {
      this.glanceAt = now + 1100 + this.random() * 3900
      this.glance = (this.random() - 0.5) * 4
    }
    const calm = still || (!active && !idle && !reacting && !waking)
    const tired =
      this.scene.mode === 'bored' && Number.isFinite(this.deadline) && this.deadline - now < 45000
    const blink = calm ? 0 : pulse(now, this.blinkAt, tired ? 265 : 120)
    this.beat += (energy - this.beat) * (1 - Math.exp(-dt / (energy > this.beat ? 45 : 190)))
    const scene = calm && !reacting && !sleeping ? { ...this.scene, variant: 0 } : this.scene
    const express =
      input.expressiveness === 'Subtle' ? 0.64 : input.expressiveness === 'Expressive' ? 1.24 : 1
    const power = Math.min(2, intensity / 100)
    const beatPhase =
      active && !calm
        ? this.pulse.advance(now, dt, this.beat, input.rhythm, shared?.generation)
        : undefined
    const result = pose(scene, now, power, this.beat, blink, calm, input.rhythm, express, beatPhase)
    if (!calm)
      personality(
        result,
        scene,
        now,
        input,
        cue,
        this.phase,
        now - (this.quietSince ?? now),
        power * express,
      )
    if (!calm && !reacting && !sleeping && !waking) {
      const glance = this.glance * pulse(now, this.glanceAt, 650)
      result.look += glance
      result.hair += (glance * intensity) / 220
    }
    // Keep the outer ear cups within the viewBox at high gain.
    result.tilt = 15 * Math.tanh(result.tilt / 15)
    if (waking && this.wakeFrom) {
      const blend = smooth((now - scene.start) / 390)
      for (const key of Object.keys(result) as Array<keyof Pose>)
        result[key] = this.wakeFrom[key] + blend * (result[key] - this.wakeFrom[key])
    }
    if (this.previous && !calm && dt < 400) {
      for (const key of Object.keys(result) as Array<keyof Pose>) {
        const tau = key === 'shut' ? 16 : key === 'hair' ? 95 : key === 'shoulders' ? 75 : 48
        result[key] += (this.previous[key] - result[key]) * Math.exp(-dt / tau)
      }
    }
    this.previous = result
    const frame = {
      ...result,
      phones: Math.max(0, this.phase),
      neck: this.neck && this.phase > -1 && !sleeping,
      stow: Math.max(0, -this.phase),
      mode: scene.mode,
      variant: scene.variant,
      reaction: cue?.kind,
    }
    if (scene.mode === 'listening') {
      // Ease into the rig's -6…13 limits instead of holding a flat pose
      // at the top and bottom of an enthusiastic nod.
      const edge = Math.max(-3, Math.min(9, frame.y))
      const over = frame.y - edge
      frame.y = edge + over / Math.hypot(1, over / (over < 0 ? 3 : 4))
    }
    if (this.phase > 0 && this.phase < 1 && !frame.neck) {
      // Follow the cups with her eyes, then dip and blink as the band passes.
      // Apply after pose smoothing so reversing mid-lift retraces the same path.
      const hold = smooth(this.phase / 0.18) * smooth((0.92 - this.phase) / 0.31)
      const dip = pulse(this.phase, 0.46, 0.22)
      frame.up += 3 * hold * smooth((0.44 - this.phase) / 0.13)
      frame.shut = Math.max(
        frame.shut,
        smooth((this.phase - 0.32) / 0.08) * smooth((0.54 - this.phase) / 0.09),
      )
      frame.x *= 1 - hold
      frame.tilt *= 1 - 0.8 * hold
      frame.shoulders *= 1 - hold
      frame.y = frame.y * (1 - hold) + 6 * dip
    } else if (frame.neck) {
      const glance = pulse(this.phase, 0.35, 0.35) + pulse(this.phase, -0.41, 0.4)
      frame.up += 3 * glance
      frame.tilt *= 1 - 0.72 * glance
      frame.y += 2 * glance
    }
    return { ...frame, locks: this.hair.follow(frame, dt, calm) }
  }
}
