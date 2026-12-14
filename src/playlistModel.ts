import type { Item, Song } from './model'

export type Details = { name: string; comment: string; public: boolean }
export type ListSnapshot = { list: Item; rows: Song[] }
export type Target = { id: string; changed?: string; songs: string[] }
export type Change =
  | { type: 'append'; songs: string[] }
  | { type: 'reorder'; order: number[] }
  | { type: 'remove'; indices: number[] }
  | { type: 'metadata'; details: Details }
  | { type: 'delete' }
export type Mutation =
  | { type: 'create'; details: Details; songs: string[] }
  | { type: 'edit'; target: Target; change: Change }
export function target({ list, rows }: ListSnapshot): Target {
  return { id: list.id, changed: list.info?.changed, songs: rows.map((s) => s.id) }
}
export function uniqueAdditions(existing: string[], incoming: string[]) {
  const seen = new Set(existing)
  return incoming.filter((id) => {
    if (seen.has(id)) return false
    seen.add(id)
    return true
  })
}
export type Selection = { anchor: number; indices: number[] }
export const clearSelection: Selection = { anchor: -1, indices: [] }
// Selection lives above the virtualizer. Off-screen occurrences keep their
// original row indices, even in mixed album, artist and track search results.
export function selectRows(
  rows: Item[],
  prev: Selection,
  index: number,
  extend: boolean,
  additive: boolean,
): Selection {
  if (extend && prev.anchor >= 0) {
    const lo = Math.min(index, prev.anchor),
      hi = Math.max(index, prev.anchor)
    const values = new Set(additive ? prev.indices : [])
    for (let i = lo; i <= hi; i++) if (rows[i]?.kind === 'song') values.add(i)
    return { anchor: prev.anchor, indices: [...values].sort((a, b) => a - b) }
  }
  const values = new Set(prev.indices)
  if (values.has(index)) values.delete(index)
  else values.add(index)
  return { anchor: index, indices: [...values].sort((a, b) => a - b) }
}

// A boundary is the gap before a row (or length at the very end). Preserve
// both group order and the ordering of everything outside the selection.
export function moveRows(length: number, indices: number[], boundary: number) {
  const chosen = new Set(indices)
  const order = Array.from({ length }, (_, i) => i)
  const rest = order.filter((i) => !chosen.has(i))
  const insert = rest.filter((i) => i < boundary).length
  return [...rest.slice(0, insert), ...order.filter((i) => chosen.has(i)), ...rest.slice(insert)]
}
export function stepRows(length: number, indices: number[], direction: -1 | 1) {
  const order = Array.from({ length }, (_, i) => i)
  const selected = new Set(indices)
  for (const i of direction < 0 ? indices : indices.slice().reverse()) {
    const j = i + direction
    if (j < 0 || j >= length || selected.has(order[j])) continue
    ;[order[i], order[j]] = [order[j], order[i]]
  }
  return order
}
export const tracksLabel = (n: number) => n.toLocaleString() + ' track' + (n === 1 ? '' : 's')
export function totalTime(seconds: number) {
  const min = Math.floor(seconds / 60)
  return min >= 60
    ? Math.floor(min / 60) + ' hr ' + (min % 60) + ' min'
    : min
      ? min + ' min'
      : Math.round(seconds) + ' sec'
}
