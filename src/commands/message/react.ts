import {transportFlag, messageTransport} from '../../input/message-send.js'
import {Args, Flags} from '@oclif/core'
import {usernameKeyFlags} from '../../input/username-key.js'
import {
  RECIPIENT_DESCRIPTION,
  recipientReference,
} from '../../services/conversation.js'

import {BaseCommand} from '../../base-command.js'
import {idempotencyKey} from '../../input/idempotency.js'
import {reactToMessage} from '../../services/messages.js'

export default class MessageReact extends BaseCommand {
  static override args = {
    message: Args.string({description: 'Message ID.', required: true}),
  }

  static override description = 'React to a message.'

  static override flags = {
    transport: transportFlag,
    chat: Flags.string({
      description: RECIPIENT_DESCRIPTION,
      required: true,
    }),
    ...usernameKeyFlags,
    emoji: Flags.string({description: 'Reaction emoji.', required: true}),
    'idempotency-key': Flags.string({
      description:
        'Idempotency-Key header. Generated per invocation when omitted; reuse an explicit key across process retries (1-hour retention).',
    }),
    connection: Flags.string({
      description: 'Messaging connection ID.',
      required: true,
    }),
  }

  async run(): Promise<void> {
    const {args, flags} = await this.parse(MessageReact)
    const result = await reactToMessage(
      await this.messagingClient(flags),
      flags.connection,
      {
        conversation: recipientReference(
          flags.chat,
          await this.usernameKey(flags),
        ),
        id: args.message,
        reaction: flags.emoji,
        ...(flags.transport === undefined
          ? {}
          : {transport: messageTransport(flags.transport)}),
      },
      {idempotencyKey: idempotencyKey(flags['idempotency-key'])},
    )
    this.writeValue(
      result,
      `Reacted to message ${args.message} in ${flags.chat}.`,
      flags,
    )
  }
}
