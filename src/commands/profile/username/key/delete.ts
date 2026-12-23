import {Flags} from '@oclif/core'

import {BaseCommand} from '../../../../base-command.js'
import {deleteProfileUsernameKey} from '../../../../services/usernames.js'

export default class ProfileUsernameKeyDelete extends BaseCommand {
  static override description =
    'Remove the connected account username key. Anyone with the username can then find the account.'

  static override examples = [
    '<%= config.bin %> profile username key delete --connection connection_123 --yes',
  ]

  static override flags = {
    connection: Flags.string({
      description: 'Messaging connection ID.',
      required: true,
    }),
    yes: Flags.boolean({
      description: 'Confirm username key removal.',
      required: true,
    }),
  }

  async run(): Promise<void> {
    const {flags} = await this.parse(ProfileUsernameKeyDelete)
    const result = await deleteProfileUsernameKey(
      await this.messagingClient(flags, {serverApiKeyOnly: 'Profile'}),
      flags.connection,
    )
    this.writeValue(result, 'Removed username key.', flags)
  }
}
