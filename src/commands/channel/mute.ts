import {Args, Flags} from '@oclif/core'

import {BaseCommand} from '../../base-command.js'
import {muteChannel} from '../../services/channels.js'

export default class ChannelMute extends BaseCommand {
  static override args = {
    channel: Args.string({description: 'Channel ID.', required: true}),
  }

  static override description = 'Mute a channel.'

  static override flags = {
    'idempotency-key': Flags.string({description: 'Safely identify retries.'}),
    connection: Flags.string({
      description: 'Messaging connection ID.',
      required: true,
    }),
  }

  async run(): Promise<void> {
    const {args, flags} = await this.parse(ChannelMute)
    const result = await muteChannel(
      await this.messagingClient(flags, {serverCredentialOnly: 'Channel'}),
      flags.connection,
      args.channel,
      flags['idempotency-key'] === undefined
        ? {}
        : {idempotencyKey: flags['idempotency-key']},
    )
    this.writeValue(result, `Muted channel ${args.channel}.`, flags)
  }
}
