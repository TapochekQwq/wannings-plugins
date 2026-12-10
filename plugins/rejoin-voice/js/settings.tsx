import Page from '@valenced/components/Page'
import { Design } from '@valenced/discord/design'
import { ScrollView } from 'react-native'
import { copyLog, LogSessions, useLog, wipeLog } from '../../../lib/LogView'
import { DefaultSettings } from './shared'
import type { PluginSettingsComponent } from '@valenced/plugins/types'
import type { ComponentProps } from 'react'
import type { Settings } from './shared'

type Props = ComponentProps<PluginSettingsComponent<{ jsonStorage: Settings }>>

export default function SettingsComponent({
	api: { jsonStorage: storage },
}: Props) {
	const { TableRow, TableRowGroup, TableSwitchRow } = Design
	const { enabled, debug } = { ...DefaultSettings, ...storage.use() }
	const entries = useLog()

	return (
		<ScrollView
			style={{ flex: 1 }}
			contentContainerStyle={{ paddingBottom: 32 }}
			keyboardShouldPersistTaps="handled"
		>
			<Page>
				<TableRowGroup>
					<TableSwitchRow
						label="Rejoin after reload"
						subLabel="Join your last voice channel again after the app restarts"
						value={enabled}
						onValueChange={enabled => storage.set({ enabled })}
					/>
					<TableSwitchRow
						label="Show debug toasts"
						subLabel="Small messages that say what Rejoin Voice is doing"
						value={debug}
						onValueChange={debug => storage.set({ debug })}
					/>
				</TableRowGroup>
				<TableRowGroup
					title={`Log, ${entries.length} ${entries.length === 1 ? 'entry' : 'entries'}`}
				>
					<TableRow
						label="Copy log"
						subLabel="Everything below as plain text, oldest first"
						arrow
						onPress={() => copyLog('Rejoin Voice')}
					/>
					<TableRow label="Clear log" arrow onPress={wipeLog} />
				</TableRowGroup>
				<LogSessions entries={entries} />
			</Page>
		</ScrollView>
	)
}
