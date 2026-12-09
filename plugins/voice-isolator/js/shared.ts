export interface Settings {
	/** Volume of everyone else while isolating, 0-100. 0 mutes them. */
	attenuation: number
	/** Raise the isolated users above 100%. */
	boost: boolean
	/** Volume of isolated users when boost is on, 100-200. */
	targetVolume: number
	/** People who join your channel while isolating are isolated too. */
	autoIsolateNewJoiners: boolean
}

export const DefaultSettings: Settings = {
	attenuation: 0,
	boost: true,
	targetVolume: 200,
	autoIsolateNewJoiners: true,
}

/** Discord's own volume slider on mobile stops here. */
export const MAX_VOLUME = 200
