import { expect, it } from 'vitest'
import { appearance, colors, outfits, mikaDefaults, restoreMika } from './appearance'

it('restores old and invalid preferences to the original look with the new pause default', () => {
  expect(restoreMika({})).toEqual(mikaDefaults)
  expect(restoreMika(JSON.parse('{"mikaOutfit":["knit"],"headphoneColor":["pink"]}'))).toEqual(
    mikaDefaults,
  )
  expect(
    restoreMika(
      JSON.parse('{"mikaOutfit":"constructor","headphoneColor":"invalid","headphoneRest":"wrong"}'),
    ),
  ).toEqual(mikaDefaults)
  const saved = { mikaOutfit: 'knit', headphoneColor: 'accent', headphoneRest: 'away' } as const
  expect(restoreMika(saved)).toEqual(saved)
})
it('applies each outfit and color live and follows subsequent accent changes', () => {
  const css = new Map()
  const host = {
    style: { setProperty: (k: string, v: string) => css.set(k, v) },
    dataset: {},
  } as unknown as HTMLElement
  for (const mikaOutfit of Object.keys(outfits) as (keyof typeof outfits)[]) {
    for (const headphoneColor of [
      ...(Object.keys(colors) as (keyof typeof colors)[]),
      'accent',
    ] as const) {
      for (const accent of ['#234567', '#fedcba']) {
        appearance(host, { mikaOutfit, headphoneColor, accent })
        expect(host.dataset).toEqual({ outfit: mikaOutfit, headphones: headphoneColor })
        expect(css.get('--shell')).toBe(
          headphoneColor === 'accent' ? accent : colors[headphoneColor],
        )
      }
    }
  }
})
