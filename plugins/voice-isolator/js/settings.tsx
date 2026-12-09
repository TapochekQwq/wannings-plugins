import Page from '@valenced/components/Page'
import { Design } from '@valenced/discord/design'
import { useState, useSyncExternalStore } from 'react'
import { ScrollView } from 'react-native'
import { getVersion, isolatedCount, restoreAll, subscribe } from './engine'
import { DefaultSettings, MAX_VOLUME } from './shared'
import { VolumeSlider } from './slider'
import type { PluginSettingsComponent } from '@valenced/plugins/types'
import type { ComponentProps } from 'react'
import type { Settings } from './shared'

type SettingsComponentProps = ComponentProps<
	PluginSettingsComponent<{ jsonStorage: Settings }>
>

export default function SettingsComponent({
	api: { jsonStorage: storage },
}: SettingsComponentProps) {
	// Read lazily: Design cannot be touched while the script loads.
	const { TableRow, TableRowGroup, TableSwitchRow } = Design
	const s = { ...DefaultSettings, ...(storage.use() ?? {}) }
	useSyncExternalStore(subscribe, getVersion, getVersion)
	const count = isolatedCount()
	const [others, setOthers] = useState(s.attenuation)
	const [target, setTarget] = useState(s.targetVolume)

	return (
		<ScrollView
			style={{ flex: 1 }}
			contentContainerStyle={{ paddingBottom: 32 }}
			keyboardShouldPersistTaps="handled"
		>
			<Page>
				<TableRowGroup title="Status">
					<TableRow
						label={
							count > 0
								? `Isolating ${count} ${count > 1 ? 'users' : 'user'}`
								: 'Nobody is isolated'
						}
						subLabel={
							count > 0
								? 'Tap to stop and restore every volume'
								: 'Open a profile of someone in your voice channel, or use /isolate'
						}
						arrow={count > 0}
						onPress={() => {
							if (count > 0) restoreAll()
						}}
					/>
				</TableRowGroup>
				<TableRowGroup
					title={`Everyone else: ${others === 0 ? 'muted' : `${others}%`}`}
				>
					<TableRow
						label="Volume of everyone else"
						subLabel="While you isolate someone. 0% mutes them."
					/>
				</TableRowGroup>
				<VolumeSlider
					min={0}
					max={100}
					value={others}
					onChange={setOthers}
					onCommit={attenuation => storage.set({ attenuation })}
				/>
				<TableRowGroup title="Isolated users">
					<TableSwitchRow
						label="Boost isolated users"
						subLabel="Raise them above 100%"
						value={s.boost}
						onValueChange={boost => storage.set({ boost })}
					/>
				</TableRowGroup>
				{s.boost && (
					<>
						<TableRowGroup title={`Boosted volume: ${target}%`}>
							<TableRow
								label="Volume of isolated users"
								subLabel={`Up to ${MAX_VOLUME}%, the limit of Discord's volume on mobile`}
							/>
						</TableRowGroup>
						<VolumeSlider
							min={100}
							max={MAX_VOLUME}
							value={target}
							onChange={setTarget}
							onCommit={targetVolume => storage.set({ targetVolume })}
						/>
					</>
				)}
				<TableRowGroup title="Joiners">
					<TableSwitchRow
						label="Isolate new joiners"
						subLabel="People who join your channel while you isolate are isolated too. Off: they are lowered like everyone else."
						value={s.autoIsolateNewJoiners}
						onValueChange={autoIsolateNewJoiners =>
							storage.set({ autoIsolateNewJoiners })
						}
					/>
				</TableRowGroup>
			</Page>
		</ScrollView>
	)
}
