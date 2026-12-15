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
