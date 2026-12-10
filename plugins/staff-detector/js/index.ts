import { ToastActionCreators } from '@valenced/discord/actions'
import { onFluxEventDispatched } from '@valenced/discord/flux'
import { getModules } from '@valenced/modules/finders'
import { withProps } from '@valenced/modules/finders/filters'
import { Vibration } from 'react-native'
import {
	makeCommand,
	registerCommands,
	reply,
	userArg,
} from '../../../lib/commands'
import {
	currentUserId,
	displayName,
	getChannel,
	guildIdOf,
	isGuildOwner,
	memberPermissions,
	store,
	voiceChannelId,
	voiceStatesIn,
} from '../../../lib/discord'
import { addLog, flushLog, loadLog, setPersist } from '../../../lib/log'
import patchProfile from '../../../lib/profile'
import { registerSheetSwitch } from '../../../lib/sheet'
import SettingsComponent from './settings'
import { DefaultSettings, PERMISSIONS } from './shared'
import { playNamed, setSoundModule } from './sound'
import type { VoiceState } from '../../../lib/discord'
import type { Settings } from './shared'

let readSettings: () => Settings = () => DefaultSettings
let writeSettings: (value: Partial<Settings>) => Promise<void> = async () => {}

/** flagged people in `watching`, so leaves only fire for someone we flagged */
const present = new Set<string>()
let watching: string | null = null
/** members we already logged as not loaded */
const noMember = new Set<string>()

/** Why someone counts as staff, empty when they don't. */
function staffReason(guildId: string, userId: string): string {
	const s = readSettings()
	if (isGuildOwner(guildId, userId))
		return s.ownerPermission ? 'server owner' : ''

	const permissions = memberPermissions(guildId, userId)
	if (permissions === null) {
		// usual reason for missing someone in a big server
		if (!noMember.has(userId)) {
			noMember.add(userId)
			addLog(
				'warn',
				'Member not loaded',
				`${displayName(userId)}: cannot check roles`,
			)
		}
		return ''
	}

	return PERMISSIONS.filter(
		p => s[p.key] && (permissions & p.bit) !== BigInt(0),
	)
		.map(p => p.label)
		.join(', ')
}

function judge(
	guildId: string,
	userId: string,
): { flag: boolean; why: string } {
	const s = readSettings()
	if (s.ignoredUsers.includes(userId)) return { flag: false, why: 'ignored' }

	const tracked = s.trackedUsers.includes(userId)
	const byTrack = { flag: tracked, why: tracked ? 'tracked' : 'filtered out' }
	if (s.onlyTracked)
		return tracked ? byTrack : { flag: false, why: 'only tracked users' }

	if (s.serverMode === 'include' && !s.serverIncludeIds.includes(guildId))
		return tracked ? byTrack : { flag: false, why: 'server not on the list' }
	if (s.serverMode === 'exclude' && s.serverExcludeIds.includes(guildId))
		return tracked ? byTrack : { flag: false, why: 'server is excluded' }

	if (tracked) return byTrack
	const reason = staffReason(guildId, userId)
	return reason
		? { flag: true, why: reason }
		: { flag: false, why: 'no staff permission' }
}

const flagged = (guildId: string, channelId: string) =>
	Object.keys(voiceStatesIn(channelId)).filter(
		id => id !== currentUserId() && judge(guildId, id).flag,
	)

function describe(channelId: string): string {
	const channel = getChannel(channelId)
	const guild = channel?.guild_id
		? store<{ getGuild(id: string): { name?: string } | undefined }>(
				'GuildStore',
			)?.getGuild(channel.guild_id)
		: undefined
	if (channel?.name && guild?.name) return `#${channel.name} - ${guild.name}`
	return channel?.name ? `#${channel.name}` : ''
}

function alert(text: string, variant: 'critical' | 'success', joined: boolean) {
	const s = readSettings()
	addLog(joined ? 'warn' : 'info', 'Alert', text)
	if (s.toasts)
		ToastActionCreators.open(`staff-detector-${Date.now()}`, { text, variant })
	if (s.sound)
		void playNamed(
			joined ? s.joinSound : s.leaveSound,
			joined ? 'staff joined' : 'staff left',
		)
	else addLog('info', 'Sound off', 'the sound switch is off in the settings')
	if (s.vibrate) {
		try {
			Vibration.vibrate(joined ? [0, 120, 80, 120] : 60)
		} catch (e) {
			addLog('warn', 'Vibration failed', String(e))
		}
	}
}

/** Looks at everyone already in the channel. */
function scanChannel(channelId: string, announce: boolean) {
	const guildId = guildIdOf(channelId)
	present.clear()
	watching = channelId
	if (!guildId)
		return void addLog(
			'info',
			'Not a server channel',
			'staff only exist in servers',
		)

	const found: string[] = []
	const others = Object.keys(voiceStatesIn(channelId)).filter(
		id => id !== currentUserId(),
	)
	for (const userId of others) {
		const verdict = judge(guildId, userId)
		if (!verdict.flag) continue
		present.add(userId)
		found.push(userId)
		addLog('info', `Staff in channel: ${displayName(userId)}`, verdict.why)
	}
	addLog(
		'info',
		`Scanned ${describe(channelId) || channelId}`,
		`${others.length} others in voice, ${found.length} staff, announce=${announce}`,
	)

	if (!announce || !found.length) return
	if (!readSettings().notifyAlreadyInVc)
		return void addLog('info', 'Already-there alert skipped', 'switch is off')
	const where = describe(channelId)
	const who = found.map(id => displayName(id)).join(', ')
	alert(
		found.length === 1
			? `${who} is already here - ${where}`
			: `${found.length} staff already here: ${who} - ${where}`,
		'critical',
		true,
	)
}

function handleUpdates(updates: VoiceState[]) {
	if (!readSettings().enabled) return
	const mine = currentUserId()
	const channelId = voiceChannelId()
	if (!mine || !channelId) {
		if (watching) addLog('info', 'You left voice', 'stopped watching')
		present.clear()
		watching = null
		return
	}
	const guildId = guildIdOf(channelId)
	if (!guildId) return

	// You joined or moved: start again from who is there.
	if (watching !== channelId) return scanChannel(channelId, true)

	for (const { userId, channelId: next, oldChannelId } of updates) {
		if (userId === mine) {
			if (next === channelId && oldChannelId !== channelId)
				return scanChannel(channelId, true)
			continue
		}
		const entered = next === channelId && oldChannelId !== channelId
		const left = oldChannelId === channelId && next !== channelId

		if (entered) {
			if (present.has(userId)) continue
			const verdict = judge(guildId, userId)
			if (!verdict.flag) {
				addLog('info', `Joined, not staff: ${displayName(userId)}`, verdict.why)
				continue
			}
			present.add(userId)
			addLog('info', `Staff joined: ${displayName(userId)}`, verdict.why)
			alert(
				`${displayName(userId)} joined - ${describe(channelId)}`,
				'critical',
				true,
			)
		} else if (left && present.delete(userId)) {
			addLog('info', `Staff left: ${displayName(userId)}`)
			const remaining = present.size
			alert(
				`${displayName(userId)} left - ${describe(channelId)}${
					remaining > 0
						? ` - ${remaining} staff remaining`
						: ' - No staff remaining'
				}`,
				'success',
				false,
			)
		}
	}
}

function setEnabled(enabled: boolean): boolean {
	writeSettings({ enabled })
	if (enabled) {
		const channelId = voiceChannelId()
		if (channelId) scanChannel(channelId, false)
	} else {
		present.clear()
		watching = null
	}
	return enabled
}

/** Returns true if the id is on the list now. */
async function toggleInList(
	key:
		| 'trackedUsers'
		| 'ignoredUsers'
		| 'serverIncludeIds'
		| 'serverExcludeIds',
	id: string,
): Promise<boolean> {
	const list = readSettings()[key]
	const added = !list.includes(id)
	await writeSettings({
		[key]: added ? [...list, id] : list.filter(entry => entry !== id),
	} as Partial<Settings>)
	const channelId = voiceChannelId()
	if (channelId) scanChannel(channelId, false)
	return added
}

const userOption = { name: 'user', description: 'The user' }

const commands = [
	makeCommand(
		'staffdetector',
		'Turn Staff Detector on or off',
		(_args, ctx) => {
			reply(
				ctx,
				setEnabled(!readSettings().enabled)
					? 'Staff Detector is on.'
					: 'Staff Detector is off.',
			)
		},
	),
	makeCommand(
		'staff-here',
		'List the staff in your voice channel',
		(_args, ctx) => {
			const channelId = voiceChannelId()
			if (!channelId) return reply(ctx, 'You are not in a voice channel.')
			const guildId = guildIdOf(channelId)
			if (!guildId) return reply(ctx, 'Staff only exist in servers.')
			const names = flagged(guildId, channelId).map(id => displayName(id))
			reply(
				ctx,
				names.length
					? `Staff here (${names.length}): ${names.join(', ')}`
					: 'No staff in your voice channel.',
			)
		},
	),
	makeCommand(
		'staff-track',
		'Always flag a user, even without staff permissions',
		(args, ctx) => {
			const userId = userArg(args)
			if (!userId) return reply(ctx, 'Pick a user.')
			toggleInList('trackedUsers', userId).then(added =>
				reply(
					ctx,
					added
						? `${displayName(userId)} is now tracked.`
						: `${displayName(userId)} is no longer tracked.`,
				),
			)
		},
		userOption,
	),
	makeCommand(
		'staff-ignore',
		'Never flag a user, whatever their permissions',
		(args, ctx) => {
			const userId = userArg(args)
			if (!userId) return reply(ctx, 'Pick a user.')
			toggleInList('ignoredUsers', userId).then(added =>
				reply(
					ctx,
					added
						? `${displayName(userId)} is now ignored.`
						: `${displayName(userId)} is no longer ignored.`,
				),
			)
		},
		userOption,
	),
	makeCommand(
		'staff-server',
		'Add or remove the server you are in from the server list',
		(_args, ctx) => {
			const { serverMode } = readSettings()
			if (serverMode === 'all')
				return reply(
					ctx,
					'Set the server filter to a list mode in the plugin settings first.',
				)
			const channelId = voiceChannelId()
			const guildId = channelId ? guildIdOf(channelId) : undefined
			if (!guildId) return reply(ctx, 'Join a voice channel in a server first.')
			toggleInList(
				serverMode === 'include' ? 'serverIncludeIds' : 'serverExcludeIds',
				guildId,
			).then(added =>
				reply(
					ctx,
					added
						? 'This server is now on the list.'
						: 'This server is no longer on the list.',
				),
			)
		},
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

		const begin = () => {
			loadLog(readSettings().log)
			setPersist(entries => void jsonStorage.set({ log: entries }))
			const st = readSettings()
			addLog(
				'info',
				'Session started',
				`${st.enabled ? 'on' : 'off'}, sound ${st.sound ? `${st.joinSound}/${st.leaveSound}` : 'off'}, toast ${st.toasts ? 'on' : 'off'}, mode ${st.serverMode}`,
			)
		}

		const safe = (fn: () => void) => {
			try {
				fn()
			} catch (e) {
				self.reportError(e)
			}
		}

		// look at the current channel once settings are loaded
		const first = () => {
			safe(begin)
			return setTimeout(
				() =>
					safe(() => {
						const channelId = voiceChannelId()
						if (channelId && readSettings().enabled)
							scanChannel(channelId, true)
					}),
				1000,
			)
		}
		if (jsonStorage.loaded) first()
		else
			jsonStorage
				.get()
				.catch(e => self.reportError(e))
				.then(first)

		cleanup(
			registerSheetSwitch(
				{
					store: jsonStorage,
					defaults: DefaultSettings,
					isActive: s => s.enabled,
					icons: ['ShieldIcon', 'ShieldUserIcon', 'EyeIcon'],
					label: 'Staff Detector',
					subLabel: 'Alerts you when staff join or leave your channel',
					onChange: value => {
						const on = setEnabled(value)
						ToastActionCreators.open('STAFF_DETECTOR', {
							text: `Staff Detector ${on ? 'on' : 'off'}`,
							variant: on ? 'success' : 'critical',
						})
					},
				},
				e => self.reportError(e),
			),
			patchProfile({
				title: 'Staff Detector',
				row: userId => {
					if (userId === currentUserId()) return null
					const tracked = readSettings().trackedUsers.includes(userId)
					return {
						label: tracked
							? `Tracking ${displayName(userId)}`
							: `Track ${displayName(userId)}`,
						subLabel: tracked
							? 'Tap to stop'
							: 'Alert when this user joins your voice channel, even without staff permissions',
					}
				},
				press: userId => toggleInList('trackedUsers', userId),
				reportError: e => self.reportError(e),
			}),
			...registerCommands(commands),
			getModules(
				withProps<{
					createSound?: unknown
					createSoundForPack?: unknown
					playSound?: (name: string) => unknown
				}>('createSound', 'createSoundForPack', 'playSound'),
				module => {
					setSoundModule(module)
					addLog('ok', 'Sound module found', 'on load')
				},
			),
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
				present.clear()
				noMember.clear()
				watching = null
				setSoundModule(undefined)
				flushLog()
				setPersist(undefined)
				readSettings = () => DefaultSettings
				writeSettings = async () => {}
			},
		)
	},
	SettingsComponent,
})
