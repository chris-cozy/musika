import { useEffect, useRef, useState, type CSSProperties } from 'react'
import {
  SkipBack,
  SkipForward,
  Shuffle,
  Pause,
  Play,
  Repeat,
  Repeat1,
  Volume2,
  VolumeX,
  ListMusic,
  ListPlus,
} from 'lucide-react'
import { Art, Star, Icon, Loader, Track } from './widgets'
import { useApp, spectrum, control, navigate, get, focusPlaying } from './store'
import { time } from './model'
import { pick } from './playlistActions'

export function UpNext() {
  const p = useApp((s) => s.player)
  return (
    <div className="next">
      <button className="between" onClick={() => navigate({ name: 'Queue' }, true)}>
        <h3>Up next</h3>
        <ListMusic size={18} />
      </button>
      <div className="up-list">
        {p.songs.length <= p.index + 1 ? (
          <small className="subtle">No more tracks queued</small>
        ) : (
          p.songs
            .slice(p.index + 1, p.index + 41)
            .map((song, k) => (
              <Track
                key={k}
                song={song}
                compact
                queue
                index={p.index + k + 1}
                play={() => control({ type: 'select', index: p.index + k + 1 })}
              />
            ))
        )}
        {p.songs.length > p.index + 41 && (
          <button className="text-link" onClick={() => navigate({ name: 'Queue' }, true)}>
            Full queue
          </button>
        )}
      </div>
    </div>
  )
}
export function Spectrum() {
  const ref = useRef<HTMLDivElement>(null)
  const demo = useApp((s) => !s.server),
    playing = useApp((s) => s.visible && s.player.playing && !s.player.loading),
    gain = useApp((s) => s.style.sensitivity)
  useEffect(() => {
    const bars = Array.from(ref.current!.children) as HTMLElement[]
    let id = 0,
      prev = 0
    function draw(t: number) {
      if (t - prev >= 28 || !t) {
        prev = t
        bars.forEach((b, i) => {
          const sample = demo
            ? 0.03 +
              0.9 * Math.exp(-(((i - 11) / 5) ** 2)) +
              0.52 * Math.exp(-(((i - 24) / 3) ** 2)) +
              0.32 * Math.exp(-(((i - 33) / 4) ** 2)) +
              0.16 * Math.exp(-(((i - 45) / 5) ** 2)) +
              0.11 * Math.sin(i * 2.2) ** 2
            : playing
              ? spectrum[i] || 0
              : 0
          b.style.height = Math.min(100, Math.max(4, sample * gain)) + '%'
        })
      }
      if (!demo && playing) id = requestAnimationFrame(draw)
    }
    draw(0)
    return () => cancelAnimationFrame(id)
  }, [playing, demo, gain])
  return (
    <div className="spectrum" aria-hidden="true" ref={ref}>
      {Array.from({ length: 52 }, (_, i) => (
        <i
          key={i}
          style={{
            background:
              i < 24
                ? 'color-mix(in srgb, var(--accent), #89caff ' + Math.round((100 * i) / 24) + '%)'
                : 'color-mix(in srgb, #89caff, #a6e3a1 ' + Math.round((100 * (i - 24)) / 27) + '%)',
          }}
        />
      ))}
    </div>
  )
}
export function Now() {
  const p = useApp((s) => s.player),
    viz = useApp((s) => s.style.spectrum),
    live = useApp((s) => !!s.server)
  const cur = p.songs[p.index]
  const format =
    p.format ||
    (cur?.suffix?.toUpperCase() || '') +
      (cur?.samplingRate ? ' · ' + cur.samplingRate / 1000 + ' kHz' : '')
  return (
    <aside className="panel now">
      <h2>Now playing</h2>
      <button
        className="hero-art"
        aria-label="Expand album art"
        title="Now Playing (N)"
        onClick={() => focusPlaying()}
      >
        <Art id={cur?.coverArt} size={700} />
      </button>
      <div className="details">
        <div className="between">
          <strong title={cur?.title}>{cur?.title || 'Nothing playing'}</strong>
          {cur && (
            <span className="now-actions">
              <Icon label="Add to playlist" click={() => pick([cur])}>
                <ListPlus />
              </Icon>
              <Star song={cur} />
            </span>
          )}
        </div>
        <div className="between">
          <small>{cur?.artist || 'Choose a track to start'}</small>
          <small className="quality">{format}</small>
        </div>
      </div>
      {viz && <Spectrum />}
      {p.error && (
        <p role="alert" className="error">
          {p.error}
        </p>
      )}
      <UpNext />
      {!live && <span className="sr">Silent library preview</span>}
    </aside>
  )
}
function Slider({
  label,
  value,
  max,
  change,
  commit = false,
}: {
  label: string
  value: number
  max: number
  change: (n: number) => void
  commit?: boolean
}) {
  const [draft, draftSet] = useState<number | null>(null)
  function finish() {
    if (draft !== null) {
      change(draft)
      draftSet(null)
    }
  }
  return (
    <input
      aria-label={label}
      title={commit ? time(draft ?? value) : Math.round(value * 100) + '%'}
      type="range"
      min="0"
      max={max || 1}
      step={commit ? 0.1 : 0.01}
      value={draft ?? Math.min(value, max)}
      disabled={!max}
      style={
        { '--filled': Math.min(100, ((draft ?? value) / (max || 1)) * 100) + '%' } as CSSProperties
      }
      onChange={(e) => {
        const n = +e.target.value
        if (commit) draftSet(n)
        else change(n)
      }}
      onPointerUp={finish}
      onKeyUp={finish}
      onBlur={finish}
      onPointerCancel={() => draftSet(null)}
    />
  )
}
export function Player() {
  const p = useApp((s) => s.player),
    song = p.songs[p.index],
    volume = useRef(0.75)
  const active = useApp((s) => !s.focusMode && s.view.name === 'Queue')
  const focus = useApp((s) => s.focusMode)
  return (
    <footer className="panel player">
      <div className="mini">
        <button
          className="mini-open"
          title={focus ? 'Back to library (Esc)' : 'Now Playing (N)'}
          aria-label="Toggle Now Playing view"
          onClick={() => focusPlaying(!focus)}
        >
          <Art id={song?.coverArt} />
          <span className="song-label">
            <strong>{song?.title || 'Musika'}</strong>
            <small>{song?.artist || 'Queue empty'}</small>
          </span>
        </button>
        {song && <Star song={song} />}
      </div>
      <div className="transport">
        <Icon label="Shuffle" active={p.shuffle} click={() => control({ type: 'shuffle' })}>
          <Shuffle />
        </Icon>
        <Icon label="Previous" disabled={!song} click={() => control({ type: 'previous' })}>
          <SkipBack fill="currentColor" />
        </Icon>
        <Icon
          label={p.playing ? 'Pause' : 'Play'}
          className="play"
          disabled={!song}
          click={() => control({ type: 'toggle' })}
        >
          {p.loading ? (
            <Loader />
          ) : p.playing ? (
            <Pause fill="currentColor" />
          ) : (
            <Play fill="currentColor" />
          )}
        </Icon>
        <Icon label="Next" disabled={!song} click={() => control({ type: 'next' })}>
          <SkipForward fill="currentColor" />
        </Icon>
        <Icon
          label={'Repeat · ' + p.repeat}
          active={p.repeat !== 'off'}
          click={() => control({ type: 'repeat' })}
        >
          {p.repeat === 'one' ? <Repeat1 /> : <Repeat />}
        </Icon>
      </div>
      <div className="timeline">
        <small>{time(p.position)}</small>
        <Slider
          label="Seek"
          commit
          max={song?.duration || 0}
          value={p.position}
          change={(value) => control({ type: 'seek', value })}
        />
        <small>{time(song?.duration || 0)}</small>
      </div>
      <div className="volume">
        <Icon
          label="Queue"
          className="queue-icon"
          active={active}
          click={() => navigate({ name: 'Queue' }, true)}
        >
          <ListMusic />
        </Icon>
        <Icon
          label={p.volume ? 'Mute' : 'Unmute'}
          click={() => {
            if (p.volume) volume.current = p.volume
            control({ type: 'volume', value: get().player.volume ? 0 : volume.current })
          }}
        >
          {p.volume ? <Volume2 /> : <VolumeX />}
        </Icon>
        <Slider
          label="Volume"
          value={p.volume}
          max={1}
          change={(value) => control({ type: 'volume', value })}
        />
      </div>
    </footer>
  )
}
