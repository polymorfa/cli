import {Flags} from '@oclif/core'

import {BaseCommand} from '../../base-command.js'
import {listGroups} from '../../services/groups.js'

export default class GroupList extends BaseCommand {
  static override description = 'List groups for a Messaging connection.'

  static override flags = {
    connection: Flags.string({
      description: 'Messaging connection ID.',
      required: true,
    }),
  }

  async run(): Promise<void> {
    const {flags} = await this.parse(GroupList)
    const result = await listGroups(
      await this.messagingClient(flags, {serverCredentialOnly: 'Groups'}),
      flags.connection,
    )
    const human =
      result.data.length === 0
        ? 'No groups found.'
        : result.data
            .map(
              (group) =>
                `${group.id}\t${group.name}\t${group.participants.length} participants`,
            )
            .join('\n')
    this.writeValue(result, human, flags)
  }
}
