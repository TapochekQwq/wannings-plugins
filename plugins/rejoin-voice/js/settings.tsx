import Page from '@valenced/components/Page'
import { Design } from '@valenced/discord/design'
import { useSyncExternalStore } from 'react'
import { ScrollView } from 'react-native'
import {
	clearLog,
	formatTime,
	getLog,
	getVersion,
	sessionId,
	subscribe,
} from './logs'
import { DefaultSettings } from './shared'
import type { PluginSettingsComponent } from '@valenced/plugins/types'
import type { ComponentProps } from 'react'
import type { LogEntry, Settings } from './shared'

type SettingsComponentProps = ComponentProps<
	PluginSettingsComponent<{ jsonStorage: Settings }>
>

const MARK = { info: '•', ok: '✓', warn: '⚠', error: '✕' } as const

// Newest session first, and inside a session newest entry first.
function bySession(entries: LogEntry[]) {
	const groups: { id: number; entries: LogEntry[] }[] = []
	for (const entry of entries) {
		const last = groups[groups.length - 1]
		if (last && last.id === entry.s) last.entries.push(entry)
		else groups.push({ id: entry.s, entries: [entry] })
	}
	return groups
		.map(g => ({ ...g, entries: [...g.entries].reverse() }))
		.reverse()
}

export default function SettingsComponent({
	api: { jsonStorage: storage },
}: SettingsComponentProps) {
	// Read lazily: Design cannot be touched while the script loads.
	const { TableRow, TableRowGroup, TableSwitchRow } = Design
	const { enabled, debug } = { ...DefaultSettings, ...(storage.use() ?? {}) }
	useSyncExternalStore(subscribe, getVersion, getVersion)
	const entries = getLog()
	const groups = bySession(entries)
	const current = sessionId()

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
				<TableRowGroup title="Log">
					<TableRow
						label={
							entries.length
								? `${entries.length} ${entries.length === 1 ? 'entry' : 'entries'}`
								: 'Nothing logged yet'
						}
						subLabel="Newest first. Kept across reloads, the last 200 entries."
					/>
					<TableRow
						label="Clear log"
						arrow
						onPress={() => {
							clearLog()
						}}
					/>
				</TableRowGroup>
				{groups.map(group => (
					<TableRowGroup
						key={group.id}
						title={
							group.id === current
								? `This session, started ${formatTime(group.id)}`
								: `Earlier session, ${formatTime(group.id, true)}`
						}
					>
						{group.entries.map((entry, i) => (
							<TableRow
								key={`${entry.t}-${i}`}
								label={`${MARK[entry.level] ?? MARK.info} ${entry.text}`}
								subLabel={
									entry.detail
										? `${formatTime(entry.t)}\n${entry.detail}`
										: formatTime(entry.t)
								}
							/>
						))}
					</TableRowGroup>
				))}
			</Page>
		</ScrollView>
	)
}
