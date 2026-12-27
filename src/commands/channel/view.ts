import {Args, Flags} from '@oclif/core'

import {BaseCommand} from '../../base-command.js'
import {renderChannel, viewChannel} from '../../services/channels.js'

export default class ChannelView extends BaseCommand {
  static override args = {
    channel: Args.string({description: 'Channel ID.', required: true}),
  }

  static override description = 'View one channel.'

  static override flags = {
    connection: Flags.string({
      description: 'Messaging connection ID.',
      required: true,
    }),
  }

  async run(): Promise<void> {
    const {args, flags} = await this.parse(ChannelView)
    const result = await viewChannel(
      await this.messagingClient(flags, {serverCredentialOnly: 'Channel'}),
      flags.connection,
      args.channel,
    )
    this.writeValue(result, renderChannel(result.data), flags)
  }
}
