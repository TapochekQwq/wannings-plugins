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
	can,
	canJoin,
	currentUserId,
	displayName,
	getChannel,
	isPrivateChannel,
	MOVE_MEMBERS,
	showToast,
	store,
	voiceChannelId,
	voiceStateOf,
	voiceStatesIn,
} from '../../../lib/discord'
import { registerDmSheetRow } from '../../../lib/dmsheet'
import patchProfile from '../../../lib/profile'
import SettingsComponent from './settings'
import { DefaultSettings } from './shared'
import type { Channel, ToastVariant, VoiceState } from '../../../lib/discord'
import type { Settings } from './shared'

type VoiceActions = { selectVoiceChannel(channelId: string | null): void }
type ChannelUtils = {
	isChannelFull(
		channel: Channel,
		voiceStates: unknown,
		guilds: unknown,
	): boolean
}
type MuteActions = {
	toggleSelfMute?: (...args: unknown[]) => void
	setSelfMute?: (...args: unknown[]) => void
}

let voiceActions: VoiceActions | undefined
let channelUtils: ChannelUtils | undefined
let muteActions: MuteActions | undefined
let readSettings: () => Settings = () => DefaultSettings
let writeSettings: (value: Partial<Settings>) => Promise<void> = async () => {}

const toast = (text: string, variant: ToastVariant) =>
	showToast('leash-yourself', text, variant)

const channelOf = (userId: string) =>
	(userId && voiceStateOf(userId)?.channelId) || null

const memberCount = (channelId: string) =>
	Object.keys(voiceStatesIn(channelId)).length

function isFull(channel: Channel) {
	const limit = channel.userLimit ?? 0
	if (limit <= 0) return false
	if (channelUtils) {
		try {
			return channelUtils.isChannelFull(
				channel,
				store('VoiceStateStore'),
				store('GuildStore'),
			)
		} catch {}
	}
	return memberCount(channel.id) >= limit
}

function isSelfMuted() {
	try {
		const engine = store<{ isSelfMute?(): boolean }>('MediaEngineStore')
		if (typeof engine?.isSelfMute === 'function') return engine.isSelfMute()
	} catch {}
	const me = currentUserId()
	return Boolean(me && voiceStateOf(me)?.selfMute)
}

function muteSelf() {
	if (!muteActions || isSelfMuted()) return
	if (muteActions.setSelfMute) muteActions.setSelfMute(true)
	else muteActions.toggleSelfMute?.()
}

// joining can switch the mic back on, so mute once more a bit later
function muteAfterJoin() {
	if (!readSettings().muteOnJoin) return
	muteSelf()
	setTimeout(muteSelf, 1500)
}

/** Follows the handler into `target`, or reacts to them leaving voice. */
function pull(target?: string | null, manual = false) {
	const { handlerUserId, leashReleaseOnLeave } = readSettings()
	if (!handlerUserId) return

	const channelId = target === undefined ? channelOf(handlerUserId) : target
	const mine = voiceChannelId()

	if (!channelId) {
		if (mine) {
			if (leashReleaseOnLeave) {
				voiceActions?.selectVoiceChannel(null)
				toast('Your handler left and took you with them', 'success')
			} else toast('Your handler left, leash released', 'default')
		} else if (manual)
			toast('Your handler is not in a voice channel', 'default')
		return
	}

	if (channelId === mine) {
		if (manual) toast('You are already with your handler', 'default')
		return
	}

	const channel = getChannel(channelId)
	if (!channel) return
	if (!canJoin(channel))
		return toast(
			"Not enough permissions to join your handler's channel",
			'critical',
		)
	if (
		!isPrivateChannel(channel) &&
		isFull(channel) &&
		!can(MOVE_MEMBERS, channel)
	)
		return toast("Your handler's channel is full", 'critical')

	voiceActions?.selectVoiceChannel(channelId)
	muteAfterJoin()
	toast('Your handler pulled you into their voice channel', 'success')
}

async function leash(userId: string) {
	await writeSettings({ handlerUserId: userId })
	if (readSettings().pullOnLeashSet) pull(undefined, true)
}

async function toggleLeash(userId: string) {
	if (readSettings().handlerUserId === userId)
		await writeSettings({ handlerUserId: '' })
	else await leash(userId)
}

// Someone left a full channel the handler is in: take the free spot.
function tookFreeSpot(oldChannelId: string, handler: string) {
	if (oldChannelId === voiceChannelId()) return false
	const channel = getChannel(oldChannelId)
	if (!channel || isPrivateChannel(channel)) return false
	const limit = channel.userLimit ?? 0
	if (
		limit === 0 ||
		memberCount(oldChannelId) !== limit - 1 ||
		can(MOVE_MEMBERS, channel) ||
		!(handler in voiceStatesIn(oldChannelId))
	)
		return false
	pull(oldChannelId)
	return true
}

function handleVoiceUpdates(updates: VoiceState[]) {
	const settings = readSettings()
	const handler = settings.handlerUserId
	if (settings.onlyManualTrigger || !handler) return
	const me = currentUserId()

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
			tookFreeSpot(oldChannelId, handler)
		)
			continue

		if (userId !== handler) continue
		if (channelId) pull(channelId)
		else if (oldChannelId) pull(null)
	}
}

const commands = [
	makeCommand(
		'leash',
		'Leash yourself to a user and follow them in voice',
		(args, ctx) => {
			const userId = userArg(args)
			if (!userId) return reply(ctx, 'Pick a user to leash yourself to.')
			if (userId === currentUserId())
				return reply(ctx, 'You cannot leash yourself to yourself.')

			if (readSettings().handlerUserId === userId) {
				writeSettings({ handlerUserId: '' })
				return reply(ctx, `Unleashed from ${displayName(userId)}.`)
			}
			leash(userId)
			reply(ctx, `You are now leashed to ${displayName(userId)}.`)
		},
		{ name: 'user', description: 'The user to leash yourself to' },
	),
	makeCommand('unleash', 'Remove your leash', (_args, ctx) => {
		const { handlerUserId } = readSettings()
		if (!handlerUserId) return reply(ctx, 'You are not leashed to anyone.')
		writeSettings({ handlerUserId: '' })
		reply(ctx, `Unleashed from ${displayName(handlerUserId)}.`)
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

export default plugin<{ jsonStorage: Settings }>({
	jsonStorage: {
		load: true,
		default: DefaultSettings,
	},
	start({ cleanup, jsonStorage, plugin: self }) {
		readSettings = () => ({ ...DefaultSettings, ...jsonStorage.cache })
		writeSettings = value => jsonStorage.set(value)
		const report = (e: unknown) => self.reportError(e)

		// the profile hook can't be checked on modules Discord already rendered
		if (self.startedLate) self.requireReload()
		else
			cleanup(
				patchProfile({
					title: 'Leash Yourself',
					row: userId => {
						if (userId === currentUserId()) return null
						const handler = readSettings().handlerUserId
						if (handler === userId)
							return {
								label: `Leashed to ${displayName(userId, 'User')}`,
								subLabel: 'Tap to unleash',
							}
						return {
							label: 'Leash yourself',
							subLabel: handler
								? `Replaces your leash to ${displayName(handler, 'User')}`
								: 'Follow this user into voice channels',
						}
					},
					press: toggleLeash,
					reportError: report,
				}),
			)

		cleanup(
			registerDmSheetRow({
				key: 'leash-dm',
				row: (userId, name) => {
					if (userId === currentUserId()) return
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
								.catch(report)
						},
					}
				},
				reportError: report,
			}),
			...registerCommands(commands),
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
					// let the stores handle the event first
					const updates = [...(payload.voiceStates ?? [])]
					setTimeout(() => {
						try {
							handleVoiceUpdates(updates)
						} catch (e) {
							report(e)
						}
					}, 0)
					return payload
				},
			),
			() => {
				voiceActions = channelUtils = muteActions = undefined
				readSettings = () => DefaultSettings
				writeSettings = async () => {}
			},
		)
	},
	SettingsComponent,
})
