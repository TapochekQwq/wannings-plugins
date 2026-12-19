import { ToastActionCreators } from '@valenced/discord/actions'
import { onFluxEventDispatched } from '@valenced/discord/flux'
import { getModules, lookupModule } from '@valenced/modules/finders'
import { withProps } from '@valenced/modules/finders/filters'
import {
	canJoin,
	currentUserId,
	dispatchVoiceSelect,
	getChannel,
	isPrivateChannel,
	store,
	voiceChannelId,
	voiceStateOf,
} from '../../../lib/discord'
import { addLog, flushLog, loadLog, setPersist } from '../../../lib/log'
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
import type { VoiceState } from '../../../lib/discord'
import type { LogLevel } from '../../../lib/log'
import type { Settings } from './shared'

type VoiceActions = { selectVoiceChannel(channelId: string | null): void }
type GatewaySocket = { voiceStateUpdate?(payload: object): void }

/** our own selects are ignored for this long */
const OWN_SELECT_MS = 3000

/** true/false when the RTC store can tell, null when it can't */
function rtcConnected(): boolean | null {
	try {
		const rtc = store<{ isConnected?(): boolean; getState?(): string }>(
			'RTCConnectionStore',
		)
		if (typeof rtc?.isConnected === 'function')
			return Boolean(rtc.isConnected())
		if (typeof rtc?.getState === 'function')
			return rtc.getState() === 'RTC_CONNECTED'
	} catch {}
	return null
}

function gatewaySocket(): GatewaySocket | null {
	try {
		const socket = store<{ getSocket?(): GatewaySocket | undefined }>(
			'GatewayConnectionStore',
		)?.getSocket?.()
		return typeof socket?.voiceStateUpdate === 'function' ? socket : null
	} catch {
		return null
	}
}

/** Where the server thinks we are. After a reload it keeps the old session in the channel for a while. */
function serverChannelId(): string | null {
	try {
		const me = currentUserId()
		return (me && voiceStateOf(me)?.channelId) || null
	} catch {
		return null
	}
}

const secondsAgo = (t: number) => Math.round((Date.now() - t) / 1000)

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
			jsonStorage.set(value).catch(fail)

		let voiceActions: VoiceActions | undefined

		// Storage is read from disk async and `cache` holds only the defaults
		// until then, so nothing gets decided or written before `ready`.
		let ready = false
		let restoring = false
		let wanted = ''
		let reason = 'waiting'
		let attempted = false
		let attemptNo = 0
		let lastAttempt = 0
		let joinedAt = 0
		let armedAt = 0
		let ownSelectUntil = 0
		let lastRtc: boolean | null | undefined
		let lastMine: string | null | undefined
		let reportTimer: ReturnType<typeof setTimeout> | undefined
		let leaveTimer: ReturnType<typeof setTimeout> | undefined

		const versionText = () => {
			const v = (self as { manifest?: { version?: unknown } }).manifest?.version
			if (typeof v === 'string') return v
			if (v && typeof v === 'object') {
				const o = v as Record<string, unknown>
				if (typeof o.raw === 'string') return o.raw
				if (typeof o.version === 'string') return o.version
				if ('major' in o && 'minor' in o && 'patch' in o)
					return `${o.major}.${o.minor}.${o.patch}`
			}
			return '?'
		}

		const trace = (level: LogLevel, text: string, detail?: string) => {
			addLog(level, text, detail)
			console.log('[rejoin-voice]', text, detail ?? '')
		}

		const name = (id: string | null | undefined) => {
			if (!id) return 'none'
			try {
				const live = getChannel(id)?.name
				if (live) return live
				const s = jsonStorage.cache as Partial<Settings> | undefined
				return s?.channelId === id && s.channelName ? s.channelName : id
			} catch {
				return id
			}
		}

		// everything that decides whether a join can work, in one line
		const snapshot = () =>
			[
				`local=${name(voiceChannelId())}`,
				`server=${name(serverChannelId())}`,
				`rtc=${rtcConnected() ?? '?'}`,
				`actions=${voiceActions ? 'y' : 'n'}`,
				`gateway=${gatewaySocket() ? 'y' : 'n'}`,
			].join(' ')

		const join = (channelId: string | null) => {
			ownSelectUntil = Date.now() + OWN_SELECT_MS
			trace(
				'info',
				`${channelId ? 'Join' : 'Leave'} (${voiceActions ? 'actions' : 'flux'})`,
				name(channelId),
			)
			if (voiceActions) voiceActions.selectVoiceChannel(channelId)
			else dispatchVoiceSelect(channelId)
		}

		// Last resort: send the voice state straight to the gateway.
		const gatewayJoin = (channelId: string | null) => {
			const socket = gatewaySocket()
			if (!socket) return false
			const engine = store<{ isSelfMute?(): boolean; isSelfDeaf?(): boolean }>(
				'MediaEngineStore',
			)
			ownSelectUntil = Date.now() + OWN_SELECT_MS
			socket.voiceStateUpdate?.({
				guildId: (channelId && getChannel(channelId)?.guild_id) || null,
				channelId,
				selfMute: engine?.isSelfMute?.() ?? false,
				selfDeaf: engine?.isSelfDeaf?.() ?? false,
				selfVideo: false,
			})
			return true
		}

		// After a reload the server still has the old session in the channel,
		// so selecting that channel again does nothing on its side and no voice
		// server is handed out. Leave first, then join.
		const forceJoin = (channelId: string) => {
			// Leaving through the store froze the app for ~2s after a reload.
			// If we aren't in voice locally, only the server needs to hear it.
			if (!voiceChannelId() && gatewaySocket()) {
				gatewayJoin(null)
				trace('info', 'Leave (gateway)', 'server only')
			} else {
				join(null)
				gatewayJoin(null)
			}
			setTimeout(() => {
				try {
					const now = voiceChannelId()
					if (now)
						return trace('warn', 'Rejoin skipped', `already in ${name(now)}`)
					join(channelId)
					// a store join alone may never reach the server after a reload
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

		// only hits the disk when the channel changed or the timestamp got old
		const remember = (channelId: string) => {
			const s = read()
			if (s.channelId === channelId && Date.now() - s.lastSeen < REMEMBER_MS)
				return
			if (s.channelId !== channelId)
				trace('info', 'Remembered voice channel', name(channelId))
			const channelName = getChannel(channelId)?.name
			write({
				channelId,
				lastSeen: Date.now(),
				...(channelName ? { channelName } : {}),
			})
		}

		const forget = () => {
			trace('info', 'Forgot voice channel', 'you left it yourself')
			return write({ channelId: '', channelName: '', lastSeen: 0 })
		}

		/** Forgets the channel after `delay` if `stillGone` holds by then. */
		const forgetLater = (delay: number, stillGone: () => boolean) => {
			clearTimeout(leaveTimer)
			leaveTimer = setTimeout(() => {
				try {
					if (stillGone()) forget()
				} catch (e) {
					fail(e)
				}
			}, delay)
		}

		const target = () => {
			const s = read()
			if (!s.enabled || !s.channelId) return ''
			if (Date.now() - s.lastSeen <= MAX_AGE_MS) return s.channelId
			return ''
		}

		const arm = () => {
			if (ready) return
			ready = true
			armedAt = Date.now()
			reportTimer = setTimeout(report, 8000)

			const saved = read()
			const server = serverChannelId()
			// Only this device counts: the timestamp is refreshed while this client
			// itself sits in the channel, so a stale one means another device
			// (e.g. the PC) was the one in voice.
			restoring = Boolean(
				saved.enabled &&
					saved.channelId &&
					Date.now() - saved.lastSeen <= MAX_AGE_MS,
			)
			loadLog(saved.log)
			setPersist(entries => write({ log: entries }))

			const savedText = saved.channelId
				? `${name(saved.channelId)}${saved.lastSeen ? ` (${secondsAgo(saved.lastSeen)}s ago)` : ''}`
				: 'none'
			trace(
				'info',
				`Session started v${versionText()}`,
				`${saved.enabled ? 'on' : 'off'} saved=${savedText} server=${name(server)} ${restoring ? 'armed' : 'not armed'}`,
			)
			note(
				restoring
					? `armed: saved ${secondsAgo(saved.lastSeen)}s ago, server ${server ? 'sees you in voice' : 'sees nothing'}`
					: `nothing to restore (${saved.enabled ? 'no saved channel' : 'plugin disabled'})`,
			)
		}

		// most data isn't loaded at start, so take another look a bit later
		const report = () => {
			try {
				const yn = (v: unknown) => (v ? 'y' : 'n')
				const api = store<{ getVoiceStateForUser?: unknown }>('VoiceStateStore')
				trace(
					'info',
					'After 8s',
					`${snapshot()} status=${reason} attempts=${attemptNo}`,
				)
				note(
					`${reason} | attempts ${attemptNo} | voice ${yn(voiceChannelId())} srv ${yn(serverChannelId())} rtc ${rtcConnected() ?? '?'} act ${yn(voiceActions)} gw ${yn(gatewaySocket())} api ${yn(typeof api?.getVoiceStateForUser === 'function')}`,
				)
			} catch (e) {
				fail(e)
			}
		}

		if (jsonStorage.loaded) arm()
		else jsonStorage.get().catch(fail).then(arm)

		const finish = () => {
			restoring = false
			clearInterval(restoreTimer)
		}

		// While connected: wait for the connection to hold, rejoin if it's stuck.
		const checkConnected = (current: string) => {
			const ours =
				(attempted && current === wanted) || current === read().channelId
			// joined some other channel yourself
			if (!ours) return finish()

			// The store can say "joined" while RTC never connected, so the
			// connection has to hold, not only the selected channel.
			const rtc = rtcConnected()
			if (rtc !== lastRtc) {
				trace('info', `RTC ${rtc}`)
				lastRtc = rtc
			}
			if (!joinedAt) {
				joinedAt = Date.now()
				trace('info', 'Local join', name(current))
			}
			const connectedFor = Date.now() - joinedAt

			if (rtc === false) {
				if (connectedFor < STUCK_MS) return
				setReason('stuck connecting, rejoining', 'warn')
				trace('info', 'Stuck', snapshot())
				joinedAt = 0
				wanted = current
				attempted = true
				lastAttempt = Date.now()
				return forceJoin(wanted)
			}
			if (connectedFor < (rtc === true ? STABLE_MS : STABLE_UNKNOWN_MS)) return

			trace('ok', `Rejoined ${name(current)}`, snapshot())
			if (attempted) note('rejoined your voice channel', 'success')
			finish()
		}

		const findVoiceActions = () => {
			try {
				const found = lookupModule(withProps('selectVoiceChannel'))[0]
				if (found) {
					voiceActions = found as VoiceActions
					trace('ok', 'Voice actions found')
				} else trace('warn', 'Voice actions missing', 'using flux')
			} catch (e) {
				trace('warn', 'Voice actions lookup failed', String(e))
			}
		}

		const tick = () => {
			if (!ready) return
			if (!restoring) return finish()
			try {
				// SelectedChannelStore is the truth for this session
				const current = voiceChannelId()
				if (current) return checkConnected(current)

				if (joinedAt) {
					joinedAt = 0
					lastAttempt = 0
					setReason('join dropped, retrying', 'warn')
					trace('info', 'Dropped', snapshot())
				}

				const since = Date.now() - armedAt
				if (since > GIVE_UP_MS) {
					trace('error', 'Gave up', `${snapshot()} reason=${reason}`)
					ToastActionCreators.open(`rejoin-voice-${Date.now()}`, {
						text: `Rejoin Voice: could not rejoin (${reason})`,
						variant: 'critical',
					})
					return finish()
				}
				if (since < SETTLE_MS || Date.now() - lastAttempt < RETRY_GAP_MS) return

				wanted = target()
				if (!wanted) return setReason('channel too old', 'warn')
				const channel = getChannel(wanted)
				if (!channel) return setReason('channel not found', 'warn')
				if (!voiceActions) findVoiceActions()
				if (!canJoin(channel)) return setReason('no permission', 'warn')

				lastAttempt = Date.now()
				attempted = true
				reason = 'connecting'
				attemptNo++
				// The server already lists us there, or a plain join already
				// failed: a plain join gets ignored then, so leave + join.
				const forced = serverChannelId() === wanted || attemptNo > 1
				trace(
					'info',
					`Attempt ${attemptNo}: ${forced ? 'leave + join' : 'plain join'}`,
					`${name(wanted)}, ${isPrivateChannel(channel) ? 'private call' : 'server channel'}, ${snapshot()}`,
				)
				note(`joining (try ${attemptNo})`)
				if (forced) forceJoin(wanted)
				else join(wanted)
			} catch (e) {
				fail(e)
			}
		}
		const restoreTimer = setInterval(tick, TICK_MS)

		const heartbeat = setInterval(() => {
			if (!ready) return
			try {
				const mine = voiceChannelId()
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
			// leaving or switching on purpose: stop pulling the user back
			onFluxEventDispatched<{ channelId?: string | null }>(
				'VOICE_CHANNEL_SELECT',
				payload => {
					if (!ready || Date.now() < ownSelectUntil || payload.channelId)
						return payload
					try {
						// Right after a reload Discord drops its own half-done join
						// with a null select. That isn't the user leaving.
						if (restoring && Date.now() - armedAt < STARTUP_NOISE_MS) {
							trace('info', 'Ignored leave', 'startup noise, still restoring')
							setTimeout(tick, 150)
						} else if (read().enabled) {
							trace('info', 'You left voice', 'stopped restoring')
							restoring = false
							forgetLater(2000, () => !voiceChannelId())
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
						const me = currentUserId()
						const mine = payload.voiceStates?.find(s => s.userId === me)
						if (mine) onOwnState(mine)
					} catch (e) {
						fail(e)
					}
					return payload
				},
			),
		)

		function onOwnState(state: VoiceState) {
			const next = state.channelId ?? null
			if (next !== lastMine) {
				lastMine = next
				trace(
					'info',
					next ? 'Server: you are in voice' : 'Server: you left voice',
					`${name(state.oldChannelId)} → ${name(next)}`,
				)
			}
			if (!read().enabled) return

			if (next) {
				// The server also reports voice joined from other devices (your PC).
				// Only remember a channel this client is connected to itself,
				// otherwise a restart would pull this device into the call.
				if (voiceChannelId() === next) remember(next)
			} else if (
				state.oldChannelId &&
				!restoring &&
				Date.now() - armedAt > FORGET_GRACE_MS
			) {
				// A reload can emit a stale "left" while tearing the old session
				// down, so only forget if we're still out a bit later.
				forgetLater(LEAVE_CONFIRM_MS, () => {
					if (restoring || voiceChannelId()) return false
					trace('info', 'Left voice for good', 'forgetting the channel')
					return true
				})
			}
		}
	},
	SettingsComponent,
})
