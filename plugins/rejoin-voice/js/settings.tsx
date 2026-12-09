import Page from '@valenced/components/Page'
import { ToastActionCreators } from '@valenced/discord/actions'
import { Tokens } from '@valenced/discord/common/tokens'
import { Design } from '@valenced/discord/design'
import { Clipboard } from '@valenced/externals/react-native-clipboard'
import { useSyncExternalStore } from 'react'
import { ScrollView, View } from 'react-native'
import {
	clearLog,
	exportLog,
	formatTime,
	getLog,
	getVersion,
	sessionId,
	subscribe,
} from './logs'
import { DefaultSettings } from './shared'
import type { PluginSettingsComponent } from '@valenced/plugins/types'
import type { ComponentProps } from 'react'
import type { LogEntry, LogLevel, Settings } from './shared'

type SettingsComponentProps = ComponentProps<
	PluginSettingsComponent<{ jsonStorage: Settings }>
>

const MARK: Record<LogLevel, string> = {
	info: '·',
	ok: '✓',
	warn: '!',
	error: '✕',
}

// Oldest session last, and inside a session the newest entry first.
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

const toast = (text: string) => {
	try {
		ToastActionCreators.open(`rejoin-voice-log-${Date.now()}`, { text })
	} catch {}
}

function levelColor(level: LogLevel) {
	const colors = Tokens.default.colors as unknown as Record<string, string>
	if (level === 'error') return colors.TEXT_FEEDBACK_CRITICAL
	if (level === 'warn') return colors.TEXT_FEEDBACK_WARNING
	if (level === 'ok') return colors.TEXT_FEEDBACK_POSITIVE ?? colors.TEXT_BRAND
	return colors.TEXT_DEFAULT
}

function Line({ entry }: { entry: LogEntry }) {
	// Read lazily: Design cannot be touched while the script loads.
	const { Text } = Design
	const colors = Tokens.default.colors as unknown as Record<string, string>
	return (
		<View style={{ paddingVertical: 3 }}>
			<Text variant="text-xs/medium" style={{ color: levelColor(entry.level) }}>
				<Text
					variant="text-xs/normal"
					style={{ color: colors.TEXT_MUTED }}
					tabularNumbers
				>
					{formatTime(entry.t)}{' '}
				</Text>
				{MARK[entry.level] ?? MARK.info} {entry.text}
			</Text>
			{entry.detail ? (
				<Text
					variant="text-xs/normal"
					style={{ color: colors.TEXT_MUTED, marginLeft: 8 }}
				>
					{entry.detail}
				</Text>
			) : null}
		</View>
	)
}

export default function SettingsComponent({
	api: { jsonStorage: storage },
}: SettingsComponentProps) {
	// Read lazily: Design cannot be touched while the script loads.
	const { Card, Text, TableRow, TableRowGroup, TableSwitchRow } = Design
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
				<TableRowGroup
					title={`Log, ${entries.length} ${entries.length === 1 ? 'entry' : 'entries'}`}
				>
					<TableRow
						label="Copy log"
						subLabel="Everything below as plain text, oldest first"
						arrow
						onPress={() => {
							if (!entries.length) return toast('The log is empty')
							Clipboard.setString(exportLog())
							toast('Log copied to clipboard')
						}}
					/>
					<TableRow
						label="Clear log"
						arrow
						onPress={() => {
							clearLog()
							toast('Log cleared')
						}}
					/>
				</TableRowGroup>
				{groups.map(group => (
					<View key={group.id}>
						<Text
							variant="text-sm/semibold"
							color="text-muted"
							style={{ marginBottom: 6 }}
						>
							{group.id === current
								? `This session, ${formatTime(group.id)}`
								: `Earlier, ${formatTime(group.id, true)}`}
						</Text>
						<Card>
							<View style={{ paddingHorizontal: 12, paddingVertical: 8 }}>
								{group.entries.map((entry, i) => (
									<Line key={`${entry.t}-${i}`} entry={entry} />
								))}
							</View>
						</Card>
					</View>
				))}
			</Page>
		</ScrollView>
	)
}
