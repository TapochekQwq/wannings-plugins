# Auto Cam Off for Valenced

Turns your camera off when a server owner, an administrator or a moderator joins your voice channel.
Port of the Vencord plugin Auto Cam Off by Kurtzon.

## On / off

- The **Auto Cam Off** switch in the voice bottom sheet, right after **Deafen** (same place as Fake Mute & Deafen).
- Plugin settings in Valenced: the **Auto Cam Off** switch at the top.
- `/autocamoff` flips the same switch.

## What it does

- Watches who joins your voice channel, and checks who is already there when you join or when the plugin starts.
- If that person is the server owner, has Administrator, or has a moderation or management permission, your camera is turned off.
- Only turns the camera off. It never turns it back on and does not touch your microphone.

## Settings

- Server owner, Administrators, Moderators and managers: which kind of staff counts.
- Ignore bots.
- Show a toast: say why the camera turned off.
- Ignored users: `/camoff-ignore user:<user>` adds or removes a user. Tap the row in settings to clear the list.

## Build

Part of [wanning's plugins](../../README.md): push to `main` and GitHub Actions publishes it to the repository pool.
