import { ToastActionCreators } from '@valenced/discord/actions'
import { onFluxEventDispatched } from '@valenced/discord/flux'
import { getModules } from '@valenced/modules/finders'
import { withProps } from '@valenced/modules/finders/filters'
import {
	makeCommand,
	registerCommands,
	reply,
	userArg,
} from '../../../lib/commands'
import {
	bit,
	currentUserId,
	dispatch,
	displayName,
	getUser,
	guildIdOf,
	isGuildOwner,
	memberPermissions,
	showToast,
	store,
	voiceChannelId,
	voiceStatesIn,
} from '../../../lib/discord'
import { registerDmSheetRow } from '../../../lib/dmsheet'
import patchProfile from '../../../lib/profile'
import { registerSheetSwitch } from '../../../lib/sheet'
import SettingsComponent from './settings'
import { DefaultSettings } from './shared'
import type { VoiceState } from '../../../lib/discord'
import type { Settings } from './shared'

const ADMINISTRATOR = bit(3)
const MANAGEMENT = [
	1, // kick
	2, // ban
	4, // manage channels
	5, // manage server
	13, // manage messages
	22, // mute members
	23, // deafen members
	24, // move members
	28, // manage roles
	33, // manage events
	34, // manage threads
	40, // timeout members
].reduce((mask, n) => mask | bit(n), BigInt(0))

let readSettings: () => Settings = () => DefaultSettings
let writeSettings: (value: Partial<Settings>) => Promise<void> = async () => {}
let videoActions: { setVideoEnabled?(enabled: boolean): void } | undefined

function isStaff(guildId: string, userId: string): boolean {
	const s = readSettings()
	if (isGuildOwner(guildId, userId)) return s.owners
	const permissions = memberPermissions(guildId, userId)
	if (permissions === null) return false
	if (permissions & ADMINISTRATOR) return s.admins
	return s.management && (permissions & MANAGEMENT) !== BigInt(0)
}

/** `fresh` is true for someone who just joined, false for someone already there. */
function triggers(guildId: string | undefined, userId: string, fresh: boolean) {
	const s = readSettings()
	if (userId === currentUserId()) return false
	if (s.targets.includes(userId)) return true
	if (s.ignored.includes(userId)) return false
	if (s.ignoreBots && getUser(userId)?.bot) return false
	if (fresh && s.anyone) return true
	return s.staff && guildId !== undefined && isStaff(guildId, userId)
}

function cameraOn() {
	try {
		return Boolean(
			store<{ isVideoEnabled?(): boolean }>(
				'MediaEngineStore',
			)?.isVideoEnabled?.(),
		)
	} catch {
		return false
	}
}

function turnCameraOff(text: string) {
	if (!cameraOn()) return
	if (videoActions?.setVideoEnabled) videoActions.setVideoEnabled(false)
	else dispatch({ type: 'MEDIA_ENGINE_SET_VIDEO_ENABLED', enabled: false })
	if (readSettings().notify) showToast('auto-cam-off', text)
}

/** Looks at everyone already in your channel. */
function checkChannel() {
	const channelId = voiceChannelId()
	if (!channelId || !readSettings().enabled) return
	const guildId = guildIdOf(channelId)

	for (const userId of Object.keys(voiceStatesIn(channelId))) {
		if (!triggers(guildId, userId, false)) continue
		return turnCameraOff(
			readSettings().targets.includes(userId)
				? `Camera turned off: ${displayName(userId)} is here`
				: 'Camera turned off: someone with permissions is here',
		)
	}
}

function handleUpdates(updates: VoiceState[]) {
	if (!readSettings().enabled) return
	const me = currentUserId()
	const channelId = voiceChannelId()
	if (!me || !channelId) return
	const guildId = guildIdOf(channelId)

	for (const { userId, channelId: next, oldChannelId } of updates) {
		if (next !== channelId || oldChannelId === channelId) continue
		if (userId === me) return checkChannel()
		if (triggers(guildId, userId, true))
			return turnCameraOff(`Camera turned off: ${displayName(userId)} joined`)
	}
}

/** Returns true if the user is on the list now. */
async function toggleTarget(userId: string) {
	const list = readSettings().targets
	const chosen = !list.includes(userId)
	await writeSettings({
		targets: chosen ? [...list, userId] : list.filter(id => id !== userId),
	})
	if (chosen) checkChannel()
	return chosen
}

function setEnabled(enabled: boolean) {
	writeSettings({ enabled })
	if (enabled) checkChannel()
	return enabled
}

const commands = [
	makeCommand('autocamoff', 'Turn Auto Cam Off on or off', (_args, ctx) => {
		const on = setEnabled(!readSettings().enabled)
		reply(ctx, on ? 'Auto Cam Off is on.' : 'Auto Cam Off is off.')
	}),
	makeCommand(
		'camoff-target',
		'Add or remove a user the camera turns off for',
		(args, ctx) => {
			const userId = userArg(args)
			if (!userId) return reply(ctx, 'Pick a user.')
			const name = displayName(userId)
			toggleTarget(userId).then(chosen =>
				reply(
					ctx,
					chosen
						? `Camera will turn off for ${name}.`
						: `${name} removed from the list.`,
				),
			)
		},
		{ name: 'user', description: 'The user to add or remove' },
	),
	makeCommand(
		'camoff-anyone',
		'Turn off the camera for anyone who joins',
		(_args, ctx) => {
			const anyone = !readSettings().anyone
			writeSettings({ anyone })
			reply(
				ctx,
				anyone
					? 'Camera turns off for anyone who joins.'
					: 'Anyone mode is off.',
			)
		},
	),
	makeCommand(
		'camoff-staff',
		'Turn off the camera for staff who join',
		(_args, ctx) => {
			const staff = !readSettings().staff
			writeSettings({ staff })
			reply(ctx, staff ? 'Staff check is on.' : 'Staff check is off.')
		},
	),
	makeCommand(
		'camoff-ignore',
		'Add or remove a user from the Auto Cam Off ignore list',
		(args, ctx) => {
			const userId = userArg(args)
			if (!userId) return reply(ctx, 'Pick a user.')
			const list = readSettings().ignored
			const ignored = !list.includes(userId)
			writeSettings({
				ignored: ignored ? [...list, userId] : list.filter(id => id !== userId),
			})
			reply(
				ctx,
				`${displayName(userId)} ${ignored ? 'is now ignored' : 'is no longer ignored'}.`,
			)
		},
		{ name: 'user', description: 'The user to ignore or stop ignoring' },
	),
]

export default plugin<{ jsonStorage: Settings }>({
	jsonStorage: {
		load: true,
		default: DefaultSettings,
	},
	start({ cleanup, jsonStorage, plugin: self }) {
		readSettings = () => ({ ...DefaultSettings, ...jsonStorage.cache })
		writeSettings = value => jsonStorage.set(value)

		const report = (e: unknown) => self.reportError(e)
		const safe = (fn: () => void) => {
			try {
				fn()
			} catch (e) {
				report(e)
			}
		}

		// check whoever is already there once settings are loaded
		const firstCheck = () => setTimeout(() => safe(checkChannel), 1000)
		if (jsonStorage.loaded) firstCheck()
		else jsonStorage.get().catch(report).then(firstCheck)

		cleanup(
			registerSheetSwitch(
				{
					store: jsonStorage,
					defaults: DefaultSettings,
					isActive: s => s.enabled,
					icons: ['VideoSlashIcon', 'VideoIcon', 'EyeIcon'],
					label: 'Auto Cam Off',
					subLabel:
						'Turns your camera off when staff, anyone or chosen users join',
					onChange: value => {
						const on = setEnabled(value)
						ToastActionCreators.open('AUTO_CAM_OFF', {
							text: `Auto Cam Off ${on ? 'on' : 'off'}`,
							variant: on ? 'success' : 'critical',
						})
					},
				},
				report,
			),
			patchProfile({
				title: 'Auto Cam Off',
				row: userId => {
					if (userId === currentUserId()) return null
					return readSettings().targets.includes(userId)
						? {
								label: `Camera turns off for ${displayName(userId)}`,
								subLabel: 'Tap to stop',
							}
						: {
								label: 'Turn camera off for this user',
								subLabel:
									'Your camera turns off when this user is in your voice channel',
							}
				},
				press: toggleTarget,
				reportError: report,
			}),
			registerDmSheetRow({
				key: 'camoff-dm',
				row: (userId, name) => {
					if (userId === currentUserId()) return
					const chosen = readSettings().targets.includes(userId)
					return {
						label: chosen
							? `Stop turning camera off for ${name}`
							: `Turn camera off for ${name}`,
						icons: ['VideoSlashIcon', 'VideoIcon'],
						action: () => {
							toggleTarget(userId)
								.then(now =>
									ToastActionCreators.open('AUTO_CAM_OFF_TARGET', {
										text: now
											? `Camera will turn off for ${name}`
											: `${name} removed from Auto Cam Off`,
										variant: now ? 'success' : 'default',
									}),
								)
								.catch(report)
						},
					}
				},
				reportError: report,
			}),
			...registerCommands(commands),
			getModules(withProps('setVideoEnabled'), exports => {
				videoActions = exports as typeof videoActions
			}),
			onFluxEventDispatched<{ voiceStates: VoiceState[] }>(
				'VOICE_STATE_UPDATES',
				payload => {
					// let the stores handle the event first
					const updates = [...(payload.voiceStates ?? [])]
					setTimeout(() => safe(() => handleUpdates(updates)), 0)
					return payload
				},
			),
			() => {
				videoActions = undefined
				readSettings = () => DefaultSettings
				writeSettings = async () => {}
			},
		)
	},
	SettingsComponent,
})
