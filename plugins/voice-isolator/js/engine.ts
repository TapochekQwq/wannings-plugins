import * as fluxCommon from '@valenced/discord/common/flux'
import { Stores } from '@valenced/discord/flux'
import { DefaultSettings, MAX_VOLUME } from './shared'
import type { Settings } from './shared'

type VoiceState = {
	userId: string
	channelId?: string | null
	oldChannelId?: string | null
}
type Snapshot = { volume: number; mute: boolean }

const CONTEXT = 'default'
/** Discord can attach a joiner's audio a moment after the voice state arrives. */
const REAPPLY_MS = 250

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

type MediaEngineStore = {
	getLocalVolume?(userId: string, context?: string): number | undefined
	isLocalMute?(userId: string, context?: string): boolean
	getMediaEngine?(): {
		setLocalVolume?(userId: string, volume: number): void
		setLocalMute?(userId: string, mute: boolean): void
	}
}
const engineStore = () => store<MediaEngineStore>('MediaEngineStore')

let readSettings: () => Settings = () => DefaultSettings
export const bindSettings = (read: () => Settings) => {
	readSettings = read
}

let channelId: string | null = null
let isolated: string[] = []
const originals = new Map<string, Snapshot>()

const listeners = new Set<() => void>()
let version = 0
export const subscribe = (listener: () => void) => {
	listeners.add(listener)
	return () => {
		listeners.delete(listener)
	}
}
export const getVersion = () => version
const notify = () => {
	version++
	for (const listener of listeners) listener()
}

export const isolatedCount = () => isolated.length
export const isIsolated = (userId: string) => isolated.includes(userId)

/** Someone in your current voice channel, other than you. */
export function canIsolate(userId: string): boolean {
	const channel = myChannel()
	if (!channel || userId === me()) return false
	const states =
		store<{
			getVoiceStatesForChannel(id: string): Record<string, VoiceState>
		}>('VoiceStateStore')?.getVoiceStatesForChannel(channel) ?? {}
	return userId in states
}

function setLocal(userId: string, volume: number, mute: boolean) {
	const level = Math.max(0, Math.min(MAX_VOLUME, Math.round(volume)))
	const dispatcher = (
		fluxCommon as unknown as {
			Dispatcher: { dispatch(payload: object): unknown }
		}
	).Dispatcher
	try {
		dispatcher.dispatch({
			type: 'AUDIO_SET_LOCAL_VOLUME',
			context: CONTEXT,
			userId,
			volume: level,
		})
	} catch {}
	try {
		dispatcher.dispatch({
			type: 'AUDIO_SET_LOCAL_MUTE',
			context: CONTEXT,
			userId,
			mute,
		})
	} catch {}
	// Some builds only react to the engine itself.
	try {
		const media = engineStore()?.getMediaEngine?.()
		media?.setLocalVolume?.(userId, level)
		media?.setLocalMute?.(userId, mute)
	} catch {}
}

function remember(userId: string) {
	if (originals.has(userId)) return
	const engine = engineStore()
	originals.set(userId, {
		volume: engine?.getLocalVolume?.(userId, CONTEXT) ?? 100,
		mute: engine?.isLocalMute?.(userId, CONTEXT) ?? false,
	})
}

function restore(userId: string) {
	const original = originals.get(userId)
	if (!original) return
	setLocal(userId, original.volume, original.mute)
	originals.delete(userId)
}

const targetVolume = () => {
	const s = readSettings()
	return s.boost ? Math.max(100, Math.min(MAX_VOLUME, s.targetVolume)) : 100
}

function boost(userId: string) {
	const apply = () => setLocal(userId, targetVolume(), false)
	apply()
	setTimeout(() => {
		if (isIsolated(userId)) apply()
	}, REAPPLY_MS)
}

function attenuate(userId: string) {
	const level = readSettings().attenuation
	const apply = () => setLocal(userId, level, level === 0)
	apply()
	setTimeout(() => {
		if (channelId && !isIsolated(userId)) apply()
	}, REAPPLY_MS)
}

function usersInChannel(channel: string): string[] {
	const states =
		store<{
			getVoiceStatesForChannel(id: string): Record<string, VoiceState>
		}>('VoiceStateStore')?.getVoiceStatesForChannel(channel) ?? {}
	return Object.keys(states)
}

/** Starts isolating this user, or adds them to the people already isolated. */
export function isolate(userId: string): boolean {
	const channel = myChannel()
	if (!channel || userId === me() || isIsolated(userId)) return false

	if (channelId !== channel || isolated.length === 0) {
		// Fresh start: everyone else in the channel goes quiet.
		restoreAll()
		channelId = channel
		for (const other of usersInChannel(channel)) {
			if (other === me() || other === userId) continue
			remember(other)
			attenuate(other)
		}
		isolated = []
	}

	remember(userId)
	isolated.push(userId)
	boost(userId)
	notify()
	return true
}

export function stopIsolating(userId: string) {
	if (!isIsolated(userId)) return
	isolated = isolated.filter(id => id !== userId)
	if (isolated.length === 0) return restoreAll()
	// They are just another quiet person in the channel now.
	attenuate(userId)
	notify()
}

export function toggle(userId: string): boolean {
	if (isIsolated(userId)) {
		stopIsolating(userId)
		return false
	}
	return isolate(userId)
}

export function restoreAll() {
	if (isolated.length === 0 && originals.size === 0) return
	for (const userId of [...originals.keys()]) restore(userId)
	isolated = []
	channelId = null
	notify()
}

export function handleVoiceStates(updates: VoiceState[]) {
	if (!channelId || isolated.length === 0) return
	const mine = me()

	for (const { userId, channelId: next } of updates) {
		if (!userId) continue

		// You left or switched channel: put every volume back.
		if (userId === mine) {
			if ((next ?? null) !== channelId) return restoreAll()
			continue
		}

		if (next === channelId) {
			if (isIsolated(userId)) continue
			remember(userId)
			if (readSettings().autoIsolateNewJoiners) {
				isolated.push(userId)
				boost(userId)
				notify()
			} else attenuate(userId)
			continue
		}

		// Someone left or moved away: give their volume back.
		if (isIsolated(userId)) {
			isolated = isolated.filter(id => id !== userId)
			restore(userId)
			if (isolated.length === 0) return restoreAll()
			notify()
		} else restore(userId)
	}
}

export function handleChannelChange(next: string | null) {
	if (channelId && channelId !== next) restoreAll()
}
