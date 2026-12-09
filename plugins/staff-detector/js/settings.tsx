import Page from '@valenced/components/Page'
import { Design } from '@valenced/discord/design'
import { ScrollView } from 'react-native'
import {
	DefaultSettings,
	NEXT_SERVER_MODE,
	PERMISSIONS,
	SERVER_MODE_LABEL,
} from './shared'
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
	const serverList =
		s.serverMode === 'include' ? s.serverIncludeIds : s.serverExcludeIds

	return (
		<ScrollView
			style={{ flex: 1 }}
			contentContainerStyle={{ paddingBottom: 32 }}
			keyboardShouldPersistTaps="handled"
		>
			<Page>
				<TableRowGroup>
					<TableSwitchRow
						label="Staff Detector"
						subLabel="Alert when staff join or leave your voice channel"
						value={s.enabled}
						onValueChange={enabled => storage.set({ enabled })}
					/>
				</TableRowGroup>
				<TableRowGroup title="Alerts">
					<TableSwitchRow
						label="Show a toast"
						value={s.toasts}
						onValueChange={toasts => storage.set({ toasts })}
					/>
					<TableSwitchRow
						label="Play a sound"
						subLabel="Discord's own join and leave sounds"
						value={s.sound}
						onValueChange={sound => storage.set({ sound })}
					/>
					<TableSwitchRow
						label="Vibrate"
						value={s.vibrate}
						onValueChange={vibrate => storage.set({ vibrate })}
					/>
					<TableSwitchRow
						label="Staff already there"
						subLabel="Alert when staff are in the channel as you join"
						value={s.notifyAlreadyInVc}
						onValueChange={notifyAlreadyInVc =>
							storage.set({ notifyAlreadyInVc })
						}
					/>
				</TableRowGroup>
				<TableRowGroup title="Servers">
					<TableRow
						label={`Alert in: ${SERVER_MODE_LABEL[s.serverMode]}`}
						subLabel="Tap to change"
						arrow
						onPress={() =>
							storage.set({ serverMode: NEXT_SERVER_MODE[s.serverMode] })
						}
					/>
					{s.serverMode !== 'all' && (
						<TableRow
							label={`Listed servers: ${serverList.length}`}
							subLabel="Use /staff-server in a voice channel to add or remove its server. Tap to clear the list"
							arrow={serverList.length > 0}
							onPress={() => {
								if (!serverList.length) return
								storage.set(
									s.serverMode === 'include'
										? { serverIncludeIds: [] }
										: { serverExcludeIds: [] },
								)
							}}
						/>
					)}
				</TableRowGroup>
				<TableRowGroup title="Users">
					<TableRow
						label={`Tracked users: ${s.trackedUsers.length}`}
						subLabel="Always flagged. Open a profile and tap Track, or use /staff-track. Tap to clear"
						arrow={s.trackedUsers.length > 0}
						onPress={() => {
							if (s.trackedUsers.length) storage.set({ trackedUsers: [] })
						}}
					/>
					<TableSwitchRow
						label="Only tracked users"
						subLabel="Ignore everyone else, whatever their permissions"
						value={s.onlyTracked}
						onValueChange={onlyTracked => storage.set({ onlyTracked })}
					/>
					<TableRow
						label={`Ignored users: ${s.ignoredUsers.length}`}
						subLabel="Never flagged. Use /staff-ignore. Tap to clear"
						arrow={s.ignoredUsers.length > 0}
						onPress={() => {
							if (s.ignoredUsers.length) storage.set({ ignoredUsers: [] })
						}}
					/>
				</TableRowGroup>
				<TableRowGroup title="Who counts as staff">
					<TableSwitchRow
						label="Server owner"
						value={s.ownerPermission}
						onValueChange={ownerPermission => storage.set({ ownerPermission })}
					/>
					{PERMISSIONS.map(permission => (
						<TableSwitchRow
							key={permission.key}
							label={permission.label}
							value={Boolean(s[permission.key])}
							onValueChange={(value: boolean) =>
								storage.set({ [permission.key]: value } as Partial<Settings>)
							}
						/>
					))}
				</TableRowGroup>
			</Page>
		</ScrollView>
	)
}
