export interface Settings {
	/** Master switch, the same one the /autocamoff command flips. */
	enabled: boolean
	/** Turn the camera off when staff (owner, admins, moderators) joins. */
	staff: boolean
	/** Turn the camera off when anyone at all joins your channel. */
	anyone: boolean
	owners: boolean
	admins: boolean
	management: boolean
	ignoreBots: boolean
	notify: boolean
	/** Chosen user ids: the camera turns off when one of them is in your channel. */
	targets: string[]
	/** User ids that never trigger the camera to turn off. */
	ignored: string[]
}

export const DefaultSettings: Settings = {
	enabled: true,
	staff: true,
	anyone: false,
	owners: true,
	admins: true,
	management: true,
	ignoreBots: true,
	notify: true,
	targets: [],
	ignored: [],
}
