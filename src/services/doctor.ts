import {
  Client,
  PolymorfaAuthenticationError,
  PolymorfaAuthorizationError,
  SystemClient,
} from '@polymorfa/sdk'

import type {CredentialStore} from '../config/credentials.js'
import type {ProfileConfig} from '../config/profiles.js'
import {resolveApiHosts, sdkHosts, type ApiHosts} from '../context/hosts.js'
import type {ProfileRepositoryLike} from './auth.js'

export type ProjectLookup = (input: {
  readonly hosts: ApiHosts
  readonly credential: string
  readonly timeoutMs?: number
}) => Promise<unknown>

export type CheckStatus = 'ok' | 'warn' | 'fail' | 'skip'

export interface DoctorCheck {
  readonly detail: string
  readonly name:
    'node' | 'config' | 'keyring' | 'platform' | 'messaging' | 'credential'
  readonly status: CheckStatus
}

export interface DoctorReport {
  readonly checks: readonly DoctorCheck[]
  readonly ok: boolean
}

export interface DoctorDependencies {
  readonly credentials: CredentialStore
  readonly env: Readonly<Record<string, string | undefined>>
  readonly lookup?: ProjectLookup
  readonly nodeVersion?: string
  readonly ping?: (baseUrl: string) => Promise<void>
  readonly profiles: ProfileRepositoryLike & {readonly path?: string}
  readonly profile?: string | undefined
  /** `--region`. */
  readonly region?: string | undefined
  readonly timeoutMs?: number | undefined
}

const MIN_NODE_MAJOR = 22

/** Local and remote health checks. Never prints or returns credential values. */
export async function runDoctor(
  deps: DoctorDependencies,
): Promise<DoctorReport> {
  const checks: DoctorCheck[] = [
    // The standalone program brings its own runtime, so Node.js does not matter.
    process.versions.bun !== undefined && deps.nodeVersion === undefined
      ? {name: 'node', status: 'ok', detail: 'Built in; Node.js is not needed.'}
      : nodeCheck(deps.nodeVersion ?? process.versions.node),
  ]

  let config: ProfileConfig | undefined
  try {
    config = await deps.profiles.load()
    const count = Object.keys(config.profiles).length
    checks.push({
      name: 'config',
      status: 'ok',
      detail: `${count} profile(s)${config.activeProfile === undefined ? ', no active profile' : `, active ${config.activeProfile}`}.`,
    })
  } catch (error) {
    checks.push({name: 'config', status: 'fail', detail: message(error)})
  }

  const envKey = nonEmpty(deps.env.POLYMORFA_API_KEY)
  const envProjectToken = nonEmpty(deps.env.POLYMORFA_PROJECT_TOKEN)
  const envClientToken = nonEmpty(deps.env.POLYMORFA_CLIENT_TOKEN)
  const envCredentialCount = [envKey, envProjectToken, envClientToken].filter(
    (value) => value !== undefined,
  ).length
  const useEnv = nonEmpty(deps.profile) === undefined && envCredentialCount > 0
  const profileName = nonEmpty(deps.profile) ?? config?.activeProfile
  const profile =
    profileName === undefined ? undefined : config?.profiles[profileName]

  // Keyring: read the selected profile's entry, or probe an unused account.
  let credential: string | undefined
  let kind: 'apiKey' | 'projectToken' | 'clientToken' | undefined
  try {
    if (profile !== undefined) {
      const stored = await deps.credentials.get(profile.credential.account)
      checks.push({
        name: 'keyring',
        // An unused profile cannot fail the run when env credentials apply.
        status: stored !== undefined ? 'ok' : useEnv ? 'warn' : 'fail',
        detail:
          stored === undefined
            ? `Keyring is reachable but has no credential for profile ${profileName}. Run polymorfa auth login --with-api-key --profile ${profileName}.`
            : `Keyring is reachable; profile ${profileName} credential is present.`,
      })
      if (!useEnv) {
        credential = stored
        kind = profile.credential.kind
      }
    } else {
      await deps.credentials.get('doctor:probe')
      checks.push({
        name: 'keyring',
        // A stale active profile cannot fail the run when env credentials
        // apply, matching the branch above.
        status: profileName === undefined ? 'ok' : useEnv ? 'warn' : 'fail',
        detail:
          profileName === undefined
            ? 'Keyring is reachable; no profile is selected.'
            : useEnv
              ? `Profile ${profileName} does not exist; the environment credential is in use.`
              : `Profile ${profileName} does not exist.`,
      })
    }
  } catch (error) {
    // An unreachable keyring cannot fail the run when env credentials apply;
    // commands resolve those before ever touching it.
    checks.push({
      name: 'keyring',
      status: useEnv ? 'warn' : 'fail',
      detail: useEnv
        ? `${message(error)} The environment credential is in use, so commands are unaffected.`
        : message(error),
    })
  }
  if (useEnv) {
    credential = envKey ?? envProjectToken ?? envClientToken
    kind =
      envKey !== undefined
        ? 'apiKey'
        : envProjectToken !== undefined
          ? 'projectToken'
          : 'clientToken'
  }

  // Both services are checked: an account command and a message command use
  // different hosts, so one can work while the other does not.
  let hosts: ApiHosts | undefined
  let reachable = false
  try {
    hosts = resolveApiHosts({
      env: deps.env,
      profile: useEnv ? undefined : profile,
      region: deps.region,
    })
  } catch (error) {
    for (const name of ['platform', 'messaging'] as const) {
      checks.push({name, status: 'fail', detail: message(error)})
    }
  }
  if (hosts !== undefined) {
    const {platform, messaging, region} = hosts
    const ping = deps.ping ?? defaultPing(deps.timeoutMs)
    const services = await Promise.all([
      pingCheck('platform', platform, ping),
      pingCheck(
        'messaging',
        messaging,
        ping,
        region === null ? '' : ` (region ${region})`,
      ),
    ])
    checks.push(...services)
    reachable = services[0].status === 'ok'
  }

  checks.push(
    useEnv && envCredentialCount > 1
      ? {
          name: 'credential',
          status: 'fail',
          detail:
            'Environment credentials are ambiguous. Set only one of POLYMORFA_API_KEY, POLYMORFA_PROJECT_TOKEN, or POLYMORFA_CLIENT_TOKEN, or select --profile.',
        }
      : await credentialCheck({
          hosts,
          credential,
          kind,
          lookup: deps.lookup ?? listProjectsPing,
          reachable,
          source: useEnv ? 'environment' : `profile ${profileName ?? '-'}`,
          timeoutMs: deps.timeoutMs,
        }),
  )

  return {
    checks,
    ok: checks.every(
      (check) => check.status !== 'fail' && check.status !== 'skip',
    ),
  }
}

function nodeCheck(version: string): DoctorCheck {
  const major = Number(version.split('.')[0])
  return major >= MIN_NODE_MAJOR
    ? {name: 'node', status: 'ok', detail: `Node.js ${version}.`}
    : {
        name: 'node',
        status: 'fail',
        detail: `Node.js ${version} is below the required ${MIN_NODE_MAJOR}.`,
      }
}

async function pingCheck(
  name: 'platform' | 'messaging',
  origin: string,
  ping: (baseUrl: string) => Promise<void>,
  note = '',
): Promise<DoctorCheck> {
  try {
    await ping(origin)
    return {name, status: 'ok', detail: `${origin}/ping responded${note}.`}
  } catch (error) {
    return {
      name,
      status: 'fail',
      detail: `${origin} is unreachable${note}: ${message(error)}`,
    }
  }
}

async function credentialCheck(input: {
  hosts: ApiHosts | undefined
  credential: string | undefined
  kind: 'apiKey' | 'projectToken' | 'clientToken' | undefined
  lookup: ProjectLookup
  reachable: boolean
  source: string
  timeoutMs: number | undefined
}): Promise<DoctorCheck> {
  if (input.credential === undefined || input.kind === undefined) {
    return {
      name: 'credential',
      status: 'fail',
      detail:
        'No credential is configured. Set POLYMORFA_API_KEY or run polymorfa auth login --with-api-key.',
    }
  }
  if (input.hosts === undefined || !input.reachable) {
    return {
      name: 'credential',
      status: 'skip',
      detail: 'Skipped: the Platform API is unreachable.',
    }
  }
  if (input.kind !== 'apiKey') {
    return {
      name: 'credential',
      status: 'skip',
      detail: `A ${input.kind === 'projectToken' ? 'project token' : 'client token'} from ${input.source} is present but was not validated. Doctor needs a server API key to verify authentication; this token's command access depends on the command.`,
    }
  }
  try {
    await input.lookup({
      hosts: input.hosts,
      credential: input.credential,
      ...(input.timeoutMs === undefined ? {} : {timeoutMs: input.timeoutMs}),
    })
    return {
      name: 'credential',
      status: 'ok',
      detail: `API key from ${input.source} authenticated (project list).`,
    }
  } catch (error) {
    if (error instanceof PolymorfaAuthorizationError) {
      return {
        name: 'credential',
        status: 'warn',
        detail: `API key from ${input.source} authenticated, but listing projects was denied (403); the key may lack the scope for that request.`,
      }
    }
    return {
      name: 'credential',
      status: 'fail',
      detail:
        error instanceof PolymorfaAuthenticationError
          ? `API key from ${input.source} was rejected (401). Create a new key and log in again.`
          : `Could not validate the API key from ${input.source}: ${message(error)}`,
    }
  }
}

async function listProjectsPing(input: {
  readonly hosts: ApiHosts
  readonly credential: string
  readonly timeoutMs?: number
}): Promise<unknown> {
  return new Client({
    ...sdkHosts(input.hosts),
    credential: {type: 'teamApiKey', value: input.credential},
    maxNetworkRetries: 0,
    ...(input.timeoutMs === undefined ? {} : {timeoutMs: input.timeoutMs}),
  }).projects.list()
}

function defaultPing(timeoutMs: number | undefined) {
  return async (baseUrl: string): Promise<void> => {
    await new SystemClient({
      baseUrl,
      maxNetworkRetries: 0,
      ...(timeoutMs === undefined ? {timeoutMs: 10_000} : {timeoutMs}),
    }).ping()
  }
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function nonEmpty(value: string | undefined): string | undefined {
  const trimmed = value?.trim()
  return trimmed === undefined || trimmed.length === 0 ? undefined : trimmed
}
