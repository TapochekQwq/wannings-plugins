# Staff Detector for Valenced

Alerts you when server staff (the owner, administrators, moderators) join or leave your voice channel.
Port of the StaffDetector plugin by irritably and zFrxncesck1.

## On / off

- The **Staff Detector** switch in the voice bottom sheet, right after **Deafen**.
- Plugin settings in Valenced: the **Staff Detector** switch at the top.
- `/staffdetector` flips the same switch.

## What it does

- When someone with a watched permission joins your voice channel you get a toast, a sound and a vibration. The same when they leave, with how many staff remain.
- When you join a channel, staff who are already there are reported too.
- Staff are found from the permissions of their roles, or because they own the server. Pick which permissions count in the settings.

## Commands

- `/staff-here` lists the staff in your voice channel now.
- `/staff-track user:<user>` always flags a user, even without staff permissions (undercover alts). You can also open a profile and tap **Track <name>**.
- `/staff-ignore user:<user>` never flags a user.
- `/staff-server` adds or removes the server of your voice channel from the server list.

## Settings

- Alerts: toast, sound (Discord's own join and leave sounds), vibration, staff already there.
- Servers: all servers, only listed servers, or all except listed servers. Tap the row to change the mode.
- Users: tracked users, only tracked users, ignored users. Tap a row to clear its list.
- Who counts as staff: server owner and the 12 permissions of the original.

## Sounds and test

- Pick the sound for **join** and for **leave** separately (tap the row, then a sound; it plays as a preview). Discord's own sounds only; Discodo and the activity sounds are left out.
- **Test join alert** and **Test leave alert** run a full alert (toast, sound, vibration as set); the sound plays even when the sound switch is off.
- Settings are compact: filters, staff permissions and the log are collapsed rows that open when tapped.
- If a sound does not play, the log says why (sound module missing, or the error Discord returned).

## Log

The settings end with a log kept across reloads (last 200 entries): who was scanned and why they count as staff (or why not), every alert, sound results, members that are not loaded (cannot be checked). **Copy log** puts it on the clipboard as plain text.

## Not in this port

- The red highlight of staff names in the voice list (it patches the desktop interface).
- Uploaded or linked custom sounds and desktop notifications: the app uses Discord's own sounds instead.
- The console log of every user and role in the channel.

## Build

Part of [wanning's plugins](../../README.md): push to `main` and GitHub Actions publishes it to the repository pool.
