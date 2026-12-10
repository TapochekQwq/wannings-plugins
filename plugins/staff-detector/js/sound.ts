import { lookupModule } from '@valenced/modules/finders'
import { withProps } from '@valenced/modules/finders/filters'
import { addLog } from '../../../lib/log'
import { isKnownSound } from './shared'

type SoundModule = { playSound?: (name: string) => unknown }

let module: SoundModule | undefined

export const setSoundModule = (found: SoundModule | undefined) => {
	module = found
}
export const hasSoundModule = () => Boolean(module?.playSound)

// the module can load late, so look again on demand
function resolve(): SoundModule | undefined {
	if (module?.playSound) return module
	try {
		const found = lookupModule(withProps('playSound'))[0] as
			| SoundModule
			| undefined
		if (found?.playSound) {
			module = found
			addLog('ok', 'Sound module found', 'by lookup when playing')
		}
	} catch (e) {
		addLog('warn', 'Sound lookup failed', String(e))
	}
	return module
}

/** Plays one of Discord's sounds, resolves to whether it worked. */
export async function playNamed(
	requested: string,
	why: string,
): Promise<boolean> {
	// old settings can still name a sound that was removed
	const name = isKnownSound(requested) ? requested : 'user_join'
	if (name !== requested)
		addLog('warn', 'Unknown sound replaced', `${requested} -> ${name}`)
	const sounds = resolve()
	if (!sounds?.playSound) {
		addLog(
			'error',
			`Sound not played (${why})`,
			`${name}: sound module missing`,
		)
		return false
	}
	try {
		const result = await Promise.resolve(sounds.playSound(name))
		addLog(
			'info',
			`Sound played (${why})`,
			`${name}${result === undefined ? '' : `, result: ${typeof result}`}`,
		)
		return true
	} catch (e) {
		addLog('error', `Sound failed (${why})`, `${name}: ${String(e)}`)
		return false
	}
}
