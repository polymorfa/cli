import type {ApiResponse, RawClient, RequestOptions} from '@polymorfa/sdk'

// Temporary contract adapter. Replace it with the username methods on the SDK's
// `profile` resource after an @polymorfa/sdk release that has them.

export interface ProfileUsername {
  readonly username: string | null
  /** Reported by WhatsApp, such as `ACTIVE` or `RESERVED`. */
  readonly state: string | null
  /** Whether a key protects the username. The API never returns the key. */
  readonly hasKey: boolean
}

export interface UsernameAvailability {
  readonly available: boolean
  readonly suggestions: readonly string[]
}

export interface UsernameChange {
  readonly success: boolean
  readonly message?: string
}

interface DataEnvelope<T> {
  readonly data: T
}

/** WhatsApp limits username and key changes, so no write is retried. */
export class ProfileUsernameResource {
  constructor(private readonly transport: RawClient) {}

  get(
    connection: string,
    options: RequestOptions = {},
  ): Promise<ApiResponse<DataEnvelope<ProfileUsername>>> {
    return this.transport.request({
      method: 'GET',
      path: usernamePath(connection),
      ...options,
    })
  }

  check(
    connection: string,
    username: string,
    options: RequestOptions = {},
  ): Promise<ApiResponse<DataEnvelope<UsernameAvailability>>> {
    return this.transport.request({
      method: 'GET',
      path: `${usernamePath(connection)}/availability`,
      query: {username},
      ...options,
    })
  }

  set(
    connection: string,
    username: string,
    options: RequestOptions = {},
  ): Promise<ApiResponse<UsernameChange>> {
    return this.transport.request({
      method: 'PUT',
      path: usernamePath(connection),
      body: {username},
      ...options,
      maxNetworkRetries: 0,
    })
  }

  delete(
    connection: string,
    options: RequestOptions = {},
  ): Promise<ApiResponse<UsernameChange>> {
    return this.transport.request({
      method: 'DELETE',
      path: usernamePath(connection),
      ...options,
      maxNetworkRetries: 0,
    })
  }

  setKey(
    connection: string,
    key: string,
    options: RequestOptions = {},
  ): Promise<ApiResponse<UsernameChange>> {
    return this.transport.request({
      method: 'PUT',
      path: `${usernamePath(connection)}/key`,
      body: {key},
      ...options,
      maxNetworkRetries: 0,
    })
  }

  deleteKey(
    connection: string,
    options: RequestOptions = {},
  ): Promise<ApiResponse<UsernameChange>> {
    return this.transport.request({
      method: 'DELETE',
      path: `${usernamePath(connection)}/key`,
      ...options,
      maxNetworkRetries: 0,
    })
  }
}

function usernamePath(connection: string): string {
  return `/messaging/${encodeURIComponent(connection)}/profile/username`
}
