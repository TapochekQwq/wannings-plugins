import { ToastActionCreators } from '@valenced/discord/actions'
import { onFluxEventDispatched, Stores } from '@valenced/discord/flux'
import { makeCommand, registerCommands, reply } from './commands'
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
import patchProfile from './profile'
import SettingsComponent from './settings'
import { DefaultSettings } from './shared'
import type { Command } from './commands'
import type { Settings } from './shared'

type VoiceState = {
	userId: string
	channelId?: string | null
	oldChannelId?: string | null
}
type User = { username?: string; globalName?: string }

const nameOf = (userId: string) => {
	const user = (
		Stores as unknown as Record<
			string,
			{ getUser(id: string): User | undefined }
		>
	).UserStore?.getUser(userId)
	return user?.globalName || user?.username || userId
}

const toast = (text: string, variant: 'default' | 'success' | 'critical') =>
	ToastActionCreators.open(`voice-isolator-${Date.now()}`, { text, variant })

/** Isolates or un-isolates a user; returns the sentence to show. */
function toggleUser(userId: string): string {
	if (!isIsolated(userId) && !canIsolate(userId))
		return 'That person has to be in your voice channel.'
	const on = toggle(userId)
	return on
		? `Isolating ${nameOf(userId)}.`
		: `Stopped isolating ${nameOf(userId)}.`
}

const commands: Command[] = [
	makeCommand(
		'isolate',
		'Isolate a user in your voice channel, or stop isolating them',
		(args, ctx) => {
			const userId = args.find(arg => arg.name === 'user')?.value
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
							? `Stop isolating ${nameOf(userId)}`
							: `Isolate ${nameOf(userId)}`,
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
					// Run after the stores handled the event.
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
			// Turning the plugin off must never leave anyone muted.
			() => restoreAll(),
		)
	},
	SettingsComponent,
})
