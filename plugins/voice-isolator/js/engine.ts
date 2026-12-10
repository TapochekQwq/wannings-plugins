import {
	currentUserId,
	dispatch,
	store,
	voiceChannelId,
	voiceStatesIn,
} from '../../../lib/discord'
import { DefaultSettings, MAX_VOLUME } from './shared'
import type { VoiceState } from '../../../lib/discord'
import type { Settings } from './shared'

type Snapshot = { volume: number; mute: boolean }

const CONTEXT = 'default'
/** a joiner's audio can get attached a moment after their voice state */
const REAPPLY_MS = 250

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

/** Anyone but you in your current voice channel. */
export function canIsolate(userId: string): boolean {
	const channel = voiceChannelId()
	if (!channel || userId === currentUserId()) return false
	return userId in voiceStatesIn(channel)
}

function setLocal(userId: string, volume: number, mute: boolean) {
	const level = Math.max(0, Math.min(MAX_VOLUME, Math.round(volume)))
	try {
		dispatch({
			type: 'AUDIO_SET_LOCAL_VOLUME',
			context: CONTEXT,
			userId,
			volume: level,
		})
	} catch {}
	try {
		dispatch({
			type: 'AUDIO_SET_LOCAL_MUTE',
			context: CONTEXT,
			userId,
			mute,
		})
	} catch {}
	// some builds only listen to the engine itself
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

/** Starts isolating, or adds the user to the ones already isolated. */
export function isolate(userId: string): boolean {
	const channel = voiceChannelId()
	const me = currentUserId()
	if (!channel || userId === me || isIsolated(userId)) return false

	if (channelId !== channel || isolated.length === 0) {
		// fresh start, everyone else goes quiet
		restoreAll()
		channelId = channel
		for (const other of Object.keys(voiceStatesIn(channel))) {
			if (other === me || other === userId) continue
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
	const me = currentUserId()

	for (const { userId, channelId: next } of updates) {
		if (!userId) continue

		// we left or switched: put every volume back
		if (userId === me) {
			if ((next ?? null) !== channelId) return restoreAll()
			continue
		}

		if (next === channelId) {
			// Mute, deafen etc. also come through here. Anyone we already
			// handled stays as they are, only real joiners get picked up.
			if (originals.has(userId)) continue
			remember(userId)
			if (readSettings().autoIsolateNewJoiners) {
				isolated.push(userId)
				boost(userId)
				notify()
			} else attenuate(userId)
			continue
		}

		// left or moved away, give the volume back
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
