import {createHash, randomBytes} from 'node:crypto'
import {constants} from 'node:fs'
import {access, lstat, open, rename, unlink} from 'node:fs/promises'
import {basename, dirname, join} from 'node:path'
import {z} from 'zod'

import {CliConditionError} from '../errors/conditions.js'
import {prepareSecretFile} from '../security/secret-file.js'

export const DEFAULT_SANDBOX_PLATFORM_URL = 'https://eu.platform.polymorfa.com'
export const DEFAULT_CONSOLE_ORIGIN = 'https://www.polymorfa.com'
export const SANDBOX_REGIONS = ['eu', 'br'] as const
export type SandboxRegion = (typeof SANDBOX_REGIONS)[number]

const CLAIM_TOKEN_RE = /^[A-Za-z0-9_-]{16,128}$/

const ChallengeSchema = z.object({
  data: z.object({
    algorithm: z.literal('sha256'),
    challengeId: z.string().min(1),
    difficulty: z.number().int().min(1).max(32),
    expiresAt: z.string().min(1),
    nonce: z.string().min(1),
  }),
})

const SandboxConnectionSchema = z.object({
  connectionId: z.string().min(1),
  id: z.string().min(1),
  method: z.literal('linked_device'),
  name: z.string().min(1),
  phone: z.string().min(1),
  role: z.enum(['sender', 'recipient']),
  status: z.string().min(1),
  testMode: z.literal(true),
})

const CreateResponseSchema = z.object({
  data: z.object({
    apiKey: z.string().startsWith('pmfa_sbx_'),
    channel: z.literal('whatsapp'),
    claimToken: z.string().min(16),
    claimUrl: z.string().url(),
    connections: z.array(SandboxConnectionSchema),
    endpoints: z.object({
      messagingBaseUrl: z.string().url(),
      platformBaseUrl: z.string().url(),
    }),
    env: z.record(z.string(), z.string()),
    expiresAt: z.string().min(1),
    keyPrefix: z.literal('pmfa_sbx_'),
    limits: z.object({
      maxMessageBodyBytes: z.number().int().positive(),
      maxTotalMessages: z.number().int().positive(),
      messagesPerMinute: z.number().int().positive(),
      requestsPerMinute: z.number().int().positive(),
      webhooks: z.literal('cli_listen_only'),
    }),
    projectId: z.string().min(1),
    region: z.enum(SANDBOX_REGIONS),
    sandboxId: z.string().min(1),
    verification: z.object({
      listenCommand: z.string().min(1),
      sendMessageUrl: z.string().url(),
      simulateInboundUrl: z.string().url(),
    }),
  }),
})

const PreviewResponseSchema = z.object({
  data: z.object({
    channel: z.literal('whatsapp'),
    claimedAt: z.string().nullable(),
    connectionCount: z.number().int().nonnegative(),
    connections: z.array(
      z.object({
        connectionId: z.string().min(1),
        name: z.string().min(1),
        phone: z.string(),
      }),
    ),
    createdAt: z.string().min(1),
    expiresAt: z.string().min(1),
    projectId: z.string().min(1),
    projectName: z.string().min(1),
    region: z.enum(SANDBOX_REGIONS),
    sandboxId: z.string().min(1),
    status: z.enum(['unclaimed', 'claimed', 'expired']),
  }),
})

export type SandboxCreateResult = z.infer<typeof CreateResponseSchema>['data']
export type SandboxPreviewResult = z.infer<typeof PreviewResponseSchema>['data']

export function countLeadingZeroBits(bytes: Uint8Array): number {
  let bits = 0
  for (let i = 0; i < bytes.length; i += 1) {
    const byte = bytes[i]!
    if (byte === 0) {
      bits += 8
      continue
    }
    bits += Math.clz32(byte) - 24
    break
  }
  return bits
}

export function solveSandboxPow(
  nonce: string,
  difficulty: number,
  maxIterations = 25_000_000,
): string {
  for (let attempt = 0; attempt < maxIterations; attempt += 1) {
    const solution = attempt.toString(36)
    const digest = createHash('sha256').update(`${nonce}:${solution}`).digest()
    if (countLeadingZeroBits(digest) >= difficulty) {
      return solution
    }
  }
  throw new Error(
    `Could not solve sandbox Proof-of-Work challenge (difficulty ${difficulty}) within ${maxIterations} iterations.`,
  )
}

export function resolveSandboxPlatformUrl(
  explicitUrl: string | undefined,
  env: Readonly<Record<string, string | undefined>>,
): string {
  const candidate =
    nonEmpty(explicitUrl) ??
    nonEmpty(env.POLYMORFA_PLATFORM_URL) ??
    nonEmpty(env.POLYMORFA_BASE_URL) ??
    DEFAULT_SANDBOX_PLATFORM_URL
  return candidate.replace(/\/+$/, '')
}

export function extractClaimToken(tokenOrUrl: string): {
  readonly claimToken: string
  readonly consoleOrigin: string
} {
  const trimmed = tokenOrUrl.trim()
  if (CLAIM_TOKEN_RE.test(trimmed)) {
    return {
      claimToken: trimmed,
      consoleOrigin: DEFAULT_CONSOLE_ORIGIN,
    }
  }
  let parsed: URL
  try {
    parsed = new URL(trimmed)
  } catch {
    throw new CliConditionError(
      'action_required',
      'Pass a valid sandbox claim token or claim URL (https://www.polymorfa.com/claim/<token>).',
    )
  }
  const match = /^\/claim\/([^/]+)\/?$/.exec(parsed.pathname)
  const decoded = match ? decodeURIComponent(match[1]!) : ''
  if (!CLAIM_TOKEN_RE.test(decoded)) {
    throw new CliConditionError(
      'action_required',
      'Could not find a valid claim token in the provided URL.',
    )
  }
  return {
    claimToken: decoded,
    consoleOrigin: parsed.origin,
  }
}

export async function createClaimableSandbox(input: {
  readonly fetchImpl?: typeof fetch
  readonly name?: string | undefined
  readonly platformBaseUrl: string
  readonly region: SandboxRegion
  readonly timeoutMs?: number | undefined
}): Promise<SandboxCreateResult> {
  const fetcher = input.fetchImpl ?? fetch
  const baseUrl = input.platformBaseUrl.replace(/\/+$/, '')

  const challengeRes = await fetchWithTimeout(
    fetcher,
    `${baseUrl}/public/sandbox/challenge`,
    {
      headers: {accept: 'application/json'},
      method: 'POST',
    },
    input.timeoutMs,
  )
  await assertOkJson(challengeRes, 'Could not request sandbox challenge')
  const challenge = ChallengeSchema.parse(await challengeRes.json()).data

  const solution = solveSandboxPow(challenge.nonce, challenge.difficulty)

  const createRes = await fetchWithTimeout(
    fetcher,
    `${baseUrl}/public/sandbox`,
    {
      body: JSON.stringify({
        challengeId: challenge.challengeId,
        region: input.region,
        solution,
        ...(input.name === undefined ? {} : {name: input.name}),
      }),
      headers: {
        accept: 'application/json',
        'content-type': 'application/json',
      },
      method: 'POST',
    },
    input.timeoutMs,
  )
  await assertOkJson(createRes, 'Could not create sandbox')
  return CreateResponseSchema.parse(await createRes.json()).data
}

export async function previewClaimableSandbox(input: {
  readonly fetchImpl?: typeof fetch
  readonly platformBaseUrl: string
  readonly timeoutMs?: number | undefined
  readonly tokenOrUrl: string
}): Promise<{
  readonly claimToken: string
  readonly claimUrl: string
  readonly preview: SandboxPreviewResult
}> {
  const fetcher = input.fetchImpl ?? fetch
  const baseUrl = input.platformBaseUrl.replace(/\/+$/, '')
  const {claimToken, consoleOrigin} = extractClaimToken(input.tokenOrUrl)

  const res = await fetchWithTimeout(
    fetcher,
    `${baseUrl}/public/sandbox/claim/${encodeURIComponent(claimToken)}`,
    {
      headers: {accept: 'application/json'},
      method: 'GET',
    },
    input.timeoutMs,
  )
  await assertOkJson(res, 'Could not inspect sandbox claim link')
  const preview = PreviewResponseSchema.parse(await res.json()).data
  return {
    claimToken,
    claimUrl: `${consoleOrigin.replace(/\/+$/, '')}/claim/${encodeURIComponent(claimToken)}`,
    preview,
  }
}

export function formatSandboxEnvFile(
  env: Readonly<Record<string, string>>,
): string {
  return Object.entries(env)
    .map(([key, value]) => `${key}=${formatEnvValue(value)}`)
    .join('\n')
}

export interface PreparedSandboxEnvFile {
  readonly path: string
  write(env: Readonly<Record<string, string>>): Promise<string>
}

export async function prepareSandboxEnvFile(
  filePath: string,
  options: {readonly force?: boolean} = {},
): Promise<PreparedSandboxEnvFile> {
  if (options.force !== true) {
    const file = await prepareSecretFile(filePath)
    return {
      path: file.path,
      async write(env) {
        await file.write(formatSandboxEnvFile(env))
        return file.path
      },
    }
  }

  const parent = dirname(filePath)
  const parentStats = await lstat(parent)
  if (!parentStats.isDirectory() || parentStats.isSymbolicLink()) {
    throw new Error('The env output parent must be a regular directory.')
  }
  await access(parent, constants.W_OK)

  return {
    path: filePath,
    async write(env) {
      const contents = formatSandboxEnvFile(env)
      const temporary = join(
        parent,
        `.${basename(filePath)}.${process.pid}.${randomBytes(8).toString('hex')}.tmp`,
      )
      const handle = await open(
        temporary,
        constants.O_CREAT | constants.O_EXCL | constants.O_WRONLY,
        0o600,
      )
      try {
        await handle.writeFile(`${contents}\n`, 'utf8')
        await handle.sync()
        await handle.close()
        await rename(temporary, filePath)
        return filePath
      } catch (error) {
        await handle.close().catch(() => {})
        await unlink(temporary).catch(() => {})
        throw error
      }
    },
  }
}

export async function writeSandboxEnvFile(
  filePath: string,
  env: Readonly<Record<string, string>>,
  options: {readonly force?: boolean} = {},
): Promise<string> {
  const prepared = await prepareSandboxEnvFile(filePath, options)
  return prepared.write(env)
}

function formatEnvValue(value: string): string {
  if (/^[A-Za-z0-9_./:+@-]+$/.test(value)) return value
  return JSON.stringify(value)
}

async function fetchWithTimeout(
  fetcher: typeof fetch,
  url: string,
  init: RequestInit,
  timeoutMs?: number,
): Promise<Response> {
  const signal =
    timeoutMs === undefined ? undefined : AbortSignal.timeout(timeoutMs)
  return fetcher(url, signal === undefined ? init : {...init, signal})
}

async function assertOkJson(
  response: Response,
  fallbackMessage: string,
): Promise<void> {
  if (response.ok) return
  let code: string | undefined
  let message: string | undefined
  try {
    const body = (await response.json()) as {
      error?: {code?: string; message?: string}
    }
    code = body.error?.code
    message = body.error?.message
  } catch {
    // non-JSON error body
  }
  const retryAfter = response.headers.get('retry-after')
  const suffix = retryAfter ? ` (retry after ${retryAfter}s)` : ''
  const detail = message ?? `${fallbackMessage} (HTTP ${response.status})`
  const label = code ? `${code}: ${detail}${suffix}` : `${detail}${suffix}`
  throw new CliConditionError('action_required', label)
}

function nonEmpty(value: string | undefined): string | undefined {
  const trimmed = value?.trim()
  return trimmed === undefined || trimmed.length === 0 ? undefined : trimmed
}
