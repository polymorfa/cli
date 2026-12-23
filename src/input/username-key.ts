import {Flags} from '@oclif/core'
import {PolymorfaConfigurationError} from '@polymorfa/sdk'
import type {Readable} from 'node:stream'

import {validateUsernameKey} from '../services/usernames.js'
import {readSecretFromStdin} from './stdin.js'

/** Ways to pass a person's username key. Neither puts it in shell history. */
export const usernameKeyFlags = {
  'username-key-env': Flags.string({
    description:
      "Read the person's username key from this environment variable. Use only with a username.",
    exclusive: ['username-key-stdin'],
  }),
  'username-key-stdin': Flags.boolean({
    description:
      "Read the person's username key from standard input. Use only with a username.",
  }),
}

export interface UsernameKeyFlagValues {
  readonly 'username-key-env'?: string | undefined
  readonly 'username-key-stdin'?: boolean | undefined
}

/** Read a key from the named environment variable, else standard input. */
export async function readUsernameKey(source: {
  readonly env: Readonly<Record<string, string | undefined>>
  readonly envFlag: string
  readonly name?: string | undefined
  readonly stdin: Readable & {readonly isTTY?: boolean}
}): Promise<string> {
  if (source.name !== undefined) {
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(source.name)) {
      throw new PolymorfaConfigurationError(
        `${source.envFlag} must name an environment variable.`,
        'usernameKey',
      )
    }
    const value = source.env[source.name]?.trim()
    if (value === undefined || value.length === 0) {
      throw new PolymorfaConfigurationError(
        `Environment variable ${source.name} is not set.`,
        'usernameKey',
      )
    }
    return validateUsernameKey(value)
  }
  if (source.stdin.isTTY === true) {
    throw new PolymorfaConfigurationError(
      `Pipe the username key on standard input, or name an environment variable with ${source.envFlag}. The key is never typed at a visible prompt.`,
      'usernameKey',
    )
  }
  return validateUsernameKey(await readSecretFromStdin(source.stdin))
}
