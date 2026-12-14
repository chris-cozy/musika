import { useLayoutEffect, useRef } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { companionWindow, desktop, get, interactMika, spectrum, spectrumAt, useApp } from '../store'
import { Animator, bass } from './motion'
import { Gaze, type Cursor } from './gaze'
import { rig } from './rig'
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
    const gaze = new Gaze()
    const draw = rig(el)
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
    }
    function leave() {
      local = false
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
        if (companionWindow && desktop) void nearby(generation)
      } else {
        window.removeEventListener('pointermove', move)
        document.documentElement.removeEventListener('pointerleave', leave)
        window.removeEventListener('blur', leave)
        clearTimeout(cursorTimer)
        pointer = null
        local = false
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
      const { style, visible, player, reduced, mikaQuietSince } = get()
      if (!visible || document.hidden) return
      if (now - last < 30) {
        schedule()
        return
      }
      last = now
      const playing = player.playing && !player.error
      const result = animator.frame(now, {
        ...style,
        playing,
        quietSince: mikaQuietSince,
        loading: player.loading,
        reduced,
        energy: style.reactive && playing && !player.loading ? bass(spectrum, now - spectrumAt) : 0,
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
      track(moving && style.followEyes && !sleeping)
      draw(tracking ? gaze.track(result, now, pointer, face) : result)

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
          result.mode === 'clicked' ||
          result.mode === 'waking' ||
          result.phones > 0 ||
          gaze.settling)
      ) {
        schedule()
      } else if (result.mode === 'clicked') {
        timer = window.setTimeout(refresh, Math.max(1, animator.reactionEnd - now + 1))
      } else if (!player.loading && Number.isFinite(animator.sleepAt)) {
        timer = window.setTimeout(refresh, Math.max(1, animator.sleepAt - now + 1))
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
      animator.click(performance.now())
      interactMika()
    }
    const unsubscribe = useApp.subscribe((s, prev) => {
      if (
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
