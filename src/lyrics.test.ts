import { expect, it, vi } from 'vitest'
import { lineTimes, activeLine, LyricCache, type Lyrics } from './lyrics'
const data: Lyrics = {
  language: 'eng',
  synced: true,
  offsetMs: 500,
  lines: [
    { text: 'A', startMs: 100 },
    { text: 'B', startMs: 500 },
    { text: 'C', startMs: 2950 },
    { text: '', startMs: 4500 },
  ],
}
it('clamps pre-roll, groups concurrent lines and seeks on the same clock as the highlight', () => {
  const t = lineTimes(data)
  expect(t).toEqual([
    { time: 0, text: 'A\nB' },
    { time: 2.45, text: 'C' },
    { time: 4, text: '' },
  ])
  expect([0, 2.44, 2.45, 100, 1].map((p) => activeLine(t, p))).toEqual([0, 0, 1, 2, 0])
  const delayed = lineTimes({ ...data, offsetMs: -900 })
  expect(activeLine(delayed, 0.99)).toBe(-1)
  expect(activeLine(delayed, 1)).toBe(0)
})
it('plain, untimed and missing lines have no seek targets', () => {
  expect(lineTimes({ ...data, synced: false })).toEqual([])
  expect(lineTimes({ ...data, lines: [{ text: 'D', startMs: null }] })).toEqual([])
  expect(activeLine([], 1)).toBe(-1)
})
it('shares concurrent requests and caches absent lyrics only within a session', async () => {
  const read = vi.fn(async (id: string) => (id === 'missing' ? null : data))
  const cache = new LyricCache(read)
  const a = cache.get('A')
  expect(cache.get('A')).toBe(a)
  expect(await a).toBe(data)
  await cache.get('missing')
  expect(await cache.get('missing')).toBeNull()
  expect(read).toHaveBeenCalledTimes(2)
  cache.clear()
  await cache.get('A')
  expect(read).toHaveBeenCalledTimes(3)
})
it('retries failures without evicting a replacement request from another login', async () => {
  let reject!: (error: Error) => void
  const read = vi
    .fn(async () => data)
    .mockRejectedValueOnce(Error('offline'))
    .mockImplementationOnce(
      () =>
        new Promise((_, fail) => {
          reject = fail
        }),
    )
  const cache = new LyricCache(read)
  await expect(cache.get('X')).rejects.toThrow('offline')
  const late = cache.get('X')
  cache.clear()
  const fresh = cache.get('X')
  reject(Error('late'))
  await expect(late).rejects.toThrow('late')
  expect(cache.get('X')).toBe(fresh)
  expect(await fresh).toBe(data)
})
