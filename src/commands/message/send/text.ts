import {Flags} from '@oclif/core'
import type {SendTextMessageRequest} from '@polymorfa/sdk'

import {BaseCommand} from '../../../base-command.js'
import {idempotencyKey} from '../../../input/idempotency.js'
import {sendTextMessage} from '../../../services/messages.js'
import {transportFlag, messageTransport} from '../../../input/message-send.js'
import {usernameKeyFlags} from '../../../input/username-key.js'
import {
  RECIPIENT_DESCRIPTION,
  recipientReference,
} from '../../../services/conversation.js'

export default class MessageSendText extends BaseCommand {
  static override description = 'Send a text message.'

  static override examples = [
    '<%= config.bin %> message send text --connection connection_123 --to +15551234567 --body "Hello"',
    '<%= config.bin %> message send text --connection connection_123 --to "@example" --body "Hello"',
    'printf \'%s\' "$KEY" | <%= config.bin %> message send text --connection connection_123 --to "@example" --username-key-stdin --body "Hello"',
  ]

  static override flags = {
    transport: transportFlag,
    body: Flags.string({
      description: 'Text to send.',
      required: true,
    }),
    forwarded: Flags.boolean({
      description: 'Mark the message as forwarded.',
    }),
    'idempotency-key': Flags.string({
      description:
        'Idempotency-Key header. Generated per invocation when omitted; reuse an explicit key across process retries (1-hour retention).',
    }),
    mention: Flags.string({
      description:
        'Mention a Polymorfa user ID. Repeat for multiple recipients.',
      multiple: true,
    }),
    'reply-to': Flags.string({
      description: 'Polymorfa message ID to quote in the reply.',
    }),
    connection: Flags.string({
      description: 'Messaging connection ID.',
      required: true,
    }),
    to: Flags.string({
      description: RECIPIENT_DESCRIPTION,
      required: true,
    }),
    ...usernameKeyFlags,
  }

  async run(): Promise<void> {
    const {flags} = await this.parse(MessageSendText)
    const request: SendTextMessageRequest = {
      conversation: recipientReference(flags.to, await this.usernameKey(flags)),
      content: {text: flags.body},
      ...(flags.transport === undefined
        ? {}
        : {transport: messageTransport(flags.transport)}),
      ...(flags.forwarded ? {isForwarded: true} : {}),
      ...(flags.mention === undefined ? {} : {mentions: flags.mention}),
      ...(flags['reply-to'] === undefined
        ? {}
        : {
            quotedMessage: {
              id: flags['reply-to'],
            },
          }),
    }
    const result = await sendTextMessage(
      await this.messagingClient(flags),
      flags.connection,
      request,
      {idempotencyKey: idempotencyKey(flags['idempotency-key'])},
    )
    this.writeValue(
      result,
      `Sent message ${result.data.id} to ${flags.to}.`,
      flags,
    )
  }
}
