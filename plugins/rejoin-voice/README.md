# Rejoin Voice for Valenced

Puts you back into your voice channel after the app reloads, for example after Reload App in Valenced.

The plugin remembers your voice channel while you are connected. After the app starts, it joins that channel again.
It does not rejoin when you left the channel yourself, or when the last confirmation is older than 5 minutes.
Only voice this device itself was connected to counts. If you were in voice on another device (for example your PC) while the app restarted here, it does not join you.

Turn the plugin off in Valenced, or use the switch in the plugin settings, to stop rejoining.

## Log

The plugin settings have a compact log, newest first and grouped by session: what was saved, what the server and the local voice state looked like, every join attempt and how it went, RTC changes, and errors. It is kept across reloads (last 200 entries), so after Reload App you can read what the previous run did.

"Copy log" puts the whole log on the clipboard as plain text (oldest first) so you can paste it into a chat. "Clear log" empties it.

## Build

Part of [wanning's plugins](../../README.md): push to `main` and GitHub Actions publishes it to the repository pool.
