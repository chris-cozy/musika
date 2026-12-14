import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeft, AudioLines, ListMusic, MicVocal, MoveVertical, RefreshCw } from 'lucide-react'
import { useApp, navigate, back, control } from './store'
import { Art, Star, Loader, Icon } from './widgets'
import { Spectrum, UpNext } from './Player'
import { type Lyrics, activeLine, lineTimes, sessionLyrics } from './lyrics'
import { time } from './model'
import { ListPlus } from 'lucide-react'
import { pick } from './playlistActions'

export function FocusArt() {
  const song = useApp((s) => s.player.songs[s.player.index])
  const format = useApp((s) => s.player.format)
  const error = useApp((s) => s.player.error)
  const viz = useApp((s) => s.style.spectrum)
  const quality =
    format ||
    [song?.suffix.toUpperCase(), song?.samplingRate ? song.samplingRate / 1000 + ' kHz' : '']
      .filter(Boolean)
      .join(' · ')
  return (
    <main className="panel focus-art">
      {song?.coverArt && (
        <div className="wash" aria-hidden="true">
          <Art id={song.coverArt} size={900} />
        </div>
      )}
      <div className="focus-heading">
        <Icon label="Back to browsing" click={back}>
          <ArrowLeft />
        </Icon>
        <h1>Now Playing</h1>
        {quality && <small title={quality}>{quality}</small>}
      </div>
      <div className="cover-frame">
        <div className="large-art">
          <Art id={song?.coverArt} size={900} />
        </div>
      </div>
      <div className="focus-meta">
        <div>
          <h2 title={song?.title}>{song?.title || 'Nothing playing'}</h2>
          <small title={song?.artist}>
            {song
              ? [song.artist, song.album].filter(Boolean).join('  ·  ')
              : 'Choose a track in your library'}
          </small>
        </div>
        {song && (
          <>
            <Icon label="Add to playlist" click={() => pick([song])}>
              <ListPlus />
            </Icon>
            <Star song={song} />
          </>
        )}
      </div>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {viz && song && <Spectrum />}
    </main>
  )
}

function Lines({ data }: { data: Lyrics }) {
  const timed = useMemo(() => lineTimes(data), [data])
  const current = useApp((s) => activeLine(timed, s.player.position))
  const reduced = useApp((s) => s.reduced)
  const visible = useApp((s) => s.visible)
  const [follow, setFollow] = useState(true)
  const box = useRef<HTMLDivElement>(null)
  const initial = useRef(true)
  const lang = data.language === 'xxx' || data.language === 'und' ? undefined : data.language
  useLayoutEffect(() => {
    const el = box.current
    if (!el || !data.synced || !follow || !visible) return
    function center(animate: boolean) {
      const line = el!.children[Math.max(0, current)] as HTMLElement | undefined
      if (!line) return
      const top = line.offsetTop - (el!.clientHeight - line.offsetHeight) / 2
      el!.scrollTo({ top, behavior: animate && !reduced ? 'smooth' : 'auto' })
    }
    center(!initial.current)
    initial.current = false
    let w = el.clientWidth,
      h = el.clientHeight
    const ro = new ResizeObserver(() => {
      if (el.clientWidth !== w || el.clientHeight !== h) {
        w = el.clientWidth
        h = el.clientHeight
        center(false)
      }
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [current, follow, visible, reduced, data])
  if (!data.synced)
    return (
      <div
        className="plain-lines"
        tabIndex={0}
        lang={lang}
        onKeyDown={(e) => {
          if (['ArrowDown', 'ArrowUp'].includes(e.key)) e.stopPropagation()
        }}
      >
        {data.lines.map((l) => l.text).join('\n')}
      </div>
    )
  function pause() {
    if (!follow) return
    const el = box.current!
    el.scrollTo({ top: el.scrollTop, behavior: 'auto' })
    setFollow(false)
  }
  return (
    <>
      <div
        ref={box}
        className="synced-lines"
        role="region"
        aria-label="Synchronized lyrics"
        tabIndex={0}
        lang={lang}
        onWheel={pause}
        onTouchMove={pause}
        onPointerDown={(e) => {
          if (e.target === box.current) pause()
        }}
        onKeyDown={(e) => {
          if (
            ['ArrowDown', 'ArrowUp', 'Home', 'End', 'PageUp', 'PageDown', 'Tab'].includes(e.key)
          ) {
            e.stopPropagation()
            pause()
          }
        }}
      >
        {timed.map(({ text, time: t }, i) => {
          const distance = Math.abs(i - Math.max(0, current))
          return text ? (
            <button
              key={i}
              title={'Seek to ' + time(t)}
              className={
                'lyric ' +
                (i === current
                  ? 'singing'
                  : distance < 2
                    ? 'near'
                    : distance < 4
                      ? 'dim'
                      : 'distant')
              }
              aria-current={i === current ? 'true' : undefined}
              onClick={() => {
                control({ type: 'seek', value: t })
                setFollow(true)
              }}
            >
              {text}
            </button>
          ) : (
            <div key={i} aria-hidden="true" className="line-break" />
          )
        })}
      </div>
      {!follow && (
        <button className="primary resume-sync" onClick={() => setFollow(true)}>
          <MoveVertical size={15} />
          Resume sync
        </button>
      )}
    </>
  )
}

function SongLyrics({ id }: { id: string }) {
  const [data, read] = useState<Lyrics | null | undefined>(id ? undefined : null)
  const [failure, fail] = useState(false),
    [attempt, retry] = useState(0)
  useEffect(() => {
    if (!id) return
    let active = true
    sessionLyrics.get(id).then(
      (d) => {
        if (active) read(d)
      },
      () => {
        if (active) {
          fail(true)
          read(null)
        }
      },
    )
    return () => {
      active = false
    }
  }, [id, attempt])
  return (
    <aside className="panel lyrics">
      <div className="lyrics-header">
        <MicVocal size={21} />
        <h2>Lyrics</h2>
        {data?.synced && (
          <small>
            <AudioLines size={15} />
            Synced
          </small>
        )}
        <Icon label="Open queue" click={() => navigate({ name: 'Queue' }, true)}>
          <ListMusic />
        </Icon>
      </div>
      {data === undefined ? (
        <div className="empty" role="status">
          <Loader />
          Loading lyrics…
        </div>
      ) : data ? (
        <Lines data={data} />
      ) : (
        <>
          <div className="lyrics-missing">
            {failure ? (
              <>
                <span>Couldn’t load lyrics.</span>
                <button
                  className="outline"
                  onClick={() => {
                    read(undefined)
                    fail(false)
                    retry((n) => n + 1)
                  }}
                >
                  <RefreshCw size={14} />
                  Retry
                </button>
              </>
            ) : id ? (
              'No lyrics for this track.'
            ) : (
              'Lyrics appear here when available.'
            )}
          </div>
          <UpNext />
        </>
      )}
    </aside>
  )
}
export function LyricsPanel() {
  const id = useApp((s) => (s.server ? s.player.songs[s.player.index]?.id || '' : ''))
  return <SongLyrics key={id} id={id} />
}
