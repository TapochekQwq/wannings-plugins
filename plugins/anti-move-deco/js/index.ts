import { ToastActionCreators } from '@valenced/discord/actions'
import { onFluxEventDispatched } from '@valenced/discord/flux'
import { getModules } from '@valenced/modules/finders'
import { withProps } from '@valenced/modules/finders/filters'
import { instead } from '@valenced/patcher'
import { makeCommand, registerCommands, reply } from '../../../lib/commands'
import {
	canJoin,
	currentUserId,
	dispatchVoiceSelect,
	getChannel,
	showToast,
	voiceChannelId,
} from '../../../lib/discord'
import { registerSheetSwitch } from '../../../lib/sheet'
import SettingsComponent from './settings'
import { DefaultSettings, MAX_FAILS, REJOIN_DELAY_MS, WATCH_MS } from './shared'
import type { VoiceState } from '../../../lib/discord'
import type { Settings } from './shared'

type VoiceActions = { selectVoiceChannel(channelId: string | null): void }

let readSettings: () => Settings = () => DefaultSettings
let writeSettings: (value: Partial<Settings>) => Promise<void> = async () => {}
let voiceActions: VoiceActions | undefined

/** protected channel, empty when off */
let target = ''
let ownSelectUntil = 0
let fails = 0
let rejoinTimer: ReturnType<typeof setTimeout> | undefined
/** last server-side move, to tell it apart from the user switching */
let lastMove: { channelId: string | null; at: number } | undefined

function toast(text: string, variant: 'default' | 'success' | 'critical') {
	if (readSettings().notify || variant === 'critical')
		showToast('anti-move-deco', text, variant)
}

function join(channelId: string) {
	ownSelectUntil = Date.now() + 3000
	if (voiceActions) voiceActions.selectVoiceChannel(channelId)
	else dispatchVoiceSelect(channelId)
}

function release(text?: string) {
	target = ''
	fails = 0
	clearTimeout(rejoinTimer)
	if (text) toast(text, 'default')
}

// The user picked a channel (hang up button, channel list). Leaving turns
// protection off, switching just moves it.
function userSelected(channelId: string | null | undefined) {
	if (Date.now() < ownSelectUntil || !target) return
	if (channelId) {
		target = channelId
		return
	}
	writeSettings({ enabled: false })
	release('Anti Move Deco is off, you left')
}

function putBack() {
	if (!readSettings().enabled || !target) return
	if (voiceChannelId() === target) {
		fails = 0
		return
	}
	if (fails >= MAX_FAILS) {
		release()
		return toast('Could not put you back, protection is off', 'critical')
	}
	const channel = getChannel(target)
	if (!channel || !canJoin(channel)) {
		release()
		return toast('No permission to rejoin, protection is off', 'critical')
	}
	fails++
	join(target)
	toast('Put you back into your voice channel', 'success')
	// the join can drop, or someone moves us again
	clearTimeout(rejoinTimer)
	rejoinTimer = setTimeout(putBack, 4000)
}

function schedulePutBack() {
	clearTimeout(rejoinTimer)
	rejoinTimer = setTimeout(putBack, REJOIN_DELAY_MS)
}

// picks up the switch being flipped from the settings page
function watch() {
	if (!readSettings().enabled) {
		if (target) release()
		return
	}
	const current = voiceChannelId()
	if (!target && current) {
		target = current
		fails = 0
		toast('Anti Move Deco is on for this channel', 'default')
	}
}

function setProtection(enabled: boolean): string {
	const current = voiceChannelId()
	if (enabled && !current) return 'Join a voice channel first.'
	writeSettings({ enabled })
	if (!enabled) {
		release()
		return 'Anti Move Deco is off.'
	}
	target = current ?? ''
	fails = 0
	return 'Anti Move Deco is on for your current channel.'
}

const commands = [
	makeCommand('antimove', 'Turn Anti Move Deco on or off', (_args, ctx) => {
		reply(ctx, setProtection(!readSettings().enabled))
	}),
]

export default plugin<{ jsonStorage: Settings }>({
	jsonStorage: {
		load: true,
		default: DefaultSettings,
	},
	start({ cleanup, jsonStorage, plugin: self }) {
		readSettings = () => ({ ...DefaultSettings, ...jsonStorage.cache })
		writeSettings = value => jsonStorage.set(value)
		target = ''

		const report = (e: unknown) => self.reportError(e)
		const safe = (fn: () => void) => {
			try {
				fn()
			} catch (e) {
				report(e)
			}
		}
		if (!jsonStorage.loaded) jsonStorage.get().catch(report)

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
				report,
			),
			() => clearInterval(watcher),
			() => clearTimeout(rejoinTimer),
			...registerCommands(commands),
			getModules(withProps('selectVoiceChannel'), exports => {
				const actions = exports as VoiceActions
				voiceActions = actions
				// runs before anything goes out, so before any server event
				cleanup(
					instead(actions, 'selectVoiceChannel', (args, orig) => {
						safe(() => userSelected(args[0]))
						return orig.apply(actions, args)
					}),
				)
			}),
			onFluxEventDispatched<{ channelId?: string | null }>(
				'VOICE_CHANNEL_SELECT',
				payload => {
					const next = payload.channelId ?? null
					// follow-up of a server move, not the user
					const fromMove =
						lastMove?.channelId === next && Date.now() - lastMove.at < 2000
					if (!fromMove) safe(() => userSelected(next))
					return payload
				},
			),
			// someone else moved or disconnected us
			onFluxEventDispatched<{ voiceStates: VoiceState[] }>(
				'VOICE_STATE_UPDATES',
				payload => {
					if (!target) return payload
					const me = currentUserId()
					const state = payload.voiceStates?.find(s => s.userId === me)
					if (!state || state.channelId === target) return payload
					lastMove = { channelId: state.channelId ?? null, at: Date.now() }
					// a leave by the user comes as VOICE_CHANNEL_SELECT first and
					// has cleared the target by the time this runs
					setTimeout(() => safe(schedulePutBack), 0)
					return payload
				},
			),
			() => {
				voiceActions = undefined
				target = ''
				lastMove = undefined
				readSettings = () => DefaultSettings
				writeSettings = async () => {}
			},
		)
	},
	SettingsComponent,
})
