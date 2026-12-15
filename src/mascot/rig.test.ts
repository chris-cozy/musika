import { it, expect } from 'vitest'
import { gestures, skeleton, rig, wristRadius } from './rig'
import { type Frame, pose, wakeDuration } from './motion'
import source from './musika.svg?raw'

const neutral: Frame = {
  ...pose({ mode: 'idle', variant: 0, start: 0, end: 5000 }, 0, 1, 0, 0),
  phones: 0,
  mode: 'idle',
  variant: 0,
}

// Inspect the attributes applied to the actual named SVG layers without a browser.
function fixture() {
  const nodes = new Map(
    Array.from(source.matchAll(/data-part="([^"]+)"/g), ([, part]) => {
      const attrs = new Map<string, string>()
      return [
        part,
        {
          dataset: { part },
          getAttribute: (key: string) => attrs.get(key),
          setAttribute: (key: string, v: string) => attrs.set(key, v),
        },
      ] as const
    }),
  )
  const draw = rig({
    querySelectorAll: () => [...nodes.values()],
    dataset: {},
  } as unknown as HTMLElement)
  const read = (part: string, attr = 'd') => nodes.get(part)!.getAttribute(attr)!
  return { draw, read }
}
it('gives an interrupted arm gesture exclusive ownership of each hand', () => {
  for (let i = 0; i <= 100; i++) {
    for (const [fold, chin] of [
      [1, 0],
      [0, 1],
      [0.6, 0.4],
      [0.4, 0.6],
      [0, 0],
    ]) {
      const arm = gestures({ ...neutral, phones: i / 100, fold, chin })
      expect(Object.values(arm).filter((v) => v > 0).length).toBeLessThanOrEqual(1)
      expect(Object.values(arm).every((v) => Number.isFinite(v) && v >= 0 && v <= 1)).toBe(true)
    }
  }
  expect(gestures({ ...neutral, fold: 1 }).fold).toBe(1)
  expect(gestures({ ...neutral, chin: 1, phones: 1 }).support).toBe(1)
  expect(gestures({ ...neutral, fold: 1, phones: 0.5 }).reach).toBe(1)
})
it('places both mirrored grips on the moving headset, and the single supporting hand at the jaw', () => {
  for (const tilt of [-14, 0, 14]) {
    for (const cheek of [false, true]) {
      const frame = {
        ...neutral,
        tilt,
        x: 6,
        y: 9,
        shoulders: -5,
        phones: cheek ? 0 : 0.5,
        chin: cheek ? 1 : 0,
      }
      const s = skeleton(frame)
      expect(s.right.amount).toBe(1)
      expect(s.left.amount).toBe(cheek ? 0 : 1)
      for (const side of ['left', 'right'] as const) {
        if (!s[side].amount) continue
        const w = s[side].wrist
        // Transform back from shoulder space to check the head-space contact.
        const a = (s.shoulderTilt * Math.PI) / 180,
          b = (s.tilt * Math.PI) / 180
        const x = side === 'left' ? 160 - w.x : w.x - 160
        const y = w.y - 258
        const px = Math.cos(a) * x - Math.sin(a) * y - frame.x * 0.6
        const py = Math.sin(a) * x + Math.cos(a) * y + 258 + s.lift - 211 - frame.y * 0.62
        const localX = Math.cos(b) * px + Math.sin(b) * py
        const localY = -Math.sin(b) * px + Math.cos(b) * py + 211
        expect(localX).toBeCloseTo(
          cheek ? -51 : (side === 'left' ? 1 : -1) * (116 + 102 * (s.spread - 1)),
          5,
        )
        expect(localY).toBeCloseTo(cheek ? 250 : 210 + s.bandY, 5)
      }
    }
  }
})
it('carries an opaque headset with both hands from below the crop to the temples', () => {
  const { draw, read } = fixture()
  draw(neutral)
  expect(read('phones', 'opacity')).toBe('0')
  for (let i = 8; i <= 70; i++) {
    // An interrupted pout must yield both hands to the headset.
    const frame = { ...neutral, phones: i / 100, fold: 1 }
    draw(frame)
    const s = skeleton(frame)
    expect(read('phones', 'opacity')).toBe('1')
    expect(read('folded', 'opacity')).toBe('0')
    if (i === 8) expect(s.bandY + 122 - 108 * s.bandHeight - 8.5).toBeGreaterThan(352)
    if (i === 26) expect(read('phoneRim', 'opacity')).toBe('1')
    for (const [id, arm] of [
      ['R', s.right],
      ['L', s.left],
    ] as const) {
      expect(read('grip' + id, 'opacity')).toBe('1')
      expect(arm.amount).toBe(1)
      // The middle fingertip at (+36, -85) stays on the cup as the wrist adjusts.
      const x = arm.wrist.x + 36 + s.extension
      const y = arm.wrist.y + s.lift - s.bandY - 85
      expect(x).toBeGreaterThanOrEqual(70)
      expect(x).toBeLessThanOrEqual(81)
      expect(y).toBeGreaterThanOrEqual(120)
      expect(y).toBeLessThanOrEqual(140)
    }
  }
  draw({ ...neutral, phones: 1 })
  expect(read('phoneRim', 'opacity')).toBe('0')
  for (const side of ['L', 'R']) expect(read('raised' + side, 'opacity')).toBe('0')
})

it('anchors resting cups to shoulders and keeps both wrists on the rotating hinges', () => {
  for (const tilt of [-14, 0, 14]) {
    for (let i = -70; i <= 100; i++) {
      const q = {
        ...neutral,
        tilt,
        x: 5,
        neck: true,
        phones: Math.max(0, i / 100),
        stow: Math.max(0, -i / 100),
      }
      const s = skeleton(q)
      if (!i) {
        for (const value of [s.reach, s.phoneTilt, s.phoneX, s.phoneY]) expect(value).toBeCloseTo(0)
      }
      if (s.reach !== 1) continue
      for (const sign of [-1, 1]) {
        const hand = sign === 1 ? s.right : s.left
        const a = (hand.angle * Math.PI) / 180
        const b = (sign * s.phoneTilt * Math.PI) / 180
        const dx = -102 - s.extension,
          dy = s.bandY - 89
        expect(hand.wrist.x + 14 * Math.cos(a) + 88 * Math.sin(a)).toBeCloseTo(
          160 + sign * s.phoneX + dx * Math.cos(b) - dy * Math.sin(b),
        )
        expect(hand.wrist.y + 14 * Math.sin(a) - 88 * Math.cos(a)).toBeCloseTo(
          211 + s.phoneY + dy * Math.cos(b) + dx * Math.sin(b),
        )
      }
    }
  }
})
it('keeps rigid cups aligned with the flexing band through the entire lift', () => {
  const { draw, read } = fixture()
  for (let i = 0; i <= 80; i++) {
    draw({ ...neutral, phones: i / 80 })
    const band = read('phoneBand', 'transform')
    const [sx, sy] = band
      .match(/scale\(([^)]+)\)/)![1]
      .split(' ')
      .map(Number)
    const lift = Number(read('phones', 'transform').match(/translate\(0 ([^)]+)\)/)![1])
    // The crown at y=9 stays inside the crop even at the maximum 6-unit head lift.
    expect(122 + (9 - 122) * sy + lift - 6).toBeGreaterThan(1)
    for (const [side, hinge] of [
      ['R', 58],
      ['L', 262],
    ] as const) {
      const offset = read('phone' + side, 'transform')
      expect(offset).toMatch(/^translate\([-\d.]+ 0\)$/)
      const edge = hinge + Number(offset.slice(10).split(' ')[0])
      expect(Math.abs(edge - (160 + (hinge - 160) * sx))).toBeLessThan(0.02)
    }
  }
})

it('keeps the seated cushions fixed to the head through a nod, a tilt and a still pose', () => {
  const { draw, read } = fixture()
  const scene = { mode: 'listening', variant: 1, start: 0, end: 5000 } as const
  const headPoses = new Set<string>()
  for (const still of [false, true]) {
    for (const t of [800, 1450, 2100]) {
      draw({
        ...pose(scene, t, 1, 0.8, 0, still),
        mode: scene.mode,
        variant: scene.variant,
        phones: 1,
      })
      headPoses.add(read('head', 'transform'))
      for (const part of ['phones', 'phoneR', 'phoneL']) {
        expect(read(part, 'transform')).toBe('translate(0 0)')
      }
    }
  }
  expect(headPoses.size).toBeGreaterThan(1)
})

it('shares the elbow anchor from the shoulder through the forearm and joins both wrist edges', () => {
  const { draw, read } = fixture()
  const frames = [
    ...[0, 1, 2, 3].flatMap((v) => Array.from({ length: 70 }, (_, i) => sampleGesture(v, i * 50))),
    ...Array.from({ length: 41 }, (_, i) => ({
      ...neutral,
      phones: i / 40,
      tilt: 12 * Math.sin(i),
    })),
    ...Array.from({ length: 21 }, (_, i) => ({ ...neutral, chin: i / 20, tilt: -14 })),
    ...['adjustR', 'adjustL'].flatMap((side) =>
      Array.from({ length: 21 }, (_, i) => ({
        ...neutral,
        phones: 1,
        [side]: i / 20,
        nudge: -3.6,
        tilt: side === 'adjustR' ? -12 : 12,
      })),
    ),
  ]
  for (const f of frames) {
    draw(f)
    const s = skeleton(f)
    for (const [id, arm] of [
      ['R', s.right],
      ['L', s.left],
    ] as const) {
      if (!arm.amount) continue
      const e = arm.elbow
      const anchor =
        String(Math.round((e.x - 23) * 100) / 100) + ' ' + String(Math.round(e.y * 100) / 100)
      expect(read('upper' + id)).toContain(anchor)
      const fore = read('fore' + id)
      expect(fore).toContain(anchor)
      const a = (arm.angle * Math.PI) / 180
      const checkWrist = (path: string, start: number, end: number) => {
        const nums = path.match(/-?[\d.]+/g)!.map(Number)
        for (const [x, y, cx, cy, offset] of [
          [nums[0], nums[1], nums[2], nums[3], start],
          [nums.at(-2)!, nums.at(-1)!, nums.at(-4)!, nums.at(-3)!, end],
        ]) {
          expect(x).toBeCloseTo(arm.wrist.x + offset * Math.cos(a) - 2 * Math.sin(a), 1)
          expect(y).toBeCloseTo(arm.wrist.y + offset * Math.sin(a) + 2 * Math.cos(a), 1)
          // The tangent at the wrist must be perpendicular to its width.
          expect((cx - x) * Math.cos(a) + (cy - y) * Math.sin(a)).toBeCloseTo(0, 1)
        }
      }
      checkWrist(fore, -wristRadius, wristRadius)
      checkWrist(read('shade' + id), -wristRadius + 0.6, -wristRadius + 4.5)
    }
  }
})
it('tucks the far arm under the crossed forearm, with both pivots seated at their elbows', () => {
  const { draw, read } = fixture()
  draw({ ...neutral, fold: 1 })
  expect(read('folded', 'opacity')).toBe('1')
  expect(read('raisedR', 'opacity')).toBe('0')
  expect(read('raisedL', 'opacity')).toBe('0')
  expect(read('foldNear', 'transform')).toBe('translate(0 0)rotate(0 72 351)')
  expect(read('foldFar', 'transform')).toBe('translate(0 0)rotate(0 244 363)')
})
it('seats each hand outline and its shading on the moving wrist with matching tangents', () => {
  for (const id of ['m-cup-grip', 'm-cheek', 'm-rub-hand', 'm-yawn-hand', 'm-cupped-hand']) {
    const group = source.split('<g id="' + id + '"')[1].split('</g>')[0]
    const references = [
      ...source.matchAll(/<use [^>]*xlink:href="#([^"]+)" x="([^"]+)" y="([^"]+)"/g),
    ].filter((match) => match[1] === id)
    expect(references).toHaveLength(id === 'm-cheek' ? 1 : 2)
    for (const [, , dx, dy] of references) {
      for (const [fill, start, end] of [
        ['url(#m-hand)', -wristRadius, wristRadius],
        ['#f3bbae', -wristRadius + 0.6, -wristRadius + 4.5],
      ] as const) {
        const path = group.match(/<path\b[^>]+>/g)!.find((d) => d.includes('fill="' + fill + '"'))!
        const points = path
          .split('d="')[1]
          .split('"')[0]
          .match(/-?[\d.]+/g)!
          .map(Number)
        expect(points.slice(0, 3)).toEqual([start - Number(dx), 2 - Number(dy), start - Number(dx)])
        expect(points.at(-4)).toBeCloseTo(end - Number(dx))
        expect(points.slice(-2)).toEqual([end - Number(dx), 2 - Number(dy)])
      }
    }
  }
})
it('settles the cheek after the hand arrives and lifts the head before releasing it', () => {
  const scene = { mode: 'bored', variant: 1, start: 0, end: 5000 } as const
  const sample = (ms: number) => ({
    ...pose(scene, ms, 1, 0, 0),
    mode: scene.mode,
    variant: 1,
    phones: 0,
  })
  const contact = sample(350)
  const resting = sample(1800)
  const release = sample(4570)
  for (const f of [contact, resting, release]) expect(skeleton(f).support).toBe(1)
  expect(resting.tilt).toBeLessThan(contact.tilt)
  expect(resting.tilt).toBeLessThan(release.tilt)
  expect(resting.x).toBeLessThan(contact.x)
  expect(sample(5000).chin).toBe(0)
})
it('tucks the thumb behind the cheek, with no lingering shadow on interrupted gestures', () => {
  const { draw, read } = fixture()
  draw({ ...neutral, chin: 0.6 })
  expect(read('supportThumb', 'opacity')).toBe('1')
  expect(read('cheekContact', 'opacity')).toBe('0')
  draw({ ...neutral, chin: 1 })
  expect(read('supportThumb', 'opacity')).toBe('0')
  expect(Number(read('cheekContact', 'opacity'))).toBeGreaterThan(0)
  for (const frame of [{ ...neutral, chin: 1, phones: 0.5 }, { ...neutral, fold: 1 }, neutral]) {
    draw(frame)
    for (const part of ['supportThumb', 'cheekContact', 'support'])
      expect(read(part, 'opacity')).toBe('0')
  }
})
function sampleGesture(
  variant: number,
  t: number,
  mode: 'waking' | 'sleeping' | 'bored' = 'waking',
  coverVariant = variant,
): Frame {
  const end = mode === 'waking' ? wakeDuration : mode === 'sleeping' ? Infinity : 4800
  const scene = { mode, variant, start: 0, end, coverVariant }
  return { ...pose(scene, t, 1, 0, 0), mode, variant, phones: 0 }
}

it('keeps each lash pair in the same mirrored contour as its lid through smiles and eye rubs', () => {
  const group = source.split('<g data-part="shut"')[1].split('</g>')[0]
  expect(group.match(/<path\b/g)).toHaveLength(2)
  expect(group).toContain('data-part="lidR" transform="translate(320 0) scale(-1 1)"')
  const { draw, read } = fixture()
  const relaxed = { ...neutral, shut: 1 }
  draw(relaxed)
  const restingLid = read('lidL')
  for (const happy of [0, 0.3, 0.5, 0.8, 1]) {
    draw({ ...relaxed, happy })
    expect(read('lidL')).toMatch(/^M[QC\d. ]+Z$/)
    expect(read('lidR')).toBe(read('lidL'))
  }
  expect(read('lidL')).not.toBe(restingLid)
  for (const rollR of [-1, 0, 1]) {
    draw({ ...relaxed, rubR: 1, rollR })
    expect(read('lidR')).toBe(restingLid)
    expect(read('lidL')).not.toBe(restingLid)
  }
})

it('hides the iris before bending the lid in either direction during a slow blink', () => {
  const { draw, read } = fixture()
  for (let i = 0; i <= 100; i++) {
    const shut = i / 100
    draw({ ...neutral, shut, happy: 0 })
    const open = Number(read('eyes', 'opacity'))
    const closed = Number(read('shut', 'opacity'))
    expect(open + closed).toBeGreaterThanOrEqual(0.99)
    if (open && closed) {
      const lid = read('lidL')
      draw({ ...neutral, shut, happy: 1 })
      expect(read('lidL')).toBe(lid)
    }
  }
  expect(read('eyes', 'opacity')).toBe('0')
  expect(read('shut', 'opacity')).toBe('1')
  draw(neutral)
  expect(read('eyes', 'opacity')).toBe('1')
  expect(read('shut', 'opacity')).toBe('0')
})

it('rubs each closed eye with a moving knuckle, together or in sequence', () => {
  const { draw, read } = fixture()
  for (const [v, at, right, left] of [
    [0, 900, 1, 0],
    [1, 900, 0, 1],
    [2, 900, 1, 1],
    [3, 780, 1, 0],
    [3, 1460, 0, 1],
  ]) {
    const a = sampleGesture(v, at),
      b = sampleGesture(v, at + 100)
    expect(a.shut).toBe(1)
    draw(a)
    for (const [id, arm, active] of [
      ['R', 'right', right],
      ['L', 'left', left],
    ] as const) {
      expect(Number(read('rub' + id, 'opacity'))).toBe(active)
      if (active) {
        expect(skeleton(a)[arm].amount).toBe(1)
        expect(skeleton(b)[arm].wrist).not.toEqual(skeleton(a)[arm].wrist)
      }
    }
  }
  draw(neutral)
  for (const id of ['rubL', 'rubR', 'rubShadowL', 'rubShadowR'])
    expect(read(id, 'opacity')).toBe('0')
})

it('widens the lower lip with a smile and rounds it into a pout', () => {
  const { draw, read } = fixture()
  function outline(happy: number, puff: number) {
    draw({ ...neutral, happy, puff })
    const [width, height] = read('lowerLip', 'transform')
      .match(/[\d.]+/g)!
      .map(Number)
    const [left, corner] = read('lip')
      .match(/-?[\d.]+/g)!
      .map(Number)
    return { width, height, left, corner }
  }
  const resting = outline(0, 0)
  const smiling = outline(1, 0)
  const pouting = outline(0, 1)
  expect(smiling.left).toBeLessThan(resting.left)
  expect(smiling.corner).toBeLessThan(resting.corner)
  expect(smiling.width).toBeGreaterThan(resting.width)
  expect(smiling.height).toBeLessThan(resting.height)
  expect(pouting.left).toBeGreaterThan(resting.left)
  expect(pouting.corner).toBeGreaterThan(resting.corner)
  expect(pouting.width).toBeLessThan(resting.width)
  expect(pouting.height).toBeGreaterThan(resting.height)
})

it('blends the mouth contour continuously as the cheeks puff up', () => {
  const { draw, read } = fixture()
  let previous: number[] = []
  for (let i = 0; i <= 100; i++) {
    draw({ ...neutral, frown: 1, puff: i / 100 })
    const points = read('lip')
      .match(/-?[\d.]+/g)!
      .map(Number)
    if (previous.length) {
      expect(points.length).toBe(previous.length)
      expect(points.every((n, j) => Math.abs(n - previous[j]) < 0.1)).toBe(true)
    }
    previous = points
  }
})

it.each(['bored', 'sleeping', 'waking'] as const)(
  'covers every %s yawn before opening the mouth',
  (mode) => {
    const { draw, read } = fixture()
    for (let v = 0; v < 4; v++) {
      let sawYawn = false
      for (let ms = 0; ms <= 4800; ms += 50) {
        const f = sampleGesture(mode === 'bored' ? 0 : v, ms, mode, v)
        draw(f)
        const active = (id: string) => Number(read(id, 'opacity')) > 0
        if (!active('yawn')) continue
        sawYawn = true
        if (read('yawn', 'opacity') === '1') expect(active('closedMouth')).toBe(false)
        expect(gestures(f).cover).toBeGreaterThan(0.89)
        expect(['cupR', 'cupL', 'coverR', 'coverL'].filter(active)).toEqual([
          (v >= 2 ? 'cup' : 'cover') + (v % 2 ? 'L' : 'R'),
        ])
        draw({ ...f, phones: 0.5 })
        expect(active('yawn')).toBe(false)
        expect(read('closedMouth', 'opacity')).toBe('1')
        expect(['cupR', 'cupL', 'coverR', 'coverL', 'rubR', 'rubL'].some(active)).toBe(false)
      }
      expect(sawYawn).toBe(true)
    }
  },
)
