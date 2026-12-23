import {Args, Flags} from '@oclif/core'
import {usernameKeyFlags} from '../../input/username-key.js'
import {
  RECIPIENT_DESCRIPTION,
  recipientReference,
} from '../../services/conversation.js'

import {BaseCommand} from '../../base-command.js'
import {markMessageSeen} from '../../services/messages.js'

export default class MessageMarkSeen extends BaseCommand {
  static override args = {
    message: Args.string({description: 'Message ID.', required: true}),
  }

  static override description = 'Mark a message as seen.'

  static override flags = {
    chat: Flags.string({
      description: RECIPIENT_DESCRIPTION,
      required: true,
    }),
    ...usernameKeyFlags,
    'idempotency-key': Flags.string({
      description: 'Safely identify retries of this seen receipt.',
    }),
    connection: Flags.string({
      description: 'Messaging connection ID.',
      required: true,
    }),
  }

  async run(): Promise<void> {
    const {args, flags} = await this.parse(MessageMarkSeen)
    const result = await markMessageSeen(
      await this.messagingClient(flags),
      flags.connection,
      {
        conversation: recipientReference(
          flags.chat,
          await this.usernameKey(flags),
        ),
        id: args.message,
      },
      flags['idempotency-key'] === undefined
        ? {}
        : {idempotencyKey: flags['idempotency-key']},
    )
    this.writeValue(result, `Marked message ${args.message} as seen.`, flags)
  }
}
