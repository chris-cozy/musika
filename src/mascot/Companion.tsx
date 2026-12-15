import { useEffect, useRef, type CSSProperties } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { getCurrentWindow } from '@tauri-apps/api/window'
import {
  AudioLines,
  ExternalLink,
  Moon,
  X,
  LoaderCircle,
  Play,
  Pause,
  SkipBack,
  SkipForward,
} from 'lucide-react'
import { control, desktop, interactMika, useApp } from '../store'
import { Art, Icon } from '../widgets'
import { Mascot } from './Mascot'
import './companion.css'

function hide() {
  if (desktop) void getCurrentWindow().close()
}

function CompanionBar() {
  const song = useApp((s) => s.companionTrack)
  const account = useApp((s) => s.account)
  const { playing, loading } = useApp((s) => s.player)
  const open = (
    <Icon
      label="Open Musika"
      className="mika-action"
      click={() => {
        interactMika()
        if (desktop) void invoke('open_musika')
      }}
    >
      <ExternalLink size={15} />
    </Icon>
  )
  const close = (
    <Icon label="Hide Mika" className="mika-action" click={hide}>
      <X size={16} />
    </Icon>
  )
  if (!song)
    return (
      <div className="mika-bar">
        {open}
        <button
          type="button"
          className="mika-label"
          title="Drag to move Mika or click to wake her"
          aria-label="Wake Mika by name"
          onClick={() => void interactMika()}
        >
          <Moon size={15} />
          Mika
        </button>
        {close}
      </div>
    )
  const title = song.title.trim() || 'Untitled'
  const artist = song.artist.trim() || 'Unknown artist'
  return (
    <section className="mika-card" aria-label="Now playing">
      <button
        type="button"
        className="mika-track"
        onClick={() => void interactMika()}
        aria-label={`Wake Mika · ${title} — ${artist}`}
        title={`${title} — ${artist}`}
      >
        <Art key={account} id={song.coverArt} size={96} />
        <span className="mika-copy" aria-live="polite" aria-atomic="true">
          <strong dir="auto" title={title}>
            {title}
          </strong>
          <span dir="auto" title={artist}>
            {artist}
          </span>
        </span>
        {loading ? (
          <LoaderCircle className="mika-buffer" size={16} aria-label="Buffering" role="img" />
        ) : (
          playing && <AudioLines className="mika-playing" size={16} aria-hidden="true" />
        )}
      </button>
      <div className="mika-controls" role="group" aria-label="Playback controls">
        {open}
        <Icon className="mika-action" label="Previous" click={() => control({ type: 'previous' })}>
          <SkipBack size={16} fill="currentColor" />
        </Icon>
        <Icon
          className="mika-action mika-play"
          label={playing ? 'Pause' : 'Play'}
          click={() => control({ type: 'toggle' })}
        >
          {playing ? (
            <Pause size={16} fill="currentColor" />
          ) : (
            <Play size={16} fill="currentColor" />
          )}
        </Icon>
        <Icon className="mika-action" label="Next" click={() => control({ type: 'next' })}>
          <SkipForward size={16} fill="currentColor" />
        </Icon>
        {close}
      </div>
    </section>
  )
}

export function Companion() {
  const accent = useApp((s) => s.style.accent)
  const notice = useApp((s) => s.notice)
  const visible = useApp((s) => s.visible)
  const origin = useRef<{ x: number; y: number; id: number } | null>(null)
  const moved = useRef(false)
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (e.key === 'Escape') hide()
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [])
  if (!visible) return null
  return (
    <div
      className="floating-mika"
      style={{ '--accent': accent } as CSSProperties}
      onContextMenu={(e) => e.preventDefault()}
      onPointerDown={(e) => {
        if (e.button !== 0 || !e.isPrimary || (e.target as HTMLElement).closest('.mika-action'))
          return
        moved.current = false
        origin.current = { x: e.clientX, y: e.clientY, id: e.pointerId }
        ;(e.target as HTMLElement).setPointerCapture(e.pointerId)
      }}
      onPointerMove={(e) => {
        const p = origin.current
        if (!p || p.id !== e.pointerId || !(e.buttons & 1)) return
        if (Math.hypot(e.clientX - p.x, e.clientY - p.y) < 5) return
        origin.current = null
        moved.current = true
        ;(e.target as HTMLElement).releasePointerCapture(e.pointerId)
        if (desktop)
          void interactMika('drag')
            .then(() => getCurrentWindow().startDragging())
            .catch(() => interactMika('drop'))
      }}
      onPointerCancel={() => {
        origin.current = null
      }}
      onPointerUp={() => {
        if (moved.current) void interactMika('drop')
        origin.current = null
      }}
      onClickCapture={(e) => {
        if (moved.current && e.detail > 0 && !(e.target as HTMLElement).closest('.mika-action'))
          e.stopPropagation()
        moved.current = false
      }}
    >
      <Mascot />
      <CompanionBar />
      {notice && (
        <div className="mika-notice" role="status">
          {notice}
        </div>
      )}
    </div>
  )
}
