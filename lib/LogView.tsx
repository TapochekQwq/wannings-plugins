import { ToastActionCreators } from '@valenced/discord/actions'
import { Tokens } from '@valenced/discord/common/tokens'
import { Design } from '@valenced/discord/design'
import { Clipboard } from '@valenced/externals/react-native-clipboard'
import { useSyncExternalStore } from 'react'
import { View } from 'react-native'
import {
	clearLog,
	exportLog,
	formatTime,
	getLog,
	getVersion,
	sessionId,
	subscribe,
} from './log'
import type { LogEntry, LogLevel } from './log'

const MARK: Record<LogLevel, string> = {
	info: '·',
	ok: '✓',
	warn: '!',
	error: '✕',
}

const colors = () => Tokens.default.colors as unknown as Record<string, string>

function levelColor(level: LogLevel) {
	const c = colors()
	if (level === 'error') return c.TEXT_FEEDBACK_CRITICAL
	if (level === 'warn') return c.TEXT_FEEDBACK_WARNING
	if (level === 'ok') return c.TEXT_FEEDBACK_POSITIVE ?? c.TEXT_BRAND
	return c.TEXT_DEFAULT
}

// newest session first, newest entry first inside each one
function bySession(entries: LogEntry[]) {
	const groups: { id: number; entries: LogEntry[] }[] = []
	for (let i = entries.length - 1; i >= 0; i--) {
		const entry = entries[i]
		const last = groups[groups.length - 1]
		if (last?.id === entry.s) last.entries.push(entry)
		else groups.push({ id: entry.s, entries: [entry] })
	}
	return groups
}

const toast = (text: string) => {
	try {
		ToastActionCreators.open(`log-${Date.now()}`, { text })
	} catch {}
}

export function copyLog(title: string) {
	if (!getLog().length) return toast('The log is empty')
	Clipboard.setString(exportLog(title))
	toast('Log copied to clipboard')
}

export function wipeLog() {
	clearLog()
	toast('Log cleared')
}

/** Re-renders the caller whenever the log changes. */
export function useLog() {
	useSyncExternalStore(subscribe, getVersion, getVersion)
	return getLog()
}

function Line({ entry }: { entry: LogEntry }) {
	const { Text } = Design
	const muted = colors().TEXT_MUTED
	return (
		<View style={{ paddingVertical: 3 }}>
			<Text variant="text-xs/medium" style={{ color: levelColor(entry.level) }}>
				<Text variant="text-xs/normal" style={{ color: muted }} tabularNumbers>
					{formatTime(entry.t)}{' '}
				</Text>
				{MARK[entry.level] ?? MARK.info} {entry.text}
			</Text>
			{entry.detail ? (
				<Text variant="text-xs/normal" style={{ color: muted, marginLeft: 8 }}>
					{entry.detail}
				</Text>
			) : null}
		</View>
	)
}

export function LogSessions({ entries }: { entries: LogEntry[] }) {
	const { Card, Text } = Design
	const current = sessionId()
	return (
		<>
			{bySession(entries).map(group => (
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
	)
}
