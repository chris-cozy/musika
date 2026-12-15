<p align="center">
  <img src="src-tauri/icons/128x128@2x.png" width="92" height="92" alt="">
</p>

<h1 align="center">Musika</h1>

<p align="center">
  A desktop player for your <a href="https://www.navidrome.org/">Navidrome</a> library, with a tiled Catppuccin interface and a little company from Mika.
</p>

<p align="center">
  <a href="https://github.com/chris-cozy/musika/releases/latest"><img alt="Latest release" src="https://img.shields.io/github/v/release/chris-cozy/musika?style=flat-square&amp;color=cba6f7&amp;labelColor=313244"></a>
  <a href="LICENSE"><img alt="GPLv3" src="https://img.shields.io/badge/license-GPLv3-a6e3a1?style=flat-square&amp;labelColor=313244"></a>
  <a href="#windows"><img alt="Windows x64 installer" src="https://img.shields.io/badge/Windows-x64-89b4fa?style=flat-square&amp;labelColor=313244"></a>
  <a href="#macos"><img alt="macOS source build" src="https://img.shields.io/badge/macOS-source%20build-f5c2e7?style=flat-square&amp;labelColor=313244"></a>
  <a href="https://github.com/chris-cozy/musika/actions/workflows/desktop.yml"><img alt="Desktop builds" src="https://github.com/chris-cozy/musika/actions/workflows/desktop.yml/badge.svg"></a>
</p>

<p align="center">
  <strong><a href="https://github.com/chris-cozy/musika/releases/download/v0.6.0/Musika_0.6.0_x64-setup.exe">Download for Windows x64</a></strong> ·
  <a href="docs/development.md#universal-macos-build">Build for macOS</a> ·
  <a href="https://github.com/chris-cozy/musika/releases/tag/v0.6.0">v0.6.0 release notes</a> ·
  <a href="docs/configuration.md">User guide</a>
</p>

![Musika's album gallery with the library on the left, playback queue on the right and transport controls below](docs/images/library.png)

Musika streams from your own Navidrome server. Browse by cover, build a playlist, or press **N** to put the current album and lyrics front and center. Playback runs in Rust and continues when you close the window to the tray or menu bar.

**New in [v0.6.0](CHANGELOG.md)** · Search MusicBrainz alongside Navidrome, save missing songs and album editions to your wishlist, and control playback from Mika’s desktop song card.

## Install

### Windows

1. Download the [v0.6.0 x64 installer](https://github.com/chris-cozy/musika/releases/download/v0.6.0/Musika_0.6.0_x64-setup.exe). The installer is **unsigned**, so Windows may show an unknown publisher warning. [Verify your download](docs/troubleshooting.md#the-installer-shows-an-unknown-publisher) against the [SHA-256 checksums](https://github.com/chris-cozy/musika/releases/download/v0.6.0/SHA256SUMS.txt).
2. If you're updating, right-click the tray icon and choose **Quit Musika**. Updating in place preserves your saved login, queue and preferences.
3. Run the installer, then open **Musika** from the Start menu. Musika uses the Microsoft Edge WebView2 runtime.

### macOS

Download the [v0.6.0 source archive](https://github.com/chris-cozy/musika/releases/download/v0.6.0/Musika-0.6.0-source.zip), extract it and follow the [universal build instructions](docs/development.md#universal-macos-build) on a Mac with Xcode. The local build supports Intel and Apple Silicon and uses an ad-hoc signature.

### Connect your library

Musika opens with a silent demo library so you can explore without signing in. To play music, select **Connect**, enter your Navidrome server URL including any subpath, and use an API key or your username and password. Prefer HTTPS. **Remember** saves your login in Windows Credential Manager or macOS Keychain.

## Listen and organize

- **Library** · Search albums, artists and tracks, sync favorites, and switch between covers and compact rows.
- **[Search and wishlist](docs/configuration.md#search-and-wishlist)** · Searches stay on your Navidrome server by default. Turn on **Settings → Search → Include MusicBrainz results** to search the public catalog without an API key. A cloud marks music missing from your library. Save songs or album editions, then expand a saved album to see which tracks you still need.
- **Now Playing** · Follow synchronized lyrics supplied by your server. Click a timed line to seek, or browse the queue when lyrics are unavailable.
- **Playlists** · Drag albums or selected tracks onto a playlist, reorder entries, or save the current queue in its displayed order.
- **Playback** · Stream the original audio with server transcoding as a fallback. Playback follows your system’s default output when you switch between speakers and headphones. Use media keys, shuffle and repeat. Musika restores the last queue paused.
- **Appearance** · Choose a wallpaper or solid color, set the accent and panel opacity, and adjust the audio spectrum.

| Now Playing | Playlist editor | Appearance |
| :---: | :---: | :---: |
| [![Album artwork and timed lyrics](docs/images/now-playing.png)](docs/images/now-playing.png) | [![An editable playlist with drag handles](docs/images/playlists.png)](docs/images/playlists.png) | [![Wallpaper and accent settings](docs/images/settings.png)](docs/images/settings.png) |

The screenshots use fictional library data. Select an image for a closer look.

## Meet Mika

<img align="right" src="docs/images/mika.webp" alt="Mika wakes up, rubs her eyes and covers a yawn" width="152">

Mika is Musika's optional, silent companion. She lifts her headphones into place, nods more deeply as the music builds, and sways gently through quieter passages. By default, she waits eight seconds after you pause, then lowers her headphones around her neck. Resume playback and she'll lift them back onto her ears.

Open **Settings → Mika → Appearance** to switch between her original black top, charcoal hoodie and knit sweater. Keep her lilac headphones, pick a Catppuccin color or have them follow your accent. Both portraits update together.

Move the pointer gently back and forth over her hair to give her a pat. A few quick clicks might earn a pout. Try marking the current song as a favorite, or let her doze off and click to wake her. Both portraits share the same mood while Musika is running.

Turn on **Settings → Mika → Desktop companion** to keep the current song on your desktop. Drag Mika or the song card to move her. Hover or press **Tab** in her window to skip tracks, pause or resume, reopen Musika or hide the companion. Playback controls work even when Musika is tucked away in the tray or menu bar.

[Customize Mika](docs/configuration.md#mika) · [Explore the artwork](ARTWORK.md)

<br clear="right">

| Current song | Controls on hover or keyboard focus |
| :---: | :---: |
| ![Mika with the artwork, title and artist of Low Tide](docs/images/companion.png) | ![Mika with Open Musika, Previous, Pause, Next and Hide Mika buttons](docs/images/companion-hover.png) |

## Development

Musika uses Tauri 2, Rust, React and TypeScript. Install the [development prerequisites](docs/development.md#local-development), then run the following in a terminal.

```sh
git clone https://github.com/chris-cozy/musika.git
cd musika
npm ci
npm run desktop
```

[Build and test](docs/development.md) · [Contribute](CONTRIBUTING.md) · [Troubleshoot](docs/troubleshooting.md) · [Changelog](CHANGELOG.md)

## License

Musika's code and original artwork are available under the [GNU General Public License, version 3 only](LICENSE). See the [artwork credits](ARTWORK.md) and [third-party notices](src-tauri/notices). Dependencies retain their own licenses. Musika is an independent client for Navidrome.
