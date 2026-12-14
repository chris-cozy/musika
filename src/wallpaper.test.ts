import { describe, expect, it } from 'vitest'
import { defaultWallpaper, parseHex, restoreWallpaperPrefs, wallpaperStyle } from './wallpaper'

describe('wallpaper settings', () => {
  it('preserves the previous image mode when upgrading older preferences', () => {
    const restored = restoreWallpaperPrefs({})
    expect(restored).toEqual(defaultWallpaper)
    expect(wallpaperStyle({ ...restored, tint: 24 }, '').backgroundImage).toContain('/dusk.png')
    const custom = wallpaperStyle({ ...restored, tint: 63 }, 'blob:custom')
    expect(custom.backgroundImage).toContain('blob:custom')
    expect(custom.backgroundImage).toContain('/ 0.63')
  })

  it('renders an exact opaque color without the image or its tint', () => {
    for (const tint of [0, 24, 95]) {
      const prefs = restoreWallpaperPrefs({ wallpaperMode: 'solid', wallpaperColor: '#123aBC' })
      expect(wallpaperStyle({ ...prefs, tint }, 'blob:custom')).toEqual({
        backgroundImage: 'none',
        backgroundColor: '#123abc',
      })
      expect(
        wallpaperStyle({ ...prefs, wallpaperMode: 'image', tint }, 'blob:custom').backgroundImage,
      ).toContain('blob:custom')
    }
  })

  it('handles hex entry with or without a hash and rejects invalid or transparent colors', () => {
    expect(parseHex('  #Dae ')).toBe('#ddaaee')
    expect(parseHex('0F76aC')).toBe('#0f76ac')
    for (const invalid of [null, '', 123, '12', 'red', '#aabbcc80', '#zzzzzz', 'url(x)', '#1234'])
      expect(parseHex(invalid)).toBeUndefined()
  })

  it('falls back safely when stored preferences are invalid', () => {
    const corrupt = JSON.parse('{"wallpaperMode":"gradient","wallpaperColor":true}')
    expect(restoreWallpaperPrefs(corrupt)).toEqual(defaultWallpaper)
    expect(restoreWallpaperPrefs({ wallpaperMode: 'solid', wallpaperColor: 'bad value' })).toEqual({
      ...defaultWallpaper,
      wallpaperMode: 'solid',
    })
  })
})
