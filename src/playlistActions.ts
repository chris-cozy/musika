import { invoke } from '@tauri-apps/api/core'
import { create } from 'zustand'
import type { DragEvent } from 'react'
import { get, set, useApp, navigate, notify, updatePlaylists } from './store'
import { load, item, type Item, type Song } from './model'
import {
  target,
  uniqueAdditions,
  tracksLabel,
  moveRows,
  stepRows,
  type Change,
  type Details,
  type Mutation,
  type ListSnapshot,
  type Target,
} from './playlistModel'

export type AddBatch = { songs: string[] } & (
  | { details: Details }
  | { target: Target; name: string }
)
export type SelectionAction = { snapshot: ListSnapshot; indices: number[] }
export type Page =
  | { mode: 'pick'; songs: Song[] }
  | { mode: 'create'; songs: Song[]; queue?: boolean }
  | { mode: 'edit' | 'delete'; snapshot: ListSnapshot }
  | { mode: 'actions'; songs: Song[]; selection?: SelectionAction }
  | { mode: 'duplicates'; batch: AddBatch; unique: string[] }
  | { mode: 'message'; title: string; message: string }
type UI = { page?: Page; busy: boolean; error: string }
export const useLists = create<UI>(() => ({ busy: false, error: '' }))
const state = useLists.getState,
  change = useLists.setState
let operation = 0
useApp.subscribe((now, last) => {
  if (now.account !== last.account || (now.modal !== 'playlist' && last.modal === 'playlist')) {
    operation++
    drag = null
    change({ page: undefined, busy: false, error: '' })
  }
})
export function dismissList() {
  if (!state().busy && get().modal === 'playlist') set({ modal: '' })
}
export function showList(page: Page) {
  if (state().busy) return
  if (!get().server && page.mode !== 'actions') {
    set({ modal: 'login' })
    return
  }
  change({ page, error: '' })
  set({ modal: 'playlist' })
  if (page.mode === 'pick') void updatePlaylists()
}
export function createList(songs: Song[] = [], queue = false) {
  showList({ mode: 'create', songs, queue })
}
export function pick(songs: Song[]) {
  if (songs.length) showList({ mode: 'pick', songs })
}

function syncList(id?: string, deleted = false) {
  const { view, trail } = get()
  const matches = (v: typeof view) => v.name === 'Playlist' && v.item?.id === id
  if (deleted && matches(view)) navigate({ name: 'Playlists' })
  if (deleted) set({ trail: trail.filter((v) => !matches(v)) })
  if (matches(view) || view.name === 'Playlists') set((s) => ({ listRevision: s.listRevision + 1 }))
  if (get().view.name !== 'Playlists') void updatePlaylists()
}
function message(title: string, body: string) {
  change({ busy: false, page: { mode: 'message', title, message: body }, error: '' })
  set({ modal: 'playlist' })
}
function failure(text: string) {
  change({ busy: false, error: text })
  if (get().modal !== 'playlist') notify(text)
}

async function save(mutation: Mutation, success: string) {
  if (state().busy || !get().server) return
  const token = ++operation
  change({ busy: true, error: '' })
  try {
    const { id, warning } = await invoke<{ id: string; warning?: string }>('mutate_playlist', {
      mutation,
    })
    if (token !== operation) return
    const deleted = mutation.type === 'edit' && mutation.change.type === 'delete'
    change({ busy: false })
    syncList(id, deleted)
    if (mutation.type === 'create') {
      const { name, comment, public: visible } = mutation.details
      const fresh = item(
        { id, name, comment, public: visible, songCount: mutation.songs.length },
        'playlist',
      )
      navigate({ name: 'Playlist', item: fresh }, true)
    }
    if (warning) {
      message('Playlist created', warning)
      return
    }
    dismissList()
    notify(success)
  } catch (e) {
    if (token !== operation) return
    const err = e as { kind?: string; message?: string }
    if (err.kind === 'conflict' || err.kind === 'uncertain') {
      syncList(mutation.type === 'edit' ? mutation.target.id : undefined)
      message(
        err.kind === 'conflict' ? 'Playlist changed' : 'Check your playlists',
        err.message || String(e),
      )
    } else failure(err.message || String(e))
  }
}
export function editList(snapshot: ListSnapshot, change: Change) {
  if (!snapshot.list.info || snapshot.list.info.readonly || !get().server) return
  const success = {
    append: 'Tracks added',
    remove: 'Removed from playlist',
    reorder: 'Order saved',
    metadata: 'Playlist updated',
    delete: 'Playlist deleted',
  }
  void save({ type: 'edit', target: target(snapshot), change }, success[change.type])
}
export function shiftSelection(
  { snapshot, indices }: SelectionAction,
  where: { boundary: number } | { step: -1 | 1 },
) {
  const n = snapshot.rows.length
  const order =
    'boundary' in where ? moveRows(n, indices, where.boundary) : stepRows(n, indices, where.step)
  if (order.some((i, j) => i !== j)) editList(snapshot, { type: 'reorder', order })
}
export function saveBatch(batch: AddBatch, choice?: 'all' | 'unique') {
  const { songs } = batch
  const unique = uniqueAdditions('target' in batch ? batch.target.songs : [], songs)
  if (!choice && unique.length !== songs.length) {
    showList({ mode: 'duplicates', batch, unique })
    return
  }
  const ids = choice === 'unique' ? unique : songs
  if ('details' in batch) {
    void save({ type: 'create', details: batch.details, songs: ids }, 'Playlist created')
  } else if (ids.length) {
    void save(
      { type: 'edit', target: batch.target, change: { type: 'append', songs: ids } },
      'Added ' + tracksLabel(ids.length) + ' to ' + batch.name,
    )
  } else {
    dismissList()
    notify('All tracks are already in this playlist')
  }
}

export async function addToList(list: Item, songs: Song[]) {
  if (state().busy || !get().server || list.info?.readonly) return
  const token = ++operation
  change({ busy: true, error: '' })
  try {
    const { playlist, rows } = await load({ name: 'Playlist', item: list }, true, 'newest')
    if (token !== operation) return
    if (!playlist || playlist.info?.readonly) throw Error('This playlist is read-only.')
    change({ busy: false })
    saveBatch({
      target: target({ list: playlist, rows }),
      name: playlist.title,
      songs: songs.map((s) => s.id),
    })
  } catch (e) {
    if (token === operation) failure(String(e))
  }
}
export async function addAlbum(album: Item, list?: Item) {
  if (!get().server) {
    set({ modal: 'login' })
    return
  }
  if (state().busy) return
  const token = ++operation
  change({ busy: true, error: '' })
  try {
    const { rows } = await load({ name: 'Album', item: album }, true, 'newest')
    if (token !== operation) return
    change({ busy: false })
    if (!rows.length) {
      notify('This album is empty.')
      return
    }
    if (list) void addToList(list, rows)
    else pick(rows)
  } catch (e) {
    if (token === operation) failure(String(e))
  }
}

// Never trust external drops or serialize songs into a system clipboard.
type Payload = { album: Item } | { songs: Song[]; selection?: SelectionAction; queueIndex?: number }
let drag: Payload | null = null
const mime = 'application/x-musika-tracks'
export function startDrag(e: DragEvent, payload: Payload) {
  drag = payload
  e.dataTransfer.effectAllowed = 'copyMove'
  e.dataTransfer.setData(mime, '1')
}
export function endDrag() {
  drag = null
}
export function dragged(e: DragEvent) {
  return e.dataTransfer.types.includes(mime) ? drag : null
}
export function listDrop(list?: Item) {
  const usable = !!get().server && !list?.info?.readonly
  return {
    onDragOver(e: DragEvent<HTMLElement>) {
      if (!usable || !dragged(e)) return
      e.preventDefault()
      e.dataTransfer.dropEffect = 'copy'
      e.currentTarget.classList.add('drop-target')
    },
    onDragLeave(e: DragEvent<HTMLElement>) {
      e.currentTarget.classList.remove('drop-target')
    },
    onDrop(e: DragEvent<HTMLElement>) {
      e.currentTarget.classList.remove('drop-target')
      const info = dragged(e)
      if (!usable || !info) return
      e.preventDefault()
      endDrag()
      if ('album' in info) void addAlbum(info.album, list)
      else if (list) void addToList(list, info.songs)
      else pick(info.songs)
    },
  }
}
