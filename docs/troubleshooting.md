# Troubleshooting

## The preview library is silent

The preview uses fictional albums and a static spectrum. Select **Connect** and sign in to your Navidrome server to play music or edit playlists.

## Musika cannot connect

Use the server's final base address, including its reverse proxy subpath. For example, use `https://music.example.com/navidrome` if your server is mounted there. Musika does not follow redirects for authenticated requests. Check that your server is reachable and that the HTTPS certificate is trusted. Try username and password if the server does not support API keys.

## The installer shows an unknown publisher

The Windows installer from the [v0.6.0 release](https://github.com/chris-cozy/musika/releases/tag/v0.6.0) is unsigned. Open PowerShell in your download folder and run the following command.

```powershell
(Get-FileHash -Algorithm SHA256 -LiteralPath .\Musika_0.6.0_x64-setup.exe).Hash
```

Compare the full hash with the entry for `Musika_0.6.0_x64-setup.exe` in [SHA256SUMS.txt](https://github.com/chris-cozy/musika/releases/download/v0.6.0/SHA256SUMS.txt). Uppercase and lowercase letters are equivalent. If the values differ, discard the file. You can also [build from source](development.md).

## The installer says Musika is running

Closing the window usually keeps the player running. Choose **Quit Musika** from the tray or menu bar. Install the update over the existing copy to keep your settings.

## A track fails or seeking is imprecise

Check that the same file plays on the server. Musika requests the original stream first. Unsupported formats rely on server transcoding. Direct seeking uses byte ranges. A transcoded stream can limit seek precision to whole seconds.

## Lyrics are missing or have stopped scrolling

Musika requests lyrics from Navidrome. If the server has no text for this song, the right panel shows the queue. Only timed lyrics support line seeking and highlighting. Choose **Resume sync** after scrolling or **Retry** after a failed request.

## A playlist edit was rejected

Smart playlists and read-only playlists cannot be edited. Check your permissions. If another client changed the playlist, review the reloaded order. After an interrupted create request, check for an existing playlist before trying again.

## Mika is sleeping or does not move

Click her to wake her. Check **Settings → Mika**, the animation intensity and your system's reduced-motion preference. The desktop companion has its own visibility toggle. Playback can still trigger her headphones with the spectrum hidden.

See the [user guide](configuration.md) for more settings or the [bug report guide](../CONTRIBUTING.md#report-a-bug) to share a reproducible issue.
