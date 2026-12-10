import { onFluxEventDispatched } from '@valenced/discord/flux'
import {
	makeCommand,
	registerCommands,
	reply,
	userArg,
} from '../../../lib/commands'
import { displayName, showToast } from '../../../lib/discord'
import patchProfile from '../../../lib/profile'
import {
	bindSettings,
	canIsolate,
	handleChannelChange,
	handleVoiceStates,
	isIsolated,
	isolatedCount,
	restoreAll,
	toggle,
} from './engine'
import SettingsComponent from './settings'
import { DefaultSettings } from './shared'
import type { ToastVariant, VoiceState } from '../../../lib/discord'
import type { Settings } from './shared'

const toast = (text: string, variant: ToastVariant) =>
	showToast('voice-isolator', text, variant)

/** Returns the message to show. */
function toggleUser(userId: string): string {
	if (!isIsolated(userId) && !canIsolate(userId))
		return 'That person has to be in your voice channel.'
	const on = toggle(userId)
	return on
		? `Isolating ${displayName(userId)}.`
		: `Stopped isolating ${displayName(userId)}.`
}

const commands = [
	makeCommand(
		'isolate',
		'Isolate a user in your voice channel, or stop isolating them',
		(args, ctx) => {
			const userId = userArg(args)
			if (!userId) return reply(ctx, 'Pick a user.')
			reply(ctx, toggleUser(userId))
		},
		{ name: 'user', description: 'The user to isolate or stop isolating' },
	),
	makeCommand(
		'isolate-stop',
		'Stop isolating and restore every volume',
		(_args, ctx) => {
			if (isolatedCount() === 0) return reply(ctx, 'Nobody is isolated.')
			restoreAll()
			reply(ctx, 'Every volume is back.')
		},
	),
]

export default plugin<{ jsonStorage: Settings }>({
	jsonStorage: {
		load: true,
		default: DefaultSettings,
	},
	start({ cleanup, jsonStorage, plugin: self }) {
		bindSettings(() => ({ ...DefaultSettings, ...jsonStorage.cache }))
		if (!jsonStorage.loaded) jsonStorage.get().catch(e => self.reportError(e))

		const safe = (fn: () => void) => {
			try {
				fn()
			} catch (e) {
				self.reportError(e)
			}
		}

		cleanup(
			patchProfile({
				title: 'Voice Isolator',
				row: userId => {
					const active = isIsolated(userId)
					if (!active && !canIsolate(userId)) return null
					return {
						label: active
							? `Stop isolating ${displayName(userId)}`
							: `Isolate ${displayName(userId)}`,
						subLabel: active
							? 'Tap to stop'
							: 'Hear this person clearly and lower everyone else',
					}
				},
				press: async userId => {
					toast(toggleUser(userId), isIsolated(userId) ? 'success' : 'default')
				},
				reportError: e => self.reportError(e),
			}),
			...registerCommands(commands),
			onFluxEventDispatched<{ voiceStates: VoiceState[] }>(
				'VOICE_STATE_UPDATES',
				payload => {
					// let the stores handle the event first
					const updates = [...(payload.voiceStates ?? [])]
					setTimeout(() => safe(() => handleVoiceStates(updates)), 0)
					return payload
				},
			),
			onFluxEventDispatched<{ channelId?: string | null }>(
				'VOICE_CHANNEL_SELECT',
				payload => {
					safe(() => handleChannelChange(payload.channelId ?? null))
					return payload
				},
			),
			// never leave anyone muted after the plugin stops
			() => restoreAll(),
		)
	},
	SettingsComponent,
})
