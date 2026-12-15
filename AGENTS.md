# Working on Musika

Musika is a Tauri 2 desktop client for Navidrome on Windows and macOS. It uses React, TypeScript, Vite and Zustand for the interface. Rust owns authentication, streaming, playback, queue state and native integration.

## Find the change

- `src/App.tsx`, `Library.tsx`, `NowPlaying.tsx` and `Player.tsx` compose the main window. Start with `src/store.ts` for commands, events, account changes and preferences, and `src/model.ts` for shared shapes.
- `src/mascot/` contains Mika's layered SVG, rig, gaze, motion controller and companion view. Read [the artwork notes](ARTWORK.md) before changing poses, SVG part names or wrist geometry.
- `src-tauri/src/` contains the Tauri commands and tray in `main.rs`, session and server requests in `api.rs`, queue transitions in `queue.rs`, the worker in `player.rs`, decoding and FFT in `audio.rs`, and native companion lifecycle in `mika.rs`. Lyrics and playlists have their own modules on both sides.
- `public/` holds bundled artwork. `scripts/` holds checks and QA fixtures. See [development](docs/development.md) for packaging and [configuration](docs/configuration.md) for user-visible behavior.

## Run and verify

Use Node 22.18+ on the 22 line, npm, stable Rust 1.95+ and the platform prerequisites in the development guide. Run from the repository root.

| Command | Purpose |
| --- | --- |
| `npm ci` | Install the locked frontend dependencies |
| `npm run dev` | Silent browser preview using fictional data |
| `npm run desktop` | Native development with OS integration |
| `npm run verify` | Release metadata check, Vitest, TypeScript and Vite build |
| `cargo test --locked --manifest-path src-tauri/Cargo.toml` | Native tests |
| `npm run tauri -- build --bundles nsis` | Windows x64 installer on Windows |

For macOS, follow the [universal build steps](docs/development.md#universal-macos-build) on a Mac or use the **Desktop builds** workflow. Check both architectures. Keep QA bundles separate from production installers.

- Add a focused regression test near the affected code. Run both suites before handoff and report any checks skipped. Keep tests independent of real credentials and music with loopback mocks and silent or nonmusical fixtures.
- Check layout and keyboard focus at 780 × 540 and desktop size. Use an isolated QA profile and the [native smoke checks](docs/development.md#optional-windows-playlist-integration-tests) for desktop behavior. Verify hiding, restoring, signing out and explicit Quit when window or playback code changes.

## Preserve these boundaries

- Send playback actions to the single Rust worker. Main, companion, tray and media keys must agree even when the main window is hidden. Maintain generation checks for stale streams and ignore stale requests after track or account changes.
- Keep command payloads, Serde naming, frontend types and tests in sync. The companion receives only the current track and playback flags. The main window owns preference writes. Preserve `app.musika.desktop`, saved queues, credential entries, window positions and existing settings when adding defaults.
- Keep credentials in the native session and OS credential store. Never log authenticated URLs, keys, passwords or private library data. Avoid adding WebView permissions when an existing command suffices.
- Reuse Catppuccin tokens, the selected accent, translucent panels, Inter, JetBrains Mono and Lucide. Give icon buttons accessible names, visible keyboard focus and reduced-motion behavior.
- Mika is silent. Use the shared RustFFT signal even with the spectrum hidden. Keep drag, click and playback actions distinct. Stop drawing and cursor sampling in hidden windows. Test rapid state changes and sleep transitions in both portraits.

## Contribute

Start from current `main` on a feature branch. Follow [CONTRIBUTING.md](CONTRIBUTING.md), keep commits focused and inspect the staged diff. Keep build output, profiles and secrets out of Git. Leave version bumps, release tags and publication to release work. Update the README and relevant guides for behavior changes, the changelog for release notes, and artwork credits when assets change.
