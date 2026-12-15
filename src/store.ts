import { create } from 'zustand'
import { mikaDefaults, restoreMika } from './mascot/appearance'
import { isTauri, invoke, Channel } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { defaultWallpaper, restoreWallpaperPrefs } from './wallpaper'
import { sessionLyrics } from './lyrics'
import { resetDiscovery } from './discovery'
import {
  expressiveness,
  removalDelays,
  type Expression,
  type MikaState,
  type MikaInteraction,
  type PortraitState,
  type RhythmFrame,
  type SpectrumFrame,
} from './mascot/personality'
import { needsSpectrum, defaultSleepMinutes, sleepOptions } from './mascot/motion'
import {
  empty,
  preview,
  editPreview,
  api,
  playlists,
  type Login,
  type Snapshot,
  type CompanionPlayback,
  type View,
  type Command,
  type Item,
  type Song,
  type Sort,
} from './model'
export const desktop = isTauri(),
  mac = /Mac/i.test(navigator.platform)
export const companionWindow = desktop
  ? getCurrentWindow().label === 'mika'
  : location.hash === '#mika'
export const defaults = {
  ...defaultWallpaper,
  accent: '#cba6f7',
  opacity: 92,
  tint: 24,
  spectrum: true,
  sensitivity: 100,
  grid: true,
  background: true,
  mascot: true,
  companion: false,
  followEyes: true,
  reactive: true,
  intensity: 100,
  idle: true,
  sleepMinutes: defaultSleepMinutes,
  reactions: true,
  beatSync: true,
  headphoneDelay: 8,
  ...mikaDefaults,
  headPats: true,
  dragReactions: true,
  contextual: true,
  expressiveness: 'Balanced' as Expression,
}
type Prefs = typeof defaults
function preferences() {
  try {
    const prefs = {
      ...defaults,
      ...JSON.parse(localStorage.getItem('musika.style') || '{}'),
    } as Prefs
    if (!expressiveness.includes(prefs.expressiveness))
      prefs.expressiveness = defaults.expressiveness
    if (!removalDelays.includes(prefs.headphoneDelay))
      prefs.headphoneDelay = defaults.headphoneDelay
    if (!sleepOptions.includes(prefs.sleepMinutes)) prefs.sleepMinutes = defaultSleepMinutes
    return { ...prefs, ...restoreMika(prefs), ...restoreWallpaperPrefs(prefs) }
  } catch {
    return defaults
  }
}
type State = {
  server: string
  booting: boolean
  modal: '' | 'login' | 'settings' | 'playlist'
  account: number
  listRevision: number
  player: Snapshot
  companionTrack: CompanionPlayback['currentTrack']
  style: Prefs
  view: View
  trail: View[]
  query: string
  sort: Sort
  favorites: Record<string, boolean>
  playlists: Item[]
  notice: string
  refresh: number
  wallpaper: string
  connected: boolean
  visible: boolean
  focusMode: boolean
  reduced: boolean
  mikaQuietSince: number
  behavior?: PortraitState
}
const home: View = { name: 'Albums' }
export const useApp = create<State>(() => ({
  server: '',
  booting: desktop,
  modal: '',
  player: companionWindow ? empty : preview,
  companionTrack: null,
  style: companionWindow && desktop ? defaults : preferences(),
  view: home,
  trail: [],
  query: '',
  sort: 'newest',
  favorites: {},
  playlists: [],
  account: 0,
  listRevision: 0,
  notice: '',
  refresh: 0,
  wallpaper: '',
  connected: false,
  visible: !companionWindow || !desktop,
  focusMode: false,
  reduced: false,
  mikaQuietSince: performance.now(),
}))
export const set = useApp.setState,
  get = useApp.getState
let noticeTimer: number
export function notify(msg: string) {
  window.clearTimeout(noticeTimer)
  set({ notice: msg })
  noticeTimer = window.setTimeout(() => set({ notice: '' }), 4500)
}
export function navigate(v: View, forward = false) {
  const s = get()
  set({
    focusMode: false,
    view: v,
    trail: forward ? [...s.trail, s.view] : [],
    query: v.query || '',
  })
}
export function focusPlaying(value = true) {
  if (value) (document.activeElement as HTMLElement | null)?.blur()
  set({ focusMode: value })
}
export function back() {
  if (get().focusMode) {
    focusPlaying(false)
    return
  }
  const { trail } = get(),
    v = trail.at(-1) || home
  set({ view: v, trail: trail.slice(0, -1), query: v.query || '' })
}
export function search(query: string) {
  if (get().focusMode) focusPlaying(false)
  const { view, trail } = get()
  if (!query.trim()) {
    if (view.name === 'Search') back()
    else set({ query })
    return
  }
  set({
    query,
    view: { name: 'Search', query: query.trim() },
    trail: view.name === 'Search' ? trail : [...trail, view],
  })
}
export function control(a: Command) {
  const s = get()
  // The companion shares Rust's session. It never receives the server URL.
  if (companionWindow && (!desktop || !s.companionTrack)) return
  if (!companionWindow && !s.server) {
    if (['replace', 'toggle', 'playPlaylist'].includes(a.type)) {
      set({ modal: 'login' })
      return
    }
    set({ player: editPreview(s.player, a) })
  } else invoke('control', { action: a }).catch((e) => notify(String(e)))
}
const pending = new Set<string>()
export const starKey = (i: Song) => ('kind' in i ? i.kind : 'song') + ':' + i.id
export async function favorite(i: Song) {
  const s = get(),
    key = starKey(i)
  if (pending.has(key)) return
  pending.add(key)
  const on = !(s.favorites[key] ?? i.starred)
  try {
    if (s.server)
      await api(on ? 'star' : 'unstar', {
        [key.startsWith('album:') ? 'albumId' : key.startsWith('artist:') ? 'artistId' : 'id']:
          i.id,
      })
    if (s.server === get().server)
      set((t) => ({
        favorites: { ...t.favorites, [key]: on },
        refresh: t.view.name === 'Favorites' ? t.refresh + 1 : t.refresh,
      }))
  } catch (e) {
    notify(String(e))
  } finally {
    pending.delete(key)
  }
}

let snapshot = empty
export let spectrum: number[] = []
export let spectrumAt = -Infinity
export let rhythm: RhythmFrame | null = null
function resetSpectrum() {
  spectrum = []
  spectrumAt = -Infinity
  rhythm = null
}
let listRequest = 0
export async function updatePlaylists() {
  const { server, account } = get()
  const request = ++listRequest
  try {
    const list = await playlists(!!server)
    if (get().account === account && request === listRequest) set({ playlists: list })
    return list
  } catch (e) {
    if (account === get().account && request === listRequest) notify(String(e))
    return null
  }
}
function signedIn(server: string) {
  void resetDiscovery(!!server)
  sessionLyrics.clear()
  resetSpectrum()
  set({
    account: get().account + 1,
    server,
    focusMode: false,
    connected: !!server,
    player: server ? snapshot : preview,
    modal: '',
    view: home,
    trail: [],
    playlists: [],
    favorites: {},
    query: '',
    booting: false,
  })
  artCache.clear()
  void updatePlaylists()
}
export async function login(data: Login, remember: boolean) {
  if (!desktop) throw Error('Open the Musika desktop app to connect to your server.')
  snapshot = empty
  const url = await invoke<string>('connect', { login: data, remember })
  signedIn(url)
}
export async function logout() {
  try {
    if (desktop) await invoke('disconnect')
  } catch (e) {
    notify(String(e))
  } finally {
    signedIn('')
  }
}
// Project the same monotonic clock into each WebView. A delayed snapshot
// can't overwrite a newer interaction or restore the previous account.
function receiveMika(state: MikaState) {
  const previous = get().behavior
  if (previous && previous.revision >= state.revision) return
  if (previous?.generation !== state.generation || previous?.seed !== state.seed) resetSpectrum()
  const received = performance.now()
  set({
    behavior: { ...state, received },
    mikaQuietSince: received - (state.now - (state.quietSince ?? state.now)),
  })
}
export async function interactMika(action: MikaInteraction = 'touch') {
  if (!desktop) {
    set({ mikaQuietSince: performance.now() })
    return
  }
  try {
    await invoke('touch_mika', { action })
  } catch (e) {
    console.warn('Mika could not sync', e)
  }
}

function mikaOptions(p: Prefs) {
  const {
    companion,
    accent,
    idle,
    sleepMinutes,
    intensity,
    followEyes,
    reactions,
    reactive,
    beatSync,
    headphoneDelay,
    headphoneRest,
    mikaOutfit,
    headphoneColor,
    headPats,
    dragReactions,
    contextual,
    expressiveness,
  } = p
  return {
    companion,
    accent,
    idle,
    sleepMinutes,
    intensity,
    followEyes,
    reactions,
    reactive,
    beatSync,
    headphoneDelay,
    headphoneRest,
    mikaOutfit,
    headphoneColor,
    headPats,
    dragReactions,
    contextual,
    expressiveness,
  }
}
let lastMika = ''
let sending = Promise.resolve()
function syncMika(style: Prefs) {
  const options = mikaOptions(style)
  const key = JSON.stringify(options)
  if (key === lastMika) return
  lastMika = key
  sending = sending.then(async () => {
    if (key !== lastMika) return
    try {
      await invoke('configure_mika', { options })
    } catch (e) {
      if (lastMika !== key) return
      lastMika = ''
      notify('Could not update Mika. ' + String(e))
      if (options.companion) customize({ companion: false })
    }
  })
}
export function syncPrefs() {
  const p = get().style
  if (desktop) {
    if (!companionWindow) syncMika(p)
    void invoke('preferences', {
      background: p.background,
      motion:
        (companionWindow || p.mascot) &&
        p.reactive &&
        p.intensity > 0 &&
        !get().reduced &&
        get().visible &&
        !document.hidden,
      spectrum: needsSpectrum(
        companionWindow ? { ...p, mascot: true, spectrum: false } : p,
        get().visible && !document.hidden,
        get().reduced,
      ),
    }).catch((e) => notify(String(e)))
  }
}
export function customize(delta: Partial<Prefs>) {
  const style = { ...get().style, ...delta }
  set({ style })
  localStorage.setItem('musika.style', JSON.stringify(style))
  syncPrefs()
}
export async function wallpaper(file?: File, restore = false) {
  if (
    file &&
    (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 16 * 1024 * 1024)
  ) {
    notify('Choose a PNG, WebP or JPEG image up to 16 MB.')
    return
  }
  try {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const r = indexedDB.open('musika-appearance', 1)
      r.onupgradeneeded = () => r.result.createObjectStore('data')
      r.onsuccess = () => resolve(r.result)
      r.onerror = () => reject(r.error)
    })
    const data = await new Promise<Blob | undefined>((resolve, reject) => {
      const tx = db.transaction('data', restore ? 'readonly' : 'readwrite'),
        store = tx.objectStore('data')
      const req = restore
        ? store.get('wallpaper')
        : file
          ? store.put(file, 'wallpaper')
          : store.delete('wallpaper')
      tx.oncomplete = () => resolve(restore ? (req.result as Blob) : file)
      tx.onabort = () => reject(tx.error)
    })
    db.close()
    const previous = get().wallpaper
    set({ wallpaper: data ? URL.createObjectURL(data) : '' })
    if (previous) URL.revokeObjectURL(previous)
  } catch {
    if (!restore) notify('Unable to save that wallpaper.')
  }
}
export async function initialize() {
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)')
  let shown = !companionWindow || !desktop
  function updateVisibility() {
    const visible = shown && !document.hidden
    set({ visible, reduced: motion.matches })
    if (visible && desktop)
      void invoke<MikaState>('mika_state')
        .then(receiveMika)
        .catch(() => {})
    if (!visible) {
      resetSpectrum()
    }
    syncPrefs()
  }
  set({ reduced: motion.matches })
  motion.addEventListener('change', updateVisibility)
  document.addEventListener('visibilitychange', updateVisibility)
  if (!companionWindow) void wallpaper(undefined, true)
  if (!desktop) {
    if (!companionWindow) {
      void resetDiscovery(false)
      void updatePlaylists()
    }
    return
  }
  try {
    await listen<MikaState>('mika-state', ({ payload }) => receiveMika(payload))
    const ch = new Channel<SpectrumFrame>()
    ch.onmessage = (b) => {
      if (
        !get().visible ||
        b.generation !== get().behavior?.generation ||
        !get().player.playing ||
        get().player.loading
      )
        return
      spectrum = b.bins
      rhythm = b.rhythm
      spectrumAt = performance.now()
    }
    if (companionWindow) {
      await listen<ReturnType<typeof mikaOptions>>('mika-options', ({ payload }) => {
        shown = payload.companion
        set({ style: { ...defaults, ...payload }, booting: false })
        updateVisibility()
      })
      await listen('mika-session', () => {
        artCache.clear()
        set((s) => ({ account: s.account + 1, companionTrack: null, player: empty }))
      })
      await listen<CompanionPlayback>('mika-playback', ({ payload }) => {
        const { currentTrack, behavior, playing, loading } = payload
        receiveMika(behavior)
        if (!playing || loading || currentTrack?.id !== get().companionTrack?.id) {
          resetSpectrum()
        }
        set({
          companionTrack: currentTrack,
          player: { ...empty, playing, loading },
        })
      })
      await invoke('subscribe', { channel: ch })
      await invoke('mika_ready')
      return
    }
    await listen<{
      queue: Snapshot
      quietMs: number
      behavior: MikaState
      playing: boolean
      loading: boolean
      format: string
      error?: string
    }>('playback', ({ payload }) => {
      const { queue, quietMs, behavior, ...flags } = payload
      receiveMika(behavior)
      if (
        flags.loading ||
        !flags.playing ||
        queue.songs[queue.index]?.id !== snapshot.songs[snapshot.index]?.id
      ) {
        resetSpectrum()
      }
      snapshot = { ...queue, ...flags }
      if (get().server) set({ player: snapshot })
    })
    await listen('toggle-mika', () => customize({ companion: !get().style.companion }))
    await listen('hide-mika', () => customize({ companion: false }))
    await listen<number>('progress', ({ payload }) => {
      snapshot = { ...snapshot, position: payload }
      if (get().server) set({ player: snapshot })
    })
    await listen<string>('warning', (e) => notify(e.payload))
    await listen<boolean>('window-visible', ({ payload }) => {
      shown = payload
      updateVisibility()
    })
    await invoke('subscribe', { channel: ch })
    updateVisibility()
    const url = await invoke<string | null>('connect', { login: null, remember: true })
    signedIn(url || '')
  } catch (e) {
    if (companionWindow) {
      console.error('Mika could not open', e)
      await getCurrentWindow().close()
      return
    }
    signedIn('')
    set({ modal: 'login' })
    notify(String(e))
  }
}

const artCache = new Map<string, Promise<string>>()
export function cover(id: string, size: number) {
  const key = size + '-' + id
  let request = artCache.get(key)
  if (request) {
    artCache.delete(key)
  } else {
    request = invoke<string>('artwork', { id, size }).catch(() => {
      if (artCache.get(key) === request) artCache.delete(key)
      return ''
    })
  }
  artCache.set(key, request)
  while (artCache.size > 140) artCache.delete(artCache.keys().next().value!)
  return request
}
