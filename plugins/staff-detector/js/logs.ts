import type { LogEntry, LogLevel } from './shared'

/** Entries kept in memory and on disk, oldest dropped first. */
export const MAX_LOG = 200
const PERSIST_DELAY_MS = 1500

const session = Date.now()
let entries: LogEntry[] = []
let version = 0
let persist: ((entries: LogEntry[]) => void) | undefined
let timer: ReturnType<typeof setTimeout> | undefined
const listeners = new Set<() => void>()

export const sessionId = () => session
export const getLog = () => entries
export const getVersion = () => version
export const subscribe = (listener: () => void) => {
	listeners.add(listener)
	return () => {
		listeners.delete(listener)
	}
}

export function flushLog() {
	clearTimeout(timer)
	timer = undefined
	persist?.(entries)
}

const changed = () => {
	version++
	for (const listener of listeners) listener()
	if (persist && !timer) timer = setTimeout(flushLog, PERSIST_DELAY_MS)
}

export function addLog(level: LogLevel, text: string, detail?: string) {
	const entry: LogEntry = { t: Date.now(), s: session, level, text }
	if (detail) entry.detail = detail
	entries = [...entries, entry].slice(-MAX_LOG)
	changed()
}

/** Put the entries saved by earlier sessions in front of this session's. */
export function loadLog(saved: LogEntry[] | undefined) {
	if (!Array.isArray(saved)) return
	const earlier = saved.filter(e => e && e.s !== session)
	entries = [...earlier, ...entries].slice(-MAX_LOG)
	changed()
}

export function clearLog() {
	entries = []
	changed()
}

/** Turn saving on (a function) or off (undefined). */
export function setPersist(fn: ((entries: LogEntry[]) => void) | undefined) {
	persist = fn
	if (!fn) {
		clearTimeout(timer)
		timer = undefined
	}
}

const pad = (n: number, size = 2) => String(n).padStart(size, '0')

export function formatTime(t: number, withDate = false) {
	const d = new Date(t)
	const time = `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}.${pad(d.getMilliseconds(), 3)}`
	return withDate
		? `${pad(d.getDate())}.${pad(d.getMonth() + 1)} ${time}`
		: time
}

const MARK: Record<LogLevel, string> = {
	info: 'INFO',
	ok: 'OK',
	warn: 'WARN',
	error: 'ERROR',
}

/** The whole log as plain text, oldest first, for pasting into a chat. */
export function exportLog(all: LogEntry[] = entries) {
	const lines: string[] = ['Staff Detector log']
	let current: number | undefined
	for (const e of all) {
		if (e.s !== current) {
			current = e.s
			lines.push('', `--- session ${formatTime(e.s, true)} ---`)
		}
		lines.push(
			`${formatTime(e.t)} ${MARK[e.level] ?? 'INFO'} ${e.text}${e.detail ? ` | ${e.detail}` : ''}`,
		)
	}
	return lines.join('\n')
}
