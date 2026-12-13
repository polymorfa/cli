import {
  MESSAGING_REGIONS,
  PolymorfaConfigurationError,
  type ApiHostOptions,
  type MessagingRegion,
} from '@polymorfa/sdk'

/** The two API origins a command may send its credential to. */
export interface ApiHosts {
  /** The region in use, or null when an override replaces the Messaging host. */
  readonly region: MessagingRegion | null
  readonly platform: string
  readonly messaging: string
}

/** Host settings a profile can store. */
export interface ProfileHosts {
  readonly region?: MessagingRegion
  readonly baseUrl?: string
  readonly platformBaseUrl?: string
  readonly messagingBaseUrl?: string
}

export interface ResolveHostsInput {
  readonly env: Readonly<Record<string, string | undefined>>
  /** The selected profile, when its credential is the one in use. */
  readonly profile?: ProfileHosts | undefined
  /** `--region`. */
  readonly region?: string | undefined
}

/**
 * Pick the Platform and Messaging origins for one command. An environment
 * variable beats the profile, a service-specific URL beats `baseUrl`, and
 * `--region` beats `POLYMORFA_REGION`, which beats the profile's region.
 */
export function resolveApiHosts(input: ResolveHostsInput): ApiHosts {
  const {env, profile} = input
  const region =
    apiRegion(input.region, '--region') ??
    apiRegion(env.POLYMORFA_REGION, 'POLYMORFA_REGION') ??
    profile?.region
  const override = (
    ...candidates: readonly (readonly [string, string | undefined])[]
  ) => {
    for (const [name, value] of candidates) {
      const url = nonEmpty(value)
      if (url !== undefined) return apiOrigin(url, name)
    }
    return undefined
  }
  const platform = override(
    ['POLYMORFA_PLATFORM_BASE_URL', env.POLYMORFA_PLATFORM_BASE_URL],
    ['POLYMORFA_BASE_URL', env.POLYMORFA_BASE_URL],
    ['Profile platformBaseUrl', profile?.platformBaseUrl],
    ['Profile baseUrl', profile?.baseUrl],
  )
  const messaging = override(
    ['POLYMORFA_MESSAGING_BASE_URL', env.POLYMORFA_MESSAGING_BASE_URL],
    ['POLYMORFA_BASE_URL', env.POLYMORFA_BASE_URL],
    ['Profile messagingBaseUrl', profile?.messagingBaseUrl],
    ['Profile baseUrl', profile?.baseUrl],
  )
  return {
    region: messaging === undefined ? (region ?? 'eu') : null,
    platform: platform ?? 'https://eu.platform.polymorfa.com',
    messaging: messaging ?? `https://${region ?? 'eu'}.messaging.polymorfa.com`,
  }
}

/** Host options for an SDK client. Both origins are always explicit. */
export function sdkHosts(hosts: ApiHosts): ApiHostOptions {
  return {
    platformBaseUrl: hosts.platform,
    messagingBaseUrl: hosts.messaging,
  }
}

export function isRegion(value: unknown): value is MessagingRegion {
  return (MESSAGING_REGIONS as readonly unknown[]).includes(value)
}

export function apiRegion(
  value: string | undefined,
  name: string,
): MessagingRegion | undefined {
  const region = nonEmpty(value)
  if (region === undefined || isRegion(region)) return region
  throw new PolymorfaConfigurationError(
    `${name} must be one of: ${MESSAGING_REGIONS.join(', ')}.`,
    'region',
  )
}

/**
 * Credentials travel to these origins, so they must use HTTPS. HTTP is
 * accepted only for a server on this machine.
 */
function apiOrigin(value: string, name: string): string {
  let url: URL
  try {
    url = new URL(value)
  } catch {
    throw new PolymorfaConfigurationError(
      `${name} must be an absolute HTTP or HTTPS URL.`,
      'baseUrl',
    )
  }
  if (url.username !== '' || url.password !== '') {
    throw new PolymorfaConfigurationError(
      `${name} must not contain credentials.`,
      'baseUrl',
    )
  }
  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && loopback)) {
    throw new PolymorfaConfigurationError(
      `${name} must use HTTPS, or HTTP on a loopback host.`,
      'baseUrl',
    )
  }
  return value.replace(/\/+$/, '')
}

function nonEmpty(value: string | undefined): string | undefined {
  const trimmed = value?.trim()
  return trimmed === undefined || trimmed.length === 0 ? undefined : trimmed
}
