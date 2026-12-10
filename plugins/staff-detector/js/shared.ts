import { bit } from '../../../lib/discord'
import type { LogEntry } from '../../../lib/log'

export type ServerMode = 'all' | 'include' | 'exclude'

export interface Settings {
	enabled: boolean
	toasts: boolean
	sound: boolean
	/** Discord sound names */
	joinSound: string
	leaveSound: string
	log: LogEntry[]
	vibrate: boolean
	notifyAlreadyInVc: boolean

	serverMode: ServerMode
	serverIncludeIds: string[]
	serverExcludeIds: string[]

	/** flagged even without permissions, e.g. alts */
	trackedUsers: string[]
	onlyTracked: boolean
	ignoredUsers: string[]

	ownerPermission: boolean
	adminPermission: boolean
	manageGuildPermission: boolean
	manageChannelsPermission: boolean
	manageRolesPermission: boolean
	manageNicknamesPermission: boolean
	manageMessagesPermission: boolean
	kickMembersPermission: boolean
	banMembersPermission: boolean
	moderateMembersPermission: boolean
	moveMembersPermission: boolean
	muteMembersPermission: boolean
	deafenMembersPermission: boolean
}

export const DefaultSettings: Settings = {
	enabled: true,
	toasts: true,
	sound: true,
	joinSound: 'user_join',
	leaveSound: 'user_leave',
	log: [],
	vibrate: true,
	notifyAlreadyInVc: true,

	serverMode: 'all',
	serverIncludeIds: [],
	serverExcludeIds: [],

	trackedUsers: [],
	onlyTracked: false,
	ignoredUsers: [],

	ownerPermission: true,
	adminPermission: true,
	manageGuildPermission: true,
	manageChannelsPermission: true,
	manageRolesPermission: true,
	manageNicknamesPermission: false,
	manageMessagesPermission: true,
	kickMembersPermission: true,
	banMembersPermission: true,
	moderateMembersPermission: true,
	moveMembersPermission: true,
	muteMembersPermission: true,
	deafenMembersPermission: true,
}

export const PERMISSIONS: Array<{
	key: keyof Settings
	label: string
	bit: bigint
}> = [
	{ key: 'adminPermission', label: 'Administrator', bit: bit(3) },
	{ key: 'manageGuildPermission', label: 'Manage Server', bit: bit(5) },
	{ key: 'manageChannelsPermission', label: 'Manage Channels', bit: bit(4) },
	{ key: 'manageRolesPermission', label: 'Manage Roles', bit: bit(28) },
	{ key: 'manageNicknamesPermission', label: 'Manage Nicknames', bit: bit(27) },
	{ key: 'manageMessagesPermission', label: 'Manage Messages', bit: bit(13) },
	{ key: 'kickMembersPermission', label: 'Kick Members', bit: bit(1) },
	{ key: 'banMembersPermission', label: 'Ban Members', bit: bit(2) },
	{ key: 'moderateMembersPermission', label: 'Timeout Members', bit: bit(40) },
	{ key: 'moveMembersPermission', label: 'Move Members', bit: bit(24) },
	{ key: 'muteMembersPermission', label: 'Mute Members', bit: bit(22) },
	{ key: 'deafenMembersPermission', label: 'Deafen Members', bit: bit(23) },
]

export const SERVER_MODE_LABEL: Record<ServerMode, string> = {
	all: 'All servers',
	include: 'Only listed servers',
	exclude: 'All except listed servers',
}
export const NEXT_SERVER_MODE: Record<ServerMode, ServerMode> = {
	all: 'include',
	include: 'exclude',
	exclude: 'all',
}

// Not every build has all of these, the test button shows which work.
export const SOUNDS: Array<{ id: string; label: string }> = [
	{ id: 'user_join', label: 'User join' },
	{ id: 'user_leave', label: 'User leave' },
	{ id: 'user_moved', label: 'User moved' },
	{ id: 'reconnect', label: 'Reconnect' },
	{ id: 'disconnect', label: 'Disconnect' },
	{ id: 'mute', label: 'Mute' },
	{ id: 'unmute', label: 'Unmute' },
	{ id: 'deafen', label: 'Deafen' },
	{ id: 'undeafen', label: 'Undeafen' },
	{ id: 'ptt_start', label: 'Push to talk start' },
	{ id: 'ptt_stop', label: 'Push to talk stop' },
	{ id: 'call_ringing', label: 'Call ringing' },
	{ id: 'call_calling', label: 'Call calling' },
	{ id: 'stream_started', label: 'Stream started' },
	{ id: 'stream_ended', label: 'Stream ended' },
	{ id: 'stream_user_joined', label: 'Stream viewer joined' },
	{ id: 'stream_user_left', label: 'Stream viewer left' },
]

export const isKnownSound = (id: string) => SOUNDS.some(s => s.id === id)

export const soundLabel = (id: string) =>
	SOUNDS.find(s => s.id === id)?.label ?? id
