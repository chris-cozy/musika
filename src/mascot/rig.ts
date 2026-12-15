import type { Frame } from './motion'
import { bindFingers } from './fingers'
const num = (v: number, precision = 100) => String(Math.round(v * precision) / precision)
const shift = (x: number, y: number) => 'translate(' + num(x) + ' ' + num(y) + ')'
const rotate = (angle: number, x: number, y: number) =>
  'rotate(' + num(angle) + ' ' + x + ' ' + y + ')'
const scale = (x: number, y: number, cx: number, cy: number, precision = 100) =>
  shift(cx, cy) + ' scale(' + num(x, precision) + ' ' + num(y, precision) + ') ' + shift(-cx, -cy)

// Positions are local to the shoulders. Both sides use the same coordinates,
// mirrored for her left arm. The two independent targets follow head rotation.
type Point = { x: number; y: number }
function around(p: Point, center: Point, angle: number): Point {
  const theta = (angle * Math.PI) / 180
  const x = p.x - center.x,
    y = p.y - center.y
  return {
    x: center.x + x * Math.cos(theta) - y * Math.sin(theta),
    y: center.y + x * Math.sin(theta) + y * Math.cos(theta),
  }
}
function ease(t: number) {
  const u = Math.max(0, Math.min(1, t))
  return u * u * (3 - 2 * u)
}
// Local edges in all raised hand paths meet this radius at y = wrist + 2.
export const wristRadius = 12
const pt = (x: number, y: number) => num(x) + ' ' + num(y)

// The lash tips, upper edge and returning lower edge form one silhouette.
// Move the outer corner with the arc so the lashes follow smiles and eye rubs.
function closedLid(bend: number) {
  const corner = 150 + 0.14 * bend
  const tip = pt(103.3, corner - 2.8)
  return (
    `M${tip}Q${pt(105.2, corner - 1)} ${pt(108.1, corner - 1.2)}` +
    `Q${pt(106.5, corner - 2.4)} ${pt(106.1, corner - 4.5)}` +
    `Q${pt(108.1, corner - 2.4)} ${pt(111, 148.4 + 0.39 * bend)}` +
    `C${pt(120, 147.8 + bend)} ${pt(135, 148 + 0.9 * bend)} 144.3 150` +
    'Q145.3 150.8 144 151.1' +
    `C${pt(132, 152 + bend)} ${pt(119, 152.1 + bend)} ${pt(109, 151.6 + 0.24 * bend)}` +
    `C${pt(106, 151.45 + 0.012 * bend)} ${pt(104.4, corner - 0.5)} ${tip}Z`
  )
}

// Keep the crease tapered at both corners and soften the bow as Mika smiles.
function lipLine(smile: number, pout: number) {
  const grin = Math.max(0, smile)
  const width = 8.8 + 4.3 * grin - 2.1 * pout
  const corner = -0.65 - 3.85 * smile + 2 * pout
  const edge = corner * 0.59
  const bow = -0.82 + 0.2 * grin - 2.4 * pout
  const inner = 3 + 2 * grin
  return (
    `M${pt(-width, corner)}C${pt(-width + 1.7, edge - 1)} ${pt(-inner, bow)} 0 -0.62` +
    `C${pt(inner, bow)} ${pt(width - 1.7, edge - 1)} ${pt(width, corner)}` +
    `C${pt(width - 1.7, edge + 1.55)} ${pt(inner, bow + 1.56)} 0 0.94` +
    `C${pt(-inner, bow + 1.56)} ${pt(-width + 1.7, edge + 1.55)} ${pt(-width, corner)}Z`
  )
}

// One reversible path, in head coordinates. The band tips forward at chest
// height, opens as it clears the hair, then settles before the fingers release.
function headset(phase: number, neck = false, stow = 0) {
  if (neck) {
    const lower = 1 - ease((phase - 0.25) / 0.43)
    const inward = 1 - ease((phase - 0.24) / 0.26)
    const away = ease((stow - 0.27) / 0.49)
    const extension = 7 * (lower - inward) - 48 * inward + 23 * away
    const bandY = 113 * lower + 174 * away
    return {
      extension,
      bandY,
      spread: 1 + extension / 102,
      bandHeight: 1 - 0.86 * lower,
      collar: inward,
      cupAngle: -19 * inward * (1 - away),
      behind: (1 - ease((phase - 0.59) / 0.085)) * (1 - ease((stow - 0.27) / 0.14)),
    }
  }
  const pickup = ease((phase - 0.035) / 0.19)
  const lift = ease((phase - 0.33) / 0.22)
  const settle = ease((phase - 0.55) / 0.13)
  const upright = ease((phase - 0.32) / 0.2)
  const clearance = 12 * (lift - settle)
  // At +285 the entire set is below the portrait. At +127 the rim clears her chin.
  const bandY = 158 * (1 - pickup) + 127 * (1 - lift) - clearance
  const extension = -20 * (1 - upright) + 7 * (upright - settle)
  // The rails pivot at x = 58 and 262. Only the arch changes shape.
  const spread = 1 + extension / 102
  const bandHeight = 1 - 0.82 * (1 - upright) - clearance / 130
  return { bandY, extension, spread, bandHeight, collar: 0, cupAngle: 0, behind: 0 }
}

// Only one pair of arms is ever in front of the torso. Withdraw one wrist
// below the crop before the next gesture starts, including on interrupted clicks.
export function gestures(q: Frame) {
  // Pick up below the crop and keep both wrists locked until the cups are seated.
  const travel = q.neck
    ? q.stow
      ? Math.min(1, q.stow / 0.26, (1 - q.stow) / 0.18)
      : Math.min(1, q.phones / 0.24, (1 - q.phones) / 0.3)
    : Math.min(1, q.phones / 0.075, (1 - q.phones) / 0.3)
  // Keep a single pair of forearms through interrupted and blended poses.
  // The stronger gesture takes over only as the other wrist leaves the crop.
  const rubbing = Math.max(q.rubR, q.rubL)
  const covering = Math.max(q.coverR, q.coverL)
  const adjusting = Math.max(q.adjustL, q.adjustR)
  const occupied = Math.max(q.fold, q.chin, rubbing, covering, adjusting)
  const release = 0.4 * occupied
  const reach = ease((travel - release) / (1 - release))
  const remaining = (weight: number, other: number) => {
    const n = weight - other - travel / 0.4
    return n < 0.001 ? 0 : n
  }
  const support = remaining(q.chin, Math.max(q.fold, rubbing, covering, adjusting))
  const fold = remaining(q.fold, Math.max(q.chin, rubbing, covering, adjusting))
  const rub = remaining(rubbing, Math.max(q.fold, q.chin, covering, adjusting))
  const cover = remaining(covering, Math.max(q.fold, q.chin, rubbing, adjusting))
  const adjust = remaining(adjusting, Math.max(q.fold, q.chin, covering, rubbing))
  return { reach, support, fold, rub, cover, adjust }
}
export function skeleton(q: Frame) {
  const { reach, support, fold, rub, cover, adjust } = gestures(q)
  const y = Math.max(-6, Math.min(13, q.y))
  const tilt = 0.82 * q.tilt
  const turn = q.turn * 0.8
  const shoulderTilt = tilt * 0.18
  const { spread, extension, bandY, bandHeight, collar, cupAngle, behind } = headset(
    q.phones,
    q.neck,
    q.stow,
  )
  const lift = (q.shoulders - 2.4 * q.inhale) * 0.55 - 4 * reach * ease(1 - bandY / 230) - 2 * fold
  function atHead(target: Point, mirror: boolean) {
    const p = around(
      { x: mirror ? 320 - target.x : target.x, y: target.y },
      { x: 160, y: 211 },
      tilt,
    )
    const local = around(
      { x: p.x + q.x * 0.6, y: p.y + y * 0.62 - lift },
      { x: 160, y: 258 },
      -shoulderTilt,
    )
    return { x: mirror ? 320 - local.x : local.x, y: local.y }
  }
  // In shoulder space the collar is stationary. The cups and each wrist
  // share a pivot as the headset transfers between the head and collar.
  const pivot = atHead({ x: 160, y: 211 }, false)
  const phoneX = (pivot.x - 160) * (1 - collar)
  const phoneY = (pivot.y - 211) * (1 - collar)
  const phoneTilt = (tilt - shoulderTilt) * (1 - collar)
  function arm(mirror: boolean) {
    const cheek = support > 0 && !mirror
    const direction = mirror ? -1 : 1
    const rubWeight = Math.min(rub, mirror ? q.rubL : q.rubR)
    const coverWeight = Math.min(cover, mirror ? q.coverL : q.coverR)
    const rubbing = rubWeight > 0
    const covering = coverWeight > 0
    const cupped = covering && q.cupped > 0.5 * coverWeight
    // One hand trails the other a little on release. Both stay locked in transit.
    const hand =
      adjust > 0
        ? Math.min(adjust, mirror ? q.adjustL : q.adjustR)
        : mirror
          ? reach + 0.42 * reach * (1 - reach)
          : reach
    const amount = cheek ? support : rubbing ? rubWeight : covering ? coverWeight : hand
    // Keep the forearm long as the wrists converge below her chin.
    const tuck = collar * hand
    const elbow = {
      x:
        74 +
        57 * tuck +
        (cheek ? 10 : covering ? (cupped ? 1 : 17) : rubbing ? -13 : -33) * amount +
        (mirror ? 2 : -2) * fold,
      y: 403 + 63 * tuck - (rubbing ? 34 : 23) * amount - (mirror ? 40 : 52) * fold,
    }
    const grip = q.neck ? 0 : ease((bandY - 15) / 100)
    // Slide only the occupied cup along its rail and move the wrist with it.
    const nudge = q.nudge * Math.min(adjust, mirror ? q.adjustL : q.adjustR)
    let aim = cheek
      ? { x: 109 + turn * 0.2, y: 250 }
      : { x: 44 - extension - 6 * grip, y: 210 + bandY + 10 * grip + nudge }
    let bend = 0
    if (rubbing || covering) {
      // Solve the wrist from a point on the hand, in the rotating face's
      // coordinates. A little wrist rotation follows each knuckle stroke.
      const sweep = mirror ? q.sweepL : q.sweepR
      const roll = mirror ? q.rollL : q.rollR
      bend = rubbing ? 13 + 4.3 * sweep + 2 * roll : q.coverAngle / Math.max(q.coverR, q.coverL)
      const contact = rubbing
        ? { x: 124 + direction * turn + 5.6 * sweep, y: 154 + y * 0.3 + 2.1 * roll }
        : { x: 160 + direction * turn * 1.26, y: 202 + y * 0.3 + 3.2 * q.yawn }
      const offset = around(
        rubbing ? { x: 14, y: -64 } : cupped ? { x: 11, y: -64 } : { x: 2, y: -71 },
        { x: 0, y: 0 },
        bend,
      )
      aim = { x: contact.x - offset.x, y: contact.y - offset.y }
    }
    const holding = hand > 0 && !rubbing && !covering && !cheek
    if (holding) aim = around(aim, { x: 58 - extension, y: 122 + bandY }, cupAngle)
    const target = holding
      ? around(aim, { x: 160, y: 211 }, phoneTilt * direction)
      : atHead(aim, mirror)
    if (holding) {
      target.x += direction * phoneX
      target.y += phoneY
    }
    // Clear the cups outwards before letting the hands drop back inwards.
    const withdraw = cheek ? 21 : covering ? -14 : rubbing ? -16 : 28 - 72 * amount
    const wrist = {
      x: target.x + withdraw * (1 - amount),
      y: target.y * amount + (cheek ? 477 : 458) * (1 - amount),
    }
    const relax = cheek ? 9 : rubbing || covering ? 12 : 12 - 52 * amount
    const angle =
      amount *
        (holding ? phoneTilt * direction + cupAngle : (tilt - shoulderTilt) * direction + bend) +
      relax * (1 - amount)
    return { amount, cheek, rubbing, covering, cupped, elbow, wrist, angle, nudge }
  }
  return {
    reach,
    support,
    fold,
    tilt,
    turn,
    y,
    shoulderTilt,
    lift,
    spread,
    extension,
    bandY,
    bandHeight,
    phoneX,
    phoneY,
    phoneTilt,
    cupAngle,
    behind,
    right: arm(false),
    left: arm(true),
  }
}

export function rig(root: HTMLElement) {
  const parts = new Map(
    Array.from(root.querySelectorAll<SVGElement>('[data-part]'), (el) => [el.dataset.part!, el]),
  )
  function attr(name: string, key: string, value: string) {
    const node = parts.get(name)!
    if (node.getAttribute(key) !== value) node.setAttribute(key, value)
  }
  const move = (name: string, value: string) => attr(name, 'transform', value)
  const curl = bindFingers(parts)
  const fade = (name: string, n: number) => attr(name, 'opacity', num(Math.max(0, Math.min(n, 1))))
  function drawArm(side: 'R' | 'L', arm: ReturnType<typeof skeleton>['right']) {
    const { elbow: e, wrist: w, angle, amount } = arm
    const dressed = root.dataset.outfit === 'hoodie' || root.dataset.outfit === 'knit'
    const easeWidth = dressed ? 6 : 0
    // Both segments share the elbow; the deltoid keeps its shoulder tangent.
    const outward = (74 - e.x) / 33
    const inner = pt(84 - 12 * outward, 306)
    attr(
      'upper' + side,
      'd',
      'M69 241C41 245 ' +
        pt(30 - 4 * outward - easeWidth, 262) +
        ' ' +
        pt(35 - 7 * outward - easeWidth, 295) +
        'Q' +
        pt(39 - 15 * outward - easeWidth, 326) +
        ' ' +
        pt(e.x - 23, e.y) +
        'Q' +
        pt(e.x, e.y + 22) +
        ' ' +
        pt(e.x + 23, e.y) +
        'Q' +
        inner +
        ' 79 276',
    )
    attr(
      'inner' + side,
      'd',
      'M79 276Q' +
        pt(76 - 16 * outward, 316) +
        ' ' +
        pt(e.x + 15, e.y - 5) +
        'L' +
        pt(e.x + 23, e.y) +
        'Q' +
        inner +
        ' 79 276',
    )
    fade('raised' + side, amount > 0 ? 1 : 0)
    fade('grip' + side, amount <= 0 || arm.cheek || arm.rubbing || arm.covering ? 0 : 1)
    fade('rub' + side, arm.rubbing ? 1 : 0)
    fade('cover' + side, arm.covering && !arm.cupped ? 1 : 0)
    fade('cup' + side, arm.cupped ? 1 : 0)
    fade('cupShadow' + side, arm.cupped ? 0.16 * ease((amount - 0.92) / 0.08) : 0)
    fade('rubShadow' + side, arm.rubbing ? 0.2 * ease((amount - 0.9) / 0.1) : 0)
    fade(
      'coverShadow' + side,
      arm.covering && !arm.cupped ? 0.16 * ease((amount - 0.92) / 0.08) : 0,
    )
    if (amount <= 0) return
    if (arm.cheek) curl('support', '', amount)
    else if (arm.rubbing) curl('rub', side, amount)
    else if (arm.covering) curl(arm.cupped ? 'cup' : 'cover', side, amount)
    else curl('grip', side, amount)
    const wristPoint = (offset: number) => around({ x: w.x + offset, y: w.y + 2 }, w, angle)
    const wr = wristPoint(-wristRadius)
    const wl = wristPoint(wristRadius)
    const tangent = (p: Point) => {
      const a = (angle * Math.PI) / 180
      const length = Math.min(27, Math.max(0, (e.y - w.y) * 0.186))
      return pt(p.x - Math.sin(a) * length, p.y + Math.cos(a) * length)
    }
    const left = pt(wr.x, wr.y),
      right = pt(wl.x, wl.y)
    attr(
      'fore' + side + 'Join',
      'd',
      'M' + left + 'L' + pt(w.x, w.y - 7) + 'L' + right + 'L' + pt(w.x, w.y + 7) + 'Z',
    )
    // The forearm widens below the wrist then tapers into the elbow.
    // Bézier tangents at the wrist are shared with the heel of the hand.
    const dx = e.x - w.x,
      dy = e.y - w.y
    const along = (offset: number, t: number) => pt(w.x + dx * t + offset, w.y + dy * t)
    if (dressed) {
      // Meet the ribbed cuff in wrist space and taper to the same elbow
      // as the upper sleeve, even when the forearm crosses the torso.
      const cuff = (x: number, y: number) => {
        const p = around({ x: w.x + x, y: w.y + y }, w, angle)
        return pt(p.x, p.y)
      }
      attr(
        'sleeve' + side,
        'd',
        'M' +
          cuff(-16, 20) +
          'C' +
          cuff(-24, 31) +
          ' ' +
          along(-32, 0.64) +
          ' ' +
          pt(e.x - 24, e.y) +
          'Q' +
          pt(e.x, e.y + 28) +
          ' ' +
          pt(e.x + 24, e.y) +
          'C' +
          along(32, 0.64) +
          ' ' +
          cuff(24, 31) +
          ' ' +
          cuff(16, 20) +
          'Z',
      )
    }
    attr(
      'fore' + side,
      'd',
      'M' +
        left +
        'C' +
        tangent(wr) +
        ' ' +
        along(-26.4, 0.69) +
        ' ' +
        pt(e.x - 23, e.y) +
        'Q' +
        pt(e.x, e.y + 25) +
        ' ' +
        pt(e.x + 23, e.y) +
        'C' +
        along(24.6, 0.69) +
        ' ' +
        tangent(wl) +
        ' ' +
        right,
    )
    // Inset the shadow by half the outline width. Match both of the hand
    // shadow's vertical tangents after rotation, even in the middle of a reach.
    const outerShadow = wristPoint(-wristRadius + 0.6)
    const innerShadow = wristPoint(-wristRadius + 4.5)
    attr(
      'shade' + side,
      'd',
      'M' +
        pt(outerShadow.x, outerShadow.y) +
        'C' +
        tangent(outerShadow) +
        ' ' +
        along(-25.8, 0.69) +
        ' ' +
        pt(e.x - 22.4, e.y) +
        'C' +
        along(-17.2, 0.71) +
        ' ' +
        tangent(innerShadow) +
        ' ' +
        pt(innerShadow.x, innerShadow.y) +
        'Z',
    )
    attr(
      'shine' + side,
      'd',
      'M' +
        along(-4, 0.14) +
        'Q' +
        along(-12, 0.57) +
        ' ' +
        along(-9, 0.72) +
        'Q' +
        along(-8, 0.58) +
        ' ' +
        along(-4, 0.5) +
        'L' +
        along(-5, 0.53) +
        'Z',
    )
    move('wrist' + side, shift(w.x, w.y) + rotate(angle, 0, 0))
  }
  return (q: Frame) => {
    root.dataset.mode = q.mode
    if (root.dataset.reaction !== (q.reaction ?? '')) root.dataset.reaction = q.reaction ?? ''
    root.dataset.variation = String(q.variant)
    const position =
      q.phones === 1
        ? 'worn'
        : q.phones > 0 || (q.neck && q.stow)
          ? 'moving'
          : q.neck
            ? 'neck'
            : 'away'
    if (root.dataset.headset !== position) root.dataset.headset = position

    const {
      right,
      left,
      support,
      fold,
      tilt,
      turn,
      y,
      shoulderTilt,
      lift,
      spread,
      extension,
      bandY,
      bandHeight,
      phoneX,
      phoneY,
      phoneTilt,
      cupAngle,
      behind,
    } = skeleton(q)
    const shoulders = shift(0, lift) + rotate(shoulderTilt, 160, 258)
    move('body', shift(q.x * 0.4, y * 0.38))
    move('torso', shoulders)
    move('arms', shoulders)
    move('clavicles', shift(0, -1.1 * q.inhale))
    move('clothing', scale(1 + 0.009 * q.inhale, 1 - 0.016 * q.inhale, 160, 244, 1000))
    move('head', shift(q.x * 0.6, y * 0.62) + rotate(tilt, 160, 211))
    move('back', rotate(-tilt * 0.12 + q.hair * 0.28, 160, 77))
    move('face', shift(turn * 0.25, 0) + scale(1 + 0.046 * q.puff, 1, 160, 148))
    move('features', shift(turn, y * 0.3) + scale(1 - Math.abs(turn) * 0.003, 1, 160, 147))
    const ask = q.curious * (q.look < 0 ? -1 : 1)
    move('browL', shift(0, q.brow * 0.51 - 3 * ask) + rotate(q.brow * 1.2 - 4 * ask, 123, 120))
    move('browR', shift(0, q.brow * 0.51 + 3 * ask) + rotate(-q.brow * 1.2 - 4 * ask, 197, 120))
    fade('blushing', q.blush)
    fade('puffed', q.puff)
    // Narrow the opening before the lash line bends, so the iris never
    // shows through a smiling or sleeping lid during a slow blink.
    const closing = ease((q.shut - 0.52) / 0.26)
    const tension = Math.min(1, q.frown * 0.65 + q.puff * 0.7)
    const aperture = 1 + 0.13 * q.surprise - 0.22 * tension - 0.09 * q.happy
    const opening = Math.max(0.04, (1 - q.shut) * (1 - closing) * aperture)
    // Rotate each lash with the matching clip. Keep the pupils round behind it.
    for (const side of ['L', 'R']) {
      const left = side === 'L'
      const lift = (left ? 1 : -1) * ask * (1 - q.shut)
      const angle = 6.2 * tension - 3.4 * q.happy - 3.2 * lift
      const shape =
        (left ? '' : 'translate(320 0) scale(-1 1)') +
        rotate(angle, 125, 150) +
        scale(1, 1 + 0.09 * lift, 125, 150)
      move('lash' + side, shape)
      move('iris' + side, shape)
    }
    fade('eyes', 1 - ease((q.shut - 0.66) / 0.07))
    move('eyes', scale(1, opening, 160, 150))
    // During the slow peek the lids slide across round irises.
    move('irisSize', scale(1, 1 / Math.max(0.25, opening), 160, 150))
    move('pupils', shift(q.look * 1.25, q.up))
    const closed = ease((q.shut - 0.6) / 0.13)
    fade('shut', closed)
    if (closed > 0) {
      const arc = ease((q.shut - 0.73) / 0.27)
      const bend = 8 - 16 * q.happy
      attr('lidL', 'd', closedLid(arc * (bend - 2.7 * q.rubR + 1.65 * q.rollR)))
      attr('lidR', 'd', closedLid(arc * (bend - 2.7 * q.rubL + 1.65 * q.rollL)))
    }
    move('mouth', shift(turn * 0.26, q.puff * 1.5))
    const pout = ease(q.puff)
    const smile = (q.happy - q.frown) * (1 - pout)
    move('closedMouth', shift(160, 197.5 + 1.55 * smile))
    const lipWidth = 1 + 0.2 * smile - 0.14 * pout
    const lipHeight = 1 - 0.06 * smile + 0.13 * pout
    move('lowerLip', `scale(${num(lipWidth)} ${num(lipHeight)})`)
    attr('lip', 'd', lipLine(smile, pout))
    // Close the lips if a click or playback interrupts a covered yawn.
    const palm = right.covering ? right.amount : left.covering ? left.amount : 0
    const yawn = q.yawn * ease((palm - 0.89) / 0.1)
    const open =
      Math.max(q.surprise, q.delight) *
      (1 - q.puff) *
      (1 - yawn) *
      (1 - Math.max(right.amount, left.amount))
    const grin = q.delight
    const width = 4 + 7 * grin
    const lipY = 197 - 2.6 * grin
    fade('openLip', open * 2)
    if (open > 0) {
      const start = pt(160 - width, lipY),
        end = pt(160 + width, lipY)
      attr(
        'openLine',
        'd',
        'M' +
          start +
          'Q' +
          pt(160, 188 + 10 * grin) +
          ' ' +
          end +
          'C' +
          pt(160 + width, 207) +
          ' ' +
          pt(160 - width, 207) +
          ' ' +
          start +
          'Z',
      )
      attr(
        'tongue',
        'd',
        'M' +
          pt(160 - width * 0.62, 202) +
          'Q160 199 ' +
          pt(160 + width * 0.62, 202) +
          'Q160 206 ' +
          pt(160 - width * 0.62, 202),
      )
      move('openLip', scale(0.85 + 0.15 * open, open, 160, 197.5))
    }
    fade('closedMouth', 1 - Math.max(yawn, open) * 3)
    fade('yawn', yawn * 2)
    move('yawn', scale(0.7 + yawn * 0.3, yawn, 160, 197))
    move('hair', shift(turn * 0.37, y * 0.12))
    move('tuft', rotate(q.hair * 0.9, 160, 30))
    move('fringeL', rotate(q.locks?.fringeL ?? 0, 123, 79))
    move('fringeR', rotate(q.locks?.fringeR ?? 0, 173, 77))
    move('sideL', rotate(q.locks?.sideL ?? 0, 94, 157))
    move('sideR', rotate(q.locks?.sideR ?? 0, 227, 166))
    move('napeL', rotate(q.locks?.napeL ?? 0, 61, 159))
    move('napeR', rotate(q.locks?.napeR ?? 0, 259, 157))
    move('leftLock', rotate(-tilt * 0.18 + q.hair * 0.72 + q.bounce * 0.22, 86, 84))
    move('rightLock', rotate(-tilt * 0.18 + q.hair * 0.72 - q.bounce * 0.22, 234, 84))
    const anchor = shoulders + shift(phoneX, phoneY) + rotate(phoneTilt, 160, 211)
    move('phoneAnchor', anchor)
    fade('phones', q.phones > 0 || q.neck ? 1 : 0)
    fade('rearBand', behind)
    fade('phoneBand', 1 - behind)
    move('phones', shift(0, bandY))
    // Only the arch flexes. Translate the cups with the hands so both
    // cushions stay parallel to the temples as they settle over the ears.
    move('phoneBand', scale(spread, bandHeight, 160, 122, 10000))
    // Keep the near edge of the tilted headband thick as the arch foreshortens.
    const rim = q.neck
      ? q.stow
        ? 1 - behind
        : 0
      : q.phones > 0
        ? ease((0.78 - bandHeight) / 0.44)
        : 0
    fade('phoneRim', rim)
    if (rim > 0 || behind > 0) {
      move('rearBand', anchor + shift(0, bandY) + scale(spread, 1, 160, 122, 10000))
      const top = num(122 - 108 * bandHeight)
      const side = num(122 - 82 * bandHeight)
      attr('phoneCurve', 'd', `M58 122C58 ${side} 97 ${top} 160 ${top}S262 ${side} 262 122`)
      move('phoneRim', scale(spread, 1, 160, 122, 10000))
    }
    move('phoneR', shift(-extension, right.nudge) + (cupAngle ? rotate(cupAngle, 58, 122) : ''))
    move('phoneL', shift(extension, left.nudge) + (cupAngle ? rotate(-cupAngle, 262, 122) : ''))
    drawArm('R', right)
    drawArm('L', left)
    fade('support', support > 0 ? 1 : 0)
    fade('cheekContact', 0.17 * ease((support - 0.96) / 0.04))
    fade('supportThumb', support > 0 && support < 0.97 ? 1 : 0)
    move('supportThumb', scale(1, 1 - 0.94 * ease((support - 0.77) / 0.2), 0, -37))
    fade('folded', fold > 0 ? 1 : 0)
    if (fold > 0) curl('foldHand', '', fold)
    move(
      'foldNear',
      shift(right.elbow.x - 72, right.elbow.y - 351) + rotate(57 * (1 - fold), 72, 351),
    )
    move(
      'foldFar',
      shift(76 - left.elbow.x, left.elbow.y - 363) + rotate(-56 * (1 - fold), 244, 363),
    )
    move('effects', shift(0, q.hair * 1.35))
    fade('annoyed', q.annoyed)
    fade('sleep', q.sleep)
    fade('dream', q.dream)
    if (q.dream > 0) {
      move('moon', shift(0, -2.4 * q.drift) + rotate(5 * q.drift, 54, 41))
      move('zSmall', shift(1.5 * q.drift, 4 * q.drift))
      move('zLarge', shift(-1.3 * q.drift, -3.5 * q.drift))
      fade('zSmall', 0.8 + 0.16 * q.drift)
      fade('zLarge', 0.8 - 0.16 * q.drift)
    }
    fade('wakeLight', q.glimmer)
    if (q.glimmer > 0)
      move('wakeLight', scale(0.79 + 0.25 * q.glimmer, 0.72 + 0.32 * q.glimmer, 160, 141))
    fade('fluster', q.fluster)
  }
}
