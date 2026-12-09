import { ToastActionCreators } from '@valenced/discord/actions'
import * as fluxCommon from '@valenced/discord/common/flux'
import { onFluxEventDispatched, Stores } from '@valenced/discord/flux'
import { getModules, lookupModule } from '@valenced/modules/finders'
import { withProps } from '@valenced/modules/finders/filters'
import SettingsComponent from './settings'
import {
	DefaultSettings,
	FORGET_GRACE_MS,
	HEARTBEAT_MS,
	LEAVE_CONFIRM_MS,
	LEAVE_GAP_MS,
	MAX_AGE_MS,
	REMEMBER_MS,
	RESTORE_TRIES,
	RETRY_GAP_MS,
	SETTLE_MS,
	STABLE_MS,
	STUCK_MS,
} from './shared'
import type { Settings } from './shared'

const CHANNEL_TYPE_DM = 1
const CHANNEL_TYPE_GROUP_DM = 3
const CONNECT = BigInt(1) << BigInt(20)

type Channel = { id: string; type: number; name?: string }
type VoiceState = {
	userId: string
	channelId?: string | null
	oldChannelId?: string | null
}
type VoiceActions = { selectVoiceChannel(channelId: string | null): void }

const channels = () =>
	Stores.ChannelStore as unknown as {
		getChannel(id: string): Channel | undefined
	}
const users = () =>
	Stores.UserStore as unknown as {
		getCurrentUser(): { id: string } | undefined
	}
const permissions = () =>
	Stores.PermissionStore as unknown as {
		can(permission: bigint, channel: Channel): boolean
	}
const selected = () =>
	Stores.SelectedChannelStore as unknown as {
		getVoiceChannelId(): string | null
	}

const voiceStates = () =>
	Stores.VoiceStateStore as unknown as
		| {
				getVoiceStateForUser?(
					userId: string,
				): { channelId?: string | null } | undefined
		  }
		| undefined

const isPrivate = (channel: Channel) =>
	channel.type === CHANNEL_TYPE_DM || channel.type === CHANNEL_TYPE_GROUP_DM

// true/false when the RTC store can tell, null when it is unavailable.
const rtcConnected = (): boolean | null => {
	try {
		const store = (Stores as unknown as Record<string, unknown>)
			.RTCConnectionStore as
			| { isConnected?(): boolean; getState?(): string }
			| undefined
		if (!store) return null
		if (typeof store.isConnected === 'function')
			return Boolean(store.isConnected())
		if (typeof store.getState === 'function')
			return store.getState() === 'RTC_CONNECTED'
	} catch {}
	return null
}

// The voice actions module is often not initialized after a reload, so
// getModules never fires. Fall back to dispatching the same Flux event
// that selectVoiceChannel ends up sending.
const dispatchSelect = (channelId: string | null) => {
	const channel = channelId ? channels().getChannel(channelId) : undefined
	const current = selected().getVoiceChannelId()
	const guildId =
		(channel as unknown as { guild_id?: string | null } | undefined)
			?.guild_id ?? null
	;(
		fluxCommon as unknown as {
			Dispatcher: { dispatch(p: object): unknown }
		}
	).Dispatcher.dispatch({
		type: 'VOICE_CHANNEL_SELECT',
		guildId,
		channelId,
		currentVoiceChannelId: current,
		video: false,
		stream: false,
	})
}

export default plugin<{ jsonStorage: Settings }>({
	jsonStorage: {
		load: true,
		default: DefaultSettings,
	},
	start({ cleanup, jsonStorage, plugin: self }) {
		const read = (): Settings => ({ ...DefaultSettings, ...jsonStorage.cache })
		const write = (value: Partial<Settings>) =>
			jsonStorage.set(value).catch(e => self.reportError(e))

		let voiceActions: VoiceActions | undefined

		// Storage loads from disk asynchronously: until then `cache` only holds
		// the defaults, so nothing may be decided or written before `ready`.
		let ready = false
		let restoring = false
		let wanted = ''
		let reason = 'waiting'
		let tries = 0
		let attempted = false
		let lastAttempt = 0
		let joinedAt = 0
		let armedAt = 0
		let reportTimer: ReturnType<typeof setTimeout> | undefined
		let leaveTimer: ReturnType<typeof setTimeout> | undefined
		// Selects we send ourselves are not the user leaving.
		let ownSelectUntil = 0

		const log = (...args: unknown[]) => console.log('[rejoin-voice]', ...args)

		const join = (channelId: string | null) => {
			ownSelectUntil = Date.now() + 3000
			if (voiceActions) return voiceActions.selectVoiceChannel(channelId)
			log('voice module missing, dispatching VOICE_CHANNEL_SELECT')
			dispatchSelect(channelId)
		}

		// Last resort: ask the gateway for the voice state directly.
		const gatewaySocket = () => {
			try {
				const store = (Stores as unknown as Record<string, unknown>)
					.GatewayConnectionStore as
					| {
							getSocket?(): { voiceStateUpdate?(p: object): void } | undefined
					  }
					| undefined
				const socket = store?.getSocket?.()
				return typeof socket?.voiceStateUpdate === 'function' ? socket : null
			} catch {
				return null
			}
		}
		const gatewayJoin = (channelId: string | null) => {
			const socket = gatewaySocket()
			if (!socket) return false
			const channel = channelId ? channels().getChannel(channelId) : undefined
			const engine = Stores.MediaEngineStore as unknown as
				| { isSelfMute?(): boolean; isSelfDeaf?(): boolean }
				| undefined
			ownSelectUntil = Date.now() + 3000
			socket.voiceStateUpdate?.({
				guildId:
					(channel as unknown as { guild_id?: string | null } | undefined)
						?.guild_id ?? null,
				channelId,
				selfMute: engine?.isSelfMute?.() ?? false,
				selfDeaf: engine?.isSelfDeaf?.() ?? false,
				selfVideo: false,
			})
			return true
		}

		// After a reload the server still holds the old session in the channel,
		// so selecting the same channel again is a no-op for it and no voice
		// server is ever handed out. Leave first, then join, so the server sees
		// a real change.
		const forceJoin = (channelId: string) => {
			join(null)
			setTimeout(() => {
				try {
					// The user may have joined something else meanwhile.
					if (selected().getVoiceChannelId()) return
					join(channelId)
					// A store join alone may not reach the server after a reload,
					// so also tell the gateway on every other try.
					if (tries % 2 === 0 && gatewayJoin(channelId))
						log('gateway voiceStateUpdate sent', channelId)
				} catch (e) {
					self.reportError(e)
				}
			}, LEAVE_GAP_MS)
		}

		const note = (
			text: string,
			variant: 'default' | 'success' | 'critical' = 'default',
		) => {
			if (!read().debug) return
			try {
				ToastActionCreators.open(`rejoin-voice-${Date.now()}`, {
					text: `Rejoin: ${text}`,
					variant,
				})
			} catch (e) {
				self.reportError(e)
			}
		}
		const setReason = (next: string) => {
			if (next === reason) return
			reason = next
			note(next)
		}

		// Throttled: only touch the disk when the channel changed or the
		// timestamp is getting old.
		const remember = (channelId: string) => {
			const s = read()
			if (s.channelId === channelId && Date.now() - s.lastSeen < REMEMBER_MS)
				return
			write({ channelId, lastSeen: Date.now() })
		}
		const forget = () => write({ channelId: '', lastSeen: 0 })

		// What the server thinks: after a reload it keeps you in the channel for
		// a while, even though this session is not connected.
		const serverChannelId = () => {
			const me = users().getCurrentUser()?.id
			if (!me) return null
			return voiceStates()?.getVoiceStateForUser?.(me)?.channelId ?? null
		}

		const target = () => {
			const s = read()
			if (!s.enabled || !s.channelId) return ''
			if (Date.now() - s.lastSeen <= MAX_AGE_MS) return s.channelId
			// Too old to trust the timer, but the server still shows you there.
			return serverChannelId() === s.channelId ? s.channelId : ''
		}

		// Restore is armed whenever a channel is saved; target() decides if it is
		// still right to rejoin it.
		const arm = () => {
			if (ready) return
			ready = true
			armedAt = Date.now()
			reportTimer = setTimeout(report, 8000)
			const saved = read()
			restoring = Boolean(saved.enabled && saved.channelId)
			let server: string | null = null
			try {
				server = serverChannelId()
			} catch {}
			log('start', {
				armed: restoring,
				saved: saved.channelId || null,
				age: saved.lastSeen ? Date.now() - saved.lastSeen : null,
				server,
			})
			note(
				restoring
					? `armed: saved ${Math.round((Date.now() - saved.lastSeen) / 1000)}s ago, server ${server ? 'sees you in voice' : 'sees nothing'}`
					: `nothing to restore (${saved.enabled ? 'no saved channel' : 'plugin disabled'})`,
			)
		}
		// Data is not loaded yet at start, so report again a bit later.
		const report = () => {
			try {
				const api = typeof voiceStates()?.getVoiceStateForUser
				let server: string | null = null
				try {
					server = serverChannelId()
				} catch {}
				note(
					`${reason} | tries ${tries} | voice ${selected().getVoiceChannelId() ? 'y' : 'n'} srv ${server ? 'y' : 'n'} rtc ${rtcConnected() ?? '?'} act ${voiceActions ? 'y' : 'n'} gw ${gatewaySocket() ? 'y' : 'n'} api ${api === 'function' ? 'y' : 'n'}`,
				)
			} catch (e) {
				self.reportError(e)
			}
		}
		if (jsonStorage.loaded) arm()
		else
			jsonStorage
				.get()
				.catch(e => self.reportError(e))
				.then(arm)

		const restoreTimer = setInterval(() => {
			if (!ready) return
			if (!restoring) return clearInterval(restoreTimer)
			try {
				// SelectedChannelStore is the source of truth for this session.
				const current = selected().getVoiceChannelId()
				if (current) {
					const saved = read().channelId
					const ours = (attempted && current === wanted) || current === saved
					if (!ours) {
						// You joined some other channel yourself.
						restoring = false
						return clearInterval(restoreTimer)
					}
					// The store can say "joined" while RTC never connected, so the
					// connection itself has to hold, not just the selected channel.
					const rtc = rtcConnected()
					if (!joinedAt) joinedAt = Date.now()
					if (rtc === false) {
						if (Date.now() - joinedAt >= STUCK_MS) {
							log('stuck connecting, rejoining', current)
							setReason('stuck connecting, rejoining')
							joinedAt = 0
							wanted = current
							attempted = true
							lastAttempt = Date.now()
							join(null)
							setTimeout(() => {
								try {
									join(wanted)
								} catch (e) {
									self.reportError(e)
								}
							}, LEAVE_GAP_MS)
						}
						return
					}
					if (Date.now() - joinedAt < STABLE_MS) return
					log('rejoined', current, { rtc })
					if (attempted) note('rejoined your voice channel', 'success')
					restoring = false
					return clearInterval(restoreTimer)
				}

				if (joinedAt) {
					joinedAt = 0
					lastAttempt = 0
					setReason('join dropped, retrying')
				}

				if (++tries > RESTORE_TRIES) {
					log('gave up', { attempted, reason })
					ToastActionCreators.open(`rejoin-voice-${Date.now()}`, {
						text: `Rejoin Voice: could not rejoin (${reason})`,
						variant: 'critical',
					})
					restoring = false
					return clearInterval(restoreTimer)
				}

				if (Date.now() - armedAt < SETTLE_MS) return
				// Give the last attempt time to connect before trying again.
				if (Date.now() - lastAttempt < RETRY_GAP_MS) return

				wanted = target()
				if (!wanted) return void setReason('channel too old')
				const channel = channels().getChannel(wanted)
				if (!channel) return void setReason('channel not found')
				if (!voiceActions) {
					try {
						const found = lookupModule(withProps('selectVoiceChannel'))[0]
						if (found) voiceActions = found as VoiceActions
					} catch {}
				}
				if (!isPrivate(channel) && !permissions().can(CONNECT, channel))
					return void setReason('no permission')

				lastAttempt = Date.now()
				attempted = true
				reason = 'join did not connect'
				log('joining', wanted, `try ${tries}`)
				note(`joining (try ${tries})`)
				// Server already lists us there, or a plain join already failed:
				// a plain join is ignored, so force a leave+join.
				if (serverChannelId() === wanted || tries > 1) forceJoin(wanted)
				else join(wanted)
			} catch (e) {
				self.reportError(e)
			}
		}, 1000)

		const heartbeat = setInterval(() => {
			if (!ready) return
			try {
				const mine = selected().getVoiceChannelId()
				if (mine && read().enabled) remember(mine)
			} catch (e) {
				self.reportError(e)
			}
		}, HEARTBEAT_MS)

		cleanup(
			() => clearInterval(restoreTimer),
			() => clearInterval(heartbeat),
			() => clearTimeout(leaveTimer),
			() => clearTimeout(reportTimer),
			getModules(withProps('selectVoiceChannel'), exports => {
				voiceActions = exports as VoiceActions
			}),
			// The user left or switched on purpose: stop pulling them back.
			onFluxEventDispatched<{ channelId?: string | null }>(
				'VOICE_CHANNEL_SELECT',
				payload => {
					if (!ready || Date.now() < ownSelectUntil) return payload
					try {
						if (!payload.channelId && read().enabled) {
							log('user left voice, stop restoring')
							restoring = false
							clearTimeout(leaveTimer)
							leaveTimer = setTimeout(() => {
								try {
									if (!selected().getVoiceChannelId()) forget()
								} catch (e) {
									self.reportError(e)
								}
							}, 2000)
						}
					} catch (e) {
						self.reportError(e)
					}
					return payload
				},
			),
			onFluxEventDispatched<{ voiceStates: VoiceState[] }>(
				'VOICE_STATE_UPDATES',
				payload => {
					if (!ready) return payload
					try {
						const me = users().getCurrentUser()?.id
						const mine = (payload.voiceStates ?? []).find(s => s.userId === me)
						if (mine && read().enabled) {
							if (mine.channelId) remember(mine.channelId)
							else if (
								mine.oldChannelId &&
								!restoring &&
								Date.now() - armedAt > FORGET_GRACE_MS
							) {
								// A reload tears the old session down and can emit a stale
								// "left" event, so only forget if we are still out later.
								clearTimeout(leaveTimer)
								leaveTimer = setTimeout(() => {
									try {
										if (!restoring && !selected().getVoiceChannelId()) {
											log('left voice, forgetting channel')
											forget()
										}
									} catch (e) {
										self.reportError(e)
									}
								}, LEAVE_CONFIRM_MS)
							}
						}
					} catch (e) {
						self.reportError(e)
					}
					return payload
				},
			),
		)
	},
	SettingsComponent,
})
