import Page from '@valenced/components/Page'
import { ToastActionCreators } from '@valenced/discord/actions'
import { Tokens } from '@valenced/discord/common/tokens'
import { Design } from '@valenced/discord/design'
import { Clipboard } from '@valenced/externals/react-native-clipboard'
import { useSyncExternalStore } from 'react'
import { ScrollView, Vibration, View } from 'react-native'
import {
	addLog,
	clearLog,
	exportLog,
	formatTime,
	getLog,
	getVersion,
	sessionId,
	subscribe,
} from './logs'
import {
	DefaultSettings,
	NEXT_SERVER_MODE,
	PERMISSIONS,
	SERVER_MODE_LABEL,
	SOUNDS,
	soundLabel,
} from './shared'
import { playNamed } from './sound'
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

const toast = (text: string, variant?: 'critical' | 'success') => {
	try {
		ToastActionCreators.open(`staff-detector-ui-${Date.now()}`, {
			text,
			variant,
		})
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
	const {
		Card,
		Text,
		TableRadioGroup,
		TableRadioRow,
		TableRow,
		TableRowGroup,
		TableSwitchRow,
	} = Design
	const s = { ...DefaultSettings, ...(storage.use() ?? {}) }
	useSyncExternalStore(subscribe, getVersion, getVersion)
	const entries = getLog()
	const groups = bySession(entries)
	const current = sessionId()

	const pick = (key: 'joinSound' | 'leaveSound', id: string) => {
		storage.set({ [key]: id } as Partial<Settings>)
		addLog('info', `${key === 'joinSound' ? 'Join' : 'Leave'} sound chosen`, id)
		void playNamed(id, 'preview')
	}
	const fullTest = async (joined: boolean) => {
		addLog('info', `Test alert (${joined ? 'join' : 'leave'})`, 'from settings')
		if (s.toasts)
			toast(
				joined ? 'Test: Staff Member joined' : 'Test: Staff Member left',
				joined ? 'critical' : 'success',
			)
		if (s.vibrate) {
			try {
				Vibration.vibrate(joined ? [0, 120, 80, 120] : 60)
			} catch (e) {
				addLog('warn', 'Vibration failed', String(e))
			}
		}
		const ok = await playNamed(
			joined ? s.joinSound : s.leaveSound,
			'test alert',
		)
		if (!ok) toast('Sound did not play, see the log', 'critical')
	}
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
				<TableRowGroup title="Test">
					<TableRow
						label={`Play join sound: ${soundLabel(s.joinSound)}`}
						subLabel="Plays it even if the sound switch is off"
						arrow
						onPress={async () => {
							const ok = await playNamed(s.joinSound, 'test join')
							if (!ok) toast('Sound did not play, see the log', 'critical')
						}}
					/>
					<TableRow
						label={`Play leave sound: ${soundLabel(s.leaveSound)}`}
						arrow
						onPress={async () => {
							const ok = await playNamed(s.leaveSound, 'test leave')
							if (!ok) toast('Sound did not play, see the log', 'critical')
						}}
					/>
					<TableRow
						label="Test a join alert"
						subLabel="Toast, sound and vibration as set above"
						arrow
						onPress={() => void fullTest(true)}
					/>
					<TableRow
						label="Test a leave alert"
						arrow
						onPress={() => void fullTest(false)}
					/>
				</TableRowGroup>
				<TableRadioGroup
					title="Join sound"
					value={s.joinSound}
					onChange={(id: string) => pick('joinSound', id)}
				>
					{SOUNDS.map(sound => (
						<TableRadioRow
							key={sound.id}
							label={sound.label}
							value={sound.id}
						/>
					))}
				</TableRadioGroup>
				<TableRadioGroup
					title="Leave sound"
					value={s.leaveSound}
					onChange={(id: string) => pick('leaveSound', id)}
				>
					{SOUNDS.map(sound => (
						<TableRadioRow
							key={sound.id}
							label={sound.label}
							value={sound.id}
						/>
					))}
				</TableRadioGroup>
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
