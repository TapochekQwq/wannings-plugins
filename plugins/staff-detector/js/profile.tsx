import { Design } from '@valenced/discord/design'
import * as finders from '@valenced/discord/utils/modules/finders'
import { after, before } from '@valenced/patcher'
import * as React from 'react'

const PATH = 'modules/user_profile/native/UserProfileConnections.tsx'
const CARD_PATH = 'modules/user_profile/native/UserProfileCard.tsx'
const TARGET = 'UserProfileApplicationRoleConnectionsCard'

export interface ProfileCardOptions {
	title: string
	/** The row for this user, or null for no card. Read on every render. */
	row(userId: string): { label: string; subLabel: string } | null
	press(userId: string): Promise<unknown>
	reportError(error: unknown): void
}

const WRAPPERS = new Set(
	['react.memo', 'react.forward_ref', 'react.lazy'].map(name =>
		Symbol.for(name),
	),
)

/** Function, class, or memo/forwardRef/lazy wrapper. Anything else breaks the profile. */
function isComponent(value: unknown): boolean {
	if (typeof value === 'function') return true
	return (
		!!value &&
		typeof value === 'object' &&
		WRAPPERS.has((value as { $$typeof?: symbol }).$$typeof as symbol)
	)
}

let profileCard: any
function ProfileCardComponent(): any {
	if (profileCard === undefined) {
		try {
			const mod = (finders as any).lookupModuleWithImportedPath(CARD_PATH)?.[0]
			profileCard = isComponent(mod?.default) ? mod.default : null
		} catch {
			profileCard = null
		}
	}
	return profileCard
}

function Card({
	userId,
	options,
}: {
	userId: string
	options: ProfileCardOptions
}) {
	const { TableRowGroup, TableRow } = Design as any
	const [, setTick] = React.useState(0)
	const info = options.row(userId)

	if (!TableRowGroup || !TableRow || !info) return null

	const row = (
		<TableRowGroup hasIcons={false}>
			<TableRow
				label={info.label}
				subLabel={info.subLabel}
				arrow
				onPress={() => {
					options
						.press(userId)
						.then(() => setTick(tick => tick + 1))
						.catch(options.reportError)
				}}
			/>
		</TableRowGroup>
	)

	const UserProfileCard = ProfileCardComponent()
	if (UserProfileCard)
		return (
			<UserProfileCard title={options.title} titleStyle={{ marginBottom: 8 }}>
				{row}
			</UserProfileCard>
		)

	return row
}

type GuardProps = { children: React.ReactNode; report(error: unknown): void }

/** Built on first render: React binds late, so no top-level `extends React.Component`. */
let guardClass: React.ComponentType<GuardProps> | undefined
function getGuard(): React.ComponentType<GuardProps> {
	if (!guardClass) {
		guardClass = class Guard extends (
			React.Component<GuardProps, { failed: boolean }>
		) {
			state = { failed: false }
			static getDerivedStateFromError() {
				return { failed: true }
			}
			componentDidCatch(error: unknown) {
				this.props.report(error)
			}
			render() {
				return this.state.failed ? null : this.props.children
			}
		}
	}
	return guardClass
}

/** Adds a card after the connections card of user profiles. Returns the cleanup. */
export default function patchProfile(options: ProfileCardOptions): () => void {
	const patches: Array<() => void> = []
	let lastProps: any
	let unsubscribe: (() => void) | undefined

	const apply = (mod: any) => {
		try {
			if (typeof mod?.[TARGET] !== 'function') {
				options.reportError(
					new Error(`${TARGET} not found, profile card is off`),
				)
				return
			}
			patches.push(
				before(mod, TARGET, (args: any[]) => {
					lastProps = args?.[0]
					return args
				}),
				after(mod, TARGET, (ret: any) => {
					const props = lastProps
					lastProps = undefined
					const userId = props?.userId
					if (typeof userId !== 'string') return ret

					const Guard = getGuard()
					const card = (
						<Guard report={options.reportError}>
							<Card userId={userId} options={options} />
						</Guard>
					)
					return ret ? (
						<>
							{ret}
							{card}
						</>
					) : (
						card
					)
				}),
			)
		} catch (error) {
			options.reportError(error)
		}
	}

	try {
		unsubscribe = (finders as any).getModuleWithImportedPath(PATH, apply)
	} catch (error) {
		options.reportError(error)
	}

	return () => {
		unsubscribe?.()
		for (const unpatch of patches) unpatch()
		patches.length = 0
	}
}
