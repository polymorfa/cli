import {Flags} from '@oclif/core'

import {BaseCommand} from '../../../base-command.js'
import {deleteProfileUsername} from '../../../services/usernames.js'

export default class ProfileUsernameDelete extends BaseCommand {
  static override description =
    'Remove the connected account username. Another person can take it afterwards.'

  static override examples = [
    '<%= config.bin %> profile username delete --connection connection_123 --yes',
  ]

  static override flags = {
    connection: Flags.string({
      description: 'Messaging connection ID.',
      required: true,
    }),
    yes: Flags.boolean({
      description: 'Confirm username removal.',
      required: true,
    }),
  }

  async run(): Promise<void> {
    const {flags} = await this.parse(ProfileUsernameDelete)
    const result = await deleteProfileUsername(
      await this.messagingClient(flags, {serverApiKeyOnly: 'Profile'}),
      flags.connection,
    )
    this.writeValue(result, 'Removed username.', flags)
  }
}
