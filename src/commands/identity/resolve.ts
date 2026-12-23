import {Flags} from '@oclif/core'
import {PolymorfaConfigurationError} from '@polymorfa/sdk'

import {BaseCommand} from '../../base-command.js'
import {
  usernameKeyFlags,
  type UsernameKeyFlagValues,
} from '../../input/username-key.js'
import {
  renderResolvedIdentity,
  resolveIdentity,
} from '../../services/connection-identities.js'

const IDENTITY_FLAGS = ['phone-number', 'id', 'username']

export default class IdentityResolve extends BaseCommand {
  static override description =
    'Resolve one phone number, user ID, or username.'

  static override examples = [
    '<%= config.bin %> identity resolve --connection connection_123 --phone-number +15551234567',
    'printf \'%s\' "$KEY" | <%= config.bin %> identity resolve --connection connection_123 --username example --username-key-stdin',
  ]

  static override flags = {
    id: Flags.string({
      description: 'Opaque Polymorfa user ID.',
      exclusive: IDENTITY_FLAGS.filter((name) => name !== 'id'),
    }),
    'phone-number': Flags.string({
      description: 'Phone digits with an optional leading plus sign.',
      exclusive: IDENTITY_FLAGS.filter((name) => name !== 'phone-number'),
    }),
    connection: Flags.string({
      description: 'Messaging connection ID.',
      required: true,
    }),
    username: Flags.string({
      description: 'WhatsApp username containing 3 through 35 characters.',
      exclusive: IDENTITY_FLAGS.filter((name) => name !== 'username'),
    }),
    'username-key': Flags.string({
      dependsOn: ['username'],
      description:
        'Username key: 4 digits, or 6 uppercase letters and digits. An argument stays in shell history; prefer --username-key-stdin or --username-key-env.',
    }),
    ...usernameKeyFlags,
  }

  async run(): Promise<void> {
    const {flags} = await this.parse(IdentityResolve)
    const usernameKey = await this.resolveKey(flags)
    const result = await resolveIdentity(
      await this.messagingClient(flags, {
        serverApiKeyOnly: 'identity resolution',
      }),
      flags.connection,
      {
        ...(flags.id === undefined ? {} : {id: flags.id}),
        ...(flags['phone-number'] === undefined
          ? {}
          : {phoneNumber: flags['phone-number']}),
        ...(flags.username === undefined ? {} : {username: flags.username}),
        ...(usernameKey === undefined ? {} : {usernameKey}),
      },
    )
    this.writeValue(result, renderResolvedIdentity(result.data), flags)
  }

  private async resolveKey(
    flags: UsernameKeyFlagValues & {
      readonly username?: string | undefined
      readonly 'username-key'?: string | undefined
    },
  ): Promise<string | undefined> {
    const argument = flags['username-key']
    if (argument !== undefined) this.registerSecret(argument)
    // Checked here because oclif prints the value of an exclusive flag.
    if (
      argument !== undefined &&
      (flags['username-key-stdin'] === true ||
        flags['username-key-env'] !== undefined)
    ) {
      throw new PolymorfaConfigurationError(
        'Provide only one of --username-key, --username-key-stdin, or --username-key-env.',
        'usernameKey',
      )
    }
    const key = argument ?? (await this.usernameKey(flags))
    if (key !== undefined && flags.username === undefined) {
      throw new PolymorfaConfigurationError(
        'A username key works only with --username.',
        'usernameKey',
      )
    }
    return key
  }
}
