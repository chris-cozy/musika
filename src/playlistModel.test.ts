import { it, expect } from 'vitest'
import { item } from './model'
import {
  clearSelection,
  moveRows,
  selectRows,
  stepRows,
  uniqueAdditions,
  target,
} from './playlistModel'

const rows = ['a', 'b', 'a', 'd', 'e', 'f'].map((id) => item({ id }))
it('keeps repeated tracks as independent positional entries', () => {
  const list = item({ id: 'z', changed: 'now', name: 'Test' }, 'playlist')
  expect(target({ list, rows })).toEqual({
    id: 'z',
    changed: 'now',
    songs: ['a', 'b', 'a', 'd', 'e', 'f'],
  })
  expect(moveRows(6, [2, 4], 0)).toEqual([2, 4, 0, 1, 3, 5])
  expect(moveRows(6, [2, 4], 6)).toEqual([0, 1, 3, 5, 2, 4])
  expect(moveRows(6, [0, 1], 4)).toEqual([2, 3, 0, 1, 4, 5])
  expect(moveRows(6, [1, 2], 2)).toEqual([0, 1, 2, 3, 4, 5])
})
it('moves a selected group one row with the keyboard without swapping selected neighbors', () => {
  expect(stepRows(6, [2, 3, 5], -1)).toEqual([0, 2, 3, 1, 5, 4])
  expect(stepRows(6, [0, 2, 3], 1)).toEqual([1, 0, 4, 2, 3, 5])
  expect(stepRows(6, [0, 1], -1)).toEqual([0, 1, 2, 3, 4, 5])
})
it('selects ranges in mixed results and toggles individual repeated songs', () => {
  const mixed = [rows[0], item({ id: 'album' }, 'album'), ...rows.slice(1)]
  const a = selectRows(mixed, clearSelection, 3, false, true)
  const b = selectRows(mixed, a, 0, true, false)
  expect(b.indices).toEqual([0, 2, 3])
  expect(selectRows(mixed, b, 0, false, true).indices).toEqual([2, 3])
  expect(selectRows(mixed, b, 5, true, true).indices).toEqual([0, 2, 3, 4, 5])
})
it('deduplicates against old entries and within one incoming batch without reordering', () => {
  const incoming = ['s', 'a', 's', 'y', 'a']
  expect(uniqueAdditions(['a'], incoming)).toEqual(['s', 'y'])
  expect(uniqueAdditions([], incoming)).toEqual(['s', 'a', 'y'])
  expect(incoming).toEqual(['s', 'a', 's', 'y', 'a'])
  expect(uniqueAdditions(['a'], ['a'])).toEqual([])
})
it('keeps selection across a large virtualized track range', () => {
  const many = Array.from({ length: 50000 }, (_, i) => item({ id: String(i) }))
  const first = selectRows(many, clearSelection, 12, false, true)
  const range = selectRows(many, first, 49999, true, false)
  expect(range.indices).toHaveLength(49988)
  expect(moveRows(many.length, range.indices, 0).at(-1)).toBe(11)
})
it('reads visibility, owner, revision and smart playlist restrictions', () => {
  const i = item(
    { id: 1, comment: 'Notes', public: true, owner: 'M', changed: 'abc', readonly: true },
    'playlist',
  )
  expect(i.info).toEqual({
    owner: 'M',
    comment: 'Notes',
    public: true,
    changed: 'abc',
    readonly: true,
  })
  expect(item({ id: 's', validUntil: 'x' }, 'playlist').info?.readonly).toBe(true)
  expect(item({ id: 'm' }, 'playlist').info?.readonly).toBe(false)
})
