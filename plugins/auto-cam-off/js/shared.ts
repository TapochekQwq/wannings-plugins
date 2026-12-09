export interface Settings {
	/** Master switch, the same one the /autocamoff command flips. */
	enabled: boolean
	owners: boolean
	admins: boolean
	management: boolean
	ignoreBots: boolean
	notify: boolean
	/** User ids that never trigger the camera to turn off. */
	ignored: string[]
}

export const DefaultSettings: Settings = {
	enabled: true,
	owners: true,
	admins: true,
	management: true,
	ignoreBots: true,
	notify: true,
	ignored: [],
}
