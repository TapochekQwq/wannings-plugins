export interface Settings {
	/** Master switch, the same one the /antimove command flips. */
	enabled: boolean
	/** Show small toasts when you are put back. */
	notify: boolean
}

export const DefaultSettings: Settings = {
	enabled: false,
	notify: true,
}

/** Wait before putting you back, so the server can finish the move. */
export const REJOIN_DELAY_MS = 500
/** Give up after this many failed puts-back in a row. */
export const MAX_FAILS = 5
/** How often the plugin checks its switch and your channel. */
export const WATCH_MS = 2_000
