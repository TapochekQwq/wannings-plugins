import { ToastActionCreators } from '@valenced/discord/actions'
import * as fluxCommon from '@valenced/discord/common/flux'
import { onFluxEventDispatched, Stores } from '@valenced/discord/flux'
import { getModules } from '@valenced/modules/finders'
import { withProps } from '@valenced/modules/finders/filters'
import { makeCommand, registerCommands, reply } from './commands'
import { registerDmSheetRow } from './dmsheet'
import patchProfile from './profile'
import SettingsComponent from './settings'
import { DefaultSettings } from './shared'
import { registerSheetSwitch } from './sheet'
import type { Command } from './commands'
import type { Settings } from './shared'

const bit = (n: number) => BigInt(1) << BigInt(n)
const ADMINISTRATOR = bit(3)
const MANAGEMENT =
	bit(1) | // kick
	bit(2) | // ban
	bit(4) | // manage channels
	bit(5) | // manage server
	bit(13) | // manage messages
	bit(22) | // mute members
	bit(23) | // deafen members
	bit(24) | // move members
	bit(28) | // manage roles
	bit(33) | // manage events
	bit(34) | // manage threads
	bit(40) // moderate members

type VoiceState = {
	userId: string
	channelId?: string | null
	oldChannelId?: string | null
}
type Role = { permissions?: bigint | string | number }
type User = { id: string; bot?: boolean; username?: string }

// Stores are read lazily and defensively: not all of them are typed.
const store = <T>(name: string) =>
	(Stores as unknown as Record<string, T>)[name]

const me = () =>
	store<{ getCurrentUser(): User | undefined }>('UserStore')?.getCurrentUser()
		?.id
const myVoiceChannel = () =>
	store<{ getVoiceChannelId(): string | null }>(
		'SelectedChannelStore',
	)?.getVoiceChannelId() ?? null

const asBig = (value: unknown): bigint => {
	try {
		return BigInt(value as never)
	} catch {
		return BigInt(0)
	}
}

let settingsRead: () => Settings = () => DefaultSettings
let settingsWrite: (value: Partial<Settings>) => Promise<void> = async () => {}
let videoActions: { setVideoEnabled?(enabled: boolean): void } | undefined

function rolesOf(guildId: string): Record<string, Role> {
	const roles = store<{
		getRolesSnapshot?(id: string): Record<string, Role>
		getRoles?(id: string): Record<string, Role>
	}>('GuildRoleStore')
	return roles?.getRolesSnapshot?.(guildId) ?? roles?.getRoles?.(guildId) ?? {}
}

function isStaff(guildId: string, userId: string): boolean {
	const s = settingsRead()
	if (s.ignored.includes(userId)) return false

	const user = store<{ getUser(id: string): User | undefined }>(
		'UserStore',
	)?.getUser(userId)
	if (s.ignoreBots && user?.bot) return false

	const guild = store<{
		getGuild(id: string): { ownerId?: string } | undefined
	}>('GuildStore')?.getGuild(guildId)
	if (guild?.ownerId === userId) return s.owners

	const member = store<{
		getMember(g: string, u: string): { roles?: string[] } | undefined
	}>('GuildMemberStore')?.getMember(guildId, userId)
	if (!member) return false

	const roles = rolesOf(guildId)
	// The @everyone role has the same id as the guild.
	let permissions = asBig(roles[guildId]?.permissions)
	for (const roleId of member.roles ?? [])
		permissions |= asBig(roles[roleId]?.permissions)

	if (permissions & ADMINISTRATOR) return s.admins
	return s.management && (permissions & MANAGEMENT) !== BigInt(0)
}

function cameraOn(): boolean {
	try {
		const engine = store<{ isVideoEnabled?(): boolean }>('MediaEngineStore')
		return Boolean(engine?.isVideoEnabled?.())
	} catch {
		return false
	}
}

function turnCameraOff(text: string) {
	if (!cameraOn()) return
	if (videoActions?.setVideoEnabled) videoActions.setVideoEnabled(false)
	else
		(
			fluxCommon as unknown as {
				Dispatcher: { dispatch(payload: object): unknown }
			}
		).Dispatcher.dispatch({
			type: 'MEDIA_ENGINE_SET_VIDEO_ENABLED',
			enabled: false,
		})
	if (settingsRead().notify)
		ToastActionCreators.open(`auto-cam-off-${Date.now()}`, {
			text,
			variant: 'default',
		})
}

const guildOf = (channelId: string) =>
	store<{
		getChannel(id: string): { guild_id?: string | null } | undefined
	}>('ChannelStore')?.getChannel(channelId)?.guild_id ?? undefined

/**
 * Should this person turn your camera off?
 * `fresh` is true for someone who just joined, false for someone already there.
 */
function triggers(
	guildId: string | undefined,
	userId: string,
	fresh: boolean,
): boolean {
	const s = settingsRead()
	if (userId === me()) return false
	// A user you picked always counts.
	if (s.targets.includes(userId)) return true
	if (s.ignored.includes(userId)) return false
	const user = store<{ getUser(id: string): User | undefined }>(
		'UserStore',
	)?.getUser(userId)
	if (s.ignoreBots && user?.bot) return false
	if (fresh && s.anyone) return true
	return s.staff && guildId !== undefined && isStaff(guildId, userId)
}

/** Checks everyone who is already in your channel. */
function checkChannel() {
	const channelId = myVoiceChannel()
	if (!channelId || !settingsRead().enabled) return
	const guildId = guildOf(channelId)

	const states =
		store<{
			getVoiceStatesForChannel(id: string): Record<string, VoiceState>
		}>('VoiceStateStore')?.getVoiceStatesForChannel(channelId) ?? {}
	for (const state of Object.values(states)) {
		if (!triggers(guildId, state.userId, false)) continue
		return turnCameraOff(
			settingsRead().targets.includes(state.userId)
				? `Camera turned off: ${nameOf(state.userId)} is here`
				: 'Camera turned off: someone with permissions is here',
		)
	}
}

function handleUpdates(updates: VoiceState[]) {
	if (!settingsRead().enabled) return
	const mine = me()
	const channelId = myVoiceChannel()
	if (!mine || !channelId) return
	const guildId = guildOf(channelId)

	for (const { userId, channelId: next, oldChannelId } of updates) {
		if (next !== channelId || oldChannelId === channelId) continue
		if (userId === mine) return checkChannel()
		if (!triggers(guildId, userId, true)) continue
		return turnCameraOff(`Camera turned off: ${nameOf(userId)} joined`)
	}
}

function nameOf(userId: string): string {
	const user = store<{
		getUser(id: string): (User & { globalName?: string }) | undefined
	}>('UserStore')?.getUser(userId)
	return user?.globalName || user?.username || userId
}

/** Adds or removes a user from the chosen list; returns true if now chosen. */
async function toggleTarget(userId: string): Promise<boolean> {
	const list = settingsRead().targets
	const chosen = !list.includes(userId)
	await settingsWrite({
		targets: chosen ? [...list, userId] : list.filter(id => id !== userId),
	})
	if (chosen) checkChannel()
	return chosen
}

/** Sets the master switch; used by the voice sheet and the command. */
function setEnabled(enabled: boolean): boolean {
	settingsWrite({ enabled })
	if (enabled) checkChannel()
	return enabled
}

/** Flips the master switch. */
const toggleEnabled = () => setEnabled(!settingsRead().enabled)

const commands: Command[] = [
	makeCommand('autocamoff', 'Turn Auto Cam Off on or off', (_args, ctx) => {
		reply(ctx, toggleEnabled() ? 'Auto Cam Off is on.' : 'Auto Cam Off is off.')
	}),
	makeCommand(
		'camoff-target',
		'Add or remove a user the camera turns off for',
		(args, ctx) => {
			const userId = args.find(arg => arg.name === 'user')?.value
			if (!userId) return reply(ctx, 'Pick a user.')
			toggleTarget(userId).then(chosen =>
				reply(
					ctx,
					chosen
						? `Camera will turn off for ${nameOf(userId)}.`
						: `${nameOf(userId)} removed from the list.`,
				),
			)
		},
		{ name: 'user', description: 'The user to add or remove' },
	),
	makeCommand(
		'camoff-anyone',
		'Turn off the camera for anyone who joins',
		(_args, ctx) => {
			const anyone = !settingsRead().anyone
			settingsWrite({ anyone })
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
			const staff = !settingsRead().staff
			settingsWrite({ staff })
			reply(ctx, staff ? 'Staff check is on.' : 'Staff check is off.')
		},
	),
	makeCommand(
		'camoff-ignore',
		'Add or remove a user from the Auto Cam Off ignore list',
		(args, ctx) => {
			const userId = args.find(arg => arg.name === 'user')?.value
			if (!userId) return reply(ctx, 'Pick a user.')
			const list = settingsRead().ignored
			if (list.includes(userId)) {
				settingsWrite({ ignored: list.filter(id => id !== userId) })
				reply(ctx, `${nameOf(userId)} is no longer ignored.`)
			} else {
				settingsWrite({ ignored: [...list, userId] })
				reply(ctx, `${nameOf(userId)} is now ignored.`)
			}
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
		settingsRead = () => ({ ...DefaultSettings, ...jsonStorage.cache })
		settingsWrite = value => jsonStorage.set(value)

		// Storage loads asynchronously; check the current channel once it has.
		const first = () => setTimeout(() => safe(checkChannel), 1000)
		const safe = (fn: () => void) => {
			try {
				fn()
			} catch (e) {
				self.reportError(e)
			}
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
				e => self.reportError(e),
			),
			patchProfile({
				isTarget: userId => settingsRead().targets.includes(userId),
				toggle: toggleTarget,
				nameOf,
				me,
				reportError: e => self.reportError(e),
			}),
			registerDmSheetRow({
				key: 'camoff-dm',
				row: (userId, name) => {
					if (userId === me()) return
					const chosen = settingsRead().targets.includes(userId)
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
								.catch(e => self.reportError(e))
						},
					}
				},
				reportError: e => self.reportError(e),
			}),
			...registerCommands(commands),
			getModules(withProps('setVideoEnabled'), exports => {
				videoActions = exports as typeof videoActions
			}),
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
				videoActions = undefined
				settingsRead = () => DefaultSettings
				settingsWrite = async () => {}
			},
		)
	},
	SettingsComponent,
})
