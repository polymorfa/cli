import {
  Client,
  PolymorfaConfigurationError,
  type ProjectWithStats,
  type MessagingCredential,
} from '@polymorfa/sdk'

import {
  SecureCredentialStore,
  type CredentialStore,
} from '../config/credentials.js'
import {ProfileRepository} from '../config/profiles.js'
import {resolveApiHosts, sdkHosts, type ApiHosts} from './hosts.js'
import {resolveOwnerContext} from './owner.js'
import type {OutputContext} from '../output/contracts.js'
import type {ProfileRepositoryLike} from '../services/auth.js'

export type ApiSurface = 'messaging' | 'platform'

export interface ResolvedEnvironment {
  readonly apiVersion?: string
  readonly hosts: ApiHosts
  readonly credential: MessagingCredential
  readonly profile?: string
  readonly source?: 'environment' | 'profile'
  readonly surface: ApiSurface
  readonly timeoutMs?: number
}

export interface ResolveEnvironmentInput {
  readonly allowProjectToken?: boolean | undefined
  readonly apiVersion?: string | undefined
  readonly env: Readonly<Record<string, string | undefined>>
  readonly region?: string | undefined
  readonly surface: ApiSurface
  readonly timeoutMs?: number | undefined
}

export interface ResolveCommandEnvironmentInput extends ResolveEnvironmentInput {
  readonly linkedProject?: string | undefined
  readonly loadLinkedProject?: (() => Promise<string | undefined>) | undefined
  readonly profile?: string | undefined
  readonly project?: string | undefined
  /**
   * For a Platform command that refuses project tokens: the read that works
   * for a project-token profile, added to the refusal.
   */
  readonly projectTokenAlternative?:
    | ((profile: {
        readonly explicit: boolean
        readonly name: string
        readonly region?: string | undefined
      }) => string)
    | undefined
}

export interface ListenerEnvironment {
  readonly apiVersion?: string
  readonly hosts: ApiHosts
  readonly credential: string
  readonly principalType: 'team_key' | 'project_token'
  readonly profile?: string
  readonly projectId: string
  readonly timeoutMs?: number
}

export interface ResolveListenerEnvironmentInput {
  readonly apiVersion?: string | undefined
  readonly env: Readonly<Record<string, string | undefined>>
  /** Project from the nearest `polymorfa link` file; below --project. */
  readonly linkedProject?: string | undefined
  readonly profile?: string | undefined
  readonly project?: string | undefined
  readonly region?: string | undefined
  readonly timeoutMs?: number | undefined
}

export interface DeveloperEnvironment {
  readonly apiVersion?: string
  readonly hosts: ApiHosts
  readonly context: OutputContext
  readonly credential: string
  readonly timeoutMs?: number
}

export interface ResolveDeveloperEnvironmentInput {
  readonly apiVersion?: string | undefined
  readonly env: Readonly<Record<string, string | undefined>>
  /**
   * Choose the owner when neither --owner nor the profile names one: a
   * project context (--project, or a project token) reads one project, and
   * a team key otherwise reads the whole team. For commands
   * whose results span projects rather than belong to one owner.
   */
  readonly inferOwner?: boolean | undefined
  /** Project from the nearest `polymorfa link` file; below --project. */
  readonly linkedProject?: string | undefined
  readonly loadLinkedProject?: (() => Promise<string | undefined>) | undefined
  readonly owner?: string | undefined
  readonly profile?: string | undefined
  readonly project?: string | undefined
  readonly region?: string | undefined
  readonly timeoutMs?: number | undefined
}

export type ProjectLookup = (input: {
  readonly apiVersion?: string
  readonly hosts: ApiHosts
  readonly credential: string
  readonly timeoutMs?: number
}) => Promise<readonly ProjectWithStats[]>

export async function resolveDeveloperEnvironment(
  input: ResolveDeveloperEnvironmentInput,
  profiles: ProfileRepositoryLike = new ProfileRepository(),
  credentials: CredentialStore = new SecureCredentialStore(),
  projectLookup: ProjectLookup = listProjects,
): Promise<DeveloperEnvironment> {
  const explicitProfile = nonEmpty(input.profile)
  const environmentCredential =
    explicitProfile === undefined
      ? durableEnvironmentCredential(input.env)
      : undefined
  if (explicitProfile === undefined && environmentCredential !== undefined) {
    const hosts = resolveApiHosts({env: input.env, region: input.region})
    const explicitProject = nonEmpty(input.project)
    const environmentOwner =
      input.owner ??
      (input.inferOwner === true
        ? inferredOwner(
            environmentCredential.principalType,
            explicitProject !== undefined,
          )
        : undefined)
    const requestedProject =
      environmentOwner === 'project'
        ? (explicitProject ?? (await developerLinkedProject(input)))
        : explicitProject
    const unresolvedContext = resolveOwnerContext({
      principalType: environmentCredential.principalType,
      ...(environmentOwner === undefined ? {} : {owner: environmentOwner}),
      ...(requestedProject === undefined ? {} : {projectId: requestedProject}),
    })
    const projectId = await canonicalProjectId(
      unresolvedContext.projectId ?? undefined,
      environmentCredential.principalType,
      {
        ...(input.apiVersion === undefined
          ? {}
          : {apiVersion: input.apiVersion}),
        hosts,
        credential: environmentCredential.value,
        ...(input.timeoutMs === undefined ? {} : {timeoutMs: input.timeoutMs}),
      },
      projectLookup,
    )
    const context =
      projectId === undefined
        ? unresolvedContext
        : {...unresolvedContext, projectId}
    return {
      hosts,
      context,
      credential: environmentCredential.value,
      ...(input.apiVersion === undefined ? {} : {apiVersion: input.apiVersion}),
      ...(input.timeoutMs === undefined ? {} : {timeoutMs: input.timeoutMs}),
    }
  }

  const config = await profiles.load()
  const selected = explicitProfile ?? config.activeProfile
  if (selected === undefined) {
    if (nonEmpty(input.env.POLYMORFA_CLIENT_TOKEN) !== undefined) {
      throw new PolymorfaConfigurationError(
        'Browser client tokens cannot access developer resources.',
        'credential',
      )
    }
    throw new PolymorfaConfigurationError(
      'Developer commands require POLYMORFA_API_KEY, POLYMORFA_PROJECT_TOKEN, or an authentication profile.',
      'credential',
    )
  }
  const profile = config.profiles[selected]
  if (profile === undefined) {
    throw new PolymorfaConfigurationError(
      `Profile ${selected} does not exist.`,
      'profile',
    )
  }
  const credential = await credentials.get(profile.credential.account)
  if (credential === undefined) {
    throw new PolymorfaConfigurationError(
      `Profile ${selected} has no credential in the operating-system keyring.`,
      'keyring',
    )
  }
  const principalType =
    profile.credential.kind === 'projectToken' ? 'project_token' : 'team_key'
  const explicitProject = nonEmpty(input.project)
  const owner =
    input.owner ??
    (input.inferOwner === true
      ? inferredOwner(principalType, explicitProject !== undefined)
      : profile.owner)
  if (
    principalType === 'project_token' &&
    explicitProject !== undefined &&
    profile.project !== explicitProject
  ) {
    throw new PolymorfaConfigurationError(
      'A project-token profile cannot be used with a different --project context.',
      'project',
    )
  }
  const linkedProject =
    owner === 'project' && explicitProject === undefined
      ? await developerLinkedProject(input)
      : undefined
  if (
    principalType === 'project_token' &&
    owner === 'project' &&
    explicitProject === undefined &&
    linkedProject !== undefined &&
    profile.project !== linkedProject
  ) {
    throw new PolymorfaConfigurationError(
      `This directory is linked to project ${linkedProject}, but project-token profile ${selected} is bound to ${profile.project ?? 'another project'}. Pass --project or run polymorfa link again.`,
      'project',
    )
  }
  const unresolvedProject =
    owner === 'project'
      ? (explicitProject ?? linkedProject ?? profile.project)
      : explicitProject
  const hosts = resolveApiHosts({
    env: input.env,
    region: input.region,
    profile,
  })
  const apiVersion = input.apiVersion ?? profile.apiVersion
  const unresolvedContext = resolveOwnerContext({
    principalType,
    profile: selected,
    ...(owner === undefined ? {} : {owner}),
    ...(unresolvedProject === undefined ? {} : {projectId: unresolvedProject}),
  })
  const projectId = await canonicalProjectId(
    unresolvedContext.projectId ?? undefined,
    principalType,
    {
      ...(apiVersion === undefined ? {} : {apiVersion}),
      hosts,
      credential,
      ...(input.timeoutMs === undefined ? {} : {timeoutMs: input.timeoutMs}),
    },
    projectLookup,
  )
  const context =
    projectId === undefined
      ? unresolvedContext
      : {...unresolvedContext, projectId}
  return {
    hosts,
    context,
    credential,
    ...(apiVersion === undefined ? {} : {apiVersion}),
    ...(input.timeoutMs === undefined ? {} : {timeoutMs: input.timeoutMs}),
  }
}

async function developerLinkedProject(
  input: ResolveDeveloperEnvironmentInput,
): Promise<string | undefined> {
  return nonEmpty(input.linkedProject ?? (await input.loadLinkedProject?.()))
}

export async function resolveListenerEnvironment(
  input: ResolveListenerEnvironmentInput,
  profiles: ProfileRepositoryLike = new ProfileRepository(),
  credentials: CredentialStore = new SecureCredentialStore(),
  projectLookup: ProjectLookup = listProjects,
): Promise<ListenerEnvironment> {
  const explicitProfile = nonEmpty(input.profile)
  const projectToken =
    explicitProfile === undefined
      ? nonEmpty(input.env.POLYMORFA_PROJECT_TOKEN)
      : undefined
  const apiKey =
    explicitProfile === undefined
      ? nonEmpty(input.env.POLYMORFA_API_KEY)
      : undefined
  const clientToken =
    explicitProfile === undefined
      ? nonEmpty(input.env.POLYMORFA_CLIENT_TOKEN)
      : undefined
  if ([projectToken, apiKey, clientToken].filter(Boolean).length > 1) {
    throw new PolymorfaConfigurationError(
      'Credentials are ambiguous; set only one of POLYMORFA_API_KEY, POLYMORFA_PROJECT_TOKEN, or POLYMORFA_CLIENT_TOKEN.',
      'credential',
    )
  }
  const project = nonEmpty(input.project) ?? nonEmpty(input.linkedProject)
  if (projectToken !== undefined) {
    if (project === undefined) {
      throw new PolymorfaConfigurationError(
        'Select a project with --project <id-or-slug>, or link this directory with polymorfa link.',
        'project',
      )
    }
    const hosts = resolveApiHosts({env: input.env, region: input.region})
    const projectId = await canonicalProjectId(
      project,
      'project_token',
      {hosts, credential: projectToken},
      projectLookup,
    )
    return {
      ...(input.apiVersion === undefined ? {} : {apiVersion: input.apiVersion}),
      hosts,
      credential: projectToken,
      principalType: 'project_token',
      projectId: requiredProjectId(projectId),
      ...(input.timeoutMs === undefined ? {} : {timeoutMs: input.timeoutMs}),
    }
  }
  if (clientToken !== undefined) {
    throw new PolymorfaConfigurationError(
      'This command requires a server API key or project token; client tokens are refused.',
      'credential',
    )
  }
  if (apiKey !== undefined) {
    if (project === undefined) {
      throw new PolymorfaConfigurationError(
        'Select a project with --project <id-or-slug>, or link this directory with polymorfa link.',
        'project',
      )
    }
    const hosts = resolveApiHosts({env: input.env, region: input.region})
    const projectId = await canonicalProjectId(
      project,
      'team_key',
      {
        ...(input.apiVersion === undefined
          ? {}
          : {apiVersion: input.apiVersion}),
        hosts,
        credential: apiKey,
        ...(input.timeoutMs === undefined ? {} : {timeoutMs: input.timeoutMs}),
      },
      projectLookup,
    )
    return {
      ...(input.apiVersion === undefined ? {} : {apiVersion: input.apiVersion}),
      hosts,
      credential: apiKey,
      principalType: 'team_key',
      projectId: requiredProjectId(projectId),
      ...(input.timeoutMs === undefined ? {} : {timeoutMs: input.timeoutMs}),
    }
  }

  const config = await profiles.load()
  const selected = explicitProfile ?? config.activeProfile
  if (selected === undefined) {
    throw new PolymorfaConfigurationError(
      'This command requires POLYMORFA_API_KEY, POLYMORFA_PROJECT_TOKEN, or an authentication profile.',
      'credential',
    )
  }
  const profile = config.profiles[selected]
  if (profile === undefined) {
    throw new PolymorfaConfigurationError(
      `Profile ${selected} does not exist.`,
      'profile',
    )
  }
  const storedCredential = await credentials.get(profile.credential.account)
  if (storedCredential === undefined) {
    throw new PolymorfaConfigurationError(
      `Profile ${selected} has no credential in the operating-system keyring.`,
      'keyring',
    )
  }
  if (
    profile.credential.kind === 'projectToken' &&
    project !== undefined &&
    profile.project !== project
  ) {
    throw new PolymorfaConfigurationError(
      'A project-token profile cannot use a different --project or linked project.',
      'project',
    )
  }
  const unresolvedProject = project ?? profile.project
  if (unresolvedProject === undefined) {
    throw new PolymorfaConfigurationError(
      'Select a project with --project <id-or-slug>, polymorfa project use or polymorfa link.',
      'project',
    )
  }
  const principalType =
    profile.credential.kind === 'projectToken' ? 'project_token' : 'team_key'
  const hosts = resolveApiHosts({
    env: input.env,
    region: input.region,
    profile,
  })
  const apiVersion = input.apiVersion ?? profile.apiVersion
  const resolvedProject = await canonicalProjectId(
    unresolvedProject,
    principalType,
    {
      ...(apiVersion === undefined ? {} : {apiVersion}),
      hosts,
      credential: storedCredential,
      ...(input.timeoutMs === undefined ? {} : {timeoutMs: input.timeoutMs}),
    },
    projectLookup,
  )
  return {
    ...((input.apiVersion ?? profile.apiVersion) === undefined
      ? {}
      : {apiVersion: input.apiVersion ?? profile.apiVersion}),
    hosts,
    credential: storedCredential,
    principalType,
    projectId: requiredProjectId(resolvedProject),
    profile: selected,
    ...(input.timeoutMs === undefined ? {} : {timeoutMs: input.timeoutMs}),
  }
}

export async function resolveCommandEnvironment(
  input: ResolveCommandEnvironmentInput,
  profiles: ProfileRepositoryLike = new ProfileRepository(),
  credentials: CredentialStore = new SecureCredentialStore(),
): Promise<ResolvedEnvironment> {
  const explicitProfile = nonEmpty(input.profile)
  const hasEnvironmentCredential =
    nonEmpty(input.env.POLYMORFA_API_KEY) !== undefined ||
    nonEmpty(input.env.POLYMORFA_CLIENT_TOKEN) !== undefined ||
    (input.allowProjectToken === true &&
      nonEmpty(input.env.POLYMORFA_PROJECT_TOKEN) !== undefined)

  if (explicitProfile === undefined && hasEnvironmentCredential) {
    return {
      ...resolveEnvironment(input),
      source: 'environment',
    }
  }

  const config = await profiles.load()
  const selected = explicitProfile ?? config.activeProfile
  if (selected === undefined) {
    return resolveEnvironment(input)
  }

  const profile = config.profiles[selected]
  if (profile === undefined) {
    throw new PolymorfaConfigurationError(
      `Profile ${selected} does not exist. Run polymorfa auth list to inspect configured profiles.`,
      'profile',
    )
  }

  if (
    profile.credential.kind !== 'apiKey' &&
    !(
      input.allowProjectToken === true &&
      profile.credential.kind === 'projectToken'
    )
  ) {
    const alternative =
      input.surface === 'platform' &&
      profile.credential.kind === 'projectToken' &&
      input.projectTokenAlternative !== undefined
        ? ` ${input.projectTokenAlternative({
            explicit: explicitProfile !== undefined,
            name: selected,
            region: nonEmpty(input.region) ?? profile.region,
          })}`
        : ''
    throw new PolymorfaConfigurationError(
      input.surface === 'platform'
        ? `Profile ${selected} contains a project token; this Platform command requires a team API key.${alternative}`
        : `Profile ${selected} contains a project token; this Messaging command requires a team API key or a Messaging client token.`,
      'credential',
    )
  }

  if (
    profile.credential.kind === 'projectToken' &&
    nonEmpty(input.project) !== undefined &&
    profile.project !== nonEmpty(input.project)
  ) {
    throw new PolymorfaConfigurationError(
      'A project-token profile cannot access a different --project.',
      'project',
    )
  }

  const linkedProject =
    profile.credential.kind === 'projectToken' &&
    nonEmpty(input.project) === undefined
      ? nonEmpty(input.linkedProject ?? (await input.loadLinkedProject?.()))
      : undefined
  if (linkedProject !== undefined && profile.project !== linkedProject) {
    throw new PolymorfaConfigurationError(
      `This directory is linked to project ${linkedProject}, but project-token profile ${selected} is bound to ${profile.project ?? 'another project'}. Pass --project or run polymorfa link again.`,
      'project',
    )
  }

  const storedCredential = await credentials.get(profile.credential.account)
  if (storedCredential === undefined) {
    throw new PolymorfaConfigurationError(
      `Profile ${selected} has no credential in the operating-system keyring. Run polymorfa auth login ${profile.credential.kind === 'projectToken' ? '--with-project-token' : '--with-api-key'} --profile ${selected}.`,
      'keyring',
    )
  }

  const resolved = resolveEnvironment(
    {
      ...input,
      apiVersion: input.apiVersion ?? profile.apiVersion,
      env:
        profile.credential.kind === 'projectToken'
          ? {POLYMORFA_PROJECT_TOKEN: storedCredential}
          : {POLYMORFA_API_KEY: storedCredential},
    },
    resolveApiHosts({env: input.env, region: input.region, profile}),
  )
  return {...resolved, profile: selected, source: 'profile'}
}

export interface TeamSettingEnvironment {
  readonly apiVersion?: string
  readonly hosts: ApiHosts
  readonly credential: string
  readonly principalType: 'team_key' | 'project_token'
  readonly timeoutMs?: number
}

/**
 * Credentials for a team-wide setting that project tokens may read, such as
 * call data retention. Team API keys and project tokens both resolve, from the
 * environment or a profile, with no project context: the API identifies the
 * principal from the credential and decides whether it may read or change the
 * setting (a project token's change fails with 403). Client tokens are refused.
 */
export async function resolveTeamSettingEnvironment(
  input: ResolveCommandEnvironmentInput,
  profiles: ProfileRepositoryLike = new ProfileRepository(),
  credentials: CredentialStore = new SecureCredentialStore(),
): Promise<TeamSettingEnvironment> {
  const explicitProfile = nonEmpty(input.profile)
  const optional = {
    ...(input.timeoutMs === undefined ? {} : {timeoutMs: input.timeoutMs}),
  }
  if (explicitProfile === undefined) {
    if (
      nonEmpty(input.env.POLYMORFA_CLIENT_TOKEN) !== undefined &&
      nonEmpty(input.env.POLYMORFA_API_KEY) === undefined &&
      nonEmpty(input.env.POLYMORFA_PROJECT_TOKEN) === undefined
    ) {
      throw new PolymorfaConfigurationError(
        'This command requires a team API key or a project token; browser client tokens are refused.',
        'credential',
      )
    }
    const environment = durableEnvironmentCredential(input.env)
    if (environment !== undefined) {
      return {
        ...(input.apiVersion === undefined
          ? {}
          : {apiVersion: input.apiVersion}),
        hosts: resolveApiHosts({env: input.env, region: input.region}),
        credential: environment.value,
        principalType: environment.principalType,
        ...optional,
      }
    }
  }
  const config = await profiles.load()
  const selected = explicitProfile ?? config.activeProfile
  if (selected === undefined) {
    throw new PolymorfaConfigurationError(
      'This command requires POLYMORFA_API_KEY, POLYMORFA_PROJECT_TOKEN, or an authentication profile.',
      'credential',
    )
  }
  const profile = config.profiles[selected]
  if (profile === undefined) {
    throw new PolymorfaConfigurationError(
      `Profile ${selected} does not exist. Run polymorfa auth list to inspect configured profiles.`,
      'profile',
    )
  }
  const credential = await credentials.get(profile.credential.account)
  if (credential === undefined) {
    throw new PolymorfaConfigurationError(
      `Profile ${selected} has no credential in the operating-system keyring.`,
      'keyring',
    )
  }
  const apiVersion = input.apiVersion ?? profile.apiVersion
  return {
    ...(apiVersion === undefined ? {} : {apiVersion}),
    hosts: resolveApiHosts({
      env: input.env,
      region: input.region,
      profile,
    }),
    credential,
    principalType:
      profile.credential.kind === 'projectToken' ? 'project_token' : 'team_key',
    ...optional,
  }
}

export function resolveEnvironment(
  input: ResolveEnvironmentInput,
  hosts: ApiHosts = resolveApiHosts({env: input.env, region: input.region}),
): ResolvedEnvironment {
  const apiKey = nonEmpty(input.env.POLYMORFA_API_KEY)
  const clientToken = nonEmpty(input.env.POLYMORFA_CLIENT_TOKEN)
  const projectToken =
    input.allowProjectToken === true
      ? nonEmpty(input.env.POLYMORFA_PROJECT_TOKEN)
      : undefined

  if (input.surface === 'platform') {
    if (apiKey === undefined) {
      throw new PolymorfaConfigurationError(
        'Platform API requests require POLYMORFA_API_KEY.',
        'POLYMORFA_API_KEY',
      )
    }

    return resolved(input, {type: 'apiKey', value: apiKey}, hosts)
  }

  if ([apiKey, clientToken, projectToken].filter(Boolean).length > 1) {
    throw new PolymorfaConfigurationError(
      input.allowProjectToken === true
        ? 'Messaging credentials are ambiguous; set only one credential environment variable.'
        : 'Messaging credentials are ambiguous; set only POLYMORFA_API_KEY or POLYMORFA_CLIENT_TOKEN.',
      'credential',
    )
  }

  if (projectToken !== undefined) {
    return resolved(input, {type: 'projectToken', value: projectToken}, hosts)
  }

  if (clientToken !== undefined) {
    return resolved(input, {type: 'clientToken', value: clientToken}, hosts)
  }

  if (apiKey !== undefined) {
    return resolved(input, {type: 'apiKey', value: apiKey}, hosts)
  }

  throw new PolymorfaConfigurationError(
    input.allowProjectToken === true
      ? 'Messaging API requests require POLYMORFA_API_KEY, POLYMORFA_PROJECT_TOKEN, or POLYMORFA_CLIENT_TOKEN.'
      : 'Messaging API requests require POLYMORFA_API_KEY or POLYMORFA_CLIENT_TOKEN.',
    'credential',
  )
}

function resolved(
  input: ResolveEnvironmentInput,
  credential: MessagingCredential,
  hosts: ApiHosts,
): ResolvedEnvironment {
  return {
    surface: input.surface,
    credential,
    hosts,
    ...(input.apiVersion === undefined ? {} : {apiVersion: input.apiVersion}),
    ...(input.timeoutMs === undefined ? {} : {timeoutMs: input.timeoutMs}),
  }
}

function nonEmpty(value: string | undefined): string | undefined {
  const trimmed = value?.trim()
  return trimmed === undefined || trimmed.length === 0 ? undefined : trimmed
}

function durableEnvironmentCredential(
  env: Readonly<Record<string, string | undefined>>,
):
  | {
      readonly principalType: 'team_key' | 'project_token'
      readonly value: string
    }
  | undefined {
  const projectToken = nonEmpty(env.POLYMORFA_PROJECT_TOKEN)
  const apiKey = nonEmpty(env.POLYMORFA_API_KEY)
  const clientToken = nonEmpty(env.POLYMORFA_CLIENT_TOKEN)
  if ([projectToken, apiKey, clientToken].filter(Boolean).length > 1) {
    throw new PolymorfaConfigurationError(
      'Developer credentials are ambiguous; set only one credential environment variable.',
      'credential',
    )
  }
  if (clientToken !== undefined) {
    throw new PolymorfaConfigurationError(
      'Browser client tokens cannot access developer resources.',
      'credential',
    )
  }
  if (projectToken !== undefined) {
    return {principalType: 'project_token', value: projectToken}
  }
  return apiKey === undefined
    ? undefined
    : {principalType: 'team_key', value: apiKey}
}

const PROJECT_UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/

/** Whether a value is a canonical (lowercase) project ID. */
export function isProjectId(value: string): boolean {
  return PROJECT_UUID.test(value)
}

export async function canonicalProjectId(
  project: string | undefined,
  principalType: 'team_key' | 'project_token',
  connection: Parameters<ProjectLookup>[0],
  lookup: ProjectLookup,
): Promise<string | undefined> {
  if (project === undefined || PROJECT_UUID.test(project)) return project
  if (principalType === 'project_token') {
    throw new PolymorfaConfigurationError(
      'Project-token contexts require an exact project UUID; tokens cannot resolve project slugs.',
      'project',
    )
  }
  const matches = (await lookup(connection)).filter(
    (candidate) => candidate.slug === project,
  )
  if (matches.length === 0) {
    throw new PolymorfaConfigurationError(
      `Project slug ${project} was not found in the team.`,
      'project',
    )
  }
  if (matches.length > 1) {
    throw new PolymorfaConfigurationError(
      `Project slug ${project} is ambiguous in the team.`,
      'project',
    )
  }
  const projectId = matches[0]?._id
  if (projectId === undefined || !PROJECT_UUID.test(projectId)) {
    throw new PolymorfaConfigurationError(
      'The project list returned an invalid project identifier.',
      'project',
    )
  }
  return projectId
}

export async function listProjects(
  input: Parameters<ProjectLookup>[0],
): Promise<readonly ProjectWithStats[]> {
  const client = new Client({
    ...sdkHosts(input.hosts),
    credential: {type: 'teamApiKey', value: input.credential},
    ...(input.apiVersion === undefined ? {} : {apiVersion: input.apiVersion}),
    ...(input.timeoutMs === undefined ? {} : {timeoutMs: input.timeoutMs}),
  })
  const response = await client.projects.list()
  return response.data.data
}

function inferredOwner(
  principalType: 'team_key' | 'project_token',
  hasProject: boolean,
): 'team' | 'project' {
  return principalType === 'project_token' || hasProject ? 'project' : 'team'
}

function requiredProjectId(projectId: string | undefined): string {
  if (projectId !== undefined) return projectId
  throw new PolymorfaConfigurationError(
    'An exact project context is required.',
    'project',
  )
}
