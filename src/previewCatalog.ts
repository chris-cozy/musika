import type { CatalogRequest, Check, Entry, Page } from './discovery'
import { demoAlbums, demoArtists, demoSongs } from './model'

function song(id: string, title: string, duration: number, album = 'Afterglow'): Entry {
  return {
    kind: 'song',
    id,
    title,
    artist: 'Pale Coast',
    duration,
    album,
    date: '2026-02-12',
    groupId: '',
    note: '',
    tracks: [],
  }
}
const songs = [
  song('demo-low', 'Low Tide', 252),
  song('demo-blue', 'Blue Hour', 277),
  song('demo-moon', 'Moonlit Pier', 220),
  song('demo-harbor', 'Harbor Lights', 194),
  song('demo-glass', 'Sea Glass', 189, 'Offshore'),
  song('demo-dawn', 'Dawn Patrol', 214, 'Offshore'),
]
const albums: Entry[] = ['Afterglow', 'Offshore'].map((title, i) => ({
  ...song('demo-group-' + i, title, 0, ''),
  kind: 'album',
}))
const artist: Entry = { ...song('demo-artist', 'Pale Coast', 0, ''), artist: '', kind: 'artist' }
const editions = albums.flatMap((group) =>
  ['Standard', 'Deluxe'].map((note, i) => ({
    ...group,
    groupId: group.id,
    id: group.id + '-' + i,
    note,
    tracks: songs
      .filter((s) => s.album === group.title)
      .slice(0, i ? undefined : -1)
      .map((s, n) => ({
        id: s.id,
        title: s.title,
        artist: s.artist,
        duration: s.duration,
        disc: 1,
        number: String(n + 1),
      })),
  })),
)

export function previewCatalog(request: CatalogRequest): Page {
  let rows: Entry[]
  if (request.type === 'editions') rows = editions.filter((e) => e.groupId === request.group)
  else if (request.type === 'release') rows = editions.filter((e) => e.id === request.id)
  else
    rows = [...songs, ...albums, artist].filter(
      (e) =>
        e.kind === request.kind &&
        request.query
          .toLowerCase()
          .split(/\s+/)
          .every((w) => (e.title + ' ' + e.artist).toLowerCase().includes(w)),
    )
  return { rows, next: null }
}

export function previewCheck(entry: Entry): Check {
  const source =
    entry.kind === 'album' ? demoAlbums : entry.kind === 'artist' ? demoArtists : demoSongs
  const local = !entry.groupId
    ? source.find((s) => s.title === entry.title && s.artist === entry.artist)
    : undefined
  const tracks = entry.tracks.map((t) =>
    demoSongs.some((s) => s.album === entry.title && s.title === t.title)
      ? ('owned' as const)
      : ('missing' as const),
  )
  return { status: local ? 'owned' : 'missing', tracks, local }
}
