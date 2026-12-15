import { useLayoutEffect, useRef } from 'react'
import { invoke } from '@tauri-apps/api/core'
import {
  companionWindow,
  desktop,
  get,
  interactMika,
  spectrum,
  spectrumAt,
  useApp,
  rhythm,
} from '../store'
import { Animator, bass } from './motion'
import { Gaze, type Cursor } from './gaze'
import { HeadPat, currentRhythm } from './personality'
import { rig } from './rig'
import { appearance } from './appearance'
import './appearance.css'
import source from './musika.svg?raw'

// Only this bundled SVG is inserted as markup. All runtime changes target named layers.
const drawing = { __html: source }
export function Mascot() {
  const ref = useRef<HTMLButtonElement>(null)
  const click = useRef<() => void>(() => {})
  useLayoutEffect(() => {
    const el = ref.current!
    const face = el.querySelector<SVGGraphicsElement>('[data-part="features"]')!
    const animator = new Animator()
    const pats = new HeadPat()
    const head = el.querySelector<SVGGraphicsElement>('[data-part="head"]')!
    const gaze = new Gaze()
    const draw = rig(el)
    let outfit: ReturnType<typeof get>['style'] | undefined
    let frame = 0,
      timer = 0,
      last = -Infinity
    let pointer: Cursor | null = null
    let tracking = false,
      cursorTimer = 0,
      local = false,
      generation = 0

    function schedule() {
      if (!frame) frame = requestAnimationFrame(update)
    }
    function point(next: Cursor | null) {
      if (pointer?.[0] === next?.[0] && pointer?.[1] === next?.[1]) return
      pointer = next
      schedule()
    }
    function move(e: PointerEvent) {
      if (e.pointerType === 'touch') return
      local = true
      point([e.clientX, e.clientY])
      if (
        !get().style.headPats ||
        e.buttons ||
        !el.contains(e.target as Node) ||
        el.dataset.mode === 'waking'
      ) {
        pats.reset()
        return
      }
      const matrix = head.getScreenCTM()
      if (!matrix) return
      const at = new DOMPoint(e.clientX, e.clientY).matrixTransform(matrix.inverse())
      const now = performance.now()
      const action = pats.sample(at.x, at.y, now)
      if (action) {
        if (!desktop) animator.pat(now, action === 'patLeft' ? -1 : 1)
        void interactMika(action)
      }
    }
    function leave() {
      local = false
      pats.reset()
      point(null)
    }
    // DOM events stop at the transparent window's edge. Sample the small
    // surrounding area while outside, backing off as soon as the cursor is far.
    async function nearby(version: number) {
      if (!local) {
        const p = await invoke<Cursor | null>('nearby_cursor').catch(() => null)
        if (version !== generation) return
        if (!local) point(p)
      }
      cursorTimer = window.setTimeout(() => void nearby(version), local || pointer ? 42 : 130)
    }
    function track(enabled: boolean) {
      if (enabled === tracking) return
      tracking = enabled
      generation++
      if (enabled) {
        window.addEventListener('pointermove', move, { passive: true })
        document.documentElement.addEventListener('pointerleave', leave)
        window.addEventListener('blur', leave)
        if (companionWindow && desktop && get().style.followEyes) void nearby(generation)
      } else {
        window.removeEventListener('pointermove', move)
        document.documentElement.removeEventListener('pointerleave', leave)
        window.removeEventListener('blur', leave)
        clearTimeout(cursorTimer)
        pointer = null
        local = false
        pats.reset()
        gaze.reset()
      }
    }
    function cancel() {
      cancelAnimationFrame(frame)
      frame = 0
      clearTimeout(timer)
    }
    function update(now: number) {
      frame = 0
      clearTimeout(timer)
      const { style, visible, player, reduced, mikaQuietSince, behavior } = get()
      if (!visible || document.hidden) return
      if (style !== outfit) {
        appearance(el, style)
        outfit = style
      }
      const playing = player.playing && !player.error
      const listening = playing && !player.loading
      if (now - last < (listening ? 15 : 30)) {
        schedule()
        return
      }
      last = now
      const signal =
        style.reactive && listening
          ? currentRhythm(rhythm, now - spectrumAt, style.beatSync)
          : undefined
      const result = animator.frame(now, {
        ...style,
        playing,
        quietSince: mikaQuietSince,
        loading: player.loading,
        reduced,
        shared: behavior,
        rhythm: signal,
        energy:
          style.reactive && listening
            ? Math.max(signal?.energy ?? 0, bass(spectrum, now - spectrumAt))
            : 0,
      })
      const sleeping = result.mode === 'sleeping'
      const canClick = sleeping || style.reactions
      if (el.getAttribute('aria-disabled') !== String(!canClick)) {
        el.setAttribute('aria-disabled', String(!canClick))
        el.tabIndex = canClick ? 0 : -1
      }
      if (sleeping !== (el.dataset.mode === 'sleeping')) {
        el.setAttribute('aria-label', sleeping ? 'Wake Mika' : 'Mika')
        if (!companionWindow) el.title = sleeping ? 'Wake Mika' : 'Mika'
      }
      const moving = !reduced && style.intensity > 0
      track(moving && (style.followEyes || style.headPats) && !sleeping)
      const eyesBusy =
        result.reaction === 'track' ||
        result.reaction === 'pat' ||
        (result.phones > 0 && result.phones < 1) ||
        !!(result.neck && result.stow)
      if (!style.followEyes) gaze.reset()
      draw(
        tracking && style.followEyes
          ? gaze.track(result, now, eyesBusy ? null : pointer, face)
          : result,
      )

      // Once settled, only the slow breath and sleep marks need a low-rate update.
      if (sleeping) {
        if (moving && style.idle)
          timer = window.setTimeout(schedule, now - animator.sleepAt < 2300 ? 32 : 85)
        return
      }
      if (
        moving &&
        (style.idle ||
          playing ||
          result.reaction ||
          result.mode === 'clicked' ||
          result.mode === 'waking' ||
          result.phones > 0 ||
          (result.neck && result.stow) ||
          gaze.settling)
      ) {
        schedule()
      } else {
        const next = Math.min(
          animator.reactionEnd > now ? animator.reactionEnd : Infinity,
          animator.removalTime > now ? animator.removalTime : Infinity,
          animator.stowTime > now ? animator.stowTime : Infinity,
          player.loading ? Infinity : animator.sleepAt,
        )
        if (Number.isFinite(next)) timer = window.setTimeout(refresh, Math.max(1, next - now + 1))
      }
    }
    function refresh() {
      cancel()
      if (!get().visible || document.hidden) {
        track(false)
        return
      }
      last = -Infinity
      update(performance.now())
    }
    click.current = () => {
      const { style, visible } = get()
      if (!visible || el.dataset.mode === 'waking') return
      const sleeping = el.dataset.mode === 'sleeping'
      if (!sleeping && !style.reactions) return
      if (!desktop) animator.click(performance.now())
      void interactMika(sleeping ? 'touch' : 'click')
    }
    const unsubscribe = useApp.subscribe((s, prev) => {
      if (s.style.followEyes !== prev.style.followEyes) track(false)
      if (
        s.behavior !== prev.behavior ||
        s.visible !== prev.visible ||
        s.mikaQuietSince !== prev.mikaQuietSince ||
        s.reduced !== prev.reduced ||
        s.style !== prev.style ||
        s.player.playing !== prev.player.playing ||
        s.player.loading !== prev.player.loading ||
        s.player.error !== prev.player.error ||
        s.player.songs[s.player.index]?.id !== prev.player.songs[prev.player.index]?.id
      )
        refresh()
    })
    refresh()
    return () => {
      track(false)
      cancel()
      unsubscribe()
    }
  }, [])
  return (
    <button
      ref={ref}
      className="mascot"
      aria-label="Mika"
      title={companionWindow ? undefined : 'Mika'}
      onClick={() => click.current()}
      dangerouslySetInnerHTML={drawing}
    />
  )
}
