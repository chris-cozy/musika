import { beforeEach, describe, expect, it, vi } from 'vitest'
import { invoke } from '@tauri-apps/api/core'
import {
  catalogCover,
  changeBook,
  checkEntries,
  discoverySession,
  fulfilled,
  mergeLocal,
  resetDiscovery,
  useDiscovery,
  type Entry,
} from './discovery'
import { item, load } from './model'
import { previewCatalog, previewCheck } from './previewCatalog'

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }))
const native = vi.mocked(invoke)
const request = { type: 'search', kind: 'song', query: 'Pale Coast', offset: 0 } as const
const song = previewCatalog(request).rows[2]
const album = previewCatalog({ type: 'editions', group: 'demo-group-0' }).rows[1]
beforeEach(async () => {
  native.mockReset()
  await resetDiscovery(false)
})
describe('Discovery', () => {
  it('keeps preview searches, settings and wishes off the network and disk', async () => {
    const session = discoverySession()
    await expect(session.page(request)).rejects.toThrow(/off/)
    await changeBook({ type: 'enable', enabled: true })
    expect(await catalogCover(song, 250, new AbortController().signal)).toBe('')
    const page = await session.page(request)
    const local = (await load({ name: 'Search', query: request.query }, false, 'newest')).rows
    const merged = mergeLocal(
      local,
      page.rows.map((r) => previewCheck(r).local),
    )
    expect(merged).toEqual(local)
    for (const kind of ['album', 'artist'] as const) {
      const result = previewCatalog({ ...request, kind }).rows[0]
      expect(previewCheck(result).local?.id).toBe(local.find((r) => r.kind === kind)?.id)
    }
    expect(merged.some((r) => r.id === song.id)).toBe(false)
    await Promise.all(
      [song, song, album].map((entry, i) => changeBook({ type: 'add', entry, added: i })),
    )
    expect(useDiscovery.getState().wishes.map((w) => w.entry)).toEqual([album, song])
    await changeBook({ type: 'remove', ids: [song.id] })
    expect(useDiscovery.getState().wishes).toHaveLength(1)
    session.cancel()
    expect(native).not.toHaveBeenCalled()
  })
  it('keeps every distinct library item when merging, including duplicate titles', () => {
    const a = item({ title: 'Sun', id: 'a' }),
      b = item({ title: 'Sun', id: 'b' })
    expect(mergeLocal([a], [undefined, b, { ...a, title: 'untrusted' }])).toEqual([a, b])
  })
  it('requires every track and a successful response before automatic removal', () => {
    expect(fulfilled(song, { status: 'owned', tracks: [] })).toBe(true)
    expect(fulfilled(song, { status: 'uncertain', tracks: [] })).toBe(false)
    expect(fulfilled(album, previewCheck(album))).toBe(false)
    expect(fulfilled(album, { status: 'owned', tracks: [] })).toBe(false)
    expect(
      fulfilled(album, { status: 'owned', tracks: ['owned', 'owned', 'owned', 'uncertain'] }),
    ).toBe(false)
    const complete = { status: 'owned', tracks: album.tracks.map(() => 'owned' as const) } as const
    expect(fulfilled(album, complete)).toBe(true)
    expect(fulfilled(album, { ...complete, error: 'timed out' })).toBe(false)
  })
  it('requires opt-in and caches results only within one session', async () => {
    native.mockResolvedValueOnce({ token: 'account1', wishes: [], enabled: false })
    await resetDiscovery(true)
    await expect(discoverySession().page(request)).rejects.toThrow(/off/)
    expect(native).toHaveBeenCalledTimes(1)
    native.mockResolvedValueOnce({ token: 'account1', wishes: [], enabled: true })
    await changeBook({ type: 'enable', enabled: true })
    const search = discoverySession()
    native.mockResolvedValueOnce({ rows: [song], next: null })
    await search.page(request)
    await search.page(request)
    expect(native).toHaveBeenCalledTimes(3)
    native.mockResolvedValueOnce({ token: 'account2', wishes: [], enabled: true })
    await resetDiscovery(true)
    expect(search.active()).toBe(false)
    native.mockResolvedValueOnce({ rows: [], next: null })
    expect((await discoverySession().page(request)).rows).toEqual([])
  })
  it('drops late checks and wishlist loads after switching accounts', async () => {
    let finish!: (data: unknown) => void
    native.mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve
      }),
    )
    const old = resetDiscovery(true)
    await resetDiscovery(false)
    finish({ token: 'old', wishes: [{ entry: song, added: 0 }], enabled: true })
    await old
    expect(useDiscovery.getState().wishes).toEqual([])
    const session = discoverySession()
    const seen: Entry[] = []
    const checks = checkEntries(session, [song, album], (entry) => seen.push(entry))
    session.cancel()
    await checks
    expect(seen).toEqual([])
  })
  it('marks a failed ownership request uncertain', async () => {
    native.mockResolvedValueOnce({ token: 'one', enabled: true, wishes: [] })
    await resetDiscovery(true)
    native.mockRejectedValueOnce('Offline')
    expect(await discoverySession().check(song)).toMatchObject({
      status: 'uncertain',
      error: 'Offline',
    })
  })
})

describe('Catalog artwork', () => {
  const signal = new AbortController().signal
  const track = { ...song, cover: { release: album.id, group: album.groupId } }
  beforeEach(async () => {
    native.mockResolvedValueOnce({ token: 'one', enabled: true, wishes: [] })
    await resetDiscovery(true)
    native.mockClear()
  })

  it('shares a request between songs and an edition, with a release group fallback', async () => {
    native.mockResolvedValueOnce(null).mockResolvedValueOnce('group cover')
    const covers = await Promise.all(
      [track, album].map((entry) => catalogCover(entry, 250, signal)),
    )
    expect(covers).toEqual(['group cover', 'group cover'])
    expect(native.mock.calls).toEqual([
      ['catalog_artwork', { token: 'one', source: 'release', id: album.id, size: 250 }],
      ['catalog_artwork', { token: 'one', source: 'release-group', id: album.groupId, size: 250 }],
    ])
  })

  it('prefers a smaller cover of the chosen edition to another edition', async () => {
    native.mockRejectedValueOnce('offline').mockResolvedValueOnce('thumbnail')
    expect(await catalogCover(album, 500, signal)).toBe('thumbnail')
    expect(native.mock.calls).toEqual([
      ['catalog_artwork', { token: 'one', source: 'release', id: album.id, size: 500 }],
      ['catalog_artwork', { token: 'one', source: 'release', id: album.id, size: 250 }],
    ])
  })

  it('uses recording IDs only for older wishes and leaves placeholders on failure', async () => {
    native.mockResolvedValueOnce(null)
    expect(await catalogCover(song, 250, signal)).toBe('')
    expect(native).toHaveBeenCalledWith('catalog_artwork', {
      token: 'one',
      source: 'recording',
      id: song.id,
      size: 250,
    })
    expect(
      await catalogCover({ ...song, cover: { release: null, group: null } }, 250, signal),
    ).toBe('')
    expect(await catalogCover({ ...song, kind: 'artist' }, 250, signal)).toBe('')
    expect(native).toHaveBeenCalledTimes(1)
  })

  it('ignores stale images and stops fallback lookups on unmount or sign-out', async () => {
    native.mockResolvedValueOnce(null).mockResolvedValueOnce('old cover')
    const controller = new AbortController()
    const oldRow = catalogCover(track, 250, controller.signal)
    controller.abort()
    expect(await oldRow).toBe('')
    const oldProfile = catalogCover(track, 250, signal)
    await resetDiscovery(false)
    expect(await oldProfile).toBe('')
    expect(native).toHaveBeenCalledTimes(2)
  })
})
