export type LogLevel = 'info' | 'ok' | 'warn' | 'error'

export interface LogEntry {
	/** When it happened, ms since epoch. */
	t: number
	/** Session id: the start time of the run that wrote the entry. */
	s: number
	level: LogLevel
	text: string
	detail?: string
}

export type ServerMode = 'all' | 'include' | 'exclude'

export interface Settings {
	/** Master switch, the same one the /staffdetector command flips. */
	enabled: boolean
	toasts: boolean
	/** Play one of Discord's own voice sounds on join and leave. */
	sound: boolean
	/** Name of Discord's sound played when staff join (or are already there). */
	joinSound: string
	/** Name of Discord's sound played when staff leave. */
	leaveSound: string
	/** Detailed log, kept across reloads. */
	log: LogEntry[]
	vibrate: boolean
	/** Alert when staff are already there as you join. */
	notifyAlreadyInVc: boolean

	serverMode: ServerMode
	/** Used when the mode is "include": alert only in these servers. */
	serverIncludeIds: string[]
	/** Used when the mode is "exclude": never alert in these servers. */
	serverExcludeIds: string[]

	/** Always flagged, even without staff permissions (undercover alts). */
	trackedUsers: string[]
	/** Only the tracked users are flagged. */
	onlyTracked: boolean
	/** Never flagged. */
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

const bit = (n: number) => BigInt(1) << BigInt(n)

/** Each permission switch and the bit it watches. */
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

/** Discord's own sounds. Not every build has all of them; the test button tells. */
export const SOUNDS: Array<{ id: string; label: string }> = [
	{ id: 'user_join', label: 'User join' },
	{ id: 'user_leave', label: 'User leave' },
	{ id: 'user_moved', label: 'User moved' },
	{ id: 'discodo', label: 'Discodo' },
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
	{ id: 'activity_launch', label: 'Activity launch' },
	{ id: 'activity_end', label: 'Activity end' },
	{ id: 'activity_user_join', label: 'Activity user join' },
	{ id: 'activity_user_left', label: 'Activity user left' },
]

export const soundLabel = (id: string) =>
	SOUNDS.find(s => s.id === id)?.label ?? id
