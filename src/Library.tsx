import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useVirtualizer } from '@tanstack/react-virtual'
import {
  ArrowLeft,
  ChevronDown,
  LayoutGrid,
  List,
  ListEnd,
  Play,
  RotateCw,
  SearchX,
  Trash2,
  Plus,
  ListMusic,
  Save,
} from 'lucide-react'
import { load, type Item, type View, type Sort, item, type Song } from './model'
import { useApp, set, get, back, control, navigate, customize, notify, starKey } from './store'
import { Art, Icon, Loader, Track, Star, PlayButton, add } from './widgets'
import {
  createList,
  addAlbum,
  pick,
  startDrag,
  endDrag,
  listDrop,
  useLists,
} from './playlistActions'
import { Visibility, SelectionBar, PlaylistHeader } from './PlaylistUI'
import { selectRows, clearSelection, type ListSnapshot, tracksLabel } from './playlistModel'

function open(i: Item) {
  if (i.kind !== 'song')
    navigate(
      {
        name: i.kind === 'artist' ? 'Artist' : i.kind === 'playlist' ? 'Playlist' : 'Album',
        item: i,
      },
      true,
    )
}
async function quick(i: Item) {
  try {
    const { rows } = await load({ name: 'Album', item: i }, !!get().server, 'newest')
    if (rows.length) control({ type: 'replace', songs: rows, index: 0 })
    else notify('This album is empty.')
  } catch (e) {
    notify(String(e))
  }
}
function Album({ i, grid }: { i: Item; grid: boolean }) {
  const artist = i.kind === 'artist'
  const subtitle =
    i.kind === 'playlist'
      ? tracksLabel(i.count) + (i.info?.owner ? ' · ' + i.info.owner : '')
      : artist
        ? i.count + ' album' + (i.count === 1 ? '' : 's')
        : i.artist || 'Unknown artist'
  return (
    <div
      className={grid ? 'album' : 'album wide'}
      draggable={i.kind === 'album'}
      onDragStart={(e) => {
        if (i.kind === 'album') startDrag(e, { album: i })
      }}
      onDragEnd={endDrag}
      {...(i.kind === 'playlist' ? listDrop(i) : {})}
    >
      <button className="cover-link" onClick={() => open(i)} title={i.title + ' · ' + subtitle}>
        <Art id={i.coverArt} size={grid ? 420 : 112} />
        <span className="song-label">
          <strong>{i.title}</strong>
          <small>{subtitle}</small>
        </span>
      </button>
      {i.kind === 'playlist' && (
        <>
          {i.info?.readonly && <small className="readonly">Read-only</small>}
          <Visibility list={i} />
        </>
      )}
      {!grid && i.kind !== 'playlist' && (
        <>
          <small className="year">{i.year || ''}</small>
          <Star song={i} />
        </>
      )}
      {i.kind === 'album' && (
        <>
          <Icon
            label={'Add ' + i.title + ' to playlist'}
            className="album-add"
            click={() => void addAlbum(i)}
          >
            <ListMusic />
          </Icon>
          <Icon label={'Play ' + i.title} className="quick" click={() => void quick(i)}>
            <Play fill="currentColor" />
          </Icon>
        </>
      )}
    </div>
  )
}
export function Collection({
  rows,
  grid,
  more,
  fetchMore,
  view,
  busy,
  snapshot,
  inline = false,
  details,
}: {
  details?: (row: Item) => ReactNode
  inline?: boolean
  snapshot?: ListSnapshot
  rows: Item[]
  grid: boolean
  more: boolean
  fetchMore: () => void
  view: View
  busy: boolean
}) {
  const container = useRef<HTMLDivElement>(null)
  const [selection, choose] = useState(clearSelection)
  const selected = useMemo(() => new Set(selection.indices), [selection])
  const marked = selection.indices.filter((i) => rows[i]?.kind === 'song')
  const selectedSongs = marked.map((i) => rows[i])
  const editable = !!snapshot && !snapshot.list.info?.readonly && !!get().server && !busy
  const batch = (index: number) => {
    const indices = selected.has(index) ? marked : [index]
    return {
      songs: indices.map((i) => rows[i]),
      selection: editable && snapshot ? { snapshot, indices } : undefined,
    }
  }
  const previous = useRef(rows)
  useLayoutEffect(() => {
    const old = previous.current
    previous.current = rows
    if (
      old !== rows &&
      (snapshot ||
        old.length > rows.length ||
        old.some((r, i) => r.id !== rows[i].id || r.kind !== rows[i].kind))
    )
      choose(clearSelection)
  }, [rows])
  const [{ width, room }, resize] = useState({ width: 600, room: 600 })
  useLayoutEffect(() => {
    if (inline) return
    const el = container.current!
    const measure = () => resize({ width: el.clientWidth, room: el.clientHeight })
    const observer = new ResizeObserver(measure)
    measure()
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  const count = grid ? Math.max(2, Math.floor((width + 16) / 200)) : 1
  const minGap = width < 490 ? 18 : Math.min(42, Math.floor(width * 0.055))
  const cell = Math.floor(width / count)
  const fit = Math.floor(room / 3) - 54
  const card = grid
    ? Math.min(cell - minGap, fit >= 138 && count >= 3 ? Math.max(fit, cell - 84) : cell - minGap)
    : 0
  const gap = grid ? Math.max(0, width / count - card) : 0
  const height = grid ? card + 54 : 62
  const length = Math.ceil(rows.length / count)
  const virtual = useVirtualizer({
    enabled: !inline,
    count: length + (more ? 1 : 0),
    getScrollElement: () => container.current,
    estimateSize: () => height,
    overscan: 3,
  })
  useLayoutEffect(() => {
    virtual.measure()
  }, [height, virtual])
  const visible = inline
    ? rows.map((_, index) => ({ index, key: index, start: 0 }))
    : virtual.getVirtualItems()
  const last = visible.at(-1)?.index ?? 0
  useEffect(() => {
    if (more && !busy && last >= length - 1) fetchMore()
  }, [last, length, more, busy, fetchMore])
  const tracks = useMemo(() => rows.filter((r) => r.kind === 'song'), [rows])
  function play(i: Item, index: number) {
    choose(clearSelection)
    if (view.name === 'Queue') control({ type: 'select', index })
    else control({ type: 'replace', songs: tracks, index: tracks.indexOf(i) })
  }
  return (
    <>
      {!!marked.length && (
        <SelectionBar
          songs={selectedSongs}
          selection={editable && snapshot ? { snapshot, indices: marked } : undefined}
          clear={() => choose(clearSelection)}
        />
      )}
      <div
        ref={container}
        className={inline ? 'local-results' : 'scroll-list'}
        onKeyDown={(e) => {
          if (e.key === 'Escape' && marked.length) {
            e.stopPropagation()
            choose(clearSelection)
          }
        }}
      >
        <div style={inline ? undefined : { position: 'relative', height: virtual.getTotalSize() }}>
          {visible.map((v) => {
            const start = v.index * count
            return (
              <div
                key={v.key}
                className={inline ? 'list' : 'virtual ' + (grid ? 'grid' : 'list')}
                style={
                  inline
                    ? undefined
                    : {
                        transform: 'translateY(' + v.start + 'px)',
                        height,
                        gap: grid ? gap : 0,
                        paddingInline: grid ? gap / 2 : 0,
                        gridTemplateColumns: 'repeat(' + count + ',minmax(0,1fr))',
                      }
                }
              >
                {v.index === length ? (
                  <Loader />
                ) : (
                  rows
                    .slice(start, start + count)
                    .map((r, j) =>
                      r.kind === 'song' ? (
                        <Track
                          song={r}
                          index={start + j}
                          queue={view.name === 'Queue'}
                          chosen={selected.has(start + j)}
                          editable={editable}
                          group={() => batch(start + j)}
                          select={(range, additive) =>
                            choose((previous) =>
                              selectRows(rows, previous, start + j, range, additive),
                            )
                          }
                          key={start + j}
                          play={() => play(r, start + j)}
                        />
                      ) : (
                        <Album key={r.kind + r.id} i={r} grid={grid} />
                      ),
                    )
                )}
                {details && rows[start] && details(rows[start])}
              </div>
            )
          })}
        </div>
      </div>
    </>
  )
}
export function Library() {
  const view = useApp((s) => s.view),
    server = useApp((s) => s.server),
    sort = useApp((s) => s.sort),
    grid = useApp((s) => s.style.grid)
  const refresh = useApp((s) => s.refresh),
    backable = useApp((s) => !!s.trail.length),
    fav = useApp((s) => s.favorites)
  const revision = useApp((s) =>
    view.name === 'Playlist' || view.name === 'Playlists' ? s.listRevision : 0,
  )
  const catalog = useApp((s) => s.playlists)
  const writing = useLists((s) => s.busy)
  const [playlist, metadata] = useState<Item>()
  const lastView = useRef<View | undefined>(undefined)
  const special = useApp((s) =>
    view.name === 'Queue' ? s.player.songs : view.name === 'History' ? s.player.history : null,
  )
  const [content, update] = useState<Item[]>([]),
    [more, setMore] = useState(false),
    [busy, wait] = useState(true),
    [error, fail] = useState('')
  const seq = useRef(0),
    pending = useRef(false)
  async function request(offset: number, n: number) {
    if (pending.current) return
    pending.current = true
    wait(true)
    fail('')
    try {
      const account = get().account
      const data = await load(view, !!server, sort, offset)
      if (account !== get().account) return
      if (n === seq.current) {
        update((old) => (offset ? [...old, ...data.rows] : data.rows))
        if (view.name === 'Playlist') metadata(data.playlist || view.item)
        if (view.name === 'Playlists') set({ playlists: data.rows })
        setMore(data.more)
        set({ connected: !!server })
      }
    } catch (e) {
      if (n === seq.current) {
        fail(String(e))
        if (view.name === 'Playlist') {
          update([])
          metadata(undefined)
        }
        setMore(false)
        set({ connected: false })
      }
    } finally {
      if (n === seq.current) {
        wait(false)
        pending.current = false
      }
    }
  }
  useEffect(() => {
    const n = ++seq.current
    pending.current = false
    fail('')
    if (view !== lastView.current || view.name !== 'Playlist') {
      update([])
      metadata(undefined)
    }
    lastView.current = view
    setMore(false)
    if (view.name === 'Queue' || view.name === 'History') {
      wait(false)
      return
    }
    wait(true)
    const timer = setTimeout(() => void request(0, n), 0)
    return () => {
      clearTimeout(timer)
      seq.current++
    }
  }, [view, sort, server, refresh, revision])
  const rows = useMemo(() => {
    if (special) return special.map((s) => item(s))
    if (view.name === 'Playlists') return catalog
    if (view.name === 'Favorites') return content.filter((i) => fav[starKey(i)] ?? i.starred)
    return content
  }, [special, view, content, fav, catalog])
  const gallery = ['Albums', 'Artists', 'Artist'].includes(view.name)
  const detail = ['Playlist', 'Album', 'Artist'].includes(view.name)
  const queue = view.name === 'Queue',
    history = view.name === 'History'
  const selected =
    view.name === 'Playlist' ? (playlist?.id === view.item?.id ? playlist : view.item) : view.item
  const snapshot =
    view.name === 'Playlist' && playlist && playlist.id === view.item?.id
      ? { list: playlist, rows }
      : undefined
  const title = selected?.title || view.name
  const playAll = (view.name === 'Album' || view.name === 'Playlist' || history) && !!rows.length
  return (
    <main className="panel library">
      <div className="library-head">
        {backable && (
          <Icon label="Go back" click={back}>
            <ArrowLeft />
          </Icon>
        )}
        <h1 title={title}>{title}</h1>
        {view.name === 'Playlists' && (
          <button className="primary create-playlist" onClick={() => createList()}>
            <Plus size={16} />
            New playlist
          </button>
        )}
        {queue && rows.length > 0 && (
          <button
            className="outline save-queue"
            title="Save queue as playlist"
            aria-label="Save queue as playlist"
            onClick={() => createList(rows, true)}
          >
            <Save size={16} />
            <span>Save queue</span>
          </button>
        )}
        {writing && <Loader />}
        {view.name === 'Albums' && (
          <label className="sort">
            <select
              aria-label="Sort albums"
              value={sort}
              onChange={(e) => set({ sort: e.target.value as Sort })}
            >
              <option value="newest">Recently added</option>
              <option value="alphabeticalByName">Album title</option>
              <option value="alphabeticalByArtist">Artist name</option>
              <option value="recent">Recently played</option>
              <option value="frequent">Most played</option>
            </select>
            <ChevronDown size={16} />
          </label>
        )}
        {gallery && (
          <div className="switch">
            <Icon label="Grid view" active={grid} click={() => customize({ grid: true })}>
              <LayoutGrid />
            </Icon>
            <Icon label="List view" active={!grid} click={() => customize({ grid: false })}>
              <List />
            </Icon>
          </div>
        )}
        {(queue || history) && rows.length > 0 && (
          <Icon
            label={queue ? 'Clear queue' : 'Clear history'}
            click={() => control({ type: queue ? 'clear' : 'clearHistory' })}
          >
            <Trash2 />
          </Icon>
        )}
        {history && playAll && <PlayButton songs={rows} />}
      </div>
      {snapshot && <PlaylistHeader snapshot={snapshot} refreshing={busy} />}
      {detail && selected && view.name !== 'Playlist' && (
        <div className="detail">
          <Art id={selected.coverArt} size={220} />
          <div>
            <small>
              {[
                selected.artist,
                selected.year || '',
                rows.length + (view.name === 'Artist' ? ' albums' : ' tracks'),
              ]
                .filter(Boolean)
                .join(' · ')}
            </small>
            <div className="actions">
              {playAll && (
                <>
                  <PlayButton songs={rows} />
                  <Icon label="Queue all" click={() => add(rows)}>
                    <ListEnd />
                  </Icon>
                </>
              )}
              {view.name === 'Album' && (
                <Icon
                  label="Add album to playlist"
                  disabled={!rows.length}
                  click={() => pick(rows)}
                >
                  <ListMusic />
                </Icon>
              )}
              <Star song={selected} />
            </div>
          </div>
        </div>
      )}
      {error && (
        <div className="empty">
          <span>{error}</span>
          <button className="outline" onClick={() => void request(content.length, seq.current)}>
            <RotateCw size={16} />
            Retry
          </button>
        </div>
      )}
      {!rows.length && !error ? (
        <div className="empty">
          {busy ? (
            <Loader />
          ) : (
            <>
              <SearchX />
              {view.name === 'Playlists'
                ? 'Create your first playlist'
                : view.name === 'Playlist'
                  ? 'This playlist is empty'
                  : queue
                    ? 'Your queue is empty'
                    : history
                      ? 'No recent plays'
                      : view.name === 'Favorites'
                        ? 'Use the heart to save favorites'
                        : 'No items here yet'}
            </>
          )}
        </div>
      ) : (
        !!rows.length && (
          <Collection
            key={view.name + (view.item?.id || title) + sort + !!server}
            snapshot={snapshot}
            view={view}
            rows={rows}
            grid={gallery && grid}
            busy={busy || writing}
            more={more}
            fetchMore={() => void request(rows.length, seq.current)}
          />
        )
      )}
    </main>
  )
}
