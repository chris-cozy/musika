# Building Musika

## Local development

Install Node 22.18 or newer in the Node 22 line, npm, stable Rust 1.95 or newer, and the [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/) for your OS. Windows builds use MSVC, the Windows SDK and WebView2. macOS builds use Xcode and the command line tools.

To build the published v0.6.0 release, extract the [source archive](https://github.com/chris-cozy/musika/releases/download/v0.6.0/Musika-0.6.0-source.zip) or run `git clone --branch v0.6.0 https://github.com/chris-cozy/musika.git`. Run the following commands from the directory containing `package.json`.

```sh
npm ci
npm run desktop
```

For a quick visual preview, run `npm run dev` and visit `http://127.0.0.1:1420`. The browser preview has no access to native commands, credentials or live playback. The checked-in npm settings keep dependency resolution consistent with the lockfile.

Run the automated tests and compile the UI with

```sh
npm run verify
cargo test --manifest-path src-tauri/Cargo.toml --locked
```

The Rust tests use local HTTP fixtures, silence and an isolated impulse. The UI tests exercise metadata normalization, paging, failures, search, queue behavior, lyric timing, cache invalidation, the SVG poses and sleep transitions, rapid clicks, buffering, motion preferences and bass response. The verification script also checks package versions, the app identifier and the TypeScript build. No music or server credentials are needed for tests.

With two available audio outputs, run the optional native handoff check. It sends silence to each device in turn and simulates a temporary disconnect and a stream failure. The test leaves the system default unchanged.

```sh
cargo test --locked --manifest-path src-tauri/Cargo.toml player::output::tests::switch_native_outputs -- --ignored
```

### Optional Windows playlist integration tests

The native smoke tests launch an isolated WebView2 profile against a loopback mock server. They test both login methods, duplicate handling, conflicts, read-only lists, drag-and-drop, shuffled queues and a 15,000-entry playlist. The test runner checks for the QA application identifier before launch. Use a Windows desktop at least 1320 × 840 with WebView2 installed. The tests use a temporary loopback debugging port and save screenshots under `output/playlists`.

```powershell
npm install --no-save --package-lock=false playwright-core
npm run tauri -- build --no-bundle --config scripts/qa-config.json
node scripts/playlist-smoke.cjs
node scripts/playlist-smoke.cjs --drag
node scripts/playlist-smoke.cjs --discovery
node scripts/playlist-smoke.cjs --companion
```

The `--discovery` run serves fictional MusicBrainz, Cover Art Archive and Navidrome responses on loopback. It verifies opt-in, mixed-result paging, request spacing, retry, keyboard controls, album editions, account isolation and automatic fulfillment. It also checks cover redirects, shared downloads, missing artwork and cached covers with discovery off. Screenshots at both window sizes go to `output/discovery`. The QA build accepts a local catalog port from the runner and never searches the public catalog.

The `--companion` run needs a Windows audio output device. It streams silent PCM, exercises transport with the main window hidden, delays a cover and a stream, checks keyboard and reduced-motion behavior, restores a paused queue and waits one minute for sleep before resuming. It also checks live outfit and headphone choices in both windows, reports animation updates per second and verifies that Mika lowers her headphones after the pause delay and raises them on resume. It saves companion screenshots in `output/companion`.

Build again without the QA configuration to produce the release installer.

### Windows installer

```sh
npm run tauri -- build --bundles nsis
```

The per-user installer is in `src-tauri/target/release/bundle/nsis`. Close any running copy of the build executable before packaging.

### Universal macOS build

Use a Mac with Xcode, its command line tools, Node 22 and stable Rust as described above. Install the JavaScript dependencies and both Rust targets from the repository root.

```sh
npm ci
rustup target add aarch64-apple-darwin x86_64-apple-darwin
APPLE_SIGNING_IDENTITY="-" npm run tauri -- build --target universal-apple-darwin --bundles app,dmg
```

Open the resulting disk image in Finder, drag Musika to Applications, then launch it. Only build and run code you trust.

The transparent companion uses Tauri’s macOS private API feature. The Mac build targets direct DMG distribution. Find the application and disk image under `src-tauri/target/universal-apple-darwin/release/bundle`. An ad-hoc signature is intended for local testing. Apple verification and notarization require a Developer ID identity and notarization credentials. See [Tauri's signing guide](https://v2.tauri.app/distribute/sign/macos/).

### CI

The GitHub Actions workflow runs manually or on a tag such as `v0.6.0`. It uploads Windows and universal macOS artifacts to the workflow run. Public releases are curated separately. A version tag must match the npm, Rust, Tauri and lockfile versions. Run the Windows QA configuration only for smoke testing. Release assets must use the production app identifier. The Mac job checks the app version, both executable architectures, signature and disk image integrity and preserves the app bundle in a zip.

When launching **Actions → Desktop builds → Run workflow** on `main`, enable **Use an Intel Mac runner for the universal build** if Apple Silicon runners are busy. Both hosts build and check the same two architectures. Tag builds use the default Mac runner.

For Developer ID builds, configure repository secrets `APPLE_CERTIFICATE` (base64-encoded P12), `APPLE_CERTIFICATE_PASSWORD` and `APPLE_SIGNING_IDENTITY`. For notarization also provide `APPLE_ID`, `APPLE_PASSWORD` (app-specific) and `APPLE_TEAM_ID`. Keep these outside the repository.

## Implementation notes

- Rust owns the Navidrome session. API keys and salted Subsonic password tokens are mutually exclusive. Authenticated requests stay in the Rust client, which rejects redirects. Use the final server URL. [Navidrome API behavior](https://www.navidrome.org/docs/developers/subsonic-api/)
- The queue runs on its own worker. During playback, `player/output.rs` checks the default device on that worker. When the mixer closes, it returns the current Rodio source so the next mixer can continue with the same decoder and FFT tap. UI actions, tray commands and Souvlaki media events enter the same mailbox. Generation numbers prevent a stale download from taking over after a track change.
- Stream Download buffers the active response in temporary storage. Rodio and Symphonia handle decoding and output. Direct playback requests the original format. Unsupported files use server conversion, typically MP3. Seeking uses byte ranges for originals and whole-second offsets for conversions. Navidrome needs working transcoding for those files.
- One bounded native FFT pipeline supplies 52 bands to the main window and only the lowest 10 to the companion. The companion webview is created on demand. The worker sends `mika-playback` with playback flags, elapsed silence and the current track’s ID, title, artist and cover ID. The companion uses `artwork` for the thumbnail and `control` for previous, toggle and next. A `mika-session` event clears the card and artwork cache on account changes. The motion controller smooths low-band energy and discards stale readings after 300 ms. Each window subscribes independently.
- Queue metadata, position, volume and up to 100 recently played tracks are saved in the app's local data folder under `app.musika.desktop`. Each server and username or API key has a separate queue. Reconnecting restores it paused. Signing out preserves this local history. Clear history and queue before signing out to remove those entries.
- Appearance preferences and wallpaper live in WebView storage. Covers use a bounded in-memory cache. Album and song lists use server paging and virtualized rendering. Selecting a track queues the tracks loaded in that view. Album and playlist detail views provide the complete list.
- The main window sends typed playlist operations through `mutate_playlist`. Rust checks the latest server order, revision and editability before submitting form-encoded requests. Reordering uses a complete permutation of entry indices. Removals use zero-based server positions. A single write can contain up to 50,000 song IDs, subject to the server or proxy request limit.
- Smart playlist creation, custom playlist cover uploads, offline editing, downloads and scrobbling remain outside this release. The app includes no audio recordings. Local artwork sources are described in [ARTWORK.md](../ARTWORK.md). Font and UI dependency notices ship in `src-tauri/notices`.

## Desktop acceptance checks

Use a test library you control. Check keyboard focus, media keys, safe sign-out, pause and seek in both an original and converted stream, missing artwork, duplicate queue entries, restored position, and background playback across close and reopen. Verify a 780 × 540 window and a larger desktop at your usual display scaling. On macOS also verify the native window controls, menu bar, Control Center, Intel and Apple Silicon package architecture, and disk image installation.

For the listening view, verify the following with a local test server.

1. Queue a timed track, a plain one, one with invalid timestamps and one with no lyrics. Check the displayed text or queue after each change. Delay one reply until after a skip and verify that the subsequent track stays on screen.
2. Scroll off the current line, resume, select a line with a timing offset and check that the reported position matches. Reopen Now Playing and confirm the song uses its cached response.
3. Disable the spectrum, switch the mascot’s audio response on and off, pause and seek mid-reaction, and click rapidly. Verify the final gesture matches actual playback. Try reduced motion, hide the window and reopen from the tray.
4. Check both full and collapsed navigation at minimum size, then reopen the app to check local preferences and paused queue restoration.
5. Enable the desktop companion, disable the sidebar portrait and close the main window to the tray. Check that Mika still moves with playback. Try repositioning her and reopening Musika from her floating controls. Hide and restore her from the tray. Check cursor following near and beyond her window, including during a closed-eye pose. Quit and relaunch to verify saved placement.
