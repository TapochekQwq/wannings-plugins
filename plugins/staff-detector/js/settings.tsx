import Page from '@valenced/components/Page'
import { ToastActionCreators } from '@valenced/discord/actions'
import { Tokens } from '@valenced/discord/common/tokens'
import { Design } from '@valenced/discord/design'
import { Clipboard } from '@valenced/externals/react-native-clipboard'
import { useState, useSyncExternalStore } from 'react'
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
	isKnownSound,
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

type Section = 'sounds' | 'filters' | 'staff' | 'log'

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
	const [open, setOpen] = useState<Section | null>(null)
	const [picking, setPicking] = useState<'joinSound' | 'leaveSound' | null>(
		null,
	)
	const toggle = (section: Section) =>
		setOpen(open === section ? null : section)

	const entries = getLog()
	const groups = bySession(entries)
	const current = sessionId()

	const joinSound = isKnownSound(s.joinSound) ? s.joinSound : 'user_join'
	const leaveSound = isKnownSound(s.leaveSound) ? s.leaveSound : 'user_leave'
	const serverList =
		s.serverMode === 'include' ? s.serverIncludeIds : s.serverExcludeIds
	const staffOn =
		PERMISSIONS.filter(p => s[p.key]).length + (s.ownerPermission ? 1 : 0)
	const staffAll = PERMISSIONS.length + 1

	const pick = (key: 'joinSound' | 'leaveSound', id: string) => {
		storage.set({ [key]: id } as Partial<Settings>)
		addLog('info', `${key === 'joinSound' ? 'Join' : 'Leave'} sound chosen`, id)
		setPicking(null)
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
		// The test plays the sound even when the sound switch is off.
		const ok = await playNamed(joined ? joinSound : leaveSound, 'test alert')
		if (!ok) toast('Sound did not play, see the log', 'critical')
	}

	const soundRow = (
		key: 'joinSound' | 'leaveSound',
		label: string,
		id: string,
	) => (
		<>
			<TableRow
				label={label}
				trailing={<TableRow.TrailingText text={soundLabel(id)} />}
				arrow
				onPress={() => setPicking(picking === key ? null : key)}
			/>
		</>
	)
	const picker = (key: 'joinSound' | 'leaveSound', id: string) =>
		picking === key ? (
			<TableRadioGroup
				value={id}
				onChange={(value: string) => pick(key, value)}
			>
				{SOUNDS.map(sound => (
					<TableRadioRow key={sound.id} label={sound.label} value={sound.id} />
				))}
			</TableRadioGroup>
		) : null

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
						value={s.enabled}
						onValueChange={enabled => storage.set({ enabled })}
					/>
					<TableSwitchRow
						label="Toast"
						value={s.toasts}
						onValueChange={toasts => storage.set({ toasts })}
					/>
					<TableSwitchRow
						label="Vibrate"
						value={s.vibrate}
						onValueChange={vibrate => storage.set({ vibrate })}
					/>
					<TableSwitchRow
						label="Alert for staff already there"
						value={s.notifyAlreadyInVc}
						onValueChange={notifyAlreadyInVc =>
							storage.set({ notifyAlreadyInVc })
						}
					/>
					<TableSwitchRow
						label="Sound"
						value={s.sound}
						onValueChange={sound => storage.set({ sound })}
					/>
				</TableRowGroup>

				<TableRowGroup title="Sounds and test">
					{soundRow('joinSound', 'Join sound', joinSound)}
				</TableRowGroup>
				{picker('joinSound', joinSound)}
				<TableRowGroup>
					{soundRow('leaveSound', 'Leave sound', leaveSound)}
				</TableRowGroup>
				{picker('leaveSound', leaveSound)}
				<TableRowGroup>
					<TableRow
						label="Test join alert"
						arrow
						onPress={() => void fullTest(true)}
					/>
					<TableRow
						label="Test leave alert"
						arrow
						onPress={() => void fullTest(false)}
					/>
				</TableRowGroup>

				<TableRowGroup title="More">
					<TableRow
						label="Servers and users"
						trailing={
							<TableRow.TrailingText
								text={`${SERVER_MODE_LABEL[s.serverMode]}, ${s.trackedUsers.length} tracked, ${s.ignoredUsers.length} ignored`}
							/>
						}
						arrow
						onPress={() => toggle('filters')}
					/>
				</TableRowGroup>
				{open === 'filters' && (
					<TableRowGroup>
						<TableRow
							label="Alert in"
							trailing={
								<TableRow.TrailingText text={SERVER_MODE_LABEL[s.serverMode]} />
							}
							subLabel="Tap to change"
							onPress={() =>
								storage.set({ serverMode: NEXT_SERVER_MODE[s.serverMode] })
							}
						/>
						{s.serverMode !== 'all' && (
							<TableRow
								label={`Listed servers: ${serverList.length}`}
								subLabel="/staff-server adds or removes the server you are in. Tap to clear"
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
						<TableRow
							label={`Tracked users: ${s.trackedUsers.length}`}
							subLabel="Open a profile and tap Track, or /staff-track. Tap to clear"
							onPress={() => {
								if (s.trackedUsers.length) storage.set({ trackedUsers: [] })
							}}
						/>
						<TableSwitchRow
							label="Only tracked users"
							value={s.onlyTracked}
							onValueChange={onlyTracked => storage.set({ onlyTracked })}
						/>
						<TableRow
							label={`Ignored users: ${s.ignoredUsers.length}`}
							subLabel="/staff-ignore. Tap to clear"
							onPress={() => {
								if (s.ignoredUsers.length) storage.set({ ignoredUsers: [] })
							}}
						/>
					</TableRowGroup>
				)}

				<TableRowGroup>
					<TableRow
						label="Who counts as staff"
						trailing={
							<TableRow.TrailingText text={`${staffOn} of ${staffAll}`} />
						}
						arrow
						onPress={() => toggle('staff')}
					/>
				</TableRowGroup>
				{open === 'staff' && (
					<TableRowGroup>
						<TableSwitchRow
							label="Server owner"
							value={s.ownerPermission}
							onValueChange={ownerPermission =>
								storage.set({ ownerPermission })
							}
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
				)}

				<TableRowGroup>
					<TableRow
						label="Log"
						trailing={<TableRow.TrailingText text={String(entries.length)} />}
						arrow
						onPress={() => toggle('log')}
					/>
				</TableRowGroup>
				{open === 'log' && (
					<>
						<TableRowGroup>
							<TableRow
								label="Copy log"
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
					</>
				)}
			</Page>
		</ScrollView>
	)
}
