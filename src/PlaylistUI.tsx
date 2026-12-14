import { useState, useEffect, useRef } from 'react'
import {
  ArrowDown,
  ArrowUp,
  Check,
  Globe2,
  ListEnd,
  ListPlus,
  LockKeyhole,
  Pencil,
  Play,
  Plus,
  Search,
  Shuffle,
  Trash2,
  X,
  ListMinus,
  Music2,
  CircleAlert,
} from 'lucide-react'
import { control, useApp } from './store'
import { Art, Icon, Loader, add } from './widgets'
import type { Item, Song } from './model'
import { type Details, type ListSnapshot, tracksLabel, totalTime } from './playlistModel'
import {
  useLists,
  addToList,
  createList,
  editList,
  pick,
  saveBatch,
  showList,
  shiftSelection,
  dismissList,
  type Page,
  type SelectionAction,
} from './playlistActions'

export function Visibility({ list }: { list: Item }) {
  const shared = list.info?.public
  return (
    <span className="list-visibility" title={shared ? 'Public' : 'Private'}>
      {shared ? <Globe2 size={14} /> : <LockKeyhole size={14} />}
      <span>{shared ? 'Public' : 'Private'}</span>
    </span>
  )
}

export function PlaylistHeader({
  snapshot,
  refreshing,
}: {
  snapshot: ListSnapshot
  refreshing: boolean
}) {
  const { list, rows } = snapshot
  const info = list.info!
  const live = useApp((s) => !!s.server)
  const busy = useLists((s) => s.busy) || refreshing
  const readOnly = !live || info.readonly
  return (
    <div className="playlist-overview">
      <Art id={list.coverArt} size={280} />
      <div className="playlist-about">
        <div className="playlist-summary">
          <Visibility list={list} />
          <span>{tracksLabel(rows.length)}</span>
          <span>{totalTime(list.duration || rows.reduce((t, s) => t + s.duration, 0))}</span>
          {readOnly && <span className="readonly">Read-only</span>}
        </div>
        <small className="playlist-by" title={info.owner}>
          By {info.owner || 'Unknown owner'}
        </small>
        {info.comment && (
          <p tabIndex={0} title={info.comment}>
            {info.comment}
          </p>
        )}
        <div className="actions">
          <button
            disabled={!rows.length}
            className="primary"
            onClick={() => control({ type: 'playPlaylist', songs: rows, shuffle: false })}
          >
            <Play size={15} fill="currentColor" />
            Play
          </button>
          <Icon
            label="Shuffle playlist"
            disabled={!rows.length}
            click={() => control({ type: 'playPlaylist', songs: rows, shuffle: true })}
          >
            <Shuffle />
          </Icon>
          <Icon label="Queue all" disabled={!rows.length} click={() => add(rows)}>
            <ListEnd />
          </Icon>
          {!readOnly && (
            <>
              <span className="list-divider" />
              <Icon
                label="Edit playlist"
                disabled={busy}
                click={() => showList({ mode: 'edit', snapshot })}
              >
                <Pencil />
              </Icon>
              <Icon
                label="Delete playlist"
                disabled={busy}
                className="danger"
                click={() => showList({ mode: 'delete', snapshot })}
              >
                <Trash2 />
              </Icon>
            </>
          )}
        </div>
      </div>
    </div>
  )
}

export function SelectionBar({
  songs,
  selection,
  clear,
}: {
  songs: Song[]
  selection?: SelectionAction
  clear: () => void
}) {
  const busy = useLists((s) => s.busy)
  return (
    <div className="selection-bar" role="group" aria-label="Selected tracks">
      <strong>{songs.length} selected</strong>
      <button
        className="outline"
        disabled={busy}
        onClick={() => pick(songs)}
        aria-label="Add selection to playlist"
      >
        <ListPlus size={17} />
        <span>Add to playlist</span>
      </button>
      {selection && (
        <>
          <Icon
            disabled={busy || selection.indices[0] === 0}
            label="Move selected up"
            click={() => shiftSelection(selection, { step: -1 })}
          >
            <ArrowUp />
          </Icon>
          <Icon
            disabled={busy || selection.indices.at(-1) === selection.snapshot.rows.length - 1}
            label="Move selected down"
            click={() => shiftSelection(selection, { step: 1 })}
          >
            <ArrowDown />
          </Icon>
          <Icon
            disabled={busy}
            label="Remove selected from playlist"
            click={() =>
              editList(selection.snapshot, { type: 'remove', indices: selection.indices })
            }
          >
            <ListMinus />
          </Icon>
        </>
      )}
      <Icon label="Clear selection" click={clear}>
        <X />
      </Icon>
    </div>
  )
}

function Form({ page }: { page: Extract<Page, { mode: 'edit' | 'delete' | 'create' }> }) {
  const list = page.mode === 'create' ? null : page.snapshot.list
  const [d, update] = useState<Details>({
    name: list?.title || '',
    comment: list?.info?.comment || '',
    public: !!list?.info?.public,
  })
  const busy = useLists((s) => s.busy)
  return (
    <form
      className="list-form"
      onSubmit={(e) => {
        e.preventDefault()
        const details = { ...d, name: d.name.trim() }
        if (!details.name || busy) return
        if (page.mode === 'create') saveBatch({ details, songs: page.songs.map((s) => s.id) })
        else editList(page.snapshot, { type: 'metadata', details })
      }}
    >
      <h1>
        {list
          ? 'Edit playlist'
          : page.mode === 'create' && page.queue
            ? 'Save queue as playlist'
            : 'Create playlist'}
      </h1>
      {page.mode === 'create' && page.songs.length > 0 && (
        <p className="source-batch">
          <Music2 size={16} />
          {tracksLabel(page.songs.length)} in the current order
        </p>
      )}
      <label>
        Playlist name
        <input
          required
          autoFocus
          placeholder="New playlist"
          value={d.name}
          onChange={(e) => update({ ...d, name: e.target.value })}
        />
      </label>
      <label>
        Description <span className="subtle">(optional)</span>
        <textarea
          aria-label="Description"
          rows={3}
          placeholder="What belongs here?"
          value={d.comment}
          onChange={(e) => update({ ...d, comment: e.target.value })}
        />
      </label>
      <label className="visibility-switch">
        {d.public ? <Globe2 size={19} /> : <LockKeyhole size={18} />}
        <span>
          Public playlist
          <small>
            {d.public ? 'Visible to other users on this server' : 'Private to your account'}
          </small>
        </span>
        <input
          aria-label="Public playlist"
          type="checkbox"
          checked={d.public}
          onChange={(e) => update({ ...d, public: e.target.checked })}
        />
      </label>
      <div className="list-buttons">
        <button type="button" className="outline" onClick={dismissList}>
          Cancel
        </button>
        <button className="primary" type="submit" disabled={!d.name.trim() || busy}>
          {list ? <Check size={16} /> : <Plus size={16} />}
          {list ? 'Save changes' : 'Create'}
        </button>
      </div>
    </form>
  )
}
function Picker({ songs }: { songs: Song[] }) {
  const lists = useApp((s) => s.playlists)
  const [q, search] = useState('')
  const matches = lists.filter((l) =>
    (l.title + ' ' + l.info?.owner).toLowerCase().includes(q.trim().toLowerCase()),
  )
  return (
    <>
      <h1>Add to playlist</h1>
      <p className="source-batch">
        <Music2 size={16} />
        <strong>{songs.length === 1 ? songs[0].title : tracksLabel(songs.length)}</strong>
      </p>
      <div className="picker-search">
        <Search size={17} />
        <input
          autoFocus
          aria-label="Search playlists"
          placeholder="Search playlists"
          value={q}
          onChange={(e) => search(e.target.value)}
        />
      </div>
      <button className="new-list-row" onClick={() => createList(songs)}>
        <Plus size={18} />
        Create new playlist
      </button>
      <div className="picker-results">
        {matches.map((l) => (
          <button key={l.id} disabled={l.info?.readonly} onClick={() => void addToList(l, songs)}>
            <Art id={l.coverArt} />
            <span className="song-label">
              <strong>{l.title}</strong>
              <small>
                {l.info?.readonly ? 'Read-only · ' : ''}
                {tracksLabel(l.count)}
                {l.info?.owner && ' · ' + l.info.owner}
              </small>
            </span>
            <Visibility list={l} />
          </button>
        ))}
        {!matches.length && (
          <p>{q ? 'No matching playlists' : 'Create your first playlist above.'}</p>
        )}
      </div>
    </>
  )
}
function Contents({ page }: { page: Page }) {
  switch (page.mode) {
    case 'pick':
      return <Picker songs={page.songs} />
    case 'create':
    case 'edit':
      return <Form page={page} />
    case 'delete':
      return (
        <>
          <h1>Delete playlist?</h1>
          <p>
            Delete <b>{page.snapshot.list.title}</b> from Navidrome? Your library tracks and
            playback queue will stay intact. This cannot be undone.
          </p>
          <div className="list-buttons">
            <button autoFocus className="outline" onClick={dismissList}>
              Cancel
            </button>
            <button
              className="primary delete-list"
              onClick={() => editList(page.snapshot, { type: 'delete' })}
            >
              <Trash2 size={16} />
              Delete
            </button>
          </div>
        </>
      )
    case 'duplicates': {
      const n = page.batch.songs.length - page.unique.length
      return (
        <>
          <h1>Repeated tracks</h1>
          <p>
            {n === 1 ? 'One track is' : n + ' tracks are'} already in the playlist or repeated in
            this selection. Skipping duplicates will add {tracksLabel(page.unique.length)}.
          </p>
          <div className="list-buttons">
            <button className="outline" onClick={dismissList}>
              Cancel
            </button>
            <button className="outline" onClick={() => saveBatch(page.batch, 'all')}>
              Add anyway
            </button>
            <button autoFocus className="primary" onClick={() => saveBatch(page.batch, 'unique')}>
              Skip duplicates
            </button>
          </div>
        </>
      )
    }
    case 'message':
      return (
        <>
          <h1>{page.title}</h1>
          <p>{page.message}</p>
          <div className="list-buttons">
            <button autoFocus className="primary" onClick={dismissList}>
              OK
            </button>
          </div>
        </>
      )
    case 'actions': {
      const { songs, selection } = page
      const act = (fn: () => void) => {
        dismissList()
        fn()
      }
      return (
        <div className="track-options">
          <h1>{songs.length > 1 ? tracksLabel(songs.length) : songs[0].title}</h1>
          <button autoFocus onClick={() => pick(songs)}>
            <ListPlus />
            Add to playlist
          </button>
          <button onClick={() => act(() => add(songs, true))}>
            <ListPlus />
            Play next
          </button>
          <button onClick={() => act(() => add(songs))}>
            <ListEnd />
            Add to queue
          </button>
          {selection && (
            <>
              <button
                disabled={selection.indices[0] === 0}
                onClick={() => act(() => shiftSelection(selection, { step: -1 }))}
              >
                <ArrowUp />
                Move up
              </button>
              <button
                disabled={selection.indices.at(-1) === selection.snapshot.rows.length - 1}
                onClick={() => act(() => shiftSelection(selection, { step: 1 }))}
              >
                <ArrowDown />
                Move down
              </button>
              <button
                className="danger"
                onClick={() =>
                  act(() =>
                    editList(selection.snapshot, { type: 'remove', indices: selection.indices }),
                  )
                }
              >
                <ListMinus />
                Remove from playlist
              </button>
            </>
          )}
        </div>
      )
    }
  }
}
export function PlaylistDialog() {
  const { page, error, busy } = useLists()
  const body = useRef<HTMLDivElement>(null)
  useEffect(() => {
    // Wait until the parent dialog is open. Default to skipping duplicates
    // and to canceling destructive actions.
    const frame = requestAnimationFrame(() => {
      const selector =
        page?.mode === 'duplicates'
          ? '.primary'
          : 'input:not([type=checkbox]), .track-options button, .list-buttons button'
      body.current?.querySelector<HTMLElement>(selector)?.focus()
    })
    return () => cancelAnimationFrame(frame)
  }, [page])
  if (!page) return null
  return (
    <div ref={body} className="playlist-dialog" aria-busy={busy}>
      <div inert={busy}>
        <Contents page={page} />
      </div>
      {busy && (
        <div role="status" className="list-saving">
          <Loader />
          Working…
        </div>
      )}
      {error && (
        <p role="alert" className="list-error">
          <CircleAlert size={16} />
          {error}
        </p>
      )}
    </div>
  )
}
