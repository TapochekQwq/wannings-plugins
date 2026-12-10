import Page from '@valenced/components/Page'
import { ToastActionCreators } from '@valenced/discord/actions'
import { Design } from '@valenced/discord/design'
import { useState } from 'react'
import { ScrollView, Vibration } from 'react-native'
import { copyLog, LogSessions, useLog, wipeLog } from '../../../lib/LogView'
import { addLog } from '../../../lib/log'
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
import type { Settings } from './shared'

type Props = ComponentProps<PluginSettingsComponent<{ jsonStorage: Settings }>>
type SoundKey = 'joinSound' | 'leaveSound'

const toast = (text: string, variant?: 'critical' | 'success') => {
	try {
		ToastActionCreators.open(`staff-detector-ui-${Date.now()}`, {
			text,
			variant,
		})
	} catch {}
}

type Section = 'sounds' | 'filters' | 'staff' | 'log'

export default function SettingsComponent({
	api: { jsonStorage: storage },
}: Props) {
	const {
		TableRadioGroup,
		TableRadioRow,
		TableRow,
		TableRowGroup,
		TableSwitchRow,
	} = Design
	const s = { ...DefaultSettings, ...storage.use() }
	const entries = useLog()
	const [open, setOpen] = useState<Section | null>(null)
	const [picking, setPicking] = useState<SoundKey | null>(null)
	const toggle = (section: Section) =>
		setOpen(open === section ? null : section)

	const joinSound = isKnownSound(s.joinSound) ? s.joinSound : 'user_join'
	const leaveSound = isKnownSound(s.leaveSound) ? s.leaveSound : 'user_leave'
	const serverList =
		s.serverMode === 'include' ? s.serverIncludeIds : s.serverExcludeIds
	const staffOn =
		PERMISSIONS.filter(p => s[p.key]).length + (s.ownerPermission ? 1 : 0)
	const staffAll = PERMISSIONS.length + 1

	const pick = (key: SoundKey, id: string) => {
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

	const soundRow = (key: SoundKey, label: string, id: string) => (
		<TableRow
			label={label}
			trailing={<TableRow.TrailingText text={soundLabel(id)} />}
			arrow
			onPress={() => setPicking(picking === key ? null : key)}
		/>
	)
	const picker = (key: SoundKey, id: string) =>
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
								onPress={() => copyLog('Staff Detector')}
							/>
							<TableRow label="Clear log" arrow onPress={wipeLog} />
						</TableRowGroup>
						<LogSessions entries={entries} />
					</>
				)}
			</Page>
		</ScrollView>
	)
}
