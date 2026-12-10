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

export interface Settings {
	enabled: boolean
	/** Last voice channel seen, empty after you left on your own. */
	channelId: string
	/** Name of that channel, only for readable logs while channels are not loaded. */
	channelName: string
	/** Last time the channel was confirmed, in ms since epoch. */
	lastSeen: number
	/** Show small toasts that say what the plugin is doing. */
	debug: boolean
	/** Detailed log of what the plugin did, kept across reloads. */
	log: LogEntry[]
}

export const DefaultSettings: Settings = {
	enabled: true,
	channelId: '',
	channelName: '',
	lastSeen: 0,
	debug: false,
	log: [],
}

/** A restart later than this after the last confirmation is not a reload. */
export const MAX_AGE_MS = 300_000
export const HEARTBEAT_MS = 15_000
/** Rewrite the saved timestamp at most this often (disk writes). */
export const REMEMBER_MS = 30_000
/** Keep trying this long; the gateway can take a while after a reload. */
export const GIVE_UP_MS = 90_000
/** How often the restore loop checks the state. */
export const TICK_MS = 500
/** Wait this long after a join attempt before trying again. */
export const RETRY_GAP_MS = 4_000
/** Wait after start before the first join, so the gateway can settle. */
export const SETTLE_MS = 2_000
/** A join counts as done only after staying connected this long. */
export const STABLE_MS = 3_000
/** A disconnect only counts as leaving if it is still true after this. */
export const LEAVE_CONFIRM_MS = 5_000
/** A leave seen this soon after start is reload noise, never forget on it. */
export const FORGET_GRACE_MS = 30_000
/** The store says joined but RTC is not connected for this long: join again. */
export const STUCK_MS = 6_000
/** Pause between the forced leave and the join that follows it. */
export const LEAVE_GAP_MS = 700
/** Stable time when the RTC state is unknown, so only the store can be trusted. */
export const STABLE_UNKNOWN_MS = 8_000
/** Null selects this soon after start, while restoring, are Discord's own noise. */
export const STARTUP_NOISE_MS = 20_000
