export interface Settings {
	enabled: boolean
	/** owner, admins, moderators */
	staff: boolean
	/** anyone joining at all */
	anyone: boolean
	owners: boolean
	admins: boolean
	management: boolean
	ignoreBots: boolean
	notify: boolean
	/** users the camera always turns off for */
	targets: string[]
	/** users that never turn it off */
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
