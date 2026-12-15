import { invoke } from '@tauri-apps/api/core'
import { create } from 'zustand'
import { item, type Item, type Data } from './model'
import { previewCatalog, previewCheck } from './previewCatalog'

export type Kind = 'song' | 'album' | 'artist'
export type CatalogTrack = {
  id: string
  title: string
  artist: string
  duration: number
  disc: number
  number: string
}
export type Entry = Pick<CatalogTrack, 'id' | 'title' | 'artist' | 'duration'> & {
  kind: Kind
  album: string
  cover?: { release: string | null; group: string | null }
  date: string
  note: string
  groupId: string
  tracks: CatalogTrack[]
}
export type Wish = { entry: Entry; added: number }
export type Check = {
  status: 'owned' | 'missing' | 'uncertain'
  local?: Item
  tracks: Check['status'][]
  error?: string
}
export type CatalogRequest =
  | { type: 'search'; kind: Kind; query: string; artist?: string; offset: number }
  | { type: 'editions'; group: string }
  | { type: 'release'; id: string }
export type Page = { rows: Entry[]; next: number | null }
type Book = { token: string; enabled: boolean; wishes: Wish[] }
type Edit =
  | { type: 'enable'; enabled: boolean }
  | { type: 'add'; entry: Entry; added: number }
  | { type: 'remove'; ids: string[] }

const blank: Book = { token: '', enabled: false, wishes: [] }
export const useDiscovery = create<Book & { error: string }>(() => ({ ...blank, error: '' }))
const cache = new Map<string, { page: Page; expires: number }>()
const pendingCovers = new Map<string, Promise<string | null>>()
let session = 0
export async function resetDiscovery(live: boolean) {
  const n = ++session
  cache.clear()
  pendingCovers.clear()
  useDiscovery.setState({ ...blank, token: live ? '' : 'preview', error: '' })
  if (!live) return
  try {
    const book = await invoke<Book>('wishlist')
    if (n === session) useDiscovery.setState(book)
  } catch (error) {
    if (n === session) useDiscovery.setState({ error: String(error) })
  }
}

function previewEdit(book: Book, edit: Edit): Book {
  switch (edit.type) {
    case 'enable':
      return { ...book, enabled: edit.enabled }
    case 'add':
      return book.wishes.some((w) => w.entry.id === edit.entry.id)
        ? book
        : { ...book, wishes: [{ entry: edit.entry, added: edit.added }, ...book.wishes] }
    case 'remove':
      return { ...book, wishes: book.wishes.filter((w) => !edit.ids.includes(w.entry.id)) }
  }
}

// Apply native snapshots in submission order, even when a manual removal and
// a completed ownership check arrive together.
let writes = Promise.resolve()
export function changeBook(edit: Edit) {
  const n = session
  const work = writes.then(async () => {
    if (n !== session) return
    const book = useDiscovery.getState()
    const token = book.token
    if (!token) throw Error('Wishlist unavailable.')
    const result =
      token === 'preview'
        ? previewEdit(book, edit)
        : await invoke<Book>('wishlist', { token, edit })
    if (n !== session) return
    if (!result.enabled) cache.clear()
    useDiscovery.setState(result)
  })
  writes = work.catch(() => {})
  return work
}

let generation = Date.now() * 1000
export function discoverySession() {
  const id = ++generation
  const { token } = useDiscovery.getState()
  const controller = new AbortController()
  const signal = controller.signal
  const active = () => !signal.aborted && token === useDiscovery.getState().token
  return {
    active,
    cancel() {
      controller.abort()
      if (token && token !== 'preview')
        void invoke('cancel_catalog', { token, generation: id }).catch(() => {})
    },
    async page(request: CatalogRequest): Promise<Page> {
      if (!active() || !useDiscovery.getState().enabled) throw Error('MusicBrainz is off.')
      if (token === 'preview') return previewCatalog(request)
      const key = JSON.stringify(request)
      const cached = cache.get(key)
      if (cached && cached.expires > Date.now()) return cached.page
      const page = await invoke<Page>('search_catalog', { token, generation: id, request })
      if (active() && useDiscovery.getState().enabled) {
        cache.set(key, { page, expires: Date.now() + 300000 })
        if (cache.size > 80) cache.delete(cache.keys().next().value!)
      }
      return page
    },
    async check(entry: Entry): Promise<Check> {
      try {
        if (!active()) throw Error('Account changed.')
        if (token === 'preview') return previewCheck(entry)
        const response = await invoke<Omit<Check, 'local'> & { local: Data | null }>(
          'check_library',
          { token, generation: id, entry },
        )
        return { ...response, local: response.local ? item(response.local, entry.kind) : undefined }
      } catch (e) {
        return { status: 'uncertain', tracks: [], error: String(e) }
      }
    },
  }
}
export type Discovery = ReturnType<typeof discoverySession>

type CoverSource = 'release' | 'release-group' | 'recording'
function coverSources(entry: Entry): [CoverSource, string][] {
  if (entry.kind === 'artist') return []
  if (entry.kind === 'album') {
    return entry.groupId
      ? [
          ['release', entry.id],
          ['release-group', entry.groupId],
        ]
      : [['release-group', entry.id]]
  }
  // Older wishlist songs have a recording ID but no saved release metadata.
  if (!entry.cover) return [['recording', entry.id]]
  const sources: [CoverSource, string][] = []
  if (entry.cover.release) sources.push(['release', entry.cover.release])
  if (entry.cover.group) sources.push(['release-group', entry.cover.group])
  return sources
}

// Only share in-flight work. Rust owns the persistent cache and controls
// whether a miss may go to the network.
export async function catalogCover(entry: Entry, size: 250 | 500, signal: AbortSignal) {
  const { token, enabled } = useDiscovery.getState()
  if (!token || token === 'preview') return ''
  const n = session
  const active = () =>
    !signal.aborted && n === session && enabled === useDiscovery.getState().enabled
  for (const [source, id] of coverSources(entry)) {
    for (const pixels of size === 500 ? [500, 250] : [250]) {
      if (!active()) return ''
      const key = [token, enabled, source, id, pixels].join('/')
      let request = pendingCovers.get(key)
      if (!request) {
        request = invoke<string | null>('catalog_artwork', { token, source, id, size: pixels })
          .catch(() => null)
          .finally(() => pendingCovers.delete(key))
        pendingCovers.set(key, request)
      }
      const url = await request
      if (url && active()) return url
    }
  }
  return ''
}

// Limit fan-out for large wishlists. Never queue an entire server scan.
export async function checkEntries(
  session: Discovery,
  entries: Entry[],
  receive: (entry: Entry, result: Check) => void,
) {
  let pending = 0
  const worker = async () => {
    while (pending < entries.length && session.active()) {
      const entry = entries[pending++]
      const result = await session.check(entry)
      if (session.active()) receive(entry, result)
    }
  }
  await Promise.all([worker(), worker(), worker()])
}

export function mergeLocal(items: Item[], matches: (Item | undefined)[]) {
  const rows = new Map(items.map((i) => [i.id, i]))
  for (const match of matches) if (match && !rows.has(match.id)) rows.set(match.id, match)
  return [...rows.values()]
}

export function fulfilled(entry: Entry, check: Check) {
  return (
    check.status === 'owned' &&
    !check.error &&
    (entry.kind === 'song' ||
      (entry.kind === 'album' &&
        entry.tracks.length > 0 &&
        check.tracks.length === entry.tracks.length &&
        check.tracks.every((s) => s === 'owned')))
  )
}
