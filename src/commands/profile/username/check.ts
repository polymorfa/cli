import {Flags} from '@oclif/core'

import {BaseCommand} from '../../../base-command.js'
import {
  checkProfileUsername,
  renderUsernameAvailability,
} from '../../../services/usernames.js'

export default class ProfileUsernameCheck extends BaseCommand {
  static override description =
    'Check whether the connected account can use a username. Prints alternatives from WhatsApp when it cannot.'

  static override examples = [
    '<%= config.bin %> profile username check --connection connection_123 --username example',
  ]

  static override flags = {
    connection: Flags.string({
      description: 'Messaging connection ID.',
      required: true,
    }),
    username: Flags.string({
      description: 'Username of 3 through 35 characters.',
      required: true,
    }),
  }

  async run(): Promise<void> {
    const {flags} = await this.parse(ProfileUsernameCheck)
    const result = await checkProfileUsername(
      await this.messagingClient(flags, {serverApiKeyOnly: 'Profile'}),
      flags.connection,
      flags.username,
    )
    this.writeValue(
      result,
      renderUsernameAvailability(flags.username, result.data),
      flags,
    )
  }
}
