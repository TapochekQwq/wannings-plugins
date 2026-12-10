import { getAssetIdByName } from '@valenced/assets'
import TableRowAssetIcon from '@valenced/components/TableRowAssetIcon'
import { Design } from '@valenced/discord/design'
import { afterJSX } from '@valenced/react/jsx-runtime'
import { Children, createElement, Fragment } from 'react'
import type { JsonStorage } from '@valenced/json-storage'
import type { ComponentType, ReactElement } from 'react'

// Switch row right under "Deafen" in the voice panel sheet, same spot Fake
// Mute & Deafen uses.

export interface SheetSwitchOptions<S extends object> {
	store: JsonStorage<S>
	defaults: S
	isActive(settings: S): boolean
	/** first existing asset wins */
	icons: string[]
	label: string
	subLabel: string
	onChange(value: boolean): void
}

function iconName(names: string[]) {
	for (const name of names) {
		try {
			if (getAssetIdByName(name)) return name
		} catch {}
	}
	return names[0]
}

function SheetRow<S extends object>({
	options,
	Row,
}: {
	options: SheetSwitchOptions<S>
	Row: ComponentType<any>
}) {
	const s = { ...options.defaults, ...options.store.use() } as S

	return (
		<Row
			label={options.label}
			subLabel={options.subLabel}
			icon={<TableRowAssetIcon name={iconName(options.icons)} />}
			value={options.isActive(s)}
			onValueChange={(value: boolean) => options.onChange(value)}
		/>
	)
}

const isDeafenRow = (element: ReactElement<any>) =>
	typeof element?.props?.label === 'string' &&
	element.props.label.trim().toLowerCase() === 'deafen'

// Other plugins wrap the Deafen row in a fragment too, so look inside those
// as well, otherwise only the first plugin to patch would ever match.
function holdsDeafenRow(element: ReactElement<any>, depth = 0): boolean {
	if (isDeafenRow(element)) return true
	if (depth > 4 || element?.type !== Fragment) return false
	return Children.toArray(element.props?.children).some(child =>
		holdsDeafenRow(child as ReactElement<any>, depth + 1),
	)
}

export function registerSheetSwitch<S extends object>(
	options: SheetSwitchOptions<S>,
	reportError: (error: unknown) => void,
): () => void {
	const cleanups: Array<() => void> = []
	try {
		// Design isn't ready at script load
		const rowTypes = new Set(
			[Design.TableSwitchRow, Design.ActionSheetSwitchRow].filter(Boolean),
		)
		for (const Row of rowTypes)
			cleanups.push(
				afterJSX(Row as ComponentType<any>, element => {
					if (!holdsDeafenRow(element as ReactElement<any>)) return element
					return createElement(
						Fragment,
						{ key: (element as ReactElement).key ?? `sheet-${options.label}` },
						element,
						createElement(SheetRow, {
							options,
							Row: Row as ComponentType<any>,
						}),
					)
				}),
			)
	} catch (e) {
		reportError(e)
	}
	return () => {
		for (const cleanup of cleanups) cleanup()
	}
}
