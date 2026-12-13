import {
  PolymorfaConfigurationError,
  PolymorfaServerError,
  PolymorfaValidationError,
  type Client as PlatformClient,
  type CreateSipTrunkInput,
  type RequestOptions,
  type ResponseMetadata,
  type SipTrunk,
  type SipTrunkCreated,
  type SipTrunkCredentials,
  type SipEndpoint,
  type SipEndpointTransport,
  type SipTrunkDeleted,
} from '@polymorfa/sdk'

export interface SipTrunkResult<T> {
  readonly data: T
  readonly metadata: {
    readonly apiVersion?: string
    readonly attempts: number
    readonly requestId?: string
    readonly status: number
  }
}

export function requireSipTrunkProject(projectId?: string): string {
  if (projectId === undefined || projectId.trim().length === 0) {
    throw new PolymorfaConfigurationError(
      'Provide --project with the project ID that owns the SIP trunks.',
      'project',
    )
  }
  return projectId.trim()
}

export async function listSipTrunks(
  client: PlatformClient,
  projectId: string,
): Promise<SipTrunkResult<readonly SipTrunk[]>> {
  const response = await client.sipTrunks.list(projectId)
  return result(response.data, response.metadata)
}

export async function viewSipTrunk(
  client: PlatformClient,
  trunkId: string,
): Promise<SipTrunkResult<SipTrunk>> {
  const response = await client.sipTrunks.retrieve(validateTrunkId(trunkId))
  return result(response.data, response.metadata)
}

export async function createSipTrunk(
  client: PlatformClient,
  projectId: string,
  input: unknown,
): Promise<SipTrunkResult<SipTrunkCreated>> {
  const body = objectInput(input, 'SIP trunk')
  if ('projectId' in body) {
    throw new PolymorfaValidationError(
      'SIP trunk input must not contain projectId; use --project.',
      {code: 'invalid_sip_trunk_input'},
    )
  }
  if (typeof body.name !== 'string' || typeof body.direction !== 'string') {
    throw new PolymorfaValidationError(
      'SIP trunk input must contain name and direction.',
      {code: 'invalid_sip_trunk_input'},
    )
  }
  const response = await client.sipTrunks.create(
    projectId,
    body as unknown as CreateSipTrunkInput,
  )
  return result(response.data, response.metadata)
}

export interface SipTrunkUpdateFlags {
  readonly enabled?: boolean
  readonly expectedRevision?: number
}

export async function updateSipTrunk(
  client: PlatformClient,
  trunkId: string,
  input: unknown,
  flags: SipTrunkUpdateFlags,
): Promise<SipTrunkResult<SipTrunk>> {
  const body = input === undefined ? {} : objectInput(input, 'SIP trunk update')
  const merged: Record<string, unknown> = {
    ...body,
    ...(flags.enabled === undefined ? {} : {enabled: flags.enabled}),
    ...(flags.expectedRevision === undefined
      ? {}
      : {expectedRevision: flags.expectedRevision}),
  }
  if (Object.keys(merged).every((key) => key === 'expectedRevision')) {
    throw new PolymorfaConfigurationError(
      'Provide --input, --enable, or --disable with the change to make.',
      'input',
    )
  }
  const response = await client.sipTrunks.update(
    validateTrunkId(trunkId),
    merged,
  )
  return result(response.data, response.metadata)
}

export async function deleteSipTrunk(
  client: PlatformClient,
  trunkId: string,
): Promise<SipTrunkResult<SipTrunkDeleted>> {
  const response = await client.sipTrunks.delete(validateTrunkId(trunkId))
  return result(response.data, response.metadata)
}

export async function rotateSipTrunkCredentials(
  client: PlatformClient,
  trunkId: string,
): Promise<SipTrunkResult<SipTrunkCredentials>> {
  const response = await client.sipTrunks.rotateCredentials(
    validateTrunkId(trunkId),
  )
  return result(response.data, response.metadata)
}

export type {
  SipEndpoint,
  SipEndpointHosted,
  SipEndpointNotHosted,
  SipEndpointRtp,
  SipEndpointTransport,
} from '@polymorfa/sdk'

export type SipEndpointTransportName = SipEndpointTransport['transport']

/** The Connection regions that have their own SIP address. */
export type SipEndpointRegion = 'eu' | 'br'

/**
 * The SIP address of each Connection region, from `GET /platform/sip/endpoint`.
 * `eu` serves Connections assigned to the EU region and `br` Connections
 * assigned to the Brazil region. Each region is `hosted` or `sip_not_hosted`
 * on its own.
 */
export interface SipRegionalEndpoints {
  readonly eu: SipEndpoint
  readonly br: SipEndpoint
}

/** Human output lists the regions in this order, under these headings. */
const SIP_ENDPOINT_REGIONS: readonly {
  readonly key: SipEndpointRegion
  readonly label: string
}[] = [
  {key: 'eu', label: 'EU'},
  {key: 'br', label: 'Brazil'},
]

/**
 * The SIP addresses of the environment's Connection regions. `sip_not_hosted`
 * is a normal answer for a region, not a failure. The whole response is
 * checked before it is rendered, so one malformed region fails the lookup
 * instead of printing a partial address.
 */
export async function getSipEndpoints(
  client: PlatformClient,
  options: RequestOptions = {},
): Promise<SipTrunkResult<SipRegionalEndpoints>> {
  // The pinned SDK still types this response as one address, so the CLI
  // decodes the regional shape itself.
  const response = await client.sipTrunks.endpoint(options)
  const data: unknown = response.data
  return result(
    decodeSipRegionalEndpoints(data, response.metadata),
    response.metadata,
  )
}

/**
 * The SIP addresses to print next to new inbound credentials. A failure here
 * must never hide a password that can be shown only once, so it yields
 * undefined instead of throwing.
 */
export async function trySipEndpoints(
  client: PlatformClient,
): Promise<SipRegionalEndpoints | undefined> {
  try {
    return (
      await getSipEndpoints(client, {
        maxNetworkRetries: 0,
        signal: AbortSignal.timeout(SIP_ENDPOINT_APPENDIX_TIMEOUT_MS),
      })
    ).data
  } catch {
    return undefined
  }
}

/** The appendix is optional, so its lookup never keeps the command waiting long. */
const SIP_ENDPOINT_APPENDIX_TIMEOUT_MS = 5_000

// ── Rendering ──────────────────────────────────────────────────────────────

export function renderSipTrunks(trunks: readonly SipTrunk[]): string {
  if (trunks.length === 0) return 'No SIP trunks found.'
  return trunks
    .map((trunk) =>
      [
        trunk.id,
        trunk.name,
        trunk.direction,
        trunk.enabled ? 'enabled' : 'disabled',
        trunk.outbound?.targetUri ?? '-',
      ].join('\t'),
    )
    .join('\n')
}

export function renderSipTrunk(trunk: SipTrunk): string {
  const lines = [
    `Trunk\t${trunk.id}`,
    `Name\t${trunk.name}`,
    `Project\t${trunk.projectId}`,
    `Direction\t${trunk.direction}`,
    `Enabled\t${yesNo(trunk.enabled)}`,
    `Codecs\t${trunk.codecs.join(', ')}`,
    `Max calls\t${trunk.maxConcurrentCalls}`,
    `Revision\t${trunk.revision}`,
  ]
  if (trunk.outbound !== null) {
    lines.push(
      `Target URI\t${trunk.outbound.targetUri}`,
      `Transport\t${trunk.outbound.transport}`,
      `Auth username\t${trunk.outbound.authUsername ?? '-'}`,
      `Password stored\t${yesNo(trunk.outbound.hasPassword)}`,
      `From user\t${trunk.outbound.fromUser ?? 'caller identity (automatic)'}`,
    )
  }
  if (trunk.inbound !== null) {
    lines.push(
      `Inbound username\t${trunk.inbound.username}`,
      `Realm\t${trunk.inbound.realm}`,
      `Calling connection\t${trunk.inbound.connection ?? 'not set (calls refused)'}`,
      `Allowed addresses\t${trunk.inbound.allowedAddresses.join(', ')}`,
      `Allowed destinations\t${
        trunk.inbound.allowedDestinations.length === 0
          ? 'any'
          : trunk.inbound.allowedDestinations.join(', ')
      }`,
    )
  }
  lines.push(`Updated\t${trunk.updatedAt}`)
  return lines.join('\n')
}

export function renderSipTrunkCreated(created: SipTrunkCreated): string {
  const trunk = renderSipTrunk(created.trunk)
  return created.inboundCredentials === undefined
    ? trunk
    : `${trunk}\n\n${renderSipTrunkCredentials(created.inboundCredentials)}`
}

export function renderSipTrunkCredentials(
  credentials: SipTrunkCredentials,
): string {
  return [
    `Username\t${credentials.username}`,
    `Password\t${credentials.password}`,
    `Realm\t${credentials.realm}`,
    'Store the password now; it cannot be shown again.',
  ].join('\n')
}

export function renderSipEndpoint(endpoint: SipEndpoint): string {
  if (endpoint.status !== 'hosted') {
    return 'This region has no SIP address.'
  }
  const lines = [`Host\t${endpoint.host}`]
  for (const transport of endpoint.transports) {
    lines.push(
      `Transport\t${transport.transport.toUpperCase()} ${transport.port}, SRTP ${
        transport.srtp === 'required' ? 'required' : 'not supported'
      }`,
    )
  }
  lines.push(
    `RTP\t${endpoint.rtp.protocol.toUpperCase()} ${endpoint.rtp.portMin}-${endpoint.rtp.portMax}`,
  )
  lines.push(
    `Allow SIP and RTP in both directions between your PBX and the addresses ${endpoint.host} resolves to.`,
  )
  return lines.join('\n')
}

/** One block per region, EU first, each under its own heading. */
export function renderSipEndpoints(endpoints: SipRegionalEndpoints): string {
  return [
    'Use the entry for the region of the Connection the trunk calls through.',
    ...SIP_ENDPOINT_REGIONS.map(
      ({key, label}) => `${label}\n${renderSipEndpoint(endpoints[key])}`,
    ),
  ].join('\n\n')
}

/**
 * Human output that follows one-time credentials: a blank line and the SIP
 * addresses the PBX sends calls to. Commands print the credentials first and
 * only then look the addresses up, so a slow or interrupted lookup can never
 * cost the only copy of a password.
 */
export function sipEndpointAppendix(endpoints: SipRegionalEndpoints): string {
  return `\nSIP addresses\n${renderSipEndpoints(endpoints)}\n`
}

export function renderSipTrunkDeleted(deleted: SipTrunkDeleted): string {
  return `Deleted SIP trunk ${deleted.id}.`
}

// ── Helpers ────────────────────────────────────────────────────────────────

function validateTrunkId(trunkId: string): string {
  const trimmed = trunkId.trim()
  if (
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
      trimmed,
    )
  ) {
    throw new PolymorfaConfigurationError(
      'SIP trunk ID must be a UUID.',
      'trunk',
    )
  }
  return trimmed
}

const SIP_TRANSPORTS: ReadonlySet<string> = new Set(['udp', 'tcp', 'tls'])

function decodeSipRegionalEndpoints(
  data: unknown,
  metadata: ResponseMetadata,
): SipRegionalEndpoints {
  if (isSipRegionalEndpoints(data)) return data
  throw new PolymorfaServerError(
    'The Polymorfa API returned an invalid SIP address response.',
    {
      code: 'invalid_response',
      details: data,
      metadata,
      status: metadata.status,
      ...(metadata.requestId === undefined
        ? {}
        : {requestId: metadata.requestId}),
    },
  )
}

function isSipRegionalEndpoints(value: unknown): value is SipRegionalEndpoints {
  return (
    isRecord(value) &&
    SIP_ENDPOINT_REGIONS.every(({key}) => isSipEndpoint(value[key]))
  )
}

function isSipEndpoint(value: unknown): value is SipEndpoint {
  if (!isRecord(value) || !Array.isArray(value.transports)) return false
  if (value.status === 'sip_not_hosted') {
    return (
      value.host === null && value.rtp === null && value.transports.length === 0
    )
  }
  if (value.status !== 'hosted') return false
  if (typeof value.host !== 'string' || value.host.length === 0) return false
  const rtp = value.rtp
  if (
    !isRecord(rtp) ||
    rtp.protocol !== 'udp' ||
    !isPort(rtp.portMin) ||
    !isPort(rtp.portMax) ||
    rtp.portMin > rtp.portMax
  ) {
    return false
  }
  if (value.transports.length === 0) return false
  return value.transports.every(
    (transport) =>
      isRecord(transport) &&
      typeof transport.transport === 'string' &&
      SIP_TRANSPORTS.has(transport.transport) &&
      isPort(transport.port) &&
      (transport.srtp === 'required' || transport.srtp === 'not_supported'),
  )
}

function isPort(value: unknown): value is number {
  return (
    Number.isInteger(value) &&
    (value as number) > 0 &&
    (value as number) <= 65535
  )
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function objectInput(input: unknown, label: string): Record<string, unknown> {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) {
    throw new PolymorfaValidationError(
      `${label} input must contain one JSON object.`,
      {code: 'invalid_sip_trunk_input'},
    )
  }
  return input as Record<string, unknown>
}

function yesNo(value: boolean): string {
  return value ? 'yes' : 'no'
}

function result<T>(data: T, metadata: ResponseMetadata): SipTrunkResult<T> {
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
