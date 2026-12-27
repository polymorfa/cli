import {Args, Flags} from '@oclif/core'

import {BaseCommand} from '../../../base-command.js'
import {subscribeToChatPresence} from '../../../services/presence.js'

export default class PresenceChatSubscribe extends BaseCommand {
  static override args = {
    chat: Args.string({description: 'Polymorfa user ID.', required: true}),
  }

  static override description =
    'Subscribe to or renew retained presence observations for a chat.'

  static override flags = {
    'idempotency-key': Flags.string({
      description: 'Safely identify retries of this subscription request.',
    }),
    connection: Flags.string({
      description: 'Messaging connection ID.',
      required: true,
    }),
  }

  async run(): Promise<void> {
    const {args, flags} = await this.parse(PresenceChatSubscribe)
    const result = await subscribeToChatPresence(
      await this.messagingClient(flags, {allowProjectToken: true}),
      flags.connection,
      args.chat,
      flags['idempotency-key'] === undefined
        ? {}
        : {idempotencyKey: flags['idempotency-key']},
    )
    const human = `Subscribed to ${args.chat} presence until ${result.data.expiresAt}. Repeat this command to renew.`
    this.writeValue(result, human, flags)
  }
}
