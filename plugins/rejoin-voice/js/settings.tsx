import Page from '@valenced/components/Page'
import { Design } from '@valenced/discord/design'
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
	const { enabled, debug } = { ...DefaultSettings, ...(storage.use() ?? {}) }

	return (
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
		</Page>
	)
}
