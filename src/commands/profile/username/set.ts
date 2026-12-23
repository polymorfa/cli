import {Flags} from '@oclif/core'

import {BaseCommand} from '../../../base-command.js'
import {setProfileUsername} from '../../../services/usernames.js'

export default class ProfileUsernameSet extends BaseCommand {
  static override description =
    'Set or change the connected account username. WhatsApp limits how often it can change.'

  static override examples = [
    '<%= config.bin %> profile username set --connection connection_123 --username example',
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
    const {flags} = await this.parse(ProfileUsernameSet)
    const result = await setProfileUsername(
      await this.messagingClient(flags, {serverApiKeyOnly: 'Profile'}),
      flags.connection,
      flags.username,
    )
    this.writeValue(result, 'Updated username.', flags)
  }
}
