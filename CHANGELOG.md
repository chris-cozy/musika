# Changelog

## [0.6.0](https://github.com/chris-cozy/musika/releases/tag/v0.6.0) · December 15, 2026

### Search and wishlist

- Search stays on Navidrome by default. Enable **Settings → Search → Include MusicBrainz results** to search both catalogs by title or artist. A cloud marks music missing from your library.
- Save songs and album editions to a private, per-account wishlist. Expand albums to see missing tracks. Opening or refreshing the wishlist removes matched songs and complete albums automatically. Partial albums stay on the list.
- See cover art for missing songs and albums in search and the wishlist. Musika caches covers locally and keeps the familiar icons when artwork is unavailable.
- Search shows a single notice when MusicBrainz reports a temporary outage (503) or limits requests (429). Navidrome results stay visible. **Retry** reloads only the affected sections.
- Fixed search paging that could skip results when Navidrome returned several types of matches together.

### Desktop companion and playback

- Mika’s desktop song card shows the current track and cover art. Hover or press **Tab** in the companion window to pause, resume or skip tracks while the main window is hidden.
- Choose Mika’s outfit and headphone color in **Settings → Mika → Appearance**. Both portraits share your choices and react together.
- Playback follows changes to your system’s default audio output, including switches between headphones and speakers.

## [0.5.2](https://github.com/chris-cozy/musika/releases/tag/v0.5.2) · First public release

Musika is a desktop client for Navidrome with native playback, synchronized lyrics, playlist management and an optional animated companion. This is the first version published on GitHub.

- Choose **Image** or **Solid color** in Settings → Appearance → Wallpaper. Use a preset, the system picker or a hex code.
- Switch between backgrounds without losing your image, tint or chosen color.
- Install the unsigned Windows x64 build from the release page or [build from source](docs/development.md).

Earlier builds use the same application identifier. Quit Musika from the tray or menu bar before updating. Your credentials, queue and preferences stay in place.

## Before the public repository

These milestones describe development builds. The public Git history begins with v0.5.2.

| Version | Changes |
| --- | --- |
| 0.5.1 | Mika rubs her eyes when waking and covers her mouth during yawns. |
| 0.5.0 | Added a shared sleep timer and wake gestures for both portraits. |
| 0.4.2 | Refined the cheek-rest motion, headphone grip and folded hands. |
| 0.4.1 | Updated hand silhouettes and wrist movement across poses. |
| 0.4.0 | Added playlist creation and editing, drag-and-drop, selection, duplicate handling and queue saving. |
| 0.3.0 | Added the floating desktop companion and nearby cursor tracking. |
| 0.2.2 | Improved arm and hand alignment and added tests for the vector rig. |
| 0.2.1 | Updated the mascot with an anime portrait and a taller frame. |
| 0.2.0 | Added Now Playing, Navidrome lyrics and the animated sidebar mascot. |
| 0.1.0 | Introduced the library, native streaming, queue, tray playback and customizable tiled interface. |
