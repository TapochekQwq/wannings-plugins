import { ToastActionCreators } from '@valenced/discord/actions'
import * as fluxCommon from '@valenced/discord/common/flux'
import { onFluxEventDispatched, Stores } from '@valenced/discord/flux'
import { getModules, lookupModule } from '@valenced/modules/finders'
import { withProps } from '@valenced/modules/finders/filters'
import { addLog, flushLog, loadLog, setPersist } from './logs'
import SettingsComponent from './settings'
import {
	DefaultSettings,
	FORGET_GRACE_MS,
	GIVE_UP_MS,
	HEARTBEAT_MS,
	LEAVE_CONFIRM_MS,
	LEAVE_GAP_MS,
	MAX_AGE_MS,
	REMEMBER_MS,
	RETRY_GAP_MS,
	SETTLE_MS,
	STABLE_MS,
	STABLE_UNKNOWN_MS,
	STARTUP_NOISE_MS,
	STUCK_MS,
	TICK_MS,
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
		const fail = (e: unknown) => {
			addLog('error', 'Error', e instanceof Error ? e.message : String(e))
			self.reportError(e)
		}
		const read = (): Settings => ({ ...DefaultSettings, ...jsonStorage.cache })
		const write = (value: Partial<Settings>) =>
			jsonStorage.set(value).catch(e => fail(e))

		let voiceActions: VoiceActions | undefined

		// Storage loads from disk asynchronously: until then `cache` only holds
		// the defaults, so nothing may be decided or written before `ready`.
		let ready = false
		let restoring = false
		let wanted = ''
		let reason = 'waiting'
		let attempted = false
		let lastAttempt = 0
		let joinedAt = 0
		let armedAt = 0
		let reportTimer: ReturnType<typeof setTimeout> | undefined
		let leaveTimer: ReturnType<typeof setTimeout> | undefined
		// Selects we send ourselves are not the user leaving.
		let ownSelectUntil = 0
		let lastRtc: boolean | null | undefined
		let attemptNo = 0
		let lastMine: string | null | undefined

		const versionText = () => {
			const v = (self as unknown as { manifest?: { version?: unknown } })
				.manifest?.version
			if (typeof v === 'string') return v
			if (v && typeof v === 'object') {
				const o = v as Record<string, unknown>
				if (typeof o.raw === 'string') return o.raw
				if (typeof o.version === 'string') return o.version
				if ('major' in o && 'minor' in o && 'patch' in o)
					return `${String(o.major)}.${String(o.minor)}.${String(o.patch)}`
			}
			return '?'
		}

		const trace = (
			level: 'info' | 'ok' | 'warn' | 'error',
			text: string,
			detail?: string,
		) => {
			addLog(level, text, detail)
			console.log('[rejoin-voice]', text, detail ?? '')
		}
		const name = (id: string | null | undefined) => {
			if (!id) return 'none'
			try {
				const live = channels().getChannel(id)?.name
				if (live) return live
				const s = jsonStorage.cache as Partial<Settings> | undefined
				return s?.channelId === id && s.channelName ? s.channelName : id
			} catch {
				return id
			}
		}
		// One short line with everything that decides whether a join can work.
		const snapshot = () => {
			let server: string | null = null
			try {
				server = serverChannelId()
			} catch {}
			return [
				`local=${name(selected().getVoiceChannelId())}`,
				`server=${name(server)}`,
				`rtc=${rtcConnected() ?? '?'}`,
				`actions=${voiceActions ? 'y' : 'n'}`,
				`gateway=${gatewaySocket() ? 'y' : 'n'}`,
			].join(' ')
		}

		const join = (channelId: string | null) => {
			ownSelectUntil = Date.now() + 3000
			const how = voiceActions ? 'actions' : 'flux'
			trace('info', `${channelId ? 'Join' : 'Leave'} (${how})`, name(channelId))
			if (voiceActions) return voiceActions.selectVoiceChannel(channelId)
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
			// Leaving through the store blocked the app for ~2s after a reload.
			// When we are not in voice locally there is nothing to leave there,
			// so only tell the server.
			if (!selected().getVoiceChannelId() && gatewaySocket()) {
				gatewayJoin(null)
				trace('info', 'Leave (gateway)', 'server only')
			} else {
				join(null)
				gatewayJoin(null)
			}
			setTimeout(() => {
				try {
					// The user may have joined something else meanwhile.
					const now = selected().getVoiceChannelId()
					if (now) {
						trace('warn', 'Rejoin skipped', `already in ${name(now)}`)
						return
					}
					join(channelId)
					// A store join alone may not reach the server after a reload.
					if (gatewayJoin(channelId))
						trace('info', 'Join (gateway)', name(channelId))
					else trace('warn', 'Gateway unavailable')
				} catch (e) {
					fail(e)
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
				fail(e)
			}
		}
		const setReason = (next: string, level: 'info' | 'warn' = 'info') => {
			if (next === reason) return
			reason = next
			trace(level, next[0].toUpperCase() + next.slice(1))
			note(next)
		}

		// Throttled: only touch the disk when the channel changed or the
		// timestamp is getting old.
		const remember = (channelId: string) => {
			const s = read()
			if (s.channelId === channelId && Date.now() - s.lastSeen < REMEMBER_MS)
				return
			if (s.channelId !== channelId)
				trace('info', 'Remembered voice channel', name(channelId))
			const known = channels().getChannel(channelId)?.name
			write({
				channelId,
				lastSeen: Date.now(),
				...(known ? { channelName: known } : {}),
			})
		}
		const forget = () => {
			trace('info', 'Forgot voice channel', 'you left it yourself')
			return write({ channelId: '', channelName: '', lastSeen: 0 })
		}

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
			loadLog(saved.log)
			setPersist(entries => write({ log: entries }))
			trace(
				'info',
				`Session started v${versionText()}`,
				[
					saved.enabled ? 'on' : 'off',
					`saved=${saved.channelId ? name(saved.channelId) : 'none'}${saved.lastSeen ? ` (${Math.round((Date.now() - saved.lastSeen) / 1000)}s ago)` : ''}`,
					`server=${name(server)}`,
					restoring ? 'armed' : 'not armed',
				].join(' '),
			)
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
				trace(
					'info',
					'After 8s',
					`${snapshot()} status=${reason} attempts=${attemptNo}`,
				)
				note(
					`${reason} | attempts ${attemptNo} | voice ${selected().getVoiceChannelId() ? 'y' : 'n'} srv ${server ? 'y' : 'n'} rtc ${rtcConnected() ?? '?'} act ${voiceActions ? 'y' : 'n'} gw ${gatewaySocket() ? 'y' : 'n'} api ${api === 'function' ? 'y' : 'n'}`,
				)
			} catch (e) {
				fail(e)
			}
		}
		if (jsonStorage.loaded) arm()
		else
			jsonStorage
				.get()
				.catch(e => fail(e))
				.then(arm)

		const stopRestore = () => clearInterval(restoreTimer)
		const tick = () => {
			if (!ready) return
			if (!restoring) return stopRestore()
			try {
				// SelectedChannelStore is the source of truth for this session.
				const current = selected().getVoiceChannelId()
				if (current) {
					const saved = read().channelId
					const ours = (attempted && current === wanted) || current === saved
					if (!ours) {
						// You joined some other channel yourself.
						restoring = false
						return stopRestore()
					}
					// The store can say "joined" while RTC never connected, so the
					// connection itself has to hold, not just the selected channel.
					const rtc = rtcConnected()
					if (rtc !== lastRtc) {
						trace('info', `RTC ${String(rtc)}`)
						lastRtc = rtc
					}
					if (!joinedAt) {
						joinedAt = Date.now()
						trace('info', 'Local join', name(current))
					}
					if (rtc === false) {
						if (Date.now() - joinedAt >= STUCK_MS) {
							setReason('stuck connecting, rejoining', 'warn')
							trace('info', 'Stuck', snapshot())
							joinedAt = 0
							wanted = current
							attempted = true
							lastAttempt = Date.now()
							forceJoin(wanted)
						}
						return
					}
					if (
						Date.now() - joinedAt <
						(rtc === true ? STABLE_MS : STABLE_UNKNOWN_MS)
					)
						return
					trace('ok', `Rejoined ${name(current)}`, snapshot())
					if (attempted) note('rejoined your voice channel', 'success')
					restoring = false
					return stopRestore()
				}

				if (joinedAt) {
					joinedAt = 0
					lastAttempt = 0
					setReason('join dropped, retrying', 'warn')
					trace('info', 'Dropped', snapshot())
				}

				if (Date.now() - armedAt > GIVE_UP_MS) {
					trace('error', 'Gave up', `${snapshot()} reason=${reason}`)
					ToastActionCreators.open(`rejoin-voice-${Date.now()}`, {
						text: `Rejoin Voice: could not rejoin (${reason})`,
						variant: 'critical',
					})
					restoring = false
					return stopRestore()
				}

				if (Date.now() - armedAt < SETTLE_MS) return
				// Give the last attempt time to connect before trying again.
				if (Date.now() - lastAttempt < RETRY_GAP_MS) return

				wanted = target()
				if (!wanted) return void setReason('channel too old', 'warn')
				const channel = channels().getChannel(wanted)
				if (!channel) return void setReason('channel not found', 'warn')
				if (!voiceActions) {
					try {
						const found = lookupModule(withProps('selectVoiceChannel'))[0]
						if (found) {
							voiceActions = found as VoiceActions
							trace('ok', 'Voice actions found')
						} else {
							trace('warn', 'Voice actions missing', 'using flux')
						}
					} catch (e) {
						trace('warn', 'Voice actions lookup failed', String(e))
					}
				}
				if (!isPrivate(channel) && !permissions().can(CONNECT, channel))
					return void setReason('no permission', 'warn')

				lastAttempt = Date.now()
				attempted = true
				reason = 'connecting'
				attemptNo++
				const forced = serverChannelId() === wanted || attemptNo > 1
				trace(
					'info',
					`Attempt ${attemptNo}: ${forced ? 'leave + join' : 'plain join'}`,
					`${name(wanted)}, ${isPrivate(channel) ? 'private call' : 'server channel'}, ${snapshot()}`,
				)
				note(`joining (try ${attemptNo})`)
				// Server already lists us there, or a plain join already failed:
				// a plain join is ignored, so force a leave+join.
				if (forced) forceJoin(wanted)
				else join(wanted)
			} catch (e) {
				fail(e)
			}
		}
		const restoreTimer: ReturnType<typeof setInterval> = setInterval(
			tick,
			TICK_MS,
		)
		// Run a check soon instead of waiting for the next interval.
		const kick = () => {
			setTimeout(tick, 150)
		}

		const heartbeat = setInterval(() => {
			if (!ready) return
			try {
				const mine = selected().getVoiceChannelId()
				if (mine && read().enabled) remember(mine)
			} catch (e) {
				fail(e)
			}
		}, HEARTBEAT_MS)

		cleanup(
			() => clearInterval(restoreTimer),
			() => clearInterval(heartbeat),
			() => clearTimeout(leaveTimer),
			() => clearTimeout(reportTimer),
			getModules(withProps('selectVoiceChannel'), exports => {
				voiceActions = exports as VoiceActions
				trace('ok', 'Voice actions found', 'on load')
			}),
			() => {
				flushLog()
				setPersist(undefined)
			},
			// The user left or switched on purpose: stop pulling them back.
			onFluxEventDispatched<{ channelId?: string | null }>(
				'VOICE_CHANNEL_SELECT',
				payload => {
					if (!ready || Date.now() < ownSelectUntil) return payload
					try {
						// Right after a reload Discord drops its own half-made join
						// with a null select. That is not the user leaving.
						if (
							!payload.channelId &&
							restoring &&
							Date.now() - armedAt < STARTUP_NOISE_MS
						) {
							trace('info', 'Ignored leave', 'startup noise, still restoring')
							kick()
							return payload
						}
						if (!payload.channelId && read().enabled) {
							trace('info', 'You left voice', 'stopped restoring')
							restoring = false
							clearTimeout(leaveTimer)
							leaveTimer = setTimeout(() => {
								try {
									if (!selected().getVoiceChannelId()) forget()
								} catch (e) {
									fail(e)
								}
							}, 2000)
						}
					} catch (e) {
						fail(e)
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
						if (mine && (mine.channelId ?? null) !== lastMine) {
							lastMine = mine.channelId ?? null
							trace(
								'info',
								mine.channelId
									? 'Server: you are in voice'
									: 'Server: you left voice',
								`${name(mine.oldChannelId)} → ${name(mine.channelId)}`,
							)
						}
						if (mine && read().enabled) {
							if (mine.channelId) {
								// While restoring, only the saved channel may be saved again:
								// a stale or foreign state must not change what we rejoin.
								if (!restoring || mine.channelId === read().channelId)
									remember(mine.channelId)
								else
									trace(
										'info',
										'Ignored server state',
										`${name(mine.channelId)}, still restoring ${name(read().channelId)}`,
									)
							} else if (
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
											trace(
												'info',
												'Left voice for good',
												'forgetting the channel',
											)
											forget()
										}
									} catch (e) {
										fail(e)
									}
								}, LEAVE_CONFIRM_MS)
							}
						}
					} catch (e) {
						fail(e)
					}
					return payload
				},
			),
		)
	},
	SettingsComponent,
})
