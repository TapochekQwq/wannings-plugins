import { getAssetIdByName } from '@valenced/assets'
import TableRowAssetIcon from '@valenced/components/TableRowAssetIcon'
import { Design } from '@valenced/discord/design'
import { afterJSX } from '@valenced/react/jsx-runtime'
import { Children, createElement, Fragment } from 'react'
import type { JsonStorage } from '@valenced/json-storage'
import type { ComponentType, ReactElement } from 'react'

// Same place as the rows of Fake Mute & Deafen: a switch row right after
// "Deafen" in the voice bottom sheet.

export interface SheetSwitchOptions<S extends object> {
	store: JsonStorage<S>
	defaults: S
	isActive(settings: S): boolean
	/** Asset names tried in order; the first one that exists is used. */
	icons: string[]
	label: string
	subLabel: string
	/** Called with the value the user picked. */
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

/**
 * The Deafen row, or a fragment another plugin already wrapped it in. Several
 * plugins patch the same row type and each one sees the previous one's result,
 * so a plain label check would only ever work for the first plugin.
 */
function holdsDeafenRow(element: ReactElement<any>, depth = 0): boolean {
	if (isDeafenRow(element)) return true
	if (depth > 4 || element?.type !== Fragment) return false
	return Children.toArray(element.props?.children).some(child =>
		holdsDeafenRow(child as ReactElement<any>, depth + 1),
	)
}

/** Adds the switch row after "Deafen" in the voice sheet. Returns the cleanup. */
export function registerSheetSwitch<S extends object>(
	options: SheetSwitchOptions<S>,
	reportError: (error: unknown) => void,
): () => void {
	const cleanups: Array<() => void> = []
	try {
		// Read lazily: Design cannot be touched while the script loads.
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
