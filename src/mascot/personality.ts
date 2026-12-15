export interface RhythmFrame {
  phase: number
  periodMs: number
  confidence: number
  energy: number
  accent: number
  sustain: number
}
export interface SpectrumFrame {
  bins: number[]
  generation: number
  rhythm: RhythmFrame | null
}

export const removalDelays = [0, 5, 8, 15, 30]
export const expressiveness = ['Subtle', 'Balanced', 'Expressive'] as const
export type Expression = (typeof expressiveness)[number]
export type MikaInteraction = 'touch' | 'click' | 'patLeft' | 'patRight' | 'drag' | 'drop'
export type Reaction = {
  kind: 'click' | 'pat' | 'drag' | 'favorite' | 'track' | 'resume'
  id: number
  at: number
  until: number
  variant: number
  level: number
  x: number
  y: number
}
export interface MikaState {
  now: number
  revision: number
  seed: number
  generation: number
  quietSince: number | null
  listeningSince: number | null
  wakeAt: number | null
  shortNap: boolean
  naps: number
  mood: { at: number; contentment: number; annoyance: number; curiosity: number }
  headset: {
    at: number
    from: number
    removeAt: number | null
    neck?: boolean
    stowAt?: number | null
  }
  reaction: Reaction | null
}
export type PortraitState = MikaState & { received: number }

export function headsetPhase(h: MikaState['headset'], t: number, duration: number) {
  const end = Math.min(t, h.removeAt ?? t)
  const top = Math.min(1, h.from + Math.max(0, end - h.at) / duration)
  const pos = top - (t - end) / duration
  if (h.neck && top < 0) return Math.max(-1, pos)
  const stow = h.neck && h.stowAt != null ? Math.max(0, Math.min(1, (t - h.stowAt) / duration)) : 0
  return Math.max(0, pos) - stow
}
export function moodAt(m: MikaState['mood'], now: number) {
  const dt = Math.max(0, now - m.at)
  return {
    annoyance: Math.max(0, m.annoyance - dt / 15000),
    contentment: m.contentment * Math.exp(-dt / 24000),
    curiosity: m.curiosity * Math.exp(-dt / 8000),
  }
}

// Seeded scene choices let a reopened window jump directly to the active
// variation. Frame counts, local blinks and pointer motion can't advance it.
export function hash(n: number) {
  n = Math.imul(n ^ (n >>> 16), 0x7feb352d)
  n = Math.imul(n ^ (n >>> 15), 0x846ca68b)
  return (n ^ (n >>> 16)) >>> 0
}
export function variantAt(seed: number, slot: number) {
  // Each group starts on the opposite parity from the end of the last one.
  const group = hash(seed + Math.floor(slot / 4))
  const first = (seed + (group & 2)) % 4
  const direction = group % 2 ? 1 : 3
  return (first + direction * (slot % 4)) % 4
}
export function adjustment(elapsed: number, seed: number) {
  // The two complementary intervals in each pair are each 60–150 s.
  const pair = Math.floor(elapsed / 210000)
  const within = elapsed - pair * 210000
  const first = 60000 + (hash(seed + pair) % 90001)
  const ms = within >= first ? within - first : within
  if ((pair === 0 && within < first) || ms >= 1850) return null
  const secondHand = within >= first
  return { ms, left: secondHand === (seed % 2 === 0) }
}

export class HeadPat {
  private direction = 0
  private extremum = 0
  private turns = 0
  private start = 0
  private last = -Infinity
  private cooldown = -Infinity

  reset() {
    this.last = -Infinity
    this.turns = 0
    this.direction = 0
  }
  // The hair oval is in moving head coordinates, independent of DPI and size.
  sample(x: number, y: number, t: number): MikaInteraction | null {
    if (
      !Number.isFinite(x + y) ||
      t < this.cooldown ||
      ((x - 160) / 86) ** 2 + ((y - 63) / 45) ** 2 > 1
    ) {
      this.reset()
      return null
    }
    if (t - this.last > 310 || t - this.start > 1400) {
      this.reset()
      this.start = t
      this.extremum = x
    }
    this.last = t
    const dx = x - this.extremum
    if (this.direction && Math.sign(dx) === this.direction) this.extremum = x
    else if (Math.abs(dx) >= 27) {
      if (this.direction) this.turns++
      this.direction = Math.sign(dx)
      this.extremum = x
      if (this.turns >= 2 && t - this.start >= 240) {
        this.cooldown = t + 2600
        this.reset()
        return x < 160 ? 'patLeft' : 'patRight'
      }
    }
    return null
  }
}

export function currentRhythm(
  signal: RhythmFrame | null,
  age: number,
  sync: boolean,
): RhythmFrame | undefined {
  if (!signal || age >= 300) return
  const fade = Math.min(1, (300 - age) / 180)
  return {
    ...signal,
    phase: signal.periodMs > 0 ? (signal.phase + Math.max(0, age) / signal.periodMs) % 2 : 0,
    energy: signal.energy * fade,
    confidence: sync ? signal.confidence * fade : 0,
    accent: signal.accent * Math.exp(-Math.max(0, age) / 130) * fade,
    sustain: signal.sustain * fade,
  }
}

export type PersonalityOptions = {
  beatSync?: boolean
  headphoneDelay?: number
  headphoneRest?: 'neck' | 'away'
  headPats?: boolean
  dragReactions?: boolean
  contextual?: boolean
  expressiveness?: Expression
  shared?: PortraitState
  rhythm?: RhythmFrame
}
export function cueEnabled(cue: Reaction, style: PersonalityOptions & { reactions: boolean }) {
  if (cue.kind === 'click') return style.reactions
  if (cue.kind === 'pat') return style.headPats !== false
  if (cue.kind === 'drag') return style.dragReactions !== false
  return style.contextual !== false
}
