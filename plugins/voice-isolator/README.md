# Voice Isolator for Valenced

Hear one or more people clearly in a noisy voice channel: the people you pick get louder, everyone else gets quieter or muted.
Port of the VoiceIsolator plugin from Nightcord.

## How to isolate someone

- Open the profile of a person who is in your voice channel and tap **Isolate <name>** (tap again to stop).
- `/isolate user:<user>` does the same. Run it again with the same user to stop. You can isolate several people.
- `/isolate-stop` stops and brings every volume back.
- Plugin settings: the **Status** row shows who is isolated, tap it to stop.

## What it does

- Everyone else in your channel is lowered to the volume you chose (0% mutes them).
- Isolated people can be boosted above 100%.
- People who join while you isolate are isolated too, or lowered like everyone else, as you choose.
- When you leave or switch channel, when someone leaves, or when you stop, their old volume and mute state come back. Turning the plugin off also restores everything.

## Settings

- Volume of everyone else, 0-100%.
- Boost isolated users, and the boosted volume (100-200%).
- Isolate new joiners.

## Limits

- Discord's own volume on mobile stops at 200%, so the boost does too. The desktop original could go to 500%.
- The plugin changes the same per-user volume you get in a user's voice settings, so it also shows there while isolating.

## Build

Part of [wanning's plugins](../../README.md): push to `main` and GitHub Actions publishes it to the repository pool.
