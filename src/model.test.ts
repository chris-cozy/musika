import { describe, it, expect, vi, beforeEach } from 'vitest'
import { invoke } from '@tauri-apps/api/core'
import { editPreview, preview, item, load, pageSize, time, playlists } from './model'
vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }))
const request = vi.mocked(invoke)
beforeEach(() => request.mockReset())
describe('Navidrome library', () => {
  it('keeps opaque IDs and tolerates missing artwork and optional fields', () => {
    const row = item({ id: 'a?9/7', title: 'Track', starred: '2020-01-01' })
    expect(row.id).toEqual('a?9/7')
    expect(row.coverArt).toBe('')
    expect(row.starred).toBe(true)
    expect(time(row.duration)).toBe('0:00')
  })
  it('pages tracks using an empty search and avoids fetching the entire library', async () => {
    request.mockResolvedValueOnce({
      searchResult3: { song: Array.from({ length: pageSize }, (_, i) => ({ id: i })) },
    })
    const { rows, more } = await load({ name: 'Tracks' }, true, 'newest', 6000)
    expect(rows.length).toBe(pageSize)
    expect(more).toBe(true)
    expect(request).toHaveBeenCalledWith('library', {
      endpoint: 'search3',
      params: {
        query: '',
        songCount: String(pageSize),
        songOffset: '6000',
        artistCount: '0',
        albumCount: '0',
      },
    })
  })
  it('displays partial and empty OpenSubsonic results', async () => {
    request.mockResolvedValueOnce({ searchResult3: { artist: [{ id: 11, name: 'An artist' }] } })
    expect((await load({ name: 'Search', query: 'An' }, true, 'newest')).rows[0].kind).toEqual(
      'artist',
    )
    request.mockResolvedValueOnce({ playlists: {} })
    expect(await playlists(true)).toEqual([])
    request.mockResolvedValueOnce({ starred2: {} })
    expect((await load({ name: 'Favorites' }, true, 'newest')).rows).toEqual([])
  })
  it('surfaces a server failure', async () => {
    request.mockRejectedValueOnce(new Error('Cannot reach server'))
    await expect(load({ name: 'Albums' }, true, 'newest')).rejects.toThrow('Cannot reach server')
  })
})
describe('preview', () => {
  it('finds fictional tracks without making a request', async () => {
    const d = await load({ name: 'Search', query: 'low tide' }, false, 'newest')
    expect(d.rows[0].title).toEqual('Low Tide')
    expect(request).not.toHaveBeenCalled()
  })
  it('can rearrange duplicate queue entries and clear', () => {
    const a = editPreview(preview, { type: 'add', next: true, songs: [preview.songs[0]] })
    const b = editPreview(a, { type: 'move', from: 0, to: 3 })
    expect(b.index).toBe(3)
    expect(editPreview(b, { type: 'clear' }).songs).toEqual([])
  })
})
