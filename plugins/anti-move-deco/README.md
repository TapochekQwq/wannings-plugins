# Anti Move Deco for Valenced

Keeps you in your voice channel: if someone moves you or disconnects you, the plugin puts you back.
Port of the AntiMoveDeco plugin from Nightcord.

## On / off

- The **Anti Move Deco** switch in the voice bottom sheet, right after **Deafen** (same place as Fake Mute & Deafen).
- Plugin settings in Valenced: the **Anti Move Deco** switch at the top.
- `/antimove` flips the same switch. You have to be in a voice channel; that channel is the one being protected.

## What it does

- If another person moves you to a different channel or disconnects you, you are put back after half a second.
- If you leave or switch channels yourself (hang-up button or the channel list), the plugin lets you: leaving turns the protection off, switching moves it to the new channel.
- It gives up and turns itself off if it cannot rejoin (no permission, or five failed tries in a row).

## Settings

- Show a toast when you were put back.

## Build

Part of [wanning's plugins](../../README.md): push to `main` and GitHub Actions publishes it to the repository pool.
