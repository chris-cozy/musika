import { useEffect, useRef, type CSSProperties } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { AudioLines, ExternalLink, Moon, X } from 'lucide-react'
import { desktop, interactMika, useApp } from '../store'
import { Mascot } from './Mascot'
import './companion.css'

function hide() {
  if (desktop) void getCurrentWindow().close()
}

export function Companion() {
  const accent = useApp((s) => s.style.accent)
  const playing = useApp((s) => s.player.playing && !s.player.loading && !s.player.error)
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
        interactMika()
        ;(e.target as HTMLElement).releasePointerCapture(e.pointerId)
        if (desktop) void getCurrentWindow().startDragging()
      }}
      onPointerCancel={() => {
        origin.current = null
      }}
      onPointerUp={() => {
        origin.current = null
      }}
      onClickCapture={(e) => {
        if (moved.current && e.detail > 0 && !(e.target as HTMLElement).closest('.mika-action'))
          e.stopPropagation()
        moved.current = false
      }}
    >
      <Mascot />
      <div className="mika-bar">
        <button
          type="button"
          className="mika-action"
          aria-label="Open Musika"
          title="Open Musika"
          onClick={() => {
            interactMika()
            if (desktop) void invoke('open_musika')
          }}
        >
          <ExternalLink size={15} />
        </button>
        <button
          type="button"
          className="mika-label"
          title="Drag to move Mika or click to wake her"
          aria-label="Wake Mika by name"
          onClick={interactMika}
        >
          {playing ? <AudioLines size={17} /> : <Moon size={15} />}Mika
        </button>
        <button
          type="button"
          className="mika-action"
          aria-label="Hide Mika"
          title="Hide Mika"
          onClick={hide}
        >
          <X size={17} />
        </button>
      </div>
    </div>
  )
}
