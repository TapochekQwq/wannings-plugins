import { getAssetIdByName } from '@valenced/assets'
import { ActionSheetActionCreators } from '@valenced/discord/actions'
import { Design } from '@valenced/discord/design'
import { getModules } from '@valenced/modules/finders'
import { withName, withProps } from '@valenced/modules/finders/filters'
import { instead, before as patchBefore } from '@valenced/patcher'
import { cloneElement, createElement, isValidElement } from 'react'
import { displayName, getChannel } from './discord'
import type { ReactElement, ReactNode } from 'react'

// One extra row in the long-press sheet of a DM (Profile, Close DM, Pin...),
// done the way Advanced Message Logger adds "Ignore this DM in logger".
// Group DMs and server channels are left alone.

export interface DmRow {
	label: string
	icons: string[]
	action(): void
}

export interface DmSheetOptions {
	/** must differ between plugins */
	key: string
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

const SKIPPED =
	/reaction|emoji|sticker|mute|notif|setting|permission|invite|share|report|forward|boost|onboarding|role|event|folder|thread|pin|search/i
const DIRECT_SHEET =
	/^(?:Channel|PrivateChannel|DM).*(?:ActionSheet|Sheet|Menu|LongPress)/i

const nameOf = (component: unknown) => {
	const named = component as { displayName?: string; name?: string } | null
	return named?.displayName ?? named?.name
}

function dmUser(ctx: Context): { userId: string; name: string } | undefined {
	const channelId =
		typeof ctx.channel === 'string'
			? ctx.channel
			: (ctx.channel?.id ?? ctx.channelId)
	const stored: Target | undefined = channelId
		? getChannel(channelId)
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
	return { userId, name: displayName(userId, 'this user') }
}

// Replaces the first node `visit` returns something for, rest stays as is.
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

// plain function component, or render/type of a memo/forwardRef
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
				// some sheets render the actual list in a *Connected child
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

	// lazily opened sheets never hit the name finder, wrap the import promise
	const wrapLazy = (args: unknown[]) => {
		const [promise, key, context] = args
		if (
			!active ||
			typeof (promise as Promise<unknown> | undefined)?.then !== 'function' ||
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
		) as unknown
		return args
	}

	// Each step is on its own: on newer builds the action creators object is a
	// proxy that can't be patched, and that must not take the other hooks down.
	const step = (fn: () => void) => {
		try {
			fn()
		} catch (error) {
			options.reportError(error)
		}
	}

	step(() => {
		try {
			cleanups.push(
				patchBefore(ActionSheetActionCreators, 'openLazy', wrapLazy as never),
			)
		} catch {
			// fall back to the module that actually holds openLazy
			cleanups.push(
				getModules(withProps('openLazy'), exports => {
					try {
						cleanups.push(
							patchBefore(
								exports as typeof ActionSheetActionCreators,
								'openLazy',
								wrapLazy as never,
							),
						)
					} catch {
						// name finders below still cover non-lazy sheets
					}
				}),
			)
		}
	})
	step(() =>
		cleanups.push(
			watchSheet('ChannelLongPressActionSheet', 'ChannelLongPressActionSheet'),
		),
	)
	step(() =>
		cleanups.push(
			watchSheet('DMListLongPressActionSheet', 'DMListLongPressActionSheet'),
		),
	)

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
