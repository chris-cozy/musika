import { useEffect, useState, useRef, type CSSProperties } from 'react'

import { getCurrentWindow } from '@tauri-apps/api/window'
import {
  AudioLines,
  Disc3,
  Heart,
  Bookmark,
  Music2,
  Users,
  Settings,
  Search,
  Minus,
  Square,
  X,
  ListMusic,
  History,
  PanelRight,
  PanelLeft,
  PlugZap,
  Headphones,
  Plus,
  LockKeyhole,
} from 'lucide-react'
import { wallpaperStyle } from './wallpaper'
import { Player, Now } from './Player'
import { Library } from './Library'
import { SearchResults, Wishlist } from './DiscoveryViews'
import { useDiscovery } from './discovery'
import { Dialogs } from './Dialogs'
import { Icon, Loader } from './widgets'
import {
  desktop,
  useApp,
  mac,
  search,
  control,
  set,
  get,
  navigate,
  back,
  focusPlaying,
} from './store'
import { FocusArt, LyricsPanel } from './NowPlaying'
import { Mascot } from './mascot/Mascot'
import '@fontsource-variable/inter'
import '@fontsource-variable/jetbrains-mono'
import './styles.css'
import './controls.css'
import './listening.css'
import './playlists.css'
import './discovery.css'
import { listDrop, createList } from './playlistActions'

function Clock() {
  const [now, tick] = useState(new Date())
  useEffect(() => {
    const t = setInterval(() => tick(new Date()), 10000)
    return () => clearInterval(t)
  }, [])
  return <time>{now.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}</time>
}
function Top() {
  const discover = useDiscovery((s) => s.enabled)
  const server = useApp((s) => s.server),
    online = useApp((s) => s.connected),
    q = useApp((s) => s.query),
    input = useRef<HTMLInputElement>(null)
  useEffect(() => {
    function shortcut(e: KeyboardEvent) {
      if (get().modal) return
      const key = e.key.toLowerCase(),
        cmd = mac ? e.metaKey : e.ctrlKey
      if (cmd && key === 'k') {
        e.preventDefault()
        input.current?.focus()
        input.current?.select()
        return
      }
      if (cmd && key === ',') {
        e.preventDefault()
        set({ modal: 'settings' })
        return
      }
      if (key === 'escape') {
        input.current?.blur()
        if (get().focusMode || get().view.name === 'Search' || get().trail.length) back()
        return
      }
      if (
        e.target instanceof HTMLElement &&
        e.target.closest('input,select,textarea,[contenteditable]')
      )
        return
      if (e.altKey || e.shiftKey || (e.metaKey && !mac)) return
      if (cmd && key !== 'arrowleft' && key !== 'arrowright') return
      switch (key) {
        case 'n':
          focusPlaying(!get().focusMode)
          break
        case ' ':
          if (e.target instanceof HTMLButtonElement && e.target.matches(':focus-visible')) return
          control({ type: 'toggle' })
          break
        case 'arrowleft':
        case 'arrowright':
          control(
            cmd
              ? { type: key === 'arrowleft' ? 'previous' : 'next' }
              : { type: 'skip', value: key === 'arrowleft' ? -5 : 5 },
          )
          break
        case 'arrowup':
        case 'arrowdown':
          control({
            type: 'volume',
            value: Math.min(
              1,
              Math.max(0, get().player.volume + (key === 'arrowup' ? 0.05 : -0.05)),
            ),
          })
          break
        case 'q':
          if (!get().focusMode && get().view.name === 'Queue') back()
          else navigate({ name: 'Queue' }, true)
          break
        default:
          return
      }
      e.preventDefault()
    }
    document.addEventListener('keydown', shortcut)
    return () => document.removeEventListener('keydown', shortcut)
  }, [])
  return (
    <header className={'panel top ' + (mac ? 'mac' : '')} data-tauri-drag-region>
      <div className="brand" data-tauri-drag-region>
        <AudioLines size={29} />
        musika
      </div>
      <div className="search">
        <Search size={17} />
        <input
          ref={input}
          aria-label={discover ? 'Search library and MusicBrainz' : 'Search library'}
          placeholder={discover ? 'Search music' : 'Search library'}
          value={q}
          onChange={(e) => search(e.target.value)}
        />
        {q ? (
          <Icon label="Clear search" click={() => search('')}>
            <X size={15} />
          </Icon>
        ) : (
          <kbd>{mac ? '⌘ K' : 'Ctrl K'}</kbd>
        )}
      </div>
      <div className="right" data-tauri-drag-region>
        <button
          className={'server ' + (server ? '' : 'preview')}
          onClick={() => set({ modal: server ? 'settings' : 'login' })}
          title={server || 'Connect to Navidrome'}
        >
          {server ? (
            <>
              <i className={online ? 'dot' : 'dot offline'} />
              {online ? 'Navidrome' : 'Offline'}
            </>
          ) : (
            <>
              <PlugZap size={16} />
              Connect
            </>
          )}
        </button>
        <Clock />
        {!mac && (
          <div className="window-buttons">
            <Icon label="Minimize" click={() => desktop && void getCurrentWindow().minimize()}>
              <Minus />
            </Icon>
            <Icon
              label="Maximize or restore"
              click={() => desktop && void getCurrentWindow().toggleMaximize()}
            >
              <Square size={15} />
            </Icon>
            <Icon label="Close" click={() => desktop && void getCurrentWindow().close()}>
              <X />
            </Icon>
          </div>
        )}
      </div>
    </header>
  )
}
const sections = [
  ['Albums', Disc3],
  ['Artists', Users],
  ['Tracks', Music2],
  ['Favorites', Heart],
  ['Wishlist', Bookmark],
  ['History', History],
] as const
function Sidebar({ toggle }: { toggle: () => void }) {
  const playlists = useApp((s) => s.playlists),
    view = useApp((s) => s.view),
    focus = useApp((s) => s.focusMode),
    mascot = useApp((s) => s.style.mascot),
    live = useApp((s) => !!s.server)
  return (
    <nav className={'panel side' + (mascot ? ' has-mascot' : '')}>
      <button className="section-title" onClick={toggle} title="Toggle sidebar">
        <span>Library</span>
        <PanelLeft size={17} />
      </button>
      <button
        className={'nav ' + (focus ? 'chosen' : '')}
        title="Now Playing (N)"
        aria-label="Now Playing"
        aria-pressed={focus}
        onClick={() => focusPlaying(!focus)}
      >
        <Headphones />
        <span>Now Playing</span>
      </button>
      {sections.map(([name, Symbol]) => (
        <button
          title={name}
          key={name}
          className={'nav ' + (!focus && view.name === name ? 'chosen' : '')}
          aria-label={name}
          onClick={() => navigate({ name })}
        >
          <Symbol />
          <span>{name}</span>
        </button>
      ))}
      <button
        className={'nav compact-lists ' + (!focus && view.name === 'Playlists' ? 'chosen' : '')}
        title="Playlists"
        aria-label="Playlists"
        {...listDrop()}
        onClick={() => navigate({ name: 'Playlists' })}
      >
        <ListMusic />
        <span>Playlists</span>
      </button>
      <div className="playlist-section">
        <div className="section-title lists-heading">
          <button {...listDrop()} onClick={() => navigate({ name: 'Playlists' })}>
            Playlists
          </button>
          <Icon label="Create playlist" click={() => createList()}>
            <Plus />
          </Icon>
        </div>
        <div className="lists">
          {playlists.map((i) => (
            <button
              key={i.id}
              className={
                'nav ' +
                (!focus && view.name === 'Playlist' && view.item?.id === i.id ? 'chosen' : '')
              }
              title={i.title}
              {...listDrop(i)}
              onClick={() => navigate({ name: 'Playlist', item: i }, true)}
            >
              {i.info?.readonly && live ? <LockKeyhole /> : <ListMusic />}
              <span>{i.title}</span>
            </button>
          ))}
          {!playlists.length && <small>No playlists</small>}
        </div>
      </div>
      <div className="side-end">
        {!live && (
          <button
            className="preview-note"
            title="Preview library · no audio"
            onClick={() => set({ modal: 'login' })}
          >
            <span className="dot" />
            Preview library
          </button>
        )}
        {mascot && <Mascot />}
        <button
          className="nav"
          title="Settings"
          aria-label="Settings"
          onClick={() => set({ modal: 'settings' })}
        >
          <Settings />
          <span>Settings</span>
        </button>
      </div>
    </nav>
  )
}
export function App() {
  const view = useApp((s) => s.view)
  const catalogKey = useDiscovery((s) => s.token + s.enabled)
  const prefs = useApp((s) => s.style),
    paper = useApp((s) => s.wallpaper),
    busy = useApp((s) => s.booting),
    focus = useApp((s) => s.focusMode),
    notice = useApp((s) => s.notice)
  const [rail, setRail] = useState(false),
    [right, hide] = useState(false)
  const theme = {
    '--accent': prefs.accent,
    '--opacity': prefs.opacity / 100,
    ...wallpaperStyle(prefs, paper),
  } as CSSProperties
  return (
    <div
      className={
        'shell' +
        (rail ? ' rail' : '') +
        (right && !focus ? ' zen' : '') +
        (focus ? ' listening' : '')
      }
      style={theme}
    >
      <Top />
      {busy ? (
        <div className="empty">
          <Loader />
          Restoring session…
        </div>
      ) : (
        <div className="workspace">
          <Sidebar toggle={() => setRail((v) => !v)} />
          <div className="center">
            <div className="browse-layer" inert={focus} aria-hidden={focus}>
              {view.name === 'Search' ? (
                <SearchResults
                  key={catalogKey + ':' + view.query + ':' + view.catalogArtist}
                  view={view}
                />
              ) : view.name === 'Wishlist' ? (
                <Wishlist />
              ) : (
                <Library />
              )}
              <Icon label="Toggle now playing" className="right-toggle" click={() => hide(!right)}>
                <PanelRight size={16} />
              </Icon>
            </div>
            {focus && <FocusArt />}
          </div>
          {focus ? <LyricsPanel /> : !right && <Now />}
        </div>
      )}
      <Player />
      <Dialogs />
      {notice && (
        <div className="toast" role="status">
          {notice}
        </div>
      )}
    </div>
  )
}
