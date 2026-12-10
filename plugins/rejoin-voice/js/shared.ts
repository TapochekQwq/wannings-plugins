import type { LogEntry } from '../../../lib/log'

export interface Settings {
	enabled: boolean
	/** last voice channel, cleared when you leave on your own */
	channelId: string
	/** only for readable logs before channels are loaded */
	channelName: string
	/** last time the channel was confirmed */
	lastSeen: number
	debug: boolean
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

// Timings below were tuned on a real device, change them carefully.

/** restart later than this after the last confirmation isn't a reload */
export const MAX_AGE_MS = 300_000
export const HEARTBEAT_MS = 15_000
/** limits disk writes of lastSeen */
export const REMEMBER_MS = 30_000
/** the gateway can take a while after a reload */
export const GIVE_UP_MS = 90_000
export const TICK_MS = 500
/** wait between join attempts */
export const RETRY_GAP_MS = 4_000
/** let the gateway settle before the first join */
export const SETTLE_MS = 2_000
/** a join only counts once it stays connected this long */
export const STABLE_MS = 3_000
/** same, when the RTC state is unknown and only the store can be trusted */
export const STABLE_UNKNOWN_MS = 8_000
/** a disconnect has to hold this long to count as leaving */
export const LEAVE_CONFIRM_MS = 5_000
/** leaves this soon after start are reload noise */
export const FORGET_GRACE_MS = 30_000
/** store says joined but RTC isn't connected for this long: join again */
export const STUCK_MS = 6_000
/** pause between the forced leave and the join */
export const LEAVE_GAP_MS = 700
/** null selects this soon after start, while restoring, come from Discord itself */
export const STARTUP_NOISE_MS = 20_000
