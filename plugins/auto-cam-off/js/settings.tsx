import Page from '@valenced/components/Page'
import { Design } from '@valenced/discord/design'
import { ScrollView } from 'react-native'
import { DefaultSettings } from './shared'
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

	return (
		<ScrollView
			style={{ flex: 1 }}
			contentContainerStyle={{ paddingBottom: 32 }}
			keyboardShouldPersistTaps="handled"
		>
			<Page>
				<TableRowGroup>
					<TableSwitchRow
						label="Auto Cam Off"
						subLabel="Turn your camera off automatically when chosen people join your voice channel"
						value={s.enabled}
						onValueChange={enabled => storage.set({ enabled })}
					/>
				</TableRowGroup>
				<TableRowGroup title="Turn the camera off for">
					<TableSwitchRow
						label="Staff"
						subLabel="Server owner, administrators and moderators"
						value={s.staff}
						onValueChange={staff => storage.set({ staff })}
					/>
					<TableSwitchRow
						label="Anyone who joins"
						subLabel="Every new person who joins your voice channel"
						value={s.anyone}
						onValueChange={anyone => storage.set({ anyone })}
					/>
					<TableRow
						label={`Chosen users: ${s.targets.length}`}
						subLabel="Open a profile and tap Auto Cam Off, or use /camoff-target. Tap to clear the list"
						arrow={s.targets.length > 0}
						onPress={() => {
							if (s.targets.length) storage.set({ targets: [] })
						}}
					/>
				</TableRowGroup>
				{s.staff && (
					<TableRowGroup title="Who counts as staff">
						<TableSwitchRow
							label="Server owner"
							value={s.owners}
							onValueChange={owners => storage.set({ owners })}
						/>
						<TableSwitchRow
							label="Administrators"
							value={s.admins}
							onValueChange={admins => storage.set({ admins })}
						/>
						<TableSwitchRow
							label="Moderators and managers"
							subLabel="Kick, ban, manage server, channels, roles, messages and similar"
							value={s.management}
							onValueChange={management => storage.set({ management })}
						/>
						<TableSwitchRow
							label="Ignore bots"
							value={s.ignoreBots}
							onValueChange={ignoreBots => storage.set({ ignoreBots })}
						/>
					</TableRowGroup>
				)}
				<TableRowGroup title="Other">
					<TableSwitchRow
						label="Show a toast"
						subLabel="Say why the camera turned off"
						value={s.notify}
						onValueChange={notify => storage.set({ notify })}
					/>
					<TableRow
						label={`Ignored users: ${s.ignored.length}`}
						subLabel="Use /camoff-ignore and pick a user to add or remove"
						arrow={s.ignored.length > 0}
						onPress={() => {
							if (s.ignored.length) storage.set({ ignored: [] })
						}}
					/>
				</TableRowGroup>
			</Page>
		</ScrollView>
	)
}
