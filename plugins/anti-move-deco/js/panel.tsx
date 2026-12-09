import { getAssetIdByName } from '@valenced/assets'
import { getModuleWithImportedPath } from '@valenced/discord/utils/modules/finders'
import { after } from '@valenced/patcher'
import { useRef } from 'react'
import { Animated, Image, Pressable, Vibration } from 'react-native'
import type { JsonStorage } from '@valenced/json-storage'
import type { ReactNode } from 'react'

// Same spot and look as the buttons of Fake Mute & Deafen: a round-corner
// button after the camera button in the voice panel.
const PANEL_MODULE =
	'modules/voice_panel/native/controls/buttons/VoicePanelVideoButton.tsx'

const ACTIVE_BACKGROUND = '#1f3326'
const ACTIVE_ICON = '#3ba55d'
const IDLE_ICON = '#ffffff'

export interface PanelButtonOptions<S extends object> {
	store: JsonStorage<S>
	defaults: S
	isActive(settings: S): boolean
	/** Asset names tried in order; the first one that exists is used. */
	activeIcons: string[]
	idleIcons: string[]
	label: string
	onToggle(): void
}

function iconId(names: string[]) {
	for (const name of names) {
		try {
			const id = getAssetIdByName(name)
			if (id) return id
		} catch {}
	}
	return undefined
}

function PanelToggle<S extends object>({
	options,
}: {
	options: PanelButtonOptions<S>
}) {
	const s = { ...options.defaults, ...options.store.use() } as S
	const active = options.isActive(s)
	const scale = useRef(new Animated.Value(1)).current

	const animate = (to: number) =>
		Animated.spring(scale, {
			toValue: to,
			useNativeDriver: true,
			speed: 40,
			bounciness: 6,
		}).start()

	return (
		<Pressable
			onPress={() => {
				Vibration.vibrate(10)
				options.onToggle()
			}}
			onPressIn={() => animate(0.9)}
			onPressOut={() => animate(1)}
			accessibilityRole="switch"
			accessibilityLabel={options.label}
			accessibilityState={{ checked: active }}
		>
			<Animated.View
				style={{
					width: 48,
					height: 48,
					borderRadius: 12,
					alignItems: 'center',
					justifyContent: 'center',
					backgroundColor: active ? ACTIVE_BACKGROUND : 'transparent',
					transform: [{ scale }],
				}}
			>
				<Image
					source={iconId(active ? options.activeIcons : options.idleIcons)}
					style={{
						width: 24,
						height: 24,
						tintColor: active ? ACTIVE_ICON : IDLE_ICON,
					}}
				/>
			</Animated.View>
		</Pressable>
	)
}

/** Adds the toggle button to the voice panel. Returns the cleanup. */
export function registerPanelButton<S extends object>(
	options: PanelButtonOptions<S>,
	reportError: (error: unknown) => void,
): () => void {
	let unpatch: (() => void) | undefined
	const unsubscribe = getModuleWithImportedPath<
		Record<string, (...args: any[]) => ReactNode>
	>(PANEL_MODULE, module => {
		try {
			unpatch = after(module, 'default', rendered => (
				<>
					{rendered}
					<PanelToggle options={options} />
				</>
			))
		} catch (e) {
			reportError(e)
		}
	})
	return () => {
		unsubscribe?.()
		unpatch?.()
	}
}
