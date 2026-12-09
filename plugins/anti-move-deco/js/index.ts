import { ToastActionCreators } from '@valenced/discord/actions'
import * as fluxCommon from '@valenced/discord/common/flux'
import { onFluxEventDispatched, Stores } from '@valenced/discord/flux'
import { getModules } from '@valenced/modules/finders'
import { withProps } from '@valenced/modules/finders/filters'
import { instead } from '@valenced/patcher'
import { makeCommand, registerCommands, reply } from './commands'
import SettingsComponent from './settings'
import { DefaultSettings, MAX_FAILS, REJOIN_DELAY_MS, WATCH_MS } from './shared'
import { registerSheetSwitch } from './sheet'
import type { Command } from './commands'
import type { Settings } from './shared'

type VoiceState = { userId: string; channelId?: string | null }
type Channel = { id: string; type: number; guild_id?: string | null }
type VoiceActions = { selectVoiceChannel(channelId: string | null): void }

const CHANNEL_TYPE_DM = 1
const CHANNEL_TYPE_GROUP_DM = 3
const CONNECT = BigInt(1) << BigInt(20)

const store = <T>(name: string) =>
	(Stores as unknown as Record<string, T>)[name]
const me = () =>
	store<{ getCurrentUser(): { id: string } | undefined }>(
		'UserStore',
	)?.getCurrentUser()?.id
const myChannel = () =>
	store<{ getVoiceChannelId(): string | null }>(
		'SelectedChannelStore',
	)?.getVoiceChannelId() ?? null
const channelById = (id: string) =>
	store<{ getChannel(id: string): Channel | undefined }>(
		'ChannelStore',
	)?.getChannel(id)

let settingsRead: () => Settings = () => DefaultSettings
let settingsWrite: (value: Partial<Settings>) => Promise<void> = async () => {}
let voiceActions: VoiceActions | undefined

/** The channel being protected, empty while nothing is. */
let target = ''
/** Selects we send ourselves are not the user acting. */
let ownSelectUntil = 0
let fails = 0
let rejoinTimer: ReturnType<typeof setTimeout> | undefined
/** The last move or disconnect the server did to us, to tell it from the user acting. */
let lastMove: { channelId: string | null; at: number } | undefined

const toast = (text: string, variant: 'default' | 'success' | 'critical') => {
	if (!settingsRead().notify && variant !== 'critical') return
	ToastActionCreators.open(`anti-move-deco-${Date.now()}`, { text, variant })
}

// The voice actions module is often not initialized yet, so fall back to
// the Flux event that selectVoiceChannel ends up sending.
function join(channelId: string) {
	ownSelectUntil = Date.now() + 3000
	if (voiceActions) return voiceActions.selectVoiceChannel(channelId)
	const channel = channelById(channelId)
	;(
		fluxCommon as unknown as { Dispatcher: { dispatch(p: object): unknown } }
	).Dispatcher.dispatch({
		type: 'VOICE_CHANNEL_SELECT',
		guildId: channel?.guild_id ?? null,
		channelId,
		currentVoiceChannelId: myChannel(),
		video: false,
		stream: false,
	})
}

/**
 * The user acting through Discord's own voice action: the hang-up button, the
 * channel list. Our own joins are marked with `ownSelectUntil` and skipped.
 * Leaving turns the protection off, switching to another channel follows.
 */
function userSelected(channelId: string | null | undefined) {
	if (Date.now() < ownSelectUntil || !target) return
	if (!channelId) {
		settingsWrite({ enabled: false })
		release('Anti Move Deco is off, you left')
	} else target = channelId
}

function release(text?: string) {
	target = ''
	fails = 0
	clearTimeout(rejoinTimer)
	if (text) toast(text, 'default')
}

function canJoin(channelId: string) {
	const channel = channelById(channelId)
	if (!channel) return false
	if (
		channel.type === CHANNEL_TYPE_DM ||
		channel.type === CHANNEL_TYPE_GROUP_DM
	)
		return true
	return Boolean(
		store<{ can(permission: bigint, channel: Channel): boolean }>(
			'PermissionStore',
		)?.can(CONNECT, channel),
	)
}

function putBack() {
	if (!settingsRead().enabled || !target) return
	if (myChannel() === target) {
		fails = 0
		return
	}
	if (fails >= MAX_FAILS) {
		release()
		return toast('Could not put you back, protection is off', 'critical')
	}
	if (!canJoin(target)) {
		release()
		return toast('No permission to rejoin, protection is off', 'critical')
	}
	fails++
	join(target)
	toast('Put you back into your voice channel', 'success')
	// Check again: the join can drop, or you can be moved once more.
	clearTimeout(rejoinTimer)
	rejoinTimer = setTimeout(putBack, 4000)
}

function schedulePutBack() {
	clearTimeout(rejoinTimer)
	rejoinTimer = setTimeout(putBack, REJOIN_DELAY_MS)
}

/** Follows the switch: starts protecting when it turns on, stops when it turns off. */
function watch() {
	if (!settingsRead().enabled) {
		if (target) release()
		return
	}
	if (!target) {
		const current = myChannel()
		if (current) {
			target = current
			fails = 0
			toast('Anti Move Deco is on for this channel', 'default')
		}
	}
}

/** Sets the switch; used by the voice sheet and the command. */
function setProtection(enabled: boolean): string {
	if (enabled && !myChannel()) return 'Join a voice channel first.'
	settingsWrite({ enabled })
	if (enabled) {
		target = myChannel() ?? ''
		fails = 0
		return 'Anti Move Deco is on for your current channel.'
	}
	release()
	return 'Anti Move Deco is off.'
}

/** Flips the switch. */
const toggleProtection = () => setProtection(!settingsRead().enabled)

const commands: Command[] = [
	makeCommand('antimove', 'Turn Anti Move Deco on or off', (_args, ctx) => {
		reply(ctx, toggleProtection())
	}),
]

export default plugin<{ jsonStorage: Settings }>({
	jsonStorage: {
		load: true,
		default: DefaultSettings,
	},
	start({ cleanup, jsonStorage, plugin: self }) {
		settingsRead = () => ({ ...DefaultSettings, ...jsonStorage.cache })
		settingsWrite = value => jsonStorage.set(value)
		target = ''

		const safe = (fn: () => void) => {
			try {
				fn()
			} catch (e) {
				self.reportError(e)
			}
		}
		if (!jsonStorage.loaded) jsonStorage.get().catch(e => self.reportError(e))

		const watcher = setInterval(() => safe(watch), WATCH_MS)

		cleanup(
			registerSheetSwitch(
				{
					store: jsonStorage,
					defaults: DefaultSettings,
					isActive: s => s.enabled,
					icons: ['LockIcon', 'LockUnlockedIcon'],
					label: 'Anti Move Deco',
					subLabel: 'Puts you back if you get moved or disconnected',
					onChange: value => {
						const text = setProtection(value)
						ToastActionCreators.open('ANTI_MOVE_DECO', {
							text,
							variant: text.endsWith('first.') ? 'critical' : 'success',
						})
					},
				},
				e => self.reportError(e),
			),
			() => clearInterval(watcher),
			() => clearTimeout(rejoinTimer),
			...registerCommands(commands),
			getModules(withProps('selectVoiceChannel'), exports => {
				voiceActions = exports as VoiceActions
				// Runs before anything is sent, so before any server event.
				const unpatch = instead(
					exports as VoiceActions,
					'selectVoiceChannel',
					(args, orig) => {
						safe(() => userSelected(args[0] as string | null | undefined))
						return orig.apply(exports, args)
					},
				)
				cleanup(unpatch)
			}),
			// The user acting: leaving turns protection off, switching follows.
			onFluxEventDispatched<{ channelId?: string | null }>(
				'VOICE_CHANNEL_SELECT',
				payload => {
					if (Date.now() < ownSelectUntil || !target) return payload
					const next = payload.channelId ?? null
					// Follow-up of a server move or disconnect, not the user.
					if (
						lastMove &&
						lastMove.channelId === next &&
						Date.now() - lastMove.at < 2000
					)
						return payload
					safe(() => {
						if (!payload.channelId) {
							settingsWrite({ enabled: false })
							release('Anti Move Deco is off, you left')
						} else target = payload.channelId
					})
					return payload
				},
			),
			// Someone else moving or disconnecting you.
			onFluxEventDispatched<{ voiceStates: VoiceState[] }>(
				'VOICE_STATE_UPDATES',
				payload => {
					if (!target) return payload
					const mine = me()
					const state = (payload.voiceStates ?? []).find(s => s.userId === mine)
					if (!state || state.channelId === target) return payload
					lastMove = { channelId: state.channelId ?? null, at: Date.now() }
					// A user-initiated leave arrives as VOICE_CHANNEL_SELECT and has
					// already cleared the target by the time this runs.
					setTimeout(() => safe(schedulePutBack), 0)
					return payload
				},
			),
			() => {
				voiceActions = undefined
				target = ''
				lastMove = undefined
				settingsRead = () => DefaultSettings
				settingsWrite = async () => {}
			},
		)
	},
	SettingsComponent,
})
