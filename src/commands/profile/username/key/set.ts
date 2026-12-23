import {Flags} from '@oclif/core'

import {BaseCommand} from '../../../../base-command.js'
import {readUsernameKey} from '../../../../input/username-key.js'
import {setProfileUsernameKey} from '../../../../services/usernames.js'

export default class ProfileUsernameKeySet extends BaseCommand {
  static override description =
    'Set the key people need to find the connected account by username: 4 digits, or 6 uppercase letters and digits. The key is read from the environment variable named by --key-env or from standard input, never from an argument. It cannot be read back, so keep your own copy.'

  static override examples = [
    'printf \'%s\' "$KEY" | <%= config.bin %> profile username key set --connection connection_123',
    '<%= config.bin %> profile username key set --connection connection_123 --key-env USERNAME_KEY',
  ]

  static override flags = {
    connection: Flags.string({
      description: 'Messaging connection ID.',
      required: true,
    }),
    'key-env': Flags.string({
      description:
        'Read the key from this environment variable instead of standard input.',
    }),
  }

  async run(): Promise<void> {
    const {flags} = await this.parse(ProfileUsernameKeySet)
    const key = await readUsernameKey({
      env: process.env,
      envFlag: '--key-env',
      name: flags['key-env'],
      stdin: process.stdin,
    })
    this.registerSecret(key)
    const result = await setProfileUsernameKey(
      await this.messagingClient(flags, {serverApiKeyOnly: 'Profile'}),
      flags.connection,
      key,
    )
    this.writeValue(result, 'Updated username key.', flags)
  }
}
