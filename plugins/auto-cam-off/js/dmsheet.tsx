import { getAssetIdByName } from '@valenced/assets'
import { ActionSheetActionCreators } from '@valenced/discord/actions'
import { Design } from '@valenced/discord/design'
import { Stores } from '@valenced/discord/flux'
import { getModules } from '@valenced/modules/finders'
import { withName } from '@valenced/modules/finders/filters'
import { instead, before as patchBefore } from '@valenced/patcher'
import { cloneElement, createElement, isValidElement } from 'react'
import type { ReactElement, ReactNode } from 'react'

// Adds one row to the long-press sheet of a direct message (the sheet with
// Profile, Close DM, Pin, Mark As Read...), the same way Advanced Message
// Logger adds "Ignore this DM in logger". Group DMs and servers get nothing.

export interface DmRow {
	label: string
	/** Asset names tried in order; the first one that exists is used. */
	icons: string[]
	action(): void
}

export interface DmSheetOptions {
	/** Unique per plugin, so two plugins never replace each other's group. */
	key: string
	/** The row for this DM's user, or undefined for no row. */
	row(userId: string, name: string): DmRow | undefined
	reportError(error: unknown): void
}

type Target = { id?: string; type?: number; recipients?: unknown }
type Context = { channel?: Target | string; channelId?: string }
type Props = { children?: ReactNode }
type Component = (props: unknown) => ReactNode
type Namespace = { default?: Component; [key: string]: unknown }
type Renderer = Record<string, (...args: unknown[]) => ReactNode>

const DM_TYPE = 1

// Sheets that are not about the conversation itself.
const SKIPPED =
	/reaction|emoji|sticker|mute|notif|setting|permission|invite|share|report|forward|boost|onboarding|role|event|folder|thread|pin|search/i
const DIRECT_SHEET =
	/^(?:Channel|PrivateChannel|DM).*(?:ActionSheet|Sheet|Menu|LongPress)/i

const nameOf = (component: unknown) => {
	const named = component as { displayName?: string; name?: string } | null
	return named?.displayName ?? named?.name
}

type ChannelStore = { getChannel(id: string): Target | undefined }
type UserStore = {
	getUser(id: string): { username?: string; globalName?: string } | undefined
}

/** The one other person of a direct message; undefined for anything else. */
function dmUser(ctx: Context): { userId: string; name: string } | undefined {
	const channelId =
		typeof ctx.channel === 'string'
			? ctx.channel
			: (ctx.channel?.id ?? ctx.channelId)
	const stored = channelId
		? (Stores.ChannelStore as unknown as ChannelStore)?.getChannel(channelId)
		: undefined
	const channel =
		typeof ctx.channel === 'object' && ctx.channel?.recipients
			? ctx.channel
			: stored
	if (!channel || channel.type !== DM_TYPE) return
	const recipients = channel.recipients
	const first = Array.isArray(recipients) ? recipients[0] : undefined
	const userId =
		typeof first === 'string' ? first : (first as Target | undefined)?.id
	if (!userId) return
	const user = (Stores.UserStore as unknown as UserStore)?.getUser(userId)
	return { userId, name: user?.globalName || user?.username || 'this user' }
}

/** Replaces the first element `visit` returns a value for, leaving the rest of the tree intact. */
function rewrite(
	root: ReactNode,
	visit: (node: ReactElement<Props>) => ReactNode | undefined,
): ReactNode {
	let replaced = false
	function walk(node: ReactNode): ReactNode {
		if (replaced) return node
		if (Array.isArray(node)) {
			const children = node.map(walk)
			return replaced ? children : node
		}
		if (!isValidElement<Props>(node)) return node
		const result = visit(node)
		if (result !== undefined) {
			replaced = true
			return result
		}
		const children = walk(node.props.children)
		return replaced ? cloneElement(node, { children }) : node
	}
	return walk(root)
}

/** The component to patch: a plain function, or the `render`/`type` of a memo or forwardRef wrapper. */
function renderTarget(namespace: Namespace): [Renderer, string] | undefined {
	const component = namespace.default as unknown
	if (!component) return
	if (typeof component === 'function') return [namespace as Renderer, 'default']
	const wrapper = component as Record<string, unknown>
	return [
		wrapper as Renderer,
		typeof wrapper.render === 'function' ? 'render' : 'type',
	]
}

export function registerDmSheetRow(options: DmSheetOptions): () => void {
	let active = true
	const cleanups: Array<() => void> = []
	const patched = new WeakSet<object>()
	// Set when the outer sheet already received the row during this render pass.
	let outerAdded = false

	function rowFor(sheetKey: string, ctx: Context): DmRow | undefined {
		if (SKIPPED.test(sheetKey) || !DIRECT_SHEET.test(sheetKey)) return
		const user = dmUser(ctx)
		return user ? options.row(user.userId, user.name) : undefined
	}

	function group(row: DmRow, sheetKey: string) {
		let source: number | undefined
		for (const name of row.icons) {
			try {
				source = getAssetIdByName(name)
				if (source != null) break
			} catch {}
		}
		return (
			<Design.ActionSheetRow.Group key={options.key}>
				<Design.ActionSheetRow
					label={row.label}
					variant="default"
					icon={
						source == null ? undefined : (
							<Design.ActionSheetRow.Icon source={source} />
						)
					}
					onPress={() => {
						if (!active) return
						try {
							ActionSheetActionCreators.hideActionSheet(sheetKey)
							row.action()
						} catch (error) {
							options.reportError(error)
						}
					}}
				/>
			</Design.ActionSheetRow.Group>
		)
	}

	function append(root: ReactNode, sheetKey: string, row: DmRow) {
		return rewrite(root, node => {
			if (
				node.type !== Design.ActionSheet &&
				nameOf(node.type) !== 'ActionSheet'
			)
				return
			const children = [node.props.children].flat()
			if (
				children.some(
					child => isValidElement(child) && child.key === options.key,
				)
			)
				return node
			outerAdded = true
			return cloneElement(node, {
				children: [...children, group(row, sheetKey)],
			})
		})
	}

	/** Wraps a sheet so our row is appended to it. */
	function wrapSheet(
		sheet: Component,
		sheetKey: string,
		context: Context,
	): Component {
		const connected = new WeakMap<Component, Component>()
		return function DmSheet(props) {
			outerAdded = false
			const tree = sheet(props)
			if (!active) return tree
			try {
				const row = rowFor(sheetKey, { ...context, ...(props as Context) })
				if (row) {
					const result = append(tree, sheetKey, row)
					if (outerAdded) return result
				}
				// Channel sheets can render their content inside a connected child.
				return rewrite(tree, node => {
					if (
						typeof node.type !== 'function' ||
						!/(?:Channel|PrivateChannel|DM).*Connected$/.test(
							nameOf(node.type) ?? '',
						)
					)
						return
					const Inner = node.type as Component
					let Wrapped = connected.get(Inner)
					if (!Wrapped) {
						Wrapped = function DmConnectedSheet(innerProps) {
							const child = Inner(innerProps)
							if (!active) return child
							try {
								const current = rowFor(sheetKey, {
									...context,
									...(innerProps as Context),
								})
								return current ? append(child, sheetKey, current) : child
							} catch (error) {
								options.reportError(error)
								return child
							}
						}
						connected.set(Inner, Wrapped)
					}
					return createElement(Wrapped, { ...node.props, key: node.key })
				})
			} catch (error) {
				options.reportError(error)
				return tree
			}
		}
	}

	function watchSheet(name: string, sheetKey: string) {
		return getModules(
			withName(name),
			namespace => {
				const target = active && renderTarget(namespace as Namespace)
				if (!target) return
				const [owner, field] = target
				if (typeof owner[field] !== 'function' || patched.has(owner)) return
				try {
					const wrappers = new WeakMap<Component, Component>()
					cleanups.push(
						instead(owner, field, ([props], original) => {
							let wrapped = wrappers.get(original as Component)
							if (!wrapped) {
								wrapped = wrapSheet(original as Component, sheetKey, {})
								wrappers.set(original as Component, wrapped)
							}
							return wrapped(props)
						}),
					)
					patched.add(owner)
				} catch (error) {
					options.reportError(error)
				}
			},
			{ returnNamespace: true },
		)
	}

	try {
		cleanups.push(
			// Sheets opened lazily by Discord never match a name finder, so wrap their promise.
			patchBefore(ActionSheetActionCreators, 'openLazy', args => {
				const [promise, key, context] = args
				if (
					!active ||
					typeof (promise as Promise<unknown> | undefined)?.then !==
						'function' ||
					typeof key !== 'string' ||
					SKIPPED.test(key) ||
					!DIRECT_SHEET.test(key)
				)
					return args
				const ctx = (context ?? {}) as Context
				args[0] = (promise as Promise<Namespace>).then(module =>
					active && typeof module?.default === 'function'
						? { ...module, default: wrapSheet(module.default, key, ctx) }
						: module,
				) as typeof promise
				return args
			}),
			watchSheet('ChannelLongPressActionSheet', 'ChannelLongPressActionSheet'),
			watchSheet('DMListLongPressActionSheet', 'DMListLongPressActionSheet'),
		)
	} catch (error) {
		options.reportError(error)
	}

	return () => {
		active = false
		for (const cleanup of cleanups.splice(0).reverse()) {
			try {
				cleanup()
			} catch (error) {
				options.reportError(error)
			}
		}
	}
}
