import { useEffect, useRef, useState } from 'react'
import { invoke } from '@tauri-apps/api/core'
import {
  Bookmark,
  BookmarkCheck,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  CircleHelp,
  Cloud,
  Copy,
  Disc3,
  ExternalLink,
  Music2,
  RotateCw,
  UserRound,
  X,
} from 'lucide-react'
import { navigate, notify } from './store'
import { Art, Icon, Loader } from './widgets'
import {
  changeBook,
  catalogCover,
  useDiscovery,
  type Check,
  type Discovery,
  type Entry,
  type Wish,
} from './discovery'
import { time } from './model'

export function Retry({ message, retry }: { message: string; retry: () => void }) {
  return (
    <div className="catalog-error" role="status">
      {message}
      <button className="text-link" onClick={retry}>
        <RotateCw size={14} />
        Retry
      </button>
    </div>
  )
}
function Status({ status }: { status?: Check['status'] }) {
  if (!status)
    return (
      <span role="status" aria-label="Checking library">
        <Loader />
      </span>
    )
  const [Symbol, label] =
    status === 'owned'
      ? ([CheckCircle2, 'In your library'] as const)
      : status === 'missing'
        ? ([Cloud, 'Missing from your library'] as const)
        : ([CircleHelp, 'Library match uncertain'] as const)
  return (
    <span className={'availability ' + status} role="img" aria-label={label} title={label}>
      <Symbol size={17} />
    </span>
  )
}

function BookmarkButton({
  entry,
  saved,
  full = false,
}: {
  entry: Entry
  saved: boolean
  full?: boolean
}) {
  const action = saved ? 'Remove from wishlist' : 'Add to wishlist'
  const label = saved
    ? 'Remove ' + entry.title + ' from wishlist'
    : 'Add ' + entry.title + ' to wishlist'
  const Symbol = saved ? BookmarkCheck : Bookmark
  const [writing, setWriting] = useState(false)
  async function change() {
    setWriting(true)
    try {
      await changeBook(
        saved ? { type: 'remove', ids: [entry.id] } : { type: 'add', entry, added: Date.now() },
      )
      notify(saved ? 'Removed from wishlist' : 'Added to wishlist')
    } catch (e) {
      notify(String(e))
    } finally {
      setWriting(false)
    }
  }
  return (
    <button
      className={full ? 'outline' : 'icon bookmark' + (saved ? ' active' : '')}
      title={action}
      aria-label={label}
      aria-pressed={saved}
      disabled={writing}
      onClick={() => void change()}
    >
      <Symbol size={16} />
      {full && action}
    </button>
  )
}

function Links({ entry }: { entry: Entry }) {
  const live = useDiscovery((s) => s.token !== 'preview')
  async function copy() {
    try {
      await navigator.clipboard.writeText([entry.artist, entry.title].filter(Boolean).join(' – '))
      notify('Copied artist and title')
    } catch {
      notify('Could not copy to the clipboard.')
    }
  }
  return (
    <>
      <Icon label="Copy artist and title" click={() => void copy()}>
        <Copy />
      </Icon>
      {live && (
        <Icon
          label="Open in MusicBrainz"
          click={() =>
            void invoke('open_musicbrainz', { kind: entry.kind, id: entry.id }).catch((e) =>
              notify(String(e)),
            )
          }
        >
          <ExternalLink />
        </Icon>
      )}
    </>
  )
}
function subtitle(entry: Entry) {
  return [entry.artist, entry.album, entry.date.slice(0, 4), entry.kind === 'artist' && entry.note]
    .filter(Boolean)
    .join(' · ')
}

function CatalogArt({
  entry,
  large = false,
  ready = true,
}: {
  entry: Entry
  large?: boolean
  ready?: boolean
}) {
  const token = useDiscovery((s) => s.token)
  const enabled = useDiscovery((s) => s.enabled)
  const target = useRef<HTMLSpanElement>(null)
  const [image, setImage] = useState<{ key: string; url: string }>()
  const key = token + '/' + entry.id
  const Symbol = entry.kind === 'artist' ? UserRound : entry.kind === 'album' ? Disc3 : Music2
  useEffect(() => {
    const element = target.current
    if (!ready || !element || !token || token === 'preview' || entry.kind === 'artist') return
    const controller = new AbortController()
    const observer = new IntersectionObserver(
      (items) => {
        if (!items.some((item) => item.isIntersecting)) return
        observer.disconnect()
        void catalogCover(entry, large ? 500 : 250, controller.signal).then((url) => {
          if (url && !controller.signal.aborted) setImage({ key, url })
        })
      },
      { rootMargin: '100px' },
    )
    observer.observe(element)
    return () => {
      controller.abort()
      observer.disconnect()
    }
  }, [entry, key, token, enabled, ready, large])
  if (token === 'preview' && entry.kind !== 'artist') {
    const title = entry.kind === 'album' ? entry.title : entry.album
    if (title === 'Afterglow' || title === 'Offshore')
      return <Art id={title === 'Afterglow' ? 'demo-0' : 'demo-6'} />
  }
  return (
    <span className="art" ref={target}>
      {image?.key === key ? (
        <img src={image.url} alt="" draggable={false} onError={() => setImage(undefined)} />
      ) : (
        <Symbol size={large ? 34 : 21} />
      )}
    </span>
  )
}

function Details({ entry, check, added }: { entry: Entry; check?: Check; added?: number }) {
  return (
    <div className="catalog-details">
      <div className="release-summary">
        {entry.kind === 'album' && added === undefined && <CatalogArt entry={entry} large />}
        <p>
          {[
            entry.artist,
            entry.album,
            entry.date,
            entry.note,
            entry.duration > 0 && time(entry.duration),
            added && 'Saved ' + new Date(added).toLocaleDateString(),
          ]
            .filter(Boolean)
            .join(' · ')}
        </p>
      </div>
      {entry.tracks.length > 0 && (
        <ol className="edition-tracks">
          {entry.tracks.map((track, i) => (
            <li key={i}>
              <small>
                {track.disc}.{track.number || i + 1}
              </small>
              <span className="song-label">
                <strong title={track.title}>{track.title}</strong>
                {track.artist !== entry.artist && <small>{track.artist}</small>}
              </span>
              <small>{track.duration > 0 && time(track.duration)}</small>
              <Status status={check ? (check.tracks[i] ?? 'uncertain') : undefined} />
            </li>
          ))}
        </ol>
      )}
    </div>
  )
}
function Progress({ entry, check }: { entry: Entry; check?: Check }) {
  if (!entry.tracks.length || !check) return null
  return (
    <small className="wish-progress">
      {check.tracks.length !== entry.tracks.length
        ? 'Ownership unknown'
        : check.tracks.filter((t) => t === 'owned').length +
          ' of ' +
          entry.tracks.length +
          ' owned'}
    </small>
  )
}

function Editions({ group, session }: { group: Entry; session: Discovery }) {
  const [editions, list] = useState<Entry[]>([])
  const [selected, select] = useState('')
  const [release, show] = useState<Entry>()
  const [check, update] = useState<Check>()
  const [error, fail] = useState('')
  const [attempt, retry] = useState(0)
  const saved = useDiscovery((s) => s.wishes.some((w) => w.entry.id === selected))
  useEffect(() => {
    let active = true
    fail('')
    show(undefined)
    update(undefined)
    async function load() {
      try {
        if (!selected) {
          const { rows } = await session.page({ type: 'editions', group: group.id })
          if (!rows.length) throw Error('No editions available.')
          if (active) {
            list(rows)
            select(rows[0].id)
          }
          return
        }
        const { rows } = await session.page({ type: 'release', id: selected })
        const entry = rows[0]
        if (!entry?.tracks.length || entry.groupId !== group.id || entry.id !== selected)
          throw Error('Tracklist unavailable.')
        if (!active) return
        show(entry)
        const result = await session.check(entry)
        if (active) update(result)
      } catch (e) {
        if (active) fail(String(e))
      }
    }
    void load()
    return () => {
      active = false
    }
  }, [selected, attempt, group.id, session])
  return (
    <div className="edition-picker">
      {!!editions.length && (
        <label className="sort">
          <select
            aria-label="Album edition"
            value={selected}
            onChange={(e) => select(e.target.value)}
          >
            {editions.map((e, i) => (
              <option key={e.id} value={e.id}>
                {[e.date, e.title, e.note].filter(Boolean).join(' · ')} (#{i + 1})
              </option>
            ))}
          </select>
          <ChevronDown size={15} />
        </label>
      )}
      {error ? (
        <Retry message={error} retry={() => retry((v) => v + 1)} />
      ) : release && release.id === selected ? (
        <>
          <div className="catalog-actions">
            {check && (check.status !== 'owned' || saved) && (
              <BookmarkButton entry={release} saved={saved} full />
            )}
            <Progress entry={release} check={check} />
            <Links entry={release} />
          </div>
          {check?.error && <Retry message={check.error} retry={() => retry((v) => v + 1)} />}
          <Details entry={release} check={check} />
        </>
      ) : (
        <div className="catalog-loading">
          <Loader />
          Loading editions and tracks…
        </div>
      )}
    </div>
  )
}

export function CatalogRow({
  entry,
  session,
  check,
  matched = false,
  retry,
}: {
  entry: Entry
  session: Discovery
  check?: Check
  matched?: boolean
  retry: () => void
}) {
  const [expanded, expand] = useState(false)
  const saved = useDiscovery((s) =>
    s.wishes.some((w) => w.entry.id === entry.id || w.entry.groupId === entry.id),
  )
  const artist = entry.kind === 'artist',
    album = entry.kind === 'album'
  function open() {
    if (artist) navigate({ name: 'Search', query: entry.title, catalogArtist: entry.id }, true)
    else expand(!expanded)
  }
  const action = artist ? 'Browse artist' : album ? 'Choose edition' : 'Song details'
  const Chevron = expanded ? ChevronDown : ChevronRight
  if (matched)
    return (
      <div className="catalog-match">
        <button className="text-link" aria-expanded={artist ? undefined : expanded} onClick={open}>
          {saved && <BookmarkCheck size={14} />}
          {artist ? 'More from this artist' : 'View editions'}
          <Chevron size={14} />
        </button>
        {expanded && <Editions group={entry} session={session} />}
      </div>
    )
  return (
    <div className={'catalog-result' + (expanded ? ' expanded' : '')}>
      <div className="catalog-row">
        <button
          className="track-name"
          onClick={open}
          aria-label={action + ' for ' + entry.title}
          aria-expanded={artist ? undefined : expanded}
        >
          <CatalogArt entry={entry} ready={!!check} />
          <span className="song-label">
            <strong title={entry.title}>{entry.title}</strong>
            <small>{subtitle(entry) || (artist ? 'MusicBrainz artist' : 'MusicBrainz')}</small>
          </span>
          <Chevron size={15} />
        </button>
        {entry.duration > 0 && <small>{time(entry.duration)}</small>}
        {!artist && <Status status={check?.status} />}
        {album && (
          <Icon label={'Choose edition of ' + entry.title} active={saved} click={open}>
            {saved ? <BookmarkCheck /> : <Bookmark />}
          </Icon>
        )}
        {entry.kind === 'song' && check && <BookmarkButton entry={entry} saved={saved} />}
      </div>
      {check?.error && <Retry message="Library check failed" retry={retry} />}
      {expanded &&
        (album ? (
          <Editions group={entry} session={session} />
        ) : (
          <>
            <Details entry={entry} check={check} />
            <div className="catalog-actions">
              <Links entry={entry} />
            </div>
          </>
        ))}
    </div>
  )
}

export function WishRow({ wish: { entry, added }, check }: { wish: Wish; check?: Check }) {
  const [expanded, expand] = useState(false)
  const Chevron = expanded ? ChevronDown : ChevronRight
  return (
    <div className={'catalog-result wish' + (expanded ? ' expanded' : '')} data-kind={entry.kind}>
      <div className="catalog-row">
        <button className="track-name" aria-expanded={expanded} onClick={() => expand(!expanded)}>
          <CatalogArt entry={entry} large={expanded && entry.kind === 'album'} />
          <span className="song-label">
            <strong title={entry.title}>{entry.title}</strong>
            <small>{subtitle(entry)}</small>
            <Progress entry={entry} check={check} />
          </span>
          <Chevron size={15} />
        </button>
        <Status status={check?.status} />
        <Links entry={entry} />
        <Icon
          label={'Remove ' + entry.title + ' from wishlist'}
          click={() =>
            void changeBook({ type: 'remove', ids: [entry.id] }).catch((e) => notify(String(e)))
          }
        >
          <X />
        </Icon>
      </div>
      {expanded && <Details entry={entry} check={check} added={added} />}
    </div>
  )
}
