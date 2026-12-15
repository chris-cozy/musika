import type { Pose, Scene, Input } from './motion'
import {
  adjustment,
  hash,
  moodAt,
  variantAt,
  type Reaction,
  type PortraitState,
} from './personality'

const clamp = (n: number) => Math.max(0, Math.min(1, n))
const ease = (t: number) => clamp(t) ** 2 * (3 - 2 * clamp(t))
const bell = (t: number, at: number, span: number) => ease(1 - Math.abs(t - at) / span)

// Reconstruct the active scene directly from native time after a hide or
// late subscription. Only blinks and minor gaze shifts use the local RNG.
export function sharedScene(
  state: PortraitState,
  now: number,
  input: Input,
  cue?: Reaction,
): Scene {
  const { quietSince, listeningSince, wakeAt, seed, naps } = state
  const still = input.reduced || input.intensity <= 0
  const delay = (input.sleepMinutes ?? 5) * 60000
  const sleep = (quietSince ?? Infinity) + delay
  if (delay > 0 && now >= sleep)
    return {
      mode: 'sleeping',
      start: sleep,
      end: Infinity,
      variant: variantAt(seed, naps),
      coverVariant: variantAt(hash(seed), naps),
    }
  if (!still && wakeAt !== null && now - wakeAt < 4400)
    return {
      mode: 'waking',
      variant: variantAt(hash(seed + 3), naps),
      coverVariant: variantAt(hash(seed + 7), naps),
      start: wakeAt,
      end: wakeAt + 4400,
    }
  if (cue?.kind === 'click')
    return { mode: 'clicked', variant: cue.variant, start: cue.at, end: cue.until }
  const bored =
    input.idle && !still && !input.loading && quietSince !== null && now >= quietSince + 30000
  const listening = input.playing && !input.loading
  const mode = listening ? 'listening' : bored ? 'bored' : 'idle'
  const anchor = listening ? (listeningSince ?? 0) : (quietSince ?? 0) + (bored ? 30000 : 0)
  const key = hash(seed + anchor + mode.length)
  const duration = (bored ? 3700 : 4700) + (key % 1850)
  const slot = Math.max(0, Math.floor((now - anchor) / duration))
  const start = anchor + slot * duration
  return {
    mode,
    variant: variantAt(key, slot),
    coverVariant: variantAt(hash(key), Math.floor(slot / 4)),
    start,
    end: start + duration,
  }
}

export function drowsiness(quietMs: number, minutes: number) {
  if (!minutes || quietMs < 30000) return 0
  const delay = minutes * 60000
  const window = Math.min(90000, delay * 0.38)
  return ease(1 - (delay - quietMs) / window)
}
export function personality(
  q: Pose,
  scene: Scene,
  now: number,
  input: Input,
  cue: Reaction | undefined,
  phones: number,
  quietMs: number,
  strength: number,
) {
  const { shared } = input
  const { mode } = scene
  if (mode === 'sleeping') return
  if (mode === 'waking') {
    const t = now - scene.start
    if (shared?.shortNap && input.contextual !== false) {
      const grumpy = bell(t, 3730, 670)
      q.shut = Math.max(q.shut, grumpy * 0.44)
      q.happy *= 1 - grumpy
      q.frown = 0.72 * grumpy
      q.puff = 0.6 * grumpy
      q.brow += 9 * grumpy
      q.glimmer *= 0.12
    }
    return
  }
  const holding = phones > 0 && phones < 1
  if (shared) {
    const mood = moodAt(shared.mood, now)
    q.blush = Math.max(q.blush, mood.contentment * 0.28)
    if (mode !== 'clicked') {
      q.curious += mood.curiosity * 0.55
      q.happy = Math.max(q.happy, mood.contentment * 0.55)
      q.brow += mood.annoyance * 3
      q.frown = Math.max(q.frown, mood.annoyance * 0.38)
      q.look += Math.sin(now / 650) * 1.6 * mood.curiosity
      q.tilt += mood.curiosity * strength * 2.3
    }
  }
  if (mode === 'bored' && input.idle) {
    const tired = drowsiness(quietMs, input.sleepMinutes ?? 5)
    const dip = bell(quietMs % 4200, 2900, 1180)
    q.shut = Math.max(q.shut, tired * (0.44 + 0.5 * dip), ease((tired - 0.9) / 0.1) * 0.87)
    q.y += tired * (2 + 4 * dip)
    q.tilt += tired * (1 + 3 * dip)
    q.annoyed *= 1 - tired
    q.puff *= 1 - tired
    q.sleep = Math.max(q.sleep, tired * 0.75)
  }
  if (holding) return
  if (!cue) {
    if (mode === 'listening' && phones === 1 && input.contextual !== false) {
      const offset = adjustment(now - (shared?.listeningSince ?? scene.start), shared?.seed ?? 0)
      if (offset) {
        const { ms, left } = offset
        const lift = ease(ms / 560) * ease((1850 - ms) / 600)
        if (left) q.adjustL = lift
        else q.adjustR = lift
        q.tilt += lift * (left ? 4 : -4)
        q.shoulders -= 2.4 * lift
        q.shut = Math.max(q.shut, bell(ms, 840, 210))
        q.happy = Math.max(q.happy, 0.9 * lift)
        q.nudge = -3.6 * bell(ms, 825, 240) + 1.4 * bell(ms, 1100, 145)
      }
    }
    return
  }
  const { variant: v, level, x, y } = cue
  const ms = now - cue.at,
    length = cue.until - cue.at
  const a = ease(ms / 210) * ease((length - ms) / 320)
  const k = a * strength
  const side = v % 2 === 0 ? -1 : 1
  if (cue.kind === 'click') {
    if (level <= 2) {
      const startle = bell(ms, 178, 178)
      const pout = ease((ms - 180) / 340) * ease((length - ms) / 400)
      q.fold = q.annoyed = 0
      q.shut *= 0.2
      q.tilt = side * (2 + v) * k
      q.turn = side * 3 * k
      q.y = -4 * startle * strength
      q.shoulders = -3 * startle * strength
      q.brow = (level === 1 ? 5 : 9) * pout - 8 * startle
      q.puff = (level === 1 ? 0.38 : 0.92) * pout
      q.frown = (level === 1 ? 0.55 : 0.88) * pout
      q.blush = a * 0.45
      q.glimmer = level === 1 ? startle * 0.6 : 0
      q.surprise = startle
    } else {
      q.puff = Math.max(q.puff, 0.78 * a)
      q.annoyed = Math.max(q.annoyed, (level === 4 ? 1 : 0.55) * a)
    }
    return
  }
  if (cue.kind === 'drag') {
    // Native movement updates refresh the timestamp. After the last one,
    // release the lean into a small damped landing bounce.
    const carry = ease((360 - ms) / 210)
    const abrupt = level === 2
    const drop = Math.max(0, ms - 175) / 765
    const bounce = Math.sin(drop * Math.PI * 3.4) * Math.exp(-drop * 4.2) * (abrupt ? 11 : 6)
    q.hair -= x * 11 * carry * strength
    q.tilt -= x * 9 * carry * strength
    q.shoulders -= carry * (abrupt ? 5 : 2) * strength
    q.y += (-y * 5 * carry + bounce) * strength
    q.brow -= carry * (abrupt ? 10 : 5)
    q.surprise = carry * (abrupt ? 0.9 : 0.45)
    q.shut = Math.max(q.shut, bell(ms, 290, 100))
    q.puff = carry * (abrupt ? 0.38 : 0.08)
    q.look += side * carry * 1.4
    q.blush = Math.max(q.blush, 0.32 * carry)
    return
  }
  if (cue.kind === 'pat') {
    q.shut = Math.max(q.shut, a * (v === 2 ? 0.45 : 1))
    q.happy = Math.max(q.happy, 0.96 * a)
    q.delight = v === 0 ? a * 0.52 : 0
    q.frown *= 1 - a
    q.puff *= 1 - a
    q.annoyed *= 1 - a
    q.brow -= 4 * a
    q.blush = Math.max(q.blush, a * (v === 2 ? 1 : 0.48))
    q.tilt += k * [6 * side, 10 * x, -5 * side, 2 * side][v]
    q.x += k * (v === 1 ? 5 * x : 0)
    q.y += k * (v === 2 ? 6 : 2)
    q.shoulders -= k * (v === 3 ? 6 : 1.4)
    q.fluster = v === 2 ? a * 0.86 : 0
  } else if (cue.kind === 'track') {
    q.shut *= 1 - a
    q.up = 4 * a
    q.look = a * side * (v < 2 ? 1 : 2.5)
    q.y += 3 * k
    q.brow -= 3 * a
  } else {
    const favorite = cue.kind === 'favorite'
    q.happy = Math.max(q.happy, a * (favorite ? 1 : 0.67))
    q.blush = Math.max(q.blush, a * (favorite ? 0.8 : 0.22))
    q.tilt += k * side * (v + 2)
    if (favorite) {
      q.delight = a * (v % 2 ? 0.65 : 1)
      q.shut = Math.max(q.shut, a * (v % 2 ? 0.4 : 1))
      q.glimmer = a
      q.y -= bell(ms, 510, 330) * (v + 3) * strength
    } else q.shut = Math.max(q.shut, bell(ms, 540, 300))
  }
}
