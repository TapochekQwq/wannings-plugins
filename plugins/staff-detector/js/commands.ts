import { getModules } from '@valenced/modules/finders'
import { withProps } from '@valenced/modules/finders/filters'
import { instead } from '@valenced/patcher'

const COMMAND_TYPE_CHAT = 1
const INPUT_TYPE_BUILT_IN = 0
export const OPTION_TYPE_USER = 6

export type CommandArg = { name: string; value: string }
export type CommandContext = { channel: { id: string } }

export type Command = {
	id?: string
	name: string
	description: string
	displayName: string
	displayDescription: string
	untranslatedName: string
	untranslatedDescription: string
	applicationId: string
	type: number
	inputType: number
	shouldHide: () => boolean
	options?: {
		name: string
		displayName: string
		description: string
		displayDescription: string
		type: number
		required: boolean
	}[]
	execute: (args: CommandArg[], ctx: CommandContext) => void
}

type CommandsModule = {
	getBuiltInCommands(
		types: number | number[],
		all?: boolean,
		unused?: boolean,
	): { id: string; type: number }[]
}
type MessagesModule = {
	sendBotMessage(channelId: string, content: string): void
}

let messages: MessagesModule | undefined

export const reply = (ctx: CommandContext, content: string) =>
	messages?.sendBotMessage(ctx.channel.id, content)

export function makeCommand(
	name: string,
	description: string,
	execute: Command['execute'],
	userOption?: { name: string; description: string },
): Command {
	return {
		name,
		description,
		displayName: name,
		displayDescription: description,
		untranslatedName: name,
		untranslatedDescription: description,
		applicationId: '-1',
		type: COMMAND_TYPE_CHAT,
		inputType: INPUT_TYPE_BUILT_IN,
		shouldHide: () => false,
		options: userOption && [
			{
				name: userOption.name,
				displayName: userOption.name,
				description: userOption.description,
				displayDescription: userOption.description,
				type: OPTION_TYPE_USER,
				required: true,
			},
		],
		execute,
	}
}

/** Appends our commands to Discord's built-in command list. */
function patchBuiltInCommands(exports: CommandsModule, commands: Command[]) {
	let idsAssigned = false

	return instead(exports, 'getBuiltInCommands', (args, orig) => {
		const result = orig.apply(exports, args)
		if (!Array.isArray(result)) return result

		// Give our commands ids below every other command, once.
		if (!idsAssigned) {
			idsAssigned = true
			try {
				const all = orig.apply(exports, [[COMMAND_TYPE_CHAT], true, false])
				const ids = Array.isArray(all)
					? all
							.map(command => Number.parseInt(command.id, 10))
							.filter(Number.isFinite)
					: []
				const lowest = Math.min(0, ...ids)
				commands.forEach((command, index) => {
					command.id = String(lowest - index - 1)
				})
			} catch {
				commands.forEach((command, index) => {
					command.id = String(-2000 - index)
				})
			}
		}

		const wanted = args[0]
		return result.concat(
			commands.filter(command =>
				Array.isArray(wanted)
					? wanted.includes(command.type)
					: command.type === wanted,
			) as never[],
		)
	})
}

/** Registers the commands; returns the cleanup for `cleanup()`. */
export function registerCommands(commands: Command[]): Array<() => void> {
	let unpatch: (() => void) | undefined
	return [
		getModules(withProps('getBuiltInCommands'), exports => {
			unpatch = patchBuiltInCommands(exports as CommandsModule, commands)
		}),
		getModules(withProps('sendBotMessage'), exports => {
			messages = exports as MessagesModule
		}),
		() => {
			unpatch?.()
			messages = undefined
		},
	]
}
