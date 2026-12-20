# Leash Yourself for Valenced

Leash yourself to another user and get pulled into their voice channel. AKA Follow user.
Port of the Vencord plugin Leash Yourself by Mr_PanoZzz.

## Profile and DM

Long-press a direct message in the DM list and tap **Leash yourself to <name>** (or **Unleash from <name>**), the row sits at the bottom of the sheet like "Ignore this DM in logger".

Open a user profile and tap the Leash Yourself card to leash or unleash.

## Commands

- `/leash user:<user>` leashes you to a user. Run it again with the same user to unleash.
- `/unleash` removes the leash.
- `/leash-pull` joins your handler's voice channel now.

## Settings

Open the plugin settings in Valenced.

- Pull on leash set: join the handler's channel when you leash.
- Only manual trigger: move only with `/leash-pull`.
- Disconnect when handler leaves.
- Pull back: return to the handler if you are moved away.
- Mute on join: mute your microphone when you join your handler.
- Wait for space: join when the handler's full channel gets a free slot.

## Build

Part of [wanning's plugins](../../README.md): push to `main` and GitHub Actions publishes it to the repository pool.
