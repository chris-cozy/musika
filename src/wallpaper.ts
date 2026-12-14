import type { CSSProperties } from 'react'

type WallpaperPrefs = {
  wallpaperMode: 'image' | 'solid'
  wallpaperColor: string
}

export const defaultWallpaper: WallpaperPrefs = {
  wallpaperMode: 'image',
  wallpaperColor: '#1e1e2e',
}

export function parseHex(value: unknown) {
  if (typeof value !== 'string') return
  const hex = value.trim().replace(/^#/, '').toLowerCase()
  if (/^[a-f0-9]{6}$/.test(hex)) return '#' + hex
  if (/^[a-f0-9]{3}$/.test(hex)) return '#' + hex.replace(/./g, '$&$&')
}

export function restoreWallpaperPrefs(prefs: Partial<WallpaperPrefs>): WallpaperPrefs {
  return {
    wallpaperMode: prefs.wallpaperMode === 'solid' ? 'solid' : 'image',
    wallpaperColor: parseHex(prefs.wallpaperColor) ?? defaultWallpaper.wallpaperColor,
  }
}

export function wallpaperStyle(
  prefs: WallpaperPrefs & { tint: number },
  image: string,
): CSSProperties {
  if (prefs.wallpaperMode === 'solid')
    return { backgroundColor: prefs.wallpaperColor, backgroundImage: 'none' }
  const tint = 'rgb(17 17 27 / ' + prefs.tint / 100 + ')'
  return { backgroundImage: `linear-gradient(${tint}, ${tint}), url("${image || '/dusk.png'}")` }
}
