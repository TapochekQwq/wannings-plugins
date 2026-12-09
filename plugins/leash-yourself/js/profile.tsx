import { Design } from '@valenced/discord/design'
import { Stores } from '@valenced/discord/flux'
import * as finders from '@valenced/discord/utils/modules/finders'
import { after, before } from '@valenced/patcher'
import * as React from 'react'

const PATH = 'modules/user_profile/native/UserProfileConnections.tsx'
const CARD_PATH = 'modules/user_profile/native/UserProfileCard.tsx'
const TARGET = 'UserProfileApplicationRoleConnectionsCard'

export interface ProfileDeps {
	getHandler(): string
	toggle(userId: string): Promise<void>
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

function usernameOf(userId: string): string {
	try {
		const user = (Stores as any).UserStore?.getUser?.(userId)
		return user?.globalName || user?.username || 'User'
	} catch {
		return 'User'
	}
}

function currentUserId(): string | undefined {
	try {
		return (Stores as any).UserStore?.getCurrentUser?.()?.id
	} catch {
		return undefined
	}
}

function LeashCard({ userId, deps }: { userId: string; deps: ProfileDeps }) {
	const D = Design as any
	const { TableRowGroup, TableRow } = D
	const [handler, setHandler] = React.useState(() => deps.getHandler())

	if (!TableRowGroup || !TableRow || userId === currentUserId()) return null

	const leashed = handler === userId
	const label = leashed ? `Leashed to ${usernameOf(userId)}` : 'Leash yourself'
	const subLabel = leashed
		? 'Tap to unleash'
		: handler
			? `Replaces your leash to ${usernameOf(handler)}`
			: 'Follow this user into voice channels'

	const row = (
		<TableRowGroup hasIcons={false}>
			<TableRow
				label={label}
				subLabel={subLabel}
				arrow
				onPress={() => {
					deps
						.toggle(userId)
						.then(() => setHandler(deps.getHandler()))
						.catch(deps.reportError)
				}}
			/>
		</TableRowGroup>
	)

	const UserProfileCard = ProfileCardComponent()
	if (UserProfileCard)
		return (
			<UserProfileCard title="Leash Yourself" titleStyle={{ marginBottom: 8 }}>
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

/** Adds a "Leash Yourself" card after the connections card of user profiles. */
export default function patchProfile(deps: ProfileDeps): () => void {
	const patches: Array<() => void> = []
	let lastProps: any
	let unsubscribe: (() => void) | undefined

	const apply = (mod: any) => {
		try {
			if (typeof mod?.[TARGET] !== 'function') {
				deps.reportError(new Error(`${TARGET} not found, profile card is off`))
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
						<Guard report={deps.reportError}>
							<LeashCard userId={userId} deps={deps} />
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
			deps.reportError(error)
		}
	}

	try {
		unsubscribe = (finders as any).getModuleWithImportedPath(PATH, apply)
	} catch (error) {
		deps.reportError(error)
	}

	return () => {
		unsubscribe?.()
		for (const unpatch of patches) unpatch()
		patches.length = 0
	}
}
