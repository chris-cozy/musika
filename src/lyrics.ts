import { invoke } from '@tauri-apps/api/core'

export interface Lyrics {
  language: string
  offsetMs: number
  synced: boolean
  lines: { text: string; startMs: number | null }[]
}
export type TimedLine = { text: string; time: number }

// Positive OpenSubsonic offsets bring a line forward. Preserve concurrent lines.
export function lineTimes(data: Lyrics): TimedLine[] {
  if (!data.synced) return []
  const times: TimedLine[] = []
  for (const { text, startMs } of data.lines) {
    if (startMs === null) continue
    const time = Math.max(0, (startMs - data.offsetMs) / 1000)
    const last = times.at(-1)
    if (last && time === last.time) last.text = [last.text, text].filter(Boolean).join('\n')
    else times.push({ time, text })
  }
  return times
}
export function activeLine(lines: TimedLine[], position: number) {
  let lo = 0,
    hi = lines.length
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    if (lines[mid].time <= position) lo = mid + 1
    else hi = mid
  }
  return lo - 1
}
export class LyricCache {
  private entries = new Map<string, Promise<Lyrics | null>>()
  constructor(private read: (id: string) => Promise<Lyrics | null>) {}
  clear() {
    this.entries.clear()
  }
  get(id: string) {
    const cached = this.entries.get(id)
    if (cached) return cached
    const pending = this.read(id).catch((error) => {
      if (this.entries.get(id) === pending) this.entries.delete(id)
      throw error
    })
    this.entries.set(id, pending)
    return pending
  }
}
export const sessionLyrics = new LyricCache((id) => invoke<Lyrics | null>('lyrics', { id }))
