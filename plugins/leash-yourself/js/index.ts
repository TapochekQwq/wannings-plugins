import { ToastActionCreators } from '@valenced/discord/actions'
import { onFluxEventDispatched, Stores } from '@valenced/discord/flux'
import { getModules } from '@valenced/modules/finders'
import { withProps } from '@valenced/modules/finders/filters'
import { instead } from '@valenced/patcher'
import { registerDmSheetRow } from './dmsheet'
import patchProfile from './profile'
import SettingsComponent from './settings'
import { DefaultSettings } from './shared'
import type { Settings } from './shared'

const COMMAND_TYPE_CHAT = 1
const INPUT_TYPE_BUILT_IN = 0
const OPTION_TYPE_USER = 6
const CHANNEL_TYPE_DM = 1
const CHANNEL_TYPE_GROUP_DM = 3

const CONNECT = BigInt(1) << BigInt(20)
const MOVE_MEMBERS = BigInt(1) << BigInt(24)

type Channel = { id: string; type: number; userLimit?: number }
type VoiceState = {
	userId: string
	selfMute?: boolean
	channelId?: string | null
	oldChannelId?: string | null
}
type CommandArg = { name: string; value: string }
type CommandContext = { channel: { id: string } }

type Command = {
	id?: string
	name: string
	description: string
	displayName: string
	displayDescription: string
	untranslatedName: string
	untranslatedDescription: string
	applicationId: string
	type: number
	inputType: number
	shouldHide: () => boolean
	options?: {
		name: string
		displayName: string
		description: string
		displayDescription: string
		type: number
		required: boolean
	}[]
	execute: (args: CommandArg[], ctx: CommandContext) => void
}

type CommandsModule = {
	getBuiltInCommands(
		types: number | number[],
		all?: boolean,
		unused?: boolean,
	): { id: string; type: number }[]
}
type MessagesModule = {
	sendBotMessage(channelId: string, content: string): void
}
type VoiceActions = { selectVoiceChannel(channelId: string | null): void }
type ChannelUtils = {
	isChannelFull(
		channel: Channel,
		voiceStates: unknown,
		guilds: unknown,
	): boolean
}

type ChannelStore = { getChannel(id: string): Channel | undefined }
type UserStore = {
	getCurrentUser(): { id: string }
	getUser(id: string): { username?: string } | undefined
}
type PermissionStore = { can(permission: bigint, channel: Channel): boolean }
type VoiceStateStore = {
	getVoiceStateForUser(userId: string): VoiceState | undefined
	getVoiceStatesForChannel(channelId: string): Record<string, VoiceState>
}
type MuteActions = {
	toggleSelfMute?: (...args: unknown[]) => void
	setSelfMute?: (...args: unknown[]) => void
}
type MediaEngineStore = { isSelfMute?: () => boolean }
type SelectedChannelStore = { getVoiceChannelId(): string | null }

let messages: MessagesModule | undefined
let voiceActions: VoiceActions | undefined
let channelUtils: ChannelUtils | undefined
let muteActions: MuteActions | undefined
let readSettings: () => Settings = () => DefaultSettings
let writeSettings: (value: Partial<Settings>) => Promise<void> = async () => {}

const channels = () => Stores.ChannelStore as unknown as ChannelStore
const users = () => Stores.UserStore as unknown as UserStore
const permissions = () => Stores.PermissionStore as unknown as PermissionStore
const voiceStates = () => Stores.VoiceStateStore as unknown as VoiceStateStore
const selected = () =>
	Stores.SelectedChannelStore as unknown as SelectedChannelStore

const myChannelId = () => selected().getVoiceChannelId() ?? null
const channelOf = (userId: string) =>
	userId
		? (voiceStates().getVoiceStateForUser(userId)?.channelId ?? null)
		: null
const nameOf = (userId: string) => users().getUser(userId)?.username ?? userId
const isPrivate = (channel: Channel) =>
	channel.type === CHANNEL_TYPE_DM || channel.type === CHANNEL_TYPE_GROUP_DM

function toast(text: string, variant: 'default' | 'success' | 'critical') {
	ToastActionCreators.open(`leash-yourself-${Date.now()}`, { text, variant })
}

function memberCount(channelId: string) {
	return Object.keys(voiceStates().getVoiceStatesForChannel(channelId) ?? {})
		.length
}

function isFull(channel: Channel) {
	const limit = channel.userLimit ?? 0
	if (limit <= 0) return false
	if (channelUtils) {
		try {
			return channelUtils.isChannelFull(
				channel,
				voiceStates(),
				Stores.GuildStore,
			)
		} catch {}
	}
	return memberCount(channel.id) >= limit
}

function isSelfMuted(): boolean {
	try {
		const engine = Stores.MediaEngineStore as unknown as MediaEngineStore
		if (typeof engine?.isSelfMute === 'function') return engine.isSelfMute()
	} catch {}
	return Boolean(
		voiceStates().getVoiceStateForUser(users().getCurrentUser().id)?.selfMute,
	)
}

/** Mutes the microphone if it is on. */
function muteSelf() {
	if (!muteActions || isSelfMuted()) return
	if (muteActions.setSelfMute) muteActions.setSelfMute(true)
	else muteActions.toggleSelfMute?.()
}

/** Mutes right away, and again if joining switched the microphone back on. */
function muteAfterJoin() {
	if (!readSettings().muteOnJoin) return
	muteSelf()
	setTimeout(muteSelf, 1500)
}

/** Moves to the handler's channel, or reacts to the handler leaving. */
function pull(target?: string | null, manual = false) {
	const { handlerUserId, leashReleaseOnLeave } = readSettings()
	if (!handlerUserId) return

	const channelId = target === undefined ? channelOf(handlerUserId) : target
	const mine = myChannelId()

	if (channelId) {
		if (channelId === mine) {
			if (manual) toast('You are already with your handler', 'default')
			return
		}

		const channel = channels().getChannel(channelId)
		if (!channel) return

		if (!isPrivate(channel)) {
			if (!permissions().can(CONNECT, channel))
				return toast(
					"Not enough permissions to join your handler's channel",
					'critical',
				)
			if (isFull(channel) && !permissions().can(MOVE_MEMBERS, channel))
				return toast("Your handler's channel is full", 'critical')
		}

		voiceActions?.selectVoiceChannel(channelId)
		muteAfterJoin()
		toast('Your handler pulled you into their voice channel', 'success')
		return
	}

	if (mine) {
		if (leashReleaseOnLeave) {
			voiceActions?.selectVoiceChannel(null)
			toast('Your handler left and took you with them', 'success')
		} else toast('Your handler left, leash released', 'default')
	} else if (manual) toast('Your handler is not in a voice channel', 'default')
}

async function leash(userId: string) {
	await writeSettings({ handlerUserId: userId })
	if (readSettings().pullOnLeashSet) pull(undefined, true)
}

function handleVoiceUpdates(updates: VoiceState[]) {
	const settings = readSettings()
	const handler = settings.handlerUserId
	if (settings.onlyManualTrigger || !handler) return

	const me = users().getCurrentUser().id

	for (const { userId, channelId, oldChannelId } of updates) {
		if (channelId === oldChannelId) continue
		const isMe = userId === me

		if (settings.autoPullBack && isMe && channelId && oldChannelId) {
			pull()
			continue
		}

		if (
			settings.waitForSpace &&
			!isMe &&
			!channelId &&
			oldChannelId &&
			oldChannelId !== myChannelId()
		) {
			const channel = channels().getChannel(oldChannelId)
			if (!channel || isPrivate(channel)) continue

			const limit = channel.userLimit ?? 0
			const states = voiceStates().getVoiceStatesForChannel(oldChannelId)
			if (
				limit !== 0 &&
				memberCount(oldChannelId) === limit - 1 &&
				!permissions().can(MOVE_MEMBERS, channel) &&
				Object.values(states ?? {}).some(s => s.userId === handler)
			) {
				pull(oldChannelId)
				continue
			}
		}

		if (userId !== handler) continue

		if (channelId) pull(channelId)
		else if (oldChannelId) pull(null)
	}
}

function reply(ctx: CommandContext, content: string) {
	messages?.sendBotMessage(ctx.channel.id, content)
}

function makeCommand(
	name: string,
	description: string,
	execute: Command['execute'],
	userOption?: { name: string; description: string },
): Command {
	return {
		name,
		description,
		displayName: name,
		displayDescription: description,
		untranslatedName: name,
		untranslatedDescription: description,
		applicationId: '-1',
		type: COMMAND_TYPE_CHAT,
		inputType: INPUT_TYPE_BUILT_IN,
		shouldHide: () => false,
		options: userOption && [
			{
				name: userOption.name,
				displayName: userOption.name,
				description: userOption.description,
				displayDescription: userOption.description,
				type: OPTION_TYPE_USER,
				required: true,
			},
		],
		execute,
	}
}

const commands: Command[] = [
	makeCommand(
		'leash',
		'Leash yourself to a user and follow them in voice',
		(args, ctx) => {
			const userId = args.find(arg => arg.name === 'user')?.value
			if (!userId) return reply(ctx, 'Pick a user to leash yourself to.')

			if (userId === users().getCurrentUser().id)
				return reply(ctx, 'You cannot leash yourself to yourself.')

			if (readSettings().handlerUserId === userId) {
				writeSettings({ handlerUserId: '' })
				return reply(ctx, `Unleashed from ${nameOf(userId)}.`)
			}

			leash(userId)
			reply(ctx, `You are now leashed to ${nameOf(userId)}.`)
		},
		{ name: 'user', description: 'The user to leash yourself to' },
	),
	makeCommand('unleash', 'Remove your leash', (_args, ctx) => {
		const { handlerUserId } = readSettings()
		if (!handlerUserId) return reply(ctx, 'You are not leashed to anyone.')

		writeSettings({ handlerUserId: '' })
		reply(ctx, `Unleashed from ${nameOf(handlerUserId)}.`)
	}),
	makeCommand(
		'leash-pull',
		"Join your handler's voice channel now",
		(_args, ctx) => {
			if (!readSettings().handlerUserId)
				return reply(ctx, 'You are not leashed to anyone.')

			pull(undefined, true)
		},
	),
]

/** Appends our commands to Discord's built-in command list. */
function patchBuiltInCommands(exports: CommandsModule) {
	let idsAssigned = false

	return instead(exports, 'getBuiltInCommands', (args, orig) => {
		const result = orig.apply(exports, args)
		if (!Array.isArray(result)) return result

		// Give our commands ids below every other command, once.
		if (!idsAssigned) {
			idsAssigned = true
			try {
				const all = orig.apply(exports, [[COMMAND_TYPE_CHAT], true, false])
				const ids = Array.isArray(all)
					? all
							.map(command => Number.parseInt(command.id, 10))
							.filter(Number.isFinite)
					: []
				const lowest = Math.min(0, ...ids)
				commands.forEach((command, index) => {
					command.id = String(lowest - index - 1)
				})
			} catch {
				commands.forEach((command, index) => {
					command.id = String(-2000 - index)
				})
			}
		}

		const wanted = args[0]
		return result.concat(
			commands.filter(command =>
				Array.isArray(wanted)
					? wanted.includes(command.type)
					: command.type === wanted,
			) as never[],
		)
	})
}

export default plugin<{ jsonStorage: Settings }>({
	jsonStorage: {
		load: true,
		default: DefaultSettings,
	},
	start({ cleanup, jsonStorage, plugin: self }) {
		readSettings = () => ({ ...DefaultSettings, ...jsonStorage.cache })
		writeSettings = value => jsonStorage.set(value)

		const toggleLeash = async (userId: string) => {
			if (readSettings().handlerUserId === userId)
				await writeSettings({ handlerUserId: '' })
			else await leash(userId)
		}

		// The profile hook cannot be verified on modules Discord already rendered.
		if (self.startedLate) self.requireReload()
		else
			cleanup(
				patchProfile({
					getHandler: () => readSettings().handlerUserId,
					toggle: toggleLeash,
					reportError: e => self.reportError(e),
				}),
			)

		// A row in the long-press sheet of a DM, like "Ignore this DM in logger".
		cleanup(
			registerDmSheetRow({
				key: 'leash-dm',
				row: (userId, name) => {
					if (userId === users().getCurrentUser()?.id) return
					const leashed = readSettings().handlerUserId === userId
					return {
						label: leashed
							? `Unleash from ${name}`
							: `Leash yourself to ${name}`,
						icons: ['LinkIcon', 'PinIcon'],
						action: () => {
							toggleLeash(userId)
								.then(() =>
									toast(
										leashed ? `Unleashed from ${name}` : `Leashed to ${name}`,
										'default',
									),
								)
								.catch(e => self.reportError(e))
						},
					}
				},
				reportError: e => self.reportError(e),
			}),
		)

		cleanup(
			getModules(withProps('getBuiltInCommands'), exports => {
				cleanup(patchBuiltInCommands(exports as CommandsModule))
			}),
			getModules(withProps('sendBotMessage'), exports => {
				messages = exports as MessagesModule
			}),
			getModules(withProps('selectVoiceChannel'), exports => {
				voiceActions = exports as VoiceActions
			}),
			getModules(withProps('toggleSelfMute'), exports => {
				muteActions = exports as MuteActions
			}),
			getModules(withProps('isChannelFull'), exports => {
				channelUtils = exports as ChannelUtils
			}),
			onFluxEventDispatched<{ voiceStates: VoiceState[] }>(
				'VOICE_STATE_UPDATES',
				payload => {
					// Run after the stores handled the event.
					const updates = [...(payload.voiceStates ?? [])]
					setTimeout(() => {
						try {
							handleVoiceUpdates(updates)
						} catch (e) {
							self.reportError(e)
						}
					}, 0)
					return payload
				},
			),
			() => {
				messages = voiceActions = channelUtils = muteActions = undefined
				readSettings = () => DefaultSettings
				writeSettings = async () => {}
			},
		)
	},
	SettingsComponent,
})
