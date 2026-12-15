type Tip = [number, number, number, number, number]
// Tip position, influence radius and the displacement when uncurling.
// Distances are local to the original hand drawings. Nothing reaches the wrist.
const fingers = {
  grip: [
    [58, 116, 29, -6, -5],
    [78, 128, 23, -2, -7],
    [84, 145, 18, 2, -6],
    [83, 161, 16, 4, -4],
  ],
  support: [
    [89, 141, 28, -4, 2],
    [127, 168, 22, 2, -4],
    [136, 184, 19, 3, -2],
    [129, 199, 17, 4, 0],
  ],
  rub: [
    [76, 42, 15, 2, -2],
    [85, 54, 14, 3, -1],
    [84, 68, 13, 3, 0],
    [79, 81, 12, 2, 1],
  ],
  cover: [
    [48, 16, 20, -4, 1],
    [63, 13, 19, -1, -1],
    [74, 18, 18, 2, 0],
    [85, 32, 17, 4, 1],
  ],
  cup: [
    [76, 20, 19, -4, -2],
    [90, 26, 17, 0, -3],
    [94, 38, 16, 2, -2],
    [94, 53, 14, 4, 0],
  ],
  foldHand: [
    [278, 284, 24, 3, -5],
    [279, 300, 20, 3, -3],
    [273, 311, 17, 2, -1],
    [261, 317, 15, 3, 1],
  ],
} satisfies Record<string, Tip[]>
type Hand = keyof typeof fingers

export function curlWeights(amount: number) {
  // Settle the index first. Reverse the same progression on release.
  return [0, 0.06, 0.12, 0.18].map((delay) => {
    const t = Math.min(1, Math.max(0, (amount - 0.38 - delay) / 0.44))
    return 1 - t * t * (3 - 2 * t)
  })
}

// Bind every absolute Bézier control point once. Outlines, reflected light
// and nail beds follow the same field, including across a knuckle crease.
export function fingerPath(path: string, hand: Hand) {
  const pairs = /(-?[\d.]+)[ ,]+(-?[\d.]+)/g
  const pieces: string[] = []
  const points: { x: number; y: number; offsets: number[][] }[] = []
  let cursor = 0
  for (const match of path.matchAll(pairs)) {
    const x = Number(match[1]),
      y = Number(match[2])
    const offsets = fingers[hand].map(([tx, ty, r, dx, dy]) => {
      const d = Math.min(1, Math.hypot(x - tx, y - ty) / r)
      const k = 1 - d * d * (3 - 2 * d)
      return [dx * k, dy * k]
    })
    if (offsets.every(([dx, dy]) => !dx && !dy)) continue
    pieces.push(path.slice(cursor, match.index))
    points.push({ x, y, offsets })
    cursor = match.index! + match[0].length
  }
  if (!points.length) return
  const tail = path.slice(cursor)
  return (weights: number[]) => {
    let result = ''
    points.forEach(({ x, y, offsets }, j) => {
      offsets.forEach(([dx, dy], i) => {
        x += dx * weights[i]
        y += dy * weights[i]
      })
      result += pieces[j] + x.toFixed(2) + ' ' + y.toFixed(2)
    })
    return result + tail
  }
}

export function bindFingers(parts: Map<string, SVGElement>) {
  const bound = new Map<string, (amount: number) => void>()
  return (hand: Hand, side: string, amount: number) => {
    const id = hand + side
    let update = bound.get(id)
    if (!update) {
      const layer = parts.get(id)
      if (!layer?.querySelectorAll) return
      // Give each wrist its own copy. Both sides can release at different
      // times, and switching gestures never leaves a shared definition bent.
      let drawing = layer
      if (layer.tagName.toLowerCase() === 'use') {
        const ref = layer.getAttribute('xlink:href')!
        const original = layer.ownerSVGElement!.querySelector(ref)!
        const instance = original.cloneNode(true) as SVGElement
        instance.removeAttribute('id')
        instance.setAttribute(
          'transform',
          'translate(' + layer.getAttribute('x') + ' ' + layer.getAttribute('y') + ')',
        )
        const group = document.createElementNS('http://www.w3.org/2000/svg', 'g')
        group.dataset.part = id
        group.append(instance)
        layer.replaceWith(group)
        parts.set(id, group)
        drawing = group
      }
      const paths = Array.from(drawing.querySelectorAll('path'))
        .map((el) => ({
          el,
          render: fingerPath(el.getAttribute('d')!, hand),
        }))
        .filter((p) => p.render)
      let prior = -1
      update = (value) => {
        if (value === prior) return
        prior = value
        const weights = curlWeights(value)
        for (const p of paths) p.el.setAttribute('d', p.render!(weights))
      }
      bound.set(id, update)
    }
    update(amount)
  }
}
