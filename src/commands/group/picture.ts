import {Args, Flags} from '@oclif/core'

import {BaseCommand} from '../../base-command.js'
import {viewGroupPicture} from '../../services/groups.js'

export default class GroupPicture extends BaseCommand {
  static override args = {
    group: Args.string({
      description: 'Polymorfa group ID.',
      required: true,
    }),
  }

  static override description =
    'Get a group profile-picture URL (linked Connections only).'

  static override flags = {
    connection: Flags.string({
      description: 'Messaging connection ID.',
      required: true,
    }),
  }

  async run(): Promise<void> {
    const {args, flags} = await this.parse(GroupPicture)
    const result = await viewGroupPicture(
      await this.messagingClient(flags, {serverApiKeyOnly: 'Group'}),
      flags.connection,
      args.group,
    )
    this.writeValue(result, result.data.url, flags)
  }
}
