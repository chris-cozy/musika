import type { MikaState } from './mascot/personality'
import { invoke } from '@tauri-apps/api/core'

export type Song = {
  id: string
  title: string
  artist: string
  album: string
  albumId: string
  duration: number
  coverArt: string
  suffix: string
  samplingRate: number
  bitRate: number
  starred: boolean
  track: number
  year: number
}
export type PlaylistInfo = {
  owner: string
  comment: string
  public: boolean
  changed?: string
  readonly: boolean
}
export type Item = Song & {
  kind: 'album' | 'artist' | 'playlist' | 'song'
  count: number
  info?: PlaylistInfo
}
export type View = {
  name:
    | 'Albums'
    | 'Artists'
    | 'Tracks'
    | 'Favorites'
    | 'Wishlist'
    | 'History'
    | 'Queue'
    | 'Search'
    | 'Album'
    | 'Artist'
    | 'Playlist'
    | 'Playlists'
  item?: Item
  query?: string
  catalogArtist?: string
}
export type Sort = 'newest' | 'alphabeticalByName' | 'alphabeticalByArtist' | 'frequent' | 'recent'
export type Snapshot = {
  songs: Song[]
  index: number
  history: Song[]
  playing: boolean
  loading: boolean
  position: number
  volume: number
  repeat: 'all' | 'one' | 'off'
  shuffle: boolean
  format: string
  error?: string
}
export type CompanionPlayback = Pick<Snapshot, 'playing' | 'loading'> & {
  quietMs: number
  behavior: MikaState
  currentTrack: Pick<Song, 'id' | 'title' | 'artist' | 'coverArt'> | null
}
export type Command =
  | { type: 'replace'; songs: Song[]; index: number }
  | { type: 'playPlaylist'; songs: Song[]; shuffle: boolean }
  | { type: 'add'; songs: Song[]; next: boolean }
  | { type: 'seek' | 'volume' | 'skip'; value: number }
  | { type: 'select' | 'remove'; index: number }
  | { type: 'move'; from: number; to: number }
  | {
      type:
        | 'toggle'
        | 'pause'
        | 'next'
        | 'previous'
        | 'shuffle'
        | 'repeat'
        | 'clear'
        | 'clearHistory'
    }
export type Login = { server: string; username: string; secret: string; key: boolean }
export const time = (seconds: number) =>
  Math.floor(seconds / 60) + ':' + String(Math.floor(seconds % 60)).padStart(2, '0')
export const pageSize = 150
export type Data = Record<string, any>
function num(n: unknown) {
  return typeof n === 'number' && n >= 0 && Number.isFinite(n) ? n : 0
}
export function item(d: Data, kind: Item['kind'] = 'song'): Item {
  return {
    kind,
    id: String(d.id),
    title: d.title || d.name || 'Untitled',
    artist: d.displayArtist || d.artist || '',
    album: d.album || '',
    albumId: d.albumId || '',
    duration: num(d.duration),
    coverArt: d.coverArt || '',
    suffix: d.suffix || '',
    samplingRate: num(d.samplingRate),
    bitRate: num(d.bitRate),
    year: num(d.year),
    track: num(d.track),
    starred: !!d.starred,
    count: num(kind === 'artist' ? d.albumCount : d.songCount),
    ...(kind === 'playlist' && {
      info: {
        owner: d.owner || '',
        comment: d.comment || '',
        public: d.public === true,
        changed: typeof d.changed === 'string' ? d.changed : undefined,
        readonly: !!(d.readonly || d.readOnly || d.smart || d.validUntil),
      },
    }),
  }
}
const covers = [
  'Afterglow',
  'Soft Static',
  'Still Water',
  'Halation',
  'In Bloom',
  'Alpine',
  'Solstice',
  'Velvet',
  'Transit',
]
const names = ['Pale Coast', 'Loft', 'Nori', 'June Park', 'Oriel', 'Tern', 'Miro', 'Aster', 'Rowan']
const titles = [
  ['Low Tide', 'Blue Hour', 'Night Swim', 'Daybreak', 'Lighthouse'],
  ['Friction', 'Copper Sky', 'Concrete'],
  ['Foam', 'Distant Shores', 'Salt Air'],
  ['Rain on Glass', 'Side Streets', 'Signs'],
  ['Calendula', 'First Light', 'Wild Honey'],
  ['Ridgeline', 'Snowfall', 'Summit'],
  ['Drift', 'Horizon', 'Amber'],
  ['Indigo', 'Perfume', 'Petals'],
  ['Last Train', 'Signal', 'Platform 8'],
]
export const demoAlbums = covers.map((name, i) =>
  item(
    {
      name,
      id: 'album-' + i,
      artist: names[i],
      coverArt: 'demo-' + i,
      year: 2026 - (i % 5),
      songCount: titles[i].length,
    },
    'album',
  ),
)
export const demoArtists = names.map((name, i) =>
  item({ name, id: 'artist-' + i, coverArt: 'demo-' + i, albumCount: 1 }, 'artist'),
)
export const demoSongs = demoAlbums.flatMap((a, i) =>
  titles[i].map((title, k) =>
    item({
      ...a,
      id: i + '-' + k,
      title,
      albumId: a.id,
      album: a.title,
      track: k + 1,
      suffix: 'flac',
      samplingRate: 44100,
      duration: i === 0 ? [252, 277, 248, 195, 242][k] : 170 + ((i * 39 + k * 23) % 140),
      starred: [1, 4, 7].includes(i) && k === 0,
    }),
  ),
)
const demoPlaylists = ['Late shift', 'Deep focus', 'Night drive'].map((name, i) =>
  item(
    {
      name,
      id: String(i),
      songCount: 6,
      coverArt: 'demo-' + [2, 5, 7][i],
      owner: 'Preview',
      readonly: true,
    },
    'playlist',
  ),
)
export const empty: Snapshot = {
  songs: [],
  index: 0,
  history: [],
  playing: false,
  loading: false,
  position: 0,
  volume: 0.75,
  repeat: 'off',
  shuffle: false,
  format: '',
}
export const preview: Snapshot = {
  ...empty,
  songs: [
    demoSongs[0],
    { ...demoSongs[1], coverArt: 'demo-5' },
    { ...demoSongs[2], coverArt: 'demo-2' },
  ],
  position: 84,
  format: 'FLAC · 44.1 kHz',
  history: demoSongs.slice(6, 9),
}
function demo(view: View, sort: Sort): Item[] {
  const id = view.item?.id
  switch (view.name) {
    case 'Albums':
      return sort === 'alphabeticalByName'
        ? [...demoAlbums].sort((a, b) => a.title.localeCompare(b.title))
        : sort === 'alphabeticalByArtist'
          ? [...demoAlbums].sort((a, b) => a.artist.localeCompare(b.artist))
          : sort === 'recent'
            ? [...demoAlbums].reverse()
            : sort === 'frequent'
              ? demoAlbums.slice(2).concat(demoAlbums.slice(0, 2))
              : demoAlbums
    case 'Artists':
      return [...demoArtists].sort((a, b) => a.title.localeCompare(b.title))
    case 'Artist':
      return demoAlbums.filter((a) => a.artist === view.item?.title)
    case 'Album':
      return demoSongs.filter((s) => s.albumId === id)
    case 'Playlist':
      return demoSongs.filter((_, i) => i % 3 === Number(id)).slice(0, 6)
    case 'Search':
      return [...demoArtists, ...demoAlbums, ...demoSongs].filter((i) =>
        (i.title + ' ' + i.artist + ' ' + i.album)
          .toLowerCase()
          .includes(view.query!.toLowerCase()),
      )
    default:
      return demoSongs
  }
}
export function api(endpoint: string, params: Record<string, string | number> = {}) {
  return invoke<Data>('library', {
    endpoint,
    params: Object.fromEntries(Object.entries(params).map(([k, v]) => [k, String(v)])),
  })
}
function items(a: Data[] | undefined, k: Item['kind'] = 'song') {
  return (a || []).map((d) => item(d, k))
}
export async function playlists(live: boolean) {
  return live ? items((await api('getPlaylists')).playlists?.playlist, 'playlist') : demoPlaylists
}
export async function load(
  view: View,
  live: boolean,
  sort: Sort,
  offset = 0,
): Promise<{ rows: Item[]; more: boolean; playlist?: Item }> {
  if (view.name === 'Playlists') return { rows: await playlists(live), more: false }
  if (!live) return { rows: demo(view, sort), more: false }
  const id = view.item?.id || ''
  let rows: Item[] = [],
    more = false
  switch (view.name) {
    case 'Albums':
      rows = items(
        (await api('getAlbumList2', { type: sort, offset, size: pageSize })).albumList2?.album,
        'album',
      )
      more = rows.length === pageSize
      break
    case 'Album':
      rows = items((await api('getAlbum', { id })).album?.song)
      break
    case 'Artists':
      rows = ((await api('getArtists')).artists?.index || []).flatMap((i: Data) =>
        items(i.artist, 'artist'),
      )
      break
    case 'Artist':
      rows = items((await api('getArtist', { id })).artist?.album, 'album')
      break
    case 'Tracks':
      rows = items(
        (
          await api('search3', {
            query: '',
            songCount: pageSize,
            songOffset: offset,
            albumCount: 0,
            artistCount: 0,
          })
        ).searchResult3?.song,
      )
      more = rows.length === pageSize
      break
    case 'Playlist': {
      const data = (await api('getPlaylist', { id })).playlist
      if (!data || String(data.id) !== id) throw Error('Playlist no longer available.')
      const playlist = item(data, 'playlist')
      rows = items(data.entry)
      if (data.songCount != null && playlist.count !== rows.length) playlist.info!.readonly = true
      return { rows, more: false, playlist }
    }
    case 'Favorites': {
      const d = (await api('getStarred2')).starred2 || {}
      rows = [...items(d.artist, 'artist'), ...items(d.album, 'album'), ...items(d.song)].map(
        (i) => ({ ...i, starred: true }),
      )
      break
    }
    case 'Search': {
      const d =
        (
          await api('search3', {
            query: view.query || '',
            songCount: pageSize,
            songOffset: offset,
            albumCount: pageSize,
            albumOffset: offset,
            artistCount: pageSize,
            artistOffset: offset,
          })
        ).searchResult3 || {}
      rows = [...items(d.artist, 'artist'), ...items(d.album, 'album'), ...items(d.song)]
      more = [d.artist, d.album, d.song].some((a) => a?.length === pageSize)
      break
    }
  }
  return { rows, more }
}

export function relocate<T>(a: T[], from: number, to: number) {
  const next = a.slice()
  const [moved] = next.splice(from, 1)
  next.splice(to, 0, moved)
  return next
}
export function editPreview(p: Snapshot, a: Command): Snapshot {
  const cur = p.songs[p.index]
  switch (a.type) {
    case 'add': {
      const songs = p.songs.slice()
      songs.splice(a.next && cur ? p.index + 1 : songs.length, 0, ...a.songs)
      return { ...p, songs }
    }
    case 'remove': {
      const songs = p.songs.filter((_, i) => i !== a.index)
      return {
        ...p,
        songs,
        index: Math.max(0, a.index < p.index ? p.index - 1 : Math.min(p.index, songs.length - 1)),
        position: p.index === a.index ? 0 : p.position,
      }
    }
    case 'move': {
      const order = relocate(
        p.songs.map((_, i) => i),
        a.from,
        a.to,
      )
      return { ...p, songs: order.map((i) => p.songs[i]), index: order.indexOf(p.index) }
    }
    case 'clear':
      return { ...p, songs: [], position: 0, index: 0 }
    case 'clearHistory':
      return { ...p, history: [] }
    case 'repeat':
      return { ...p, repeat: p.repeat === 'off' ? 'all' : p.repeat === 'all' ? 'one' : 'off' }
    case 'shuffle':
      return {
        ...p,
        shuffle: !p.shuffle,
        songs: p.shuffle
          ? p.songs
          : p.songs.slice(0, p.index + 1).concat(p.songs.slice(p.index + 1).reverse()),
      }
    case 'volume':
      return { ...p, volume: Math.max(0, Math.min(1, a.value)) }
    case 'skip':
    case 'seek':
      return {
        ...p,
        position: Math.max(
          0,
          Math.min(cur?.duration || 0, (a.type === 'skip' ? p.position : 0) + a.value),
        ),
      }
    case 'next':
    case 'previous':
    case 'select':
      return {
        ...p,
        position: 0,
        index: Math.max(
          0,
          Math.min(
            p.songs.length - 1,
            a.type === 'select' ? a.index : p.index + (a.type === 'next' ? 1 : -1),
          ),
        ),
      }
    default:
      return p
  }
}
