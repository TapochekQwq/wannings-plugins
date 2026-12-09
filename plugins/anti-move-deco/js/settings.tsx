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
	const { TableRowGroup, TableSwitchRow } = Design
	const { enabled, notify } = { ...DefaultSettings, ...(storage.use() ?? {}) }

	return (
		<ScrollView
			style={{ flex: 1 }}
			contentContainerStyle={{ paddingBottom: 32 }}
			keyboardShouldPersistTaps="handled"
		>
			<Page>
				<TableRowGroup>
					<TableSwitchRow
						label="Anti Move Deco"
						subLabel="Stay in your current voice channel if you get moved or disconnected. Leaving yourself turns it off."
						value={enabled}
						onValueChange={enabled => storage.set({ enabled })}
					/>
				</TableRowGroup>
				<TableRowGroup>
					<TableSwitchRow
						label="Show a toast"
						subLabel="Say when you were put back"
						value={notify}
						onValueChange={notify => storage.set({ notify })}
					/>
				</TableRowGroup>
			</Page>
		</ScrollView>
	)
}
