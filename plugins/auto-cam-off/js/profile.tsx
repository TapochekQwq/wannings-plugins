import { Design } from '@valenced/discord/design'
import * as finders from '@valenced/discord/utils/modules/finders'
import { after, before } from '@valenced/patcher'
import * as React from 'react'

const PATH = 'modules/user_profile/native/UserProfileConnections.tsx'
const CARD_PATH = 'modules/user_profile/native/UserProfileCard.tsx'
const TARGET = 'UserProfileApplicationRoleConnectionsCard'

export interface ProfileDeps {
	isTarget(userId: string): boolean
	toggle(userId: string): Promise<boolean>
	nameOf(userId: string): string
	me(): string | undefined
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

function CamCard({ userId, deps }: { userId: string; deps: ProfileDeps }) {
	const D = Design as any
	const { TableRowGroup, TableRow } = D
	const [chosen, setChosen] = React.useState(() => deps.isTarget(userId))

	if (!TableRowGroup || !TableRow || userId === deps.me()) return null

	const row = (
		<TableRowGroup hasIcons={false}>
			<TableRow
				label={
					chosen
						? `Camera turns off for ${deps.nameOf(userId)}`
						: 'Turn camera off for this user'
				}
				subLabel={
					chosen
						? 'Tap to stop'
						: 'Your camera turns off when this user is in your voice channel'
				}
				arrow
				onPress={() => {
					deps
						.toggle(userId)
						.then(setChosen)
						.catch(deps.reportError)
				}}
			/>
		</TableRowGroup>
	)

	const UserProfileCard = ProfileCardComponent()
	if (UserProfileCard)
		return (
			<UserProfileCard title="Auto Cam Off" titleStyle={{ marginBottom: 8 }}>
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

/** Adds an "Auto Cam Off" card after the connections card of user profiles. */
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
							<CamCard userId={userId} deps={deps} />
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
