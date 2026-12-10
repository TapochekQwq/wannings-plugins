export interface Settings {
	enabled: boolean
	notify: boolean
}

export const DefaultSettings: Settings = {
	enabled: false,
	notify: true,
}

/** gives the server time to finish the move */
export const REJOIN_DELAY_MS = 500
export const MAX_FAILS = 5
export const WATCH_MS = 2_000
