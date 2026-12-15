# Using Musika

[Installation](../README.md#install) · [Search and wishlist](#search-and-wishlist) · [Playlists](#playlists) · [Now Playing](#now-playing) · [Mika](#mika) · [Keyboard shortcuts](#keyboard-shortcuts)

## Connecting to Navidrome

1. Open **Connect** from the preview library. The demo shows fictional albums, a static spectrum and read-only playlists.
2. Enter the base URL of your server, including any reverse proxy subpath. For example, enter `https://music.example.com/navidrome` when your server lives at that path. Use the address that reaches Navidrome directly. HTTP is available for trusted local networks and sends requests unencrypted.
3. Choose **API key** or **Username & password**. On servers that support API keys, create one in the Navidrome user menu under **Players & API keys**. For older installations use the password option.
4. Leave **Remember** checked to keep the login in Windows Credential Manager or macOS Keychain. Uncheck it for a session-only login. Select **Settings → Sign out** to remove the saved credential.

## Library and playback

Select a cover to browse its tracks. Use the play overlay to play an album. Open a track’s **…** menu for **Play next**, **Add to queue** and **Add to playlist**. Open **Up next** to drag entries into a new order. Shuffle preserves the current selection. Editing the queue manually sets a new order.

Musika follows the system’s default audio output, including while the main window is hidden. Switch headphones or speakers in your system sound settings. A brief gap is normal while the new output opens. If you switch while paused, playback uses the new output when you resume.

If no output is available, Musika waits up to eight seconds for one to reconnect. After that, playback stays paused. Connect a device and press **Play** to continue.

## Search and wishlist

Press **Ctrl+K** on Windows or **Command+K** on macOS. Search uses only your Navidrome library by default. To include the public catalog, turn on **Settings → Search → Include MusicBrainz results** for your account.

After you type at least two characters and pause, Musika sends the search terms to MusicBrainz. Browsing artists and editions sends the corresponding MusicBrainz IDs. Musika keeps Navidrome credentials and ownership checks separate from these requests. The [MusicBrainz API](https://musicbrainz.org/doc/MusicBrainz_API) is free for noncommercial use and requires no key. Results arrive in stages because Musika limits requests to one per second.

If MusicBrainz reports that its servers are temporarily unavailable (503) or that it is limiting requests (429), a notice appears above the results. You can still search Navidrome. Select **Retry** to reload only the MusicBrainz sections that failed. Musika waits for the service’s retry delay before sending the next request.

- **Find music.** Enter a title, an artist or both. Songs, albums and artists appear in groups with your library first. A cloud means the item is missing. A question mark means Musika could not verify a match. Only library items have playback, queue, favorite and playlist controls.
- **Save a song.** Select its bookmark. Select the title to see metadata. A checked bookmark indicates a saved wish.
- **Save an album.** Select the album in the catalog or choose **View editions** under a library match. Musika selects the earliest official edition when available. Choose another edition if needed and select **Add to wishlist**. The album and its tracklist stay together as one wish.
- **Find it again.** Open **Wishlist** in the sidebar. Filter by Songs or Albums, or type in **Filter wishlist**. Expand a wish to see its details and track progress. Copy the artist and title, open the recording or release in your browser, or use **×** to remove it.

Opening the wishlist or selecting **Check library again** checks Navidrome and automatically removes fulfilled wishes. Musika prefers MusicBrainz IDs. For untagged songs it requires a unique artist and title match with a duration within two seconds. Every track from the chosen edition must match within one Navidrome album. Incomplete albums, uncertain matches and failed checks stay on the list.

The wishlist and search setting are local to this device and Navidrome profile, like the saved queue. Signing out hides them until you reconnect with the same profile. Turning off MusicBrainz leaves saved entries available. The preview library uses fictional results and temporary wishes. Try searching for **Pale Coast** with discovery enabled.

### Cover art

Navidrome supplies artwork for your library. With MusicBrainz enabled, Musika requests front covers for other songs and albums from the [Cover Art Archive](https://musicbrainz.org/doc/Cover_Art_Archive/API). These requests use MusicBrainz release or release-group IDs and can redirect to the Internet Archive. For older wishlist songs, Musika may first look up the recording ID on MusicBrainz to find the release.

Musika prefers the selected edition’s cover and falls back to the album’s shared cover. If neither is available, the song or disc icon stays in place. Musika caches thumbnails on this device with a target of 64 MiB per profile. It remembers missing covers for 24 hours before trying again. Turning off MusicBrainz stops new downloads and keeps cached artwork available.

## Appearance

In **Settings → Appearance → Wallpaper**, choose **Image** or **Solid color**.

- **Image** uses the built-in mountains or a local PNG, JPEG or WebP file up to 16 MB. Background tint applies only to images.
- **Solid color** starts with Catppuccin Mocha Base (`#1e1e2e`). Choose a swatch, click the color square or type a three- or six-digit hex code and press Enter. The color fills the wallpaper exactly. Panel opacity and accent color remain independent.

Switching modes preserves your last image, tint and color locally. **Restore wallpaper** in Image mode removes a custom image. **Reset appearance** clears the custom wallpaper and restores the original theme.

Closing the window keeps playback running by default. Reopen the app from its tray or menu bar icon or launch it again. Choose **Quit Musika** to stop it completely.

## Playlists

Sign in to Navidrome, then press **+** beside **Playlists**. With the sidebar collapsed, open **Playlists → New playlist**. Enter a name and an optional description. Playlists start private. Turn on **Public playlist** to make one visible to other users of your server. The fictional preview library is read-only.

- **Add music.** Choose **Add to playlist** on a track, an album or in Now Playing. Search the picker by name or owner, or choose **Create new playlist**. You can also drag tracks and albums to a playlist in the sidebar. Drop onto the Playlists heading to choose a destination.
- **Select a group.** Ctrl-click on Windows or Command-click on Mac toggles individual tracks. Shift-click extends a range. Selection is based on rows, so you can select just one occurrence of a repeated song. Use the selection bar to act on the group.
- **Handle repetitions.** Musika asks once per batch if songs are already present or repeated within the incoming tracks. **Skip duplicates** adds the first occurrence of each new track. **Add anyway** keeps every occurrence in order. **Cancel** sends no changes.
- **Save the queue.** Open **Queue → Save queue as playlist** to capture the displayed order, including earlier songs and any shuffle. Choose **Add anyway** to retain intentional repeats.
- **Organize a playlist.** Drag one or several tracks to the insertion line above or below a row. Use **…**, right-click or Shift+F10 for move and remove commands. Alt+Up/Down moves a focused track or selection. The pencil edits the name, description and visibility. The trash icon asks for confirmation before deletion.
- **Listen.** Play starts at the first track. Shuffle starts in random order. Queue all appends the playlist. Editing a playlist changes neither the library files nor the current playback queue.

Musika saves each action immediately. Smart playlists and playlists marked read-only can still be played. Navidrome enforces permissions. If another client changes the list before a write, Musika reloads it and asks you to review the changes. The API does not offer an atomic compare-and-swap, so simultaneous edits between the last check and the write are still possible.

Creating a playlist and saving its description or public visibility can take separate requests. If only the second request fails, open **Edit playlist** on the new list to finish. If the server never confirms a write, check the refreshed list before trying again. Musika does not automatically repeat the operation.

## Now Playing

Use **Now Playing** in the sidebar, the current cover, the footer track label or **N**. The album, current artist, audio format and favorite control follow the queue. **Escape** or the back arrow returns to the same library scroll position. Search and the library buttons also leave the listening view.

Musika requests [lyrics by song ID](https://opensubsonic.github.io/docs/endpoints/getlyricsbysongid/) only from the connected Navidrome server. It prefers synchronized text, then plain lyrics. The preview library, an empty response and a server without this endpoint show **Up next**. A failed request adds **Retry**. When lyrics are timed, select a line to seek. Scrolling by hand pauses automatic centering while highlighting continues. Choose **Resume sync** to follow playback again. A server conversion can limit seek precision to whole seconds.

The Rust parser sorts valid timestamps and preserves readable text if timing is malformed. The UI uses the [OpenSubsonic offset](https://opensubsonic.github.io/docs/responses/structuredlyrics/) for both seeking and highlighting. Coincident lines share a seek position. Responses are cached in memory per song and cleared on session change. The rendered panel is keyed to the current song so a late reply cannot replace the next song’s lyrics.

## Mika

Mika is Musika’s silent anime companion. She sits above Settings, including in the collapsed sidebar. Turn on **Settings → Mika → Desktop companion** or choose **Show / hide Mika** from the tray or menu bar to give her a transparent, always-on-top window. Desktop mode starts off. You can hide the sidebar portrait independently.

- Drag Mika, her name or the song card to move the window. Musika remembers its position and keeps it within the available work area when you reopen it.
- The card shows the cover, title and artist of the current track. It stays visible while paused or while Mika sleeps. Hover over a shortened title or artist for the full text. A spinner indicates buffering. An empty queue or a disconnected player shows Mika’s name instead.
- Hover anywhere in the companion or press **Tab** while its window has focus to reveal the buttons. From left to right, the buttons open Musika, go back, play or pause, skip forward and hide Mika. Press Enter or Space to activate a focused button. **Previous** restarts the current song after three seconds of playback. Otherwise it goes back one track.
- **Hide Mika** or **Escape** hides only the companion. With no track selected, the open and hide buttons appear beside her name. Use the playback controls without triggering a click reaction.
- Leave background playback enabled to keep Mika on the desktop when closing the player. Choose **Quit Musika** to close both windows. Musika remembers your desktop companion choice across launches.
- **Sleep after** sets the length of silence before Mika nods off. Choose 1, 3, 5, 10, 15, 30 or 60 minutes, or **Never**. She can look bored after 30 seconds of silence. As the deadline approaches her blinks slow and her head starts to dip. With **Never** selected, she stays awake and skips the drowsy phase. While asleep she breathes slowly with closed eyes and drifting sleep marks. Nearby pointer movement alone will not disturb her.
- Click or tap her, activate her button with Enter or Space, or drag the desktop companion to wake her. The first interaction wakes her even with click reactions off. She peeks, rubs one eye, both eyes or one after the other, then stretches and yawns into her hand. The full wake-up lasts 4.4 seconds. Waking her within the first 20 seconds of a nap can earn a sleepy scowl. When a stream starts playing she wakes and puts on her headphones. Playback starts immediately. Buffering alone does not wake her.
- Mika varies the gesture between an open and a cupped hand on either side. Bored yawns, sleepy yawns and wake-up yawns each cycle through all four gestures in random order. The eye rubs cycle independently.
- Both windows share the timer. Interacting with Mika resets it. Hiding either portrait does not reset it. Turning off idle animations gives her a still sleeping pose. Reduced motion or zero intensity makes waking instantaneous.
- **Follow nearby cursor** starts on. Move the pointer near either portrait and her eyes follow until the pointer moves away. Blinks, yawns and closed-eye expressions take priority. The sidebar follows movement inside Musika. Desktop Mika can also see a small area around her window. Cursor locations are never saved or sent to Navidrome.

### Mika's appearance

![Mika's original top, charcoal hoodie and knit sweater with three headphone colors](images/mika-outfits.png)

Open **Settings → Mika → Appearance** while at least one portrait is enabled. Changes apply to both windows immediately. Musika saves the choices on this device.

- **Outfit** starts on **Original**. Choose **Charcoal hoodie** for a drawstring hood and embroidered waveform, or **Knit sweater** for a ribbed collar and cable stitching. The trim follows your accent.
- **Headphone color** starts on **Original lilac**. **Follow accent** tracks changes to Musika's accent color. Rosewater, Pink, Peach, Green and Blue keep a fixed shell color.
- **Reset appearance** restores the entire appearance panel, including Mika's original outfit and headphones. To change only Mika, use the individual controls.

### Personality and listening

![Mika pouting, enjoying a head pat, adjusting an earcup and reacting to a favorite](images/mika-reactions.png)

The sidebar and desktop share a clock and recent reactions. A pat on one portrait makes both smile. Gaze follows the pointer near each portrait. Mood fades naturally and clears on account change or exit. Musika stores your preferences locally and keeps interaction history and audio analysis in memory only.

| Setting | Default | Effect |
| --- | --- | --- |
| Personality | Balanced | Choose Subtle for smaller gestures or Expressive for more movement. Animation intensity still controls overall movement from 0–160%. |
| Beat synchronization | On | With **Audio-reactive movement** enabled, Mika follows a steady pulse. Turn beat sync off to keep her responsive to energy and accents alone. |
| Headphone pause delay | After 8 seconds | Choose Immediately or a delay of 5, 8, 15 or 30 seconds. Resume before the delay expires to keep the headphones on. A pause before the cups reach her ears reverses the lift. |
| After pause delay | Rest around neck | Mika rests the headphones on her shoulders until you resume, clear the queue or let her fall asleep. Choose **Put away** to have her set them aside after the delay. |
| Head pats | On | Stroke back and forth across the top of her hair for about a second without pressing a button. Give her a moment between pats. This works with cursor following disabled. |
| Click reactions | On | A click surprises her. Repeated clicks within four seconds can lead to puffed cheeks, crossed arms or a pout. A pat can cheer her up. |
| Drag reactions | On | Desktop Mika leans against the direction of travel and bounces gently when set down. You can still move her with this turned off. |
| Contextual reactions | On | Watch her glance down on a song change, smile when you successfully favorite the current song, or adjust an earcup during longer listening sessions. |

Mika uses the same local audio analysis as the spectrum. The bass and overall energy set the size of her nods. A steady pulse guides their timing. If the beat gets hard to follow, she eases into her own rhythm and keeps moving through loud passages. Quiet passages bring back a gentle sway. You can hide the spectrum independently. Seeking and buffering leave seated headphones in place.

Reduced motion or zero animation intensity gives static poses and disables pointer tracking. Hiding a window stops its animation and cursor processing. When both windows are hidden, audio analysis stops and native playback continues.

## Keyboard shortcuts

| Action | Windows | macOS |
| --- | --- | --- |
| Search | Ctrl + K | Command + K |
| Settings | Ctrl + , | Command + , |
| Play or pause | Space | Space |
| Previous or next | Ctrl + Left or Right | Command + Left or Right |
| Seek five seconds | Left or Right | Left or Right |
| Volume | Up or Down | Up or Down |
| Toggle Now Playing | N | N |
| Toggle queue | Q | Q |
| Back or dismiss | Escape | Escape |

Playback shortcuts yield to text input and standard focused controls. Pressing Previous after the first three seconds restarts the track.
