import {Args, Flags} from '@oclif/core'
import {usernameKeyFlags} from '../../input/username-key.js'
import {
  RECIPIENT_DESCRIPTION,
  recipientReference,
} from '../../services/conversation.js'

import {BaseCommand} from '../../base-command.js'
import {setMessageStar} from '../../services/messages.js'

export default class MessageStar extends BaseCommand {
  static override args = {
    message: Args.string({description: 'Message ID.', required: true}),
  }

  static override description = 'Star or unstar a message.'

  static override flags = {
    chat: Flags.string({
      description: RECIPIENT_DESCRIPTION,
      required: true,
    }),
    ...usernameKeyFlags,
    'idempotency-key': Flags.string({
      description: 'Safely identify retries of this star update.',
    }),
    remove: Flags.boolean({description: 'Remove the existing star.'}),
    connection: Flags.string({
      description: 'Messaging connection ID.',
      required: true,
    }),
  }

  async run(): Promise<void> {
    const {args, flags} = await this.parse(MessageStar)
    const result = await setMessageStar(
      await this.messagingClient(flags),
      flags.connection,
      {
        conversation: recipientReference(
          flags.chat,
          await this.usernameKey(flags),
        ),
        id: args.message,
        star: !flags.remove,
      },
      flags['idempotency-key'] === undefined
        ? {}
        : {idempotencyKey: flags['idempotency-key']},
    )
    this.writeValue(
      result,
      `${flags.remove ? 'Unstarred' : 'Starred'} message ${args.message}.`,
      flags,
    )
  }
}
