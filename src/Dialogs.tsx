import { expressiveness, removalDelays, type Expression } from './mascot/personality'
import { sleepOptions } from './mascot/motion'
import { outfits, colors, type Outfit, type HeadphoneColor } from './mascot/appearance'
import { useEffect, useRef, useState } from 'react'
import { parseHex } from './wallpaper'
import {
  Image as ImageIcon,
  PaintBucket,
  ImagePlus,
  LogOut,
  RotateCcw,
  X,
  Server,
  Check,
} from 'lucide-react'
import {
  customize,
  defaults,
  desktop,
  login,
  logout,
  set,
  useApp,
  wallpaper,
  mac,
  notify,
} from './store'
import { changeBook, useDiscovery } from './discovery'
import { Icon, Loader } from './widgets'
import { PlaylistDialog } from './PlaylistUI'
import { dismissList, useLists } from './playlistActions'

function SignIn() {
  const [key, method] = useState(true),
    [server, addr] = useState(''),
    [secret, pwd] = useState(''),
    [username, user] = useState(''),
    [remember, save] = useState(true)
  const [busy, wait] = useState(false),
    [err, error] = useState('')
  const plain = /^http:\/\//i.test(server.trim())
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault()
        wait(true)
        error('')
        try {
          await login({ server, username: key ? '' : username, secret, key }, remember)
        } catch (e) {
          error(String(e))
        } finally {
          wait(false)
        }
      }}
    >
      <h1>Connect to Navidrome</h1>
      <p>Use your own server to stream music in Musika. The preview library is silent.</p>
      <label>
        Server URL
        <input
          type="url"
          autoFocus
          required
          placeholder="https://music.example.com"
          value={server}
          onChange={(e) => addr(e.target.value)}
        />
      </label>
      {plain && <p className="warning">HTTP is unencrypted. Only use it on a trusted network.</p>}
      <div className="switch auth">
        <button
          type="button"
          className={key ? 'active' : ''}
          onClick={() => {
            method(true)
            pwd('')
          }}
        >
          API key
        </button>
        <button
          type="button"
          className={!key ? 'active' : ''}
          onClick={() => {
            method(false)
            pwd('')
          }}
        >
          Username & password
        </button>
      </div>
      {!key && (
        <label>
          Username
          <input
            value={username}
            onChange={(e) => user(e.target.value)}
            required
            autoComplete="username"
          />
        </label>
      )}
      <label>
        {key ? 'API key' : 'Password'}
        <input
          type="password"
          autoComplete="off"
          required
          value={secret}
          onChange={(e) => pwd(e.target.value)}
        />
      </label>
      {key && <p>Find your API key in Navidrome under Players & API keys.</p>}
      <label className="check">
        <input type="checkbox" checked={remember} onChange={(e) => save(e.target.checked)} />
        Remember in {mac ? 'Keychain' : 'Windows Credential Manager'}
      </label>
      {err && (
        <p className="error" role="alert">
          {err}
        </p>
      )}
      {!desktop && <p>Use the desktop app to sign in. Browser preview uses sample data only.</p>}
      <button className="primary submit" disabled={busy || !desktop}>
        {busy ? <Loader /> : <Server size={17} />} {busy ? 'Connecting…' : 'Connect'}
      </button>
    </form>
  )
}
function SolidColor() {
  const color = useApp((s) => s.style.wallpaperColor)
  const [draft, edit] = useState<string | null>(null)
  function commit() {
    const value = parseHex(draft)
    if (value && value !== color) customize({ wallpaperColor: value })
    edit(null)
  }
  return (
    <div className="option">
      Color
      <div className="swatches wallpaper-swatches">
        {['#11111b', '#1e1e2e', '#313244', '#594675', '#385277', '#305957'].map((preset) => (
          <button
            key={preset}
            title={preset}
            aria-label={'Wallpaper ' + preset}
            aria-pressed={color === preset}
            style={{ backgroundColor: preset }}
            onClick={() => customize({ wallpaperColor: preset })}
          >
            {color === preset && <Check size={15} />}
          </button>
        ))}
        <div className="wallpaper-custom">
          <input
            aria-label="Custom wallpaper color"
            title="Choose a custom color"
            type="color"
            value={color}
            onChange={(e) => customize({ wallpaperColor: e.target.value })}
          />
          <input
            aria-label="Wallpaper hex color"
            title="Hex color, for example #1e1e2e"
            value={draft ?? color}
            spellCheck={false}
            onFocus={(e) => e.currentTarget.select()}
            onChange={(e) => {
              const raw = e.target.value
              edit(raw)
              const value = parseHex(raw)
              if (value && raw.trim().replace(/^#/, '').length === 6)
                customize({ wallpaperColor: value })
            }}
            onBlur={commit}
            onKeyDown={(e) => {
              if (e.key === 'Enter') e.currentTarget.blur()
            }}
          />
        </div>
      </div>
    </div>
  )
}

function WallpaperSettings() {
  const mode = useApp((s) => s.style.wallpaperMode)
  const file = useRef<HTMLInputElement>(null)
  return (
    <>
      <div className="option">
        Wallpaper
        <div className="switch wallpaper-mode" role="radiogroup" aria-label="Wallpaper">
          {(
            [
              ['image', 'Image', ImageIcon],
              ['solid', 'Solid color', PaintBucket],
            ] as const
          ).map(([value, label, Symbol]) => (
            <label key={value}>
              <input
                type="radio"
                name="wallpaper"
                value={value}
                checked={mode === value}
                onChange={() => customize({ wallpaperMode: value })}
              />
              <span>
                <Symbol size={15} />
                {label}
              </span>
            </label>
          ))}
        </div>
      </div>
      {mode === 'solid' ? (
        <SolidColor />
      ) : (
        <div className="option">
          Background image
          <input
            type="file"
            accept="image/png,image/jpeg,image/webp"
            hidden
            ref={file}
            onChange={(e) => {
              const f = e.target.files?.[0]
              if (f) void wallpaper(f)
              e.target.value = ''
            }}
          />
          <button className="outline" onClick={() => file.current?.click()}>
            <ImagePlus size={16} />
            Choose image
          </button>
          <Icon label="Restore wallpaper" click={() => void wallpaper()}>
            <RotateCcw />
          </Icon>
        </div>
      )}
    </>
  )
}

function Settings() {
  const { enabled, token, error } = useDiscovery()
  const style = useApp((s) => s.style),
    server = useApp((s) => s.server)
  const slide = (
    label: string,
    k: 'tint' | 'opacity' | 'sensitivity' | 'intensity',
    min: number,
    max: number,
  ) => (
    <label className="option">
      {label}
      <input
        type="range"
        min={min}
        max={max}
        value={style[k]}
        onChange={(e) => customize({ [k]: +e.target.value })}
      />
      <small>{style[k]}%</small>
    </label>
  )
  const check = (
    label: string,
    k:
      | 'spectrum'
      | 'grid'
      | 'background'
      | 'mascot'
      | 'idle'
      | 'reactions'
      | 'reactive'
      | 'companion'
      | 'followEyes'
      | 'beatSync'
      | 'headPats'
      | 'dragReactions'
      | 'contextual',
  ) => (
    <label className="option">
      {label}
      <input
        type="checkbox"
        checked={style[k]}
        onChange={(e) => customize({ [k]: e.target.checked })}
      />
    </label>
  )
  return (
    <div className="settings">
      <h1>Settings</h1>
      <div className="account between">
        <span>
          <strong>{server ? 'Navidrome' : 'Preview library'}</strong>
          <small>{server || 'Fictional albums · silent'}</small>
        </span>
        {server ? (
          <button className="outline" onClick={() => void logout()}>
            <LogOut size={15} />
            Sign out
          </button>
        ) : (
          <button className="primary" onClick={() => set({ modal: 'login' })}>
            Connect
          </button>
        )}
      </div>
      <h3>Search</h3>
      <label className="option">
        Include MusicBrainz results
        <input
          type="checkbox"
          checked={enabled}
          disabled={!token}
          onChange={(e) =>
            void changeBook({ type: 'enable', enabled: e.target.checked }).catch((e) =>
              notify(String(e)),
            )
          }
        />
      </label>
      <p>
        {error ||
          (server
            ? 'After you pause typing, Musika sends search terms to MusicBrainz. Covers load from the Cover Art Archive and are cached on this device. Your library and login stay private.'
            : 'Try discovery with fictional results. Preview searches and wishes stay in this session.')}
      </p>
      <h3>Appearance</h3>
      <WallpaperSettings />
      {style.wallpaperMode === 'image' && slide('Background tint', 'tint', 0, 95)}
      <div className="option">
        Accent color
        <div className="swatches">
          {['#cba6f7', '#89b4fa', '#94e2d5', '#a6e3a1', '#fab387', '#f38ba8'].map((c) => (
            <button
              key={c}
              aria-label={'Accent ' + c}
              style={{ background: c }}
              onClick={() => customize({ accent: c })}
            >
              {c === style.accent && <Check size={16} />}
            </button>
          ))}
          <input
            aria-label="Custom accent"
            type="color"
            value={style.accent}
            onChange={(e) => customize({ accent: e.target.value })}
          />
        </div>
      </div>
      {slide('Panel opacity', 'opacity', 45, 100)}
      {check('Album grid', 'grid')}
      {check('Show spectrum', 'spectrum')}
      {style.spectrum && slide('Sensitivity', 'sensitivity', 10, 200)}
      <h3>Mika</h3>
      {check('Show Mika in the sidebar', 'mascot')}
      {desktop && check('Desktop companion', 'companion')}
      {desktop && style.companion && (
        <p>
          Drag Mika to move her. Hover to open Musika or hide her. She stays on top while Musika
          runs.
        </p>
      )}
      {(style.mascot || style.companion) && (
        <>
          <fieldset className="mika-style">
            <legend>Appearance</legend>
            <label className="option">
              Outfit
              <select
                className="mika-delay"
                value={style.mikaOutfit}
                onChange={(e) => customize({ mikaOutfit: e.target.value as Outfit })}
              >
                {Object.entries(outfits).map(([id, label]) => (
                  <option key={id} value={id}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <label className="option">
              Headphone color
              <span className="mika-color">
                <span
                  style={{
                    backgroundColor:
                      style.headphoneColor === 'accent'
                        ? style.accent
                        : colors[style.headphoneColor],
                  }}
                />
                <select
                  className="mika-delay"
                  value={style.headphoneColor}
                  onChange={(e) => customize({ headphoneColor: e.target.value as HeadphoneColor })}
                >
                  <option value="lilac">Original lilac</option>
                  <option value="accent">Follow accent</option>
                  {Object.keys(colors)
                    .filter((x) => x !== 'lilac')
                    .map((x) => (
                      <option key={x} value={x}>
                        {x[0].toUpperCase() + x.slice(1)}
                      </option>
                    ))}
                </select>
              </span>
            </label>
          </fieldset>
          {check('Follow nearby cursor', 'followEyes')}
          {check('Audio-reactive movement', 'reactive')}
          {style.reactive && check('Beat synchronization', 'beatSync')}
          {slide('Animation intensity', 'intensity', 0, 160)}
          {check('Idle animations', 'idle')}
          {check('Click reactions', 'reactions')}
          {check('Head pats', 'headPats')}
          {desktop && check('Drag reactions', 'dragReactions')}
          {check('Contextual reactions', 'contextual')}
          <label className="option">
            Personality
            <select
              className="mika-delay"
              value={style.expressiveness}
              onChange={(e) => customize({ expressiveness: e.target.value as Expression })}
            >
              {expressiveness.map((x) => (
                <option key={x}>{x}</option>
              ))}
            </select>
          </label>
          <label className="option">
            Headphone pause delay
            <select
              className="mika-delay"
              value={style.headphoneDelay}
              onChange={(e) => customize({ headphoneDelay: Number(e.target.value) })}
            >
              {removalDelays.map((x) => (
                <option key={x} value={x}>
                  {x ? 'After ' + x + ' seconds' : 'Immediately'}
                </option>
              ))}
            </select>
          </label>
          <label className="option">
            After pause delay
            <select
              className="mika-delay"
              value={style.headphoneRest}
              onChange={(e) =>
                customize({ headphoneRest: e.target.value === 'neck' ? 'neck' : 'away' })
              }
            >
              <option value="neck">Rest around neck</option>
              <option value="away">Put away</option>
            </select>
          </label>
          <label className="option">
            Sleep after
            <select
              className="mika-delay"
              value={style.sleepMinutes}
              onChange={(e) => customize({ sleepMinutes: Number(e.target.value) })}
            >
              {sleepOptions.map((minutes) => (
                <option key={minutes} value={minutes}>
                  {minutes === 0 ? 'Never' : minutes === 1 ? '1 minute' : minutes + ' minutes'}
                </option>
              ))}
            </select>
          </label>
          {style.sleepMinutes > 0 && (
            <p>
              While music is paused or stopped, Mika can fall asleep. Click or drag her, or start
              playback to wake her.
            </p>
          )}
        </>
      )}
      <h3>Desktop</h3>
      {check(
        mac ? 'Keep playing in the menu bar on close' : 'Keep playing in the tray on close',
        'background',
      )}
      <button
        className="outline reset"
        onClick={() => {
          customize({ ...defaults, background: style.background, companion: style.companion })
          void wallpaper()
        }}
      >
        <RotateCcw size={15} />
        Reset appearance
      </button>
    </div>
  )
}
export function Dialogs() {
  const modal = useApp((s) => s.modal),
    ref = useRef<HTMLDialogElement>(null)
  const locked = useLists((s) => s.busy) && modal === 'playlist'
  const dismiss = () => (modal === 'playlist' ? dismissList() : set({ modal: '' }))
  useEffect(() => {
    if (modal) ref.current?.showModal()
    else ref.current?.close()
  }, [modal])
  return (
    <dialog
      ref={ref}
      aria-label={
        modal === 'playlist' ? 'Playlist actions' : modal === 'settings' ? 'Settings' : 'Sign in'
      }
      onCancel={(e) => {
        e.preventDefault()
        dismiss()
      }}
      onClick={(e) => {
        if (e.target === ref.current) dismiss()
      }}
    >
      {modal && (
        <div className="dialog-inner">
          <Icon label="Close dialog" className="dismiss" disabled={locked} click={dismiss}>
            <X />
          </Icon>
          {modal === 'playlist' ? (
            <PlaylistDialog />
          ) : modal === 'settings' ? (
            <Settings />
          ) : (
            <SignIn />
          )}
        </div>
      )}
    </dialog>
  )
}
