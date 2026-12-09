import { ToastActionCreators } from '@valenced/discord/actions'
import { onFluxEventDispatched, Stores } from '@valenced/discord/flux'
import { getModules } from '@valenced/modules/finders'
import { withProps } from '@valenced/modules/finders/filters'
import { Vibration } from 'react-native'
import { makeCommand, registerCommands, reply } from './commands'
import patchProfile from './profile'
import SettingsComponent from './settings'
import { DefaultSettings, PERMISSIONS } from './shared'
import { registerSheetSwitch } from './sheet'
import type { Command } from './commands'
import type { Settings } from './shared'

type VoiceState = {
	userId: string
	channelId?: string | null
	oldChannelId?: string | null
	guildId?: string | null
}
type Role = { permissions?: bigint | string | number }
type User = { id: string; username?: string; globalName?: string }
type Channel = { name?: string; guild_id?: string | null }

// Stores are read lazily and defensively: not all of them are typed.
const store = <T>(name: string) =>
	(Stores as unknown as Record<string, T>)[name]

const me = () =>
	store<{ getCurrentUser(): User | undefined }>('UserStore')?.getCurrentUser()
		?.id
const myChannel = () =>
	store<{ getVoiceChannelId(): string | null }>(
		'SelectedChannelStore',
	)?.getVoiceChannelId() ?? null
const channelById = (id: string) =>
	store<{ getChannel(id: string): Channel | undefined }>(
		'ChannelStore',
	)?.getChannel(id)
const guildOfChannel = (id: string) => channelById(id)?.guild_id ?? undefined

function nameOf(userId: string): string {
	const user = store<{ getUser(id: string): User | undefined }>(
		'UserStore',
	)?.getUser(userId)
	return user?.globalName || user?.username || userId
}

const asBig = (value: unknown): bigint => {
	try {
		return BigInt(value as never)
	} catch {
		return BigInt(0)
	}
}

let readSettings: () => Settings = () => DefaultSettings
let writeSettings: (value: Partial<Settings>) => Promise<void> = async () => {}
let sounds: { playSound?: (name: string) => unknown } | undefined

/** Staff seen in the channel you are in, so a leave only fires for someone we flagged. */
const present = new Set<string>()
/** The channel `present` belongs to. */
let watching: string | null = null

function rolesOf(guildId: string): Record<string, Role> {
	const roles = store<{
		getRolesSnapshot?(id: string): Record<string, Role>
		getRoles?(id: string): Record<string, Role>
	}>('GuildRoleStore')
	return roles?.getRolesSnapshot?.(guildId) ?? roles?.getRoles?.(guildId) ?? {}
}

function hasStaffPermission(guildId: string, userId: string): boolean {
	const s = readSettings()

	const guild = store<{
		getGuild(id: string): { ownerId?: string } | undefined
	}>('GuildStore')?.getGuild(guildId)
	if (guild?.ownerId === userId) return s.ownerPermission

	const member = store<{
		getMember(g: string, u: string): { roles?: string[] } | undefined
	}>('GuildMemberStore')?.getMember(guildId, userId)
	if (!member) return false

	const roles = rolesOf(guildId)
	// The @everyone role has the same id as the guild.
	let permissions = asBig(roles[guildId]?.permissions)
	for (const roleId of member.roles ?? [])
		permissions |= asBig(roles[roleId]?.permissions)

	let watched = BigInt(0)
	for (const permission of PERMISSIONS)
		if (s[permission.key]) watched |= permission.bit
	return (permissions & watched) !== BigInt(0)
}

/** Should this person be reported? Follows the filters of the settings. */
function shouldFlag(guildId: string, userId: string): boolean {
	const s = readSettings()
	if (s.ignoredUsers.includes(userId)) return false

	const tracked = s.trackedUsers.includes(userId)
	if (s.onlyTracked) return tracked

	if (s.serverMode === 'include' && !s.serverIncludeIds.includes(guildId))
		return tracked
	if (s.serverMode === 'exclude' && s.serverExcludeIds.includes(guildId))
		return tracked

	return tracked || hasStaffPermission(guildId, userId)
}

function describe(channelId: string): string {
	const channel = channelById(channelId)
	const guild = channel?.guild_id
		? store<{ getGuild(id: string): { name?: string } | undefined }>(
				'GuildStore',
			)?.getGuild(channel.guild_id)
		: undefined
	if (channel?.name && guild?.name) return `#${channel.name} - ${guild.name}`
	return channel?.name ? `#${channel.name}` : ''
}

function playSound(name: string) {
	try {
		sounds?.playSound?.(name)
	} catch {}
}

function alert(text: string, variant: 'critical' | 'success', joined: boolean) {
	const s = readSettings()
	if (s.toasts)
		ToastActionCreators.open(`staff-detector-${Date.now()}`, { text, variant })
	if (s.sound) playSound(joined ? 'user_join' : 'user_leave')
	if (s.vibrate) {
		try {
			Vibration.vibrate(joined ? [0, 120, 80, 120] : 60)
		} catch {}
	}
}

/** Looks at everyone who is already in your channel. */
function scanChannel(channelId: string, announce: boolean) {
	const guildId = guildOfChannel(channelId)
	present.clear()
	watching = channelId
	if (!guildId) return

	const states =
		store<{
			getVoiceStatesForChannel(id: string): Record<string, VoiceState>
		}>('VoiceStateStore')?.getVoiceStatesForChannel(channelId) ?? {}
	const found: string[] = []
	for (const userId of Object.keys(states)) {
		if (userId === me() || !shouldFlag(guildId, userId)) continue
		present.add(userId)
		found.push(userId)
	}

	if (!announce || !found.length || !readSettings().notifyAlreadyInVc) return
	const where = describe(channelId)
	const who = found.map(id => nameOf(id)).join(', ')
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
	const mine = me()
	const channelId = myChannel()
	if (!mine || !channelId) {
		present.clear()
		watching = null
		return
	}
	const guildId = guildOfChannel(channelId)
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
			if (present.has(userId) || !shouldFlag(guildId, userId)) continue
			present.add(userId)
			alert(
				`${nameOf(userId)} joined - ${describe(channelId)}`,
				'critical',
				true,
			)
		} else if (left && present.delete(userId)) {
			const remaining = present.size
			alert(
				`${nameOf(userId)} left - ${describe(channelId)}${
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

/** Sets the master switch; used by the voice sheet and the command. */
function setEnabled(enabled: boolean): boolean {
	writeSettings({ enabled })
	if (enabled) {
		const channelId = myChannel()
		if (channelId) scanChannel(channelId, false)
	} else {
		present.clear()
		watching = null
	}
	return enabled
}

/** Adds or removes an id in one of the settings lists; returns true if now listed. */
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
	// A changed list changes who counts.
	const channelId = myChannel()
	if (channelId) scanChannel(channelId, false)
	return added
}

const userOption = { name: 'user', description: 'The user' }

const commands: Command[] = [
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
			const channelId = myChannel()
			if (!channelId) return reply(ctx, 'You are not in a voice channel.')
			const guildId = guildOfChannel(channelId)
			if (!guildId) return reply(ctx, 'Staff only exist in servers.')
			const states =
				store<{
					getVoiceStatesForChannel(id: string): Record<string, VoiceState>
				}>('VoiceStateStore')?.getVoiceStatesForChannel(channelId) ?? {}
			const names = Object.keys(states)
				.filter(id => id !== me() && shouldFlag(guildId, id))
				.map(id => nameOf(id))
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
			const userId = args.find(arg => arg.name === 'user')?.value
			if (!userId) return reply(ctx, 'Pick a user.')
			toggleInList('trackedUsers', userId).then(added =>
				reply(
					ctx,
					added
						? `${nameOf(userId)} is now tracked.`
						: `${nameOf(userId)} is no longer tracked.`,
				),
			)
		},
		userOption,
	),
	makeCommand(
		'staff-ignore',
		'Never flag a user, whatever their permissions',
		(args, ctx) => {
			const userId = args.find(arg => arg.name === 'user')?.value
			if (!userId) return reply(ctx, 'Pick a user.')
			toggleInList('ignoredUsers', userId).then(added =>
				reply(
					ctx,
					added
						? `${nameOf(userId)} is now ignored.`
						: `${nameOf(userId)} is no longer ignored.`,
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
			const channelId = myChannel()
			const guildId = channelId ? guildOfChannel(channelId) : undefined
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

		const safe = (fn: () => void) => {
			try {
				fn()
			} catch (e) {
				self.reportError(e)
			}
		}

		// Storage loads asynchronously; look at the current channel once it has.
		const first = () =>
			setTimeout(
				() =>
					safe(() => {
						const channelId = myChannel()
						if (channelId && readSettings().enabled)
							scanChannel(channelId, true)
					}),
				1000,
			)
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
					if (userId === me()) return null
					const tracked = readSettings().trackedUsers.includes(userId)
					return {
						label: tracked
							? `Tracking ${nameOf(userId)}`
							: `Track ${nameOf(userId)}`,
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
					sounds = module
				},
			),
			onFluxEventDispatched<{ voiceStates: VoiceState[] }>(
				'VOICE_STATE_UPDATES',
				payload => {
					// Run after the stores handled the event.
					const updates = [...(payload.voiceStates ?? [])]
					setTimeout(() => safe(() => handleUpdates(updates)), 0)
					return payload
				},
			),
			() => {
				present.clear()
				watching = null
				sounds = undefined
				readSettings = () => DefaultSettings
				writeSettings = async () => {}
			},
		)
	},
	SettingsComponent,
})
