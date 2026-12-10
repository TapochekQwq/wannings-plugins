export type LogLevel = 'info' | 'ok' | 'warn' | 'error'

export interface LogEntry {
	/** ms since epoch */
	t: number
	/** session id, i.e. the start time of the run that wrote it */
	s: number
	level: LogLevel
	text: string
	detail?: string
}

const MAX_LOG = 200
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

// Older sessions go in front of whatever this one already logged.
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

/** Plain text, oldest first, for pasting into a chat. */
export function exportLog(title: string) {
	const lines = [`${title} log`]
	let current: number | undefined
	for (const e of entries) {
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
