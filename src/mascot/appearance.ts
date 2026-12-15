export const outfits = { original: 'Original', hoodie: 'Charcoal hoodie', knit: 'Knit sweater' }
export const colors = {
  lilac: '#cba6f7',
  rosewater: '#f5e0dc',
  pink: '#f5c2e7',
  peach: '#fab387',
  green: '#a6e3a1',
  blue: '#89b4fa',
}
export type Outfit = keyof typeof outfits
export type HeadphoneColor = keyof typeof colors | 'accent'
export const mikaDefaults = {
  mikaOutfit: 'original' as Outfit,
  headphoneColor: 'lilac' as HeadphoneColor,
  headphoneRest: 'neck' as 'neck' | 'away',
}
export function restoreMika(style: Partial<typeof mikaDefaults>) {
  const { mikaOutfit, headphoneColor, headphoneRest } = style
  return {
    mikaOutfit:
      typeof mikaOutfit === 'string' && Object.prototype.hasOwnProperty.call(outfits, mikaOutfit)
        ? mikaOutfit
        : mikaDefaults.mikaOutfit,
    headphoneColor:
      typeof headphoneColor === 'string' &&
      (headphoneColor === 'accent' || Object.prototype.hasOwnProperty.call(colors, headphoneColor))
        ? headphoneColor
        : mikaDefaults.headphoneColor,
    headphoneRest: headphoneRest === 'away' ? headphoneRest : mikaDefaults.headphoneRest,
  }
}

export function appearance(
  root: HTMLElement,
  style: { mikaOutfit: Outfit; headphoneColor: HeadphoneColor; accent: string },
) {
  const { mikaOutfit, headphoneColor, accent } = style
  root.dataset.outfit = mikaOutfit
  root.dataset.headphones = headphoneColor
  root.style.setProperty('--mika-accent', accent)
  root.style.setProperty('--shell', headphoneColor === 'accent' ? accent : colors[headphoneColor])
}
