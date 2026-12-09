import Page from '@valenced/components/Page'
import { Design } from '@valenced/discord/design'
import { Stores } from '@valenced/discord/flux'
import { ScrollView } from 'react-native'
import { DefaultSettings } from './shared'
import type { PluginSettingsComponent } from '@valenced/plugins/types'
import type { ComponentProps } from 'react'
import type { Settings } from './shared'

type SettingsComponentProps = ComponentProps<
	PluginSettingsComponent<{ jsonStorage: Settings }>
>

type UserStore = { getUser(id: string): { username?: string } | undefined }

export default function SettingsComponent({
	api: { jsonStorage: storage },
}: SettingsComponentProps) {
	// Read lazily: Design cannot be touched while the script loads.
	const { TableRow, TableRowGroup, TableSwitchRow } = Design
	const settings = { ...DefaultSettings, ...(storage.use() ?? {}) }
	const handlerId = settings.handlerUserId
	const handlerName = handlerId
		? ((Stores.UserStore as unknown as UserStore)?.getUser(handlerId)
				?.username ?? handlerId)
		: undefined

	return (
		<ScrollView
			style={{ flex: 1 }}
			contentContainerStyle={{ paddingBottom: 32 }}
			keyboardShouldPersistTaps="handled"
		>
			<Page>
				<TableRowGroup title="Handler">
					<TableRow
						label={handlerName ? `Leashed to ${handlerName}` : 'Not leashed'}
						subLabel={
							handlerName
								? 'Tap to unleash'
								: 'Use /leash and pick a user to leash yourself'
						}
						arrow={Boolean(handlerName)}
						onPress={() => {
							if (handlerName) storage.set({ handlerUserId: '' })
						}}
					/>
				</TableRowGroup>
				<TableRowGroup title="Behavior">
					<TableSwitchRow
						label="Pull on leash set"
						subLabel="Move to the handler's voice channel when you leash"
						value={settings.pullOnLeashSet}
						onValueChange={pullOnLeashSet => storage.set({ pullOnLeashSet })}
					/>
					<TableSwitchRow
						label="Only manual trigger"
						subLabel="Move only with /leash-pull"
						value={settings.onlyManualTrigger}
						onValueChange={onlyManualTrigger =>
							storage.set({ onlyManualTrigger })
						}
					/>
					<TableSwitchRow
						label="Disconnect when handler leaves"
						value={settings.leashReleaseOnLeave}
						onValueChange={leashReleaseOnLeave =>
							storage.set({ leashReleaseOnLeave })
						}
					/>
					<TableSwitchRow
						label="Pull back"
						subLabel="Return to the handler if you are moved away"
						value={settings.autoPullBack}
						onValueChange={autoPullBack => storage.set({ autoPullBack })}
					/>
					<TableSwitchRow
						label="Wait for space"
						subLabel="Join when the handler's full channel gets a free slot"
						value={settings.waitForSpace}
						onValueChange={waitForSpace => storage.set({ waitForSpace })}
					/>
					<TableSwitchRow
						label="Mute on join"
						subLabel="Mute your microphone when you join your handler"
						value={settings.muteOnJoin}
						onValueChange={muteOnJoin => storage.set({ muteOnJoin })}
					/>
				</TableRowGroup>
			</Page>
		</ScrollView>
	)
}
