import {Flags} from '@oclif/core'
import {usernameKeyFlags} from '../../input/username-key.js'
import {
  RECIPIENT_DESCRIPTION,
  recipientReference,
} from '../../services/conversation.js'

import {BaseCommand} from '../../base-command.js'
import {setMessageTyping} from '../../services/messages.js'

const states = ['typing', 'recording', 'paused'] as const

export default class MessageTyping extends BaseCommand {
  static override description =
    'Set typing for a chat. Official Connections require --id and --state typing; the inbound message is marked read.'

  static override flags = {
    chat: Flags.string({
      description: RECIPIENT_DESCRIPTION,
      required: true,
    }),
    ...usernameKeyFlags,
    id: Flags.string({
      description:
        'Inbound message ID. Required on Official Connections; marks the message read and shows typing for up to 25 seconds.',
    }),
    'idempotency-key': Flags.string({
      description:
        'Request identifier. The API does not deduplicate typing updates by this header.',
    }),
    connection: Flags.string({
      description: 'Messaging connection ID.',
      required: true,
    }),
    state: Flags.option({
      description: 'Typing state.',
      options: [...states],
      required: true,
    })(),
  }

  async run(): Promise<void> {
    const {flags} = await this.parse(MessageTyping)
    const result = await setMessageTyping(
      await this.messagingClient(flags),
      flags.connection,
      {
        conversation: recipientReference(
          flags.chat,
          await this.usernameKey(flags),
        ),
        state: flags.state,
        ...(flags.id === undefined ? {} : {id: flags.id}),
      },
      flags['idempotency-key'] === undefined
        ? {}
        : {idempotencyKey: flags['idempotency-key']},
    )
    this.writeValue(
      result,
      `Set ${flags.chat} typing state to ${flags.state}.`,
      flags,
    )
  }
}
