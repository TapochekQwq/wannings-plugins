# Auto Cam Off for Valenced

Turns your camera off when a server owner, an administrator or a moderator joins your voice channel.
Port of the Vencord plugin Auto Cam Off by Kurtzon.

## On / off

- The **Auto Cam Off** switch in the voice bottom sheet, right after **Deafen** (same place as Fake Mute & Deafen).
- Plugin settings in Valenced: the **Auto Cam Off** switch at the top.
- `/autocamoff` flips the same switch.

## What it does

Turns your camera off when one of these is in your voice channel (each one is optional):

- **Staff** (on by default): the server owner, an administrator, or someone with a moderation or management permission. Switch it off in settings with the **Staff** switch or `/camoff-staff`.
- **Anyone who joins** (off by default): every new person who joins your channel. People already there when you join are not counted. Switch: **Anyone who joins** in settings or `/camoff-anyone`.
- **Chosen users**: long-press a direct message in the DM list and tap **Turn camera off for <name>** (same place as "Ignore this DM in logger"), or open someone's profile and tap **Turn camera off for this user** (tap again to stop), or use `/camoff-target user:<user>`. This works even when Staff is off and also covers people already in the channel. Works in servers, DMs and group calls.

Only turns the camera off. It never turns it back on and does not touch your microphone.

## Settings

- Staff, Anyone who joins, Chosen users (tap the row to clear the list).
- Server owner, Administrators, Moderators and managers: which kind of staff counts (shown while Staff is on).
- Ignore bots.
- Show a toast: say why the camera turned off.
- Ignored users: `/camoff-ignore user:<user>` adds or removes a user who never triggers Staff or Anyone. A chosen user still counts.

## Build

Part of [wanning's plugins](../../README.md): push to `main` and GitHub Actions publishes it to the repository pool.
