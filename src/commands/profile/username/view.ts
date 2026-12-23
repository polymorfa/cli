import {Flags} from '@oclif/core'

import {BaseCommand} from '../../../base-command.js'
import {
  viewProfileUsername,
  renderProfileUsername,
} from '../../../services/usernames.js'

export default class ProfileUsernameView extends BaseCommand {
  static override description =
    'View the connected account username, its state, and whether a key protects it. The key is never returned.'

  static override examples = [
    '<%= config.bin %> profile username view --connection connection_123',
  ]

  static override flags = {
    connection: Flags.string({
      description: 'Messaging connection ID.',
      required: true,
    }),
  }

  async run(): Promise<void> {
    const {flags} = await this.parse(ProfileUsernameView)
    const result = await viewProfileUsername(
      await this.messagingClient(flags, {serverApiKeyOnly: 'Profile'}),
      flags.connection,
    )
    this.writeValue(result, renderProfileUsername(result.data), flags)
  }
}
