import { ToastActionCreators } from '@valenced/discord/actions'
import * as fluxCommon from '@valenced/discord/common/flux'
import { Stores } from '@valenced/discord/flux'

export type Channel = {
	id: string
	type: number
	name?: string
	guild_id?: string | null
	userLimit?: number
	recipients?: unknown
}
export type User = {
	id: string
	bot?: boolean
	username?: string
	globalName?: string
}
export type VoiceState = {
	userId: string
	channelId?: string | null
	oldChannelId?: string | null
	selfMute?: boolean
}
export type ToastVariant = 'default' | 'success' | 'critical'

const CHANNEL_TYPE_DM = 1
const CHANNEL_TYPE_GROUP_DM = 3

export const bit = (n: number) => BigInt(1) << BigInt(n)
export const CONNECT = bit(20)
export const MOVE_MEMBERS = bit(24)

// Most stores are untyped, so everything goes through this and stays optional.
export const store = <T>(name: string) =>
	(Stores as unknown as Record<string, T | undefined>)[name]

type UserStore = {
	getCurrentUser(): User | undefined
	getUser(id: string): User | undefined
}
type VoiceStateStore = {
	getVoiceStateForUser?(userId: string): VoiceState | undefined
	getVoiceStatesForChannel(id: string): Record<string, VoiceState>
}

export const currentUserId = () =>
	store<UserStore>('UserStore')?.getCurrentUser()?.id

export const getUser = (id: string) =>
	store<UserStore>('UserStore')?.getUser(id)

export function displayName(userId: string, fallback = userId) {
	const user = getUser(userId)
	return user?.globalName || user?.username || fallback
}

export const getChannel = (id: string) =>
	store<{ getChannel(id: string): Channel | undefined }>(
		'ChannelStore',
	)?.getChannel(id)

export const guildIdOf = (channelId: string) =>
	getChannel(channelId)?.guild_id ?? undefined

/** The voice channel this client is in. */
export const voiceChannelId = () =>
	store<{ getVoiceChannelId(): string | null }>(
		'SelectedChannelStore',
	)?.getVoiceChannelId() ?? null

export const voiceStateOf = (userId: string) =>
	store<VoiceStateStore>('VoiceStateStore')?.getVoiceStateForUser?.(userId)

export const voiceStatesIn = (channelId: string) =>
	store<VoiceStateStore>('VoiceStateStore')?.getVoiceStatesForChannel(
		channelId,
	) ?? {}

export const isPrivateChannel = (channel: Channel) =>
	channel.type === CHANNEL_TYPE_DM || channel.type === CHANNEL_TYPE_GROUP_DM

export const can = (permission: bigint, channel: Channel) =>
	Boolean(
		store<{ can(permission: bigint, channel: Channel): boolean }>(
			'PermissionStore',
		)?.can(permission, channel),
	)

export const canJoin = (channel: Channel) =>
	isPrivateChannel(channel) || can(CONNECT, channel)

export const dispatch = (payload: { type: string; [key: string]: unknown }) =>
	(
		fluxCommon as unknown as { Dispatcher: { dispatch(p: object): unknown } }
	).Dispatcher.dispatch(payload)

/**
 * Same event selectVoiceChannel ends up sending. Used when the voice actions
 * module isn't initialized yet, which happens a lot right after a reload.
 */
export function dispatchVoiceSelect(channelId: string | null) {
	dispatch({
		type: 'VOICE_CHANNEL_SELECT',
		guildId: (channelId && getChannel(channelId)?.guild_id) || null,
		channelId,
		currentVoiceChannelId: voiceChannelId(),
		video: false,
		stream: false,
	})
}

export function showToast(
	key: string,
	text: string,
	variant: ToastVariant = 'default',
) {
	ToastActionCreators.open(`${key}-${Date.now()}`, { text, variant })
}

type Role = { permissions?: bigint | string | number }

const toBigInt = (value: unknown) => {
	try {
		return BigInt(value as never)
	} catch {
		return BigInt(0)
	}
}

export const isGuildOwner = (guildId: string, userId: string) =>
	store<{ getGuild(id: string): { ownerId?: string } | undefined }>(
		'GuildStore',
	)?.getGuild(guildId)?.ownerId === userId

/** Combined role permissions of a member, or null when the member isn't loaded. */
export function memberPermissions(
	guildId: string,
	userId: string,
): bigint | null {
	const member = store<{
		getMember(guildId: string, userId: string): { roles?: string[] } | undefined
	}>('GuildMemberStore')?.getMember(guildId, userId)
	if (!member) return null

	const roleStore = store<{
		getRolesSnapshot?(id: string): Record<string, Role>
		getRoles?(id: string): Record<string, Role>
	}>('GuildRoleStore')
	const roles =
		roleStore?.getRolesSnapshot?.(guildId) ??
		roleStore?.getRoles?.(guildId) ??
		{}

	// @everyone has the guild's id
	let permissions = toBigInt(roles[guildId]?.permissions)
	for (const roleId of member.roles ?? [])
		permissions |= toBigInt(roles[roleId]?.permissions)
	return permissions
}
