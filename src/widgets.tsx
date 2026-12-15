import { useEffect, useState, type ReactNode, type DragEvent } from 'react'
import {
  ListMusic,
  Ellipsis,
  Disc3,
  Heart,
  ListEnd,
  ListPlus,
  Play,
  GripVertical,
  X,
  LoaderCircle,
} from 'lucide-react'
import {
  mac,
  get,
  useApp,
  cover,
  control,
  favorite,
  notify,
  starKey,
  companionWindow,
  desktop,
} from './store'
import {
  dragged,
  startDrag,
  endDrag,
  shiftSelection,
  showList,
  pick,
  type SelectionAction,
} from './playlistActions'
import { time, type Song } from './model'

export function Icon({
  label,
  children,
  click,
  active,
  className = '',
  disabled = false,
}: {
  label: string
  children: ReactNode
  click: () => void
  active?: boolean
  className?: string
  disabled?: boolean
}) {
  return (
    <button
      type="button"
      className={'icon ' + className + (active ? ' active' : '')}
      onClick={click}
      aria-label={label}
      aria-pressed={active}
      title={label}
      disabled={disabled}
    >
      {children}
    </button>
  )
}
export function Art({ id = '', size = 96 }: { id?: string; size?: number }) {
  const server = useApp((s) => s.server)
  const [pic, update] = useState({ id: '', url: '' })
  // The companion gets a cover ID from the player without the server URL.
  const remote = !!server || (companionWindow && desktop)
  const demo = !remote && id.startsWith('demo-')
  useEffect(() => {
    let alive = true
    if (id && remote)
      cover(id, size).then((url) => {
        if (alive) update({ id, url })
      })
    return () => {
      alive = false
    }
  }, [id, size, server, remote])
  if (demo) {
    const n = Number(id.split('-')[1])
    return (
      <span
        className="art demo"
        style={{ backgroundPosition: (n % 3) * 50 + '% ' + Math.floor(n / 3) * 50 + '%' }}
      />
    )
  }
  return (
    <span className="art">
      {pic.id === id && pic.url ? (
        <img src={pic.url} draggable={false} alt="" onError={() => update({ id, url: '' })} />
      ) : (
        <Disc3 size="50%" strokeWidth={1.25} />
      )}
    </span>
  )
}
export function Star({ song }: { song: Song }) {
  const liked = useApp((s) => s.favorites[starKey(song)] ?? song.starred)
  return (
    <Icon
      label={liked ? 'Remove from favorites' : 'Add to favorites'}
      active={liked}
      click={() => void favorite(song)}
      className="heart"
    >
      <Heart fill={liked ? 'currentColor' : 'none'} />
    </Icon>
  )
}
export function Loader() {
  return <LoaderCircle className="spin" />
}
export function add(songs: Song[], next = false) {
  control({ type: 'add', songs, next })
  notify(next ? 'Playing next in queue' : 'Added to queue')
}
export function Track({
  song,
  index,
  queue = false,
  play,
  compact = false,
  chosen = false,
  group,
  select,
  editable = false,
}: {
  song: Song
  index: number
  queue?: boolean
  play: () => void
  compact?: boolean
  chosen?: boolean
  group?: () => { songs: Song[]; selection?: SelectionAction }
  select?: (range: boolean, additive: boolean) => void
  editable?: boolean
}) {
  const current = useApp((s) =>
    queue ? s.player.index === index : s.player.songs[s.player.index]?.id === song.id,
  )
  const [over, hover] = useState<'before' | 'after' | ''>('')
  const batch = () => group?.() || { songs: [song] }
  const actions = () => showList({ mode: 'actions', ...batch() })
  function move(e: DragEvent<HTMLDivElement>, drop = false) {
    const info = dragged(e)
    if (!info || !('songs' in info)) return
    const from = info.queueIndex
    const selection = info.selection
    const sameList = selection && editable && selection.snapshot.list.id === get().view.item?.id
    if (!(queue && from != null) && !sameList) return
    e.preventDefault()
    e.dataTransfer.dropEffect = 'move'
    const box = e.currentTarget.getBoundingClientRect()
    const below = !queue && e.clientY > box.top + box.height / 2
    hover(drop ? '' : below ? 'after' : 'before')
    if (drop) {
      endDrag()
      if (queue && from != null) control({ type: 'move', from, to: index })
      else if (sameList && !selection.indices.includes(index))
        shiftSelection(selection, { boundary: index + Number(below) })
    }
  }
  return (
    <div
      className={
        'track ' +
        (current ? 'current ' : '') +
        (compact ? 'compact ' : '') +
        (chosen ? 'selected ' : '') +
        (over ? 'over ' + over : '')
      }
      draggable
      onContextMenu={(e) => {
        e.preventDefault()
        actions()
      }}
      onDragStart={(e) => startDrag(e, { ...batch(), queueIndex: queue ? index : undefined })}
      onDragEnd={() => {
        endDrag()
        hover('')
      }}
      onDragOver={(e) => move(e)}
      onDrop={(e) => move(e, true)}
      onDragLeave={() => hover('')}
      onKeyDown={(e) => {
        if (e.key === 'F10' && e.shiftKey) {
          e.preventDefault()
          actions()
          return
        }
        if (!editable || !e.altKey || !['ArrowUp', 'ArrowDown'].includes(e.key)) return
        const selection = batch().selection
        if (selection) {
          e.preventDefault()
          e.stopPropagation()
          shiftSelection(selection, { step: e.key === 'ArrowUp' ? -1 : 1 })
        }
      }}
      onClickCapture={(e) => {
        const mod = mac ? e.metaKey : e.ctrlKey
        if (select && (mod || e.shiftKey)) {
          e.preventDefault()
          e.stopPropagation()
          select(e.shiftKey, mod)
        }
      }}
    >
      {(queue || editable) && !compact && <GripVertical className="handle" size={16} />}
      <button
        className="track-name"
        aria-pressed={select ? chosen : undefined}
        onClick={play}
        title={song.title + ' · ' + song.artist}
      >
        <Art id={song.coverArt} />
        <span className="song-label">
          <strong>{song.title}</strong>
          <small>{song.artist || 'Unknown artist'}</small>
        </span>
      </button>
      {!compact && (
        <>
          <Icon label="Play next" className="extra-queue" click={() => add([song], true)}>
            <ListPlus />
          </Icon>
          {!queue && (
            <Icon label="Add to queue" className="extra-queue" click={() => add([song])}>
              <ListEnd />
            </Icon>
          )}
          <Icon label="Add to playlist" click={() => pick(batch().songs)}>
            <ListMusic />
          </Icon>
          <Star song={song} />
        </>
      )}
      <small className="duration">{time(song.duration)}</small>
      {queue && (
        <Icon
          className="remove"
          label="Remove from queue"
          click={() => control({ type: 'remove', index })}
        >
          <X />
        </Icon>
      )}
      {!compact && (
        <Icon className="options" label="Track actions" click={actions}>
          <Ellipsis />
        </Icon>
      )}
    </div>
  )
}
export function PlayButton({ songs }: { songs: Song[] }) {
  return (
    <button className="primary" onClick={() => control({ type: 'replace', songs, index: 0 })}>
      <Play fill="currentColor" size={15} />
      Play all
    </button>
  )
}
