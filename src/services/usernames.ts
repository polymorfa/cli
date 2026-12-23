import {
  PolymorfaAuthorizationError,
  PolymorfaConfigurationError,
  type MessagingClient,
  type ResponseMetadata,
} from '@polymorfa/sdk'

import {
  ProfileUsernameResource,
  type ProfileUsername,
  type UsernameAvailability,
  type UsernameChange,
} from '../sdk/profile-username.js'

export interface UsernameResult<T> {
  readonly data: T
  readonly metadata: {
    readonly apiVersion?: string
    readonly attempts: number
    readonly requestId?: string
    readonly status: number
  }
}

/** Accepts a username with or without its leading `@`. */
export function parseUsername(value: string): string {
  const username = value.startsWith('@') ? value.slice(1) : value
  if (username.length < 3 || username.length > 35) {
    throw new PolymorfaConfigurationError(
      'Username must contain 3 through 35 characters.',
      'username',
    )
  }
  return username
}

export function validateUsernameKey(key: string): string {
  // WhatsApp never uppercases a key, so a lowercase one is refused, not fixed.
  if (!/^(?:[0-9]{4}|[A-Z0-9]{6})$/.test(key)) {
    throw new PolymorfaConfigurationError(
      'Username key must be 4 digits, or 6 uppercase letters and digits.',
      'usernameKey',
    )
  }
  return key
}

export async function viewProfileUsername(
  client: MessagingClient,
  connection: string,
): Promise<UsernameResult<ProfileUsername>> {
  const {data, metadata} = await explained(resource(client).get(connection))
  return result(data.data, metadata)
}

export async function checkProfileUsername(
  client: MessagingClient,
  connection: string,
  username: string,
): Promise<UsernameResult<UsernameAvailability>> {
  const {data, metadata} = await explained(
    resource(client).check(connection, parseUsername(username)),
  )
  return result(data.data, metadata)
}

export async function setProfileUsername(
  client: MessagingClient,
  connection: string,
  username: string,
): Promise<UsernameResult<UsernameChange>> {
  const {data, metadata} = await explained(
    resource(client).set(connection, parseUsername(username)),
  )
  return result(data, metadata)
}

export async function deleteProfileUsername(
  client: MessagingClient,
  connection: string,
): Promise<UsernameResult<UsernameChange>> {
  const {data, metadata} = await explained(resource(client).delete(connection))
  return result(data, metadata)
}

export async function setProfileUsernameKey(
  client: MessagingClient,
  connection: string,
  key: string,
): Promise<UsernameResult<UsernameChange>> {
  const {data, metadata} = await explained(
    resource(client).setKey(connection, validateUsernameKey(key)),
  )
  return result(data, metadata)
}

export async function deleteProfileUsernameKey(
  client: MessagingClient,
  connection: string,
): Promise<UsernameResult<UsernameChange>> {
  const {data, metadata} = await explained(
    resource(client).deleteKey(connection),
  )
  return result(data, metadata)
}

/**
 * The API answers `permission_denied` both for a missing permission and when
 * usernames are off for the team, so the message names both causes.
 */
export async function explained<T>(request: Promise<T>): Promise<T> {
  try {
    return await request
  } catch (error) {
    if (
      !(error instanceof PolymorfaAuthorizationError) ||
      error.code !== 'permission_denied'
    )
      throw error
    throw new PolymorfaAuthorizationError(
      `${error.message} WhatsApp usernames may not be available to your team, or the credential lacks permission.`,
      {
        cause: error,
        code: error.code,
        ...(error.status === undefined ? {} : {status: error.status}),
        ...(error.requestId === undefined ? {} : {requestId: error.requestId}),
        ...(error.requestLogUrl === undefined
          ? {}
          : {requestLogUrl: error.requestLogUrl}),
        ...(error.docUrl === undefined ? {} : {docUrl: error.docUrl}),
        ...(error.metadata === undefined ? {} : {metadata: error.metadata}),
      },
    )
  }
}

export function renderProfileUsername(username: ProfileUsername): string {
  if (username.username === null) return 'This Connection has no username.'
  return [
    `Username\t${username.username}`,
    ...(username.state === null ? [] : [`State\t${username.state}`]),
    `Protected by a key\t${username.hasKey ? 'yes' : 'no'}`,
  ].join('\n')
}

export function renderUsernameAvailability(
  username: string,
  availability: UsernameAvailability,
): string {
  const name = parseUsername(username)
  if (availability.available) return `${name} is available.`
  return availability.suggestions.length === 0
    ? `${name} is not available. WhatsApp suggested no alternatives.`
    : [
        `${name} is not available. WhatsApp suggests:`,
        ...availability.suggestions,
      ].join('\n')
}

function resource(client: MessagingClient): ProfileUsernameResource {
  return new ProfileUsernameResource(client.raw)
}

function result<T>(data: T, metadata: ResponseMetadata): UsernameResult<T> {
  return {
    data,
    metadata: {
      attempts: metadata.attempts,
      status: metadata.status,
      ...(metadata.apiVersion === undefined
        ? {}
        : {apiVersion: metadata.apiVersion}),
      ...(metadata.requestId === undefined
        ? {}
        : {requestId: metadata.requestId}),
    },
  }
}
