import {Command, Flags, type Interfaces} from '@oclif/core'
import {
  MESSAGING_REGIONS,
  PolymorfaConfigurationError,
  type ClientInstance,
  type MessagingClient,
} from '@polymorfa/sdk'

import {
  resolveCommandEnvironment,
  resolveDeveloperEnvironment,
  resolveListenerEnvironment,
  resolveTeamSettingEnvironment,
  type DeveloperEnvironment,
  type ResolveCommandEnvironmentInput,
  type TeamSettingEnvironment,
  type ResolvedEnvironment,
} from './context/environment.js'
import {findProjectLink} from './config/project-link.js'
import {presentError, renderErrorDetails} from './errors/present.js'
import {errorEnvelope, type OutputContext} from './output/contracts.js'
import {renderValue, type OutputMode} from './output/render.js'
import {createMessagingClient, createPlatformClient} from './sdk/client.js'
import {
  createDeveloperConnection,
  type DeveloperConnection,
} from './developer/client.js'

/** Options for Platform commands that refuse project tokens. */
export interface PlatformEnvironmentOptions {
  readonly projectTokenAlternative?: ResolveCommandEnvironmentInput['projectTokenAlternative']
}

export interface GlobalFlags {
  readonly 'api-version'?: string | undefined
  readonly json?: boolean | undefined
  readonly 'no-color'?: boolean | undefined
  readonly owner?: string | undefined
  readonly profile?: string | undefined
  readonly project?: string | undefined
  readonly quiet?: boolean | undefined
  readonly region?: string | undefined
  readonly timeout?: number | undefined
  readonly verbose?: boolean | undefined
}

export abstract class BaseCommand extends Command {
  private errorContext: Partial<OutputContext> = {}
  private readonly registeredSecrets: string[] = []

  static override baseFlags = {
    'api-version': Flags.string({
      description: 'Override the API version for this request.',
      helpGroup: 'GLOBAL',
    }),
    json: Flags.boolean({
      description: 'Print one JSON document.',
      exclusive: ['quiet'],
      helpGroup: 'GLOBAL',
    }),
    'no-color': Flags.boolean({
      description: 'Disable color output.',
      helpGroup: 'GLOBAL',
    }),
    owner: Flags.string({
      description: 'Select project-owned or team-owned resources.',
      helpGroup: 'GLOBAL',
      options: ['project', 'team'],
    }),
    profile: Flags.string({
      description: 'Use a named authentication profile.',
      helpGroup: 'GLOBAL',
    }),
    project: Flags.string({
      description: 'Use a project other than the active context.',
      helpGroup: 'GLOBAL',
    }),
    quiet: Flags.boolean({
      description: 'Suppress successful output.',
      exclusive: ['json'],
      helpGroup: 'GLOBAL',
    }),
    region: Flags.string({
      description:
        'Use the Messaging API in this region. Defaults to POLYMORFA_REGION, the profile region, then eu.',
      helpGroup: 'GLOBAL',
      options: [...MESSAGING_REGIONS],
    }),
    timeout: Flags.integer({
      description: 'Fail the request after this many milliseconds.',
      helpGroup: 'GLOBAL',
      min: 1,
    }),
    verbose: Flags.boolean({
      description: 'Explain context and workflow decisions.',
      helpGroup: 'GLOBAL',
    }),
  }

  protected outputMode(flags: GlobalFlags): OutputMode {
    if (flags.quiet === true) return 'quiet'
    if (flags.json === true) return 'json'
    return 'human'
  }

  protected async developerConnection(
    flags: GlobalFlags,
  ): Promise<DeveloperConnection> {
    const connection = await createDeveloperConnection(
      flags,
      (secret) => this.registerSecret(secret),
      () => this.linkedProject(flags),
    )
    this.errorContext = connection.context
    return connection
  }

  /**
   * Resolve a team API key or exact-project token without building a
   * typed client, for commands that span projects. With `inferOwner`, --project
   * or a project token reads one project and a team key otherwise
   * reads the whole team.
   */
  protected async developerEnvironment(
    flags: GlobalFlags,
    options: {readonly inferOwner?: boolean} = {},
  ): Promise<DeveloperEnvironment> {
    const environment = await resolveDeveloperEnvironment({
      env: process.env,
      ...(flags['api-version'] === undefined
        ? {}
        : {apiVersion: flags['api-version']}),
      ...(options.inferOwner === undefined
        ? {}
        : {inferOwner: options.inferOwner}),
      ...(flags.owner === undefined ? {} : {owner: flags.owner}),
      ...(flags.profile === undefined ? {} : {profile: flags.profile}),
      ...(flags.project === undefined ? {} : {project: flags.project}),
      ...(flags.region === undefined ? {} : {region: flags.region}),
      ...(flags.timeout === undefined ? {} : {timeoutMs: flags.timeout}),
    })
    this.registerSecret(environment.credential)
    this.errorContext = environment.context
    return environment
  }

  protected async messagingClient(
    flags: GlobalFlags,
    options: {
      /** The command's routes accept project tokens; client tokens stay allowed. */
      readonly allowProjectToken?: boolean
      readonly ignoreProjectLink?: boolean
      readonly serverApiKeyOnly?: string
      readonly serverCredentialOnly?: string
    } = {},
  ): Promise<MessagingClient> {
    const environment = await this.messagingEnvironment(flags, {
      allowProjectToken:
        options.allowProjectToken === true ||
        options.serverCredentialOnly !== undefined ||
        options.serverApiKeyOnly !== undefined,
      readProjectLink:
        options.serverCredentialOnly !== undefined &&
        options.ignoreProjectLink !== true,
    })
    if (
      options.serverApiKeyOnly !== undefined &&
      environment.credential.type !== 'apiKey'
    ) {
      throw new PolymorfaConfigurationError(
        `${options.serverApiKeyOnly} commands require a server API key; project and Messaging client tokens do not have ${options.serverApiKeyOnly} access. Set POLYMORFA_API_KEY or select an API-key profile.`,
        'credential',
      )
    }
    if (
      options.serverCredentialOnly !== undefined &&
      environment.credential.type === 'clientToken'
    ) {
      throw new PolymorfaConfigurationError(
        `${options.serverCredentialOnly} commands require a server API key or project token; Messaging client tokens do not have this access. Set POLYMORFA_API_KEY or POLYMORFA_PROJECT_TOKEN, or select a server-credential profile.`,
        'credential',
      )
    }
    return createMessagingClient(environment)
  }

  /** History reads also accept exact-project server tokens. */
  protected async historyMessagingClient(
    flags: GlobalFlags,
  ): Promise<MessagingClient> {
    return createMessagingClient(
      await this.resolveEnvironment(flags, 'messaging', {
        allowProjectToken: true,
      }),
    )
  }

  /** A server-credential client plus the one project its calls name. */
  protected async projectMessagingClient(flags: GlobalFlags): Promise<{
    client: MessagingClient
    projectId: string
  }> {
    const linkedProject = await this.linkedProject(flags)
    const environment = await resolveListenerEnvironment({
      env: process.env,
      ...(linkedProject === undefined ? {} : {linkedProject}),
      ...(flags.profile === undefined ? {} : {profile: flags.profile}),
      ...(flags.project === undefined ? {} : {project: flags.project}),
      ...(flags['api-version'] === undefined
        ? {}
        : {apiVersion: flags['api-version']}),
      ...(flags.region === undefined ? {} : {region: flags.region}),
      ...(flags.timeout === undefined ? {} : {timeoutMs: flags.timeout}),
    })
    this.registerSecret(environment.credential)
    return {
      client: createMessagingClient({
        ...(environment.apiVersion === undefined
          ? {}
          : {apiVersion: environment.apiVersion}),
        hosts: environment.hosts,
        credential: {
          type:
            environment.principalType === 'project_token'
              ? 'projectToken'
              : 'apiKey',
          value: environment.credential,
        },
        surface: 'messaging',
        ...(environment.timeoutMs === undefined
          ? {}
          : {timeoutMs: environment.timeoutMs}),
      }),
      projectId: environment.projectId,
    }
  }

  /**
   * Project from the nearest `polymorfa.json`, used only when
   * --project is absent. It ranks above the profile's stored project.
   */
  protected async linkedProject(
    flags: GlobalFlags,
  ): Promise<string | undefined> {
    if (flags.project !== undefined) return undefined
    const link = await findProjectLink()
    if (link !== undefined && flags.verbose === true) {
      process.stderr.write(`Using project ${link.project} from ${link.path}\n`)
    }
    return link?.project
  }

  /** Resolve Messaging credentials once, for commands that also open sockets. */
  protected async messagingEnvironment(
    flags: GlobalFlags,
    options: {
      readonly allowProjectToken?: boolean
      readonly readProjectLink?: boolean
    } = {},
  ): Promise<ResolvedEnvironment> {
    return this.resolveEnvironment(flags, 'messaging', options)
  }

  protected async platformClient(
    flags: GlobalFlags,
    options: PlatformEnvironmentOptions = {},
  ): Promise<ClientInstance<'team'>> {
    return createPlatformClient(await this.platformEnvironment(flags, options))
  }

  /**
   * Resolve credentials for a team-wide setting that project tokens may read
   * (call data retention): team API keys or project tokens; the API decides.
   */
  protected async teamSettingEnvironment(
    flags: GlobalFlags,
  ): Promise<TeamSettingEnvironment> {
    const environment = await resolveTeamSettingEnvironment({
      env: process.env,
      surface: 'platform',
      ...(flags.profile === undefined ? {} : {profile: flags.profile}),
      ...(flags['api-version'] === undefined
        ? {}
        : {apiVersion: flags['api-version']}),
      ...(flags.region === undefined ? {} : {region: flags.region}),
      ...(flags.timeout === undefined ? {} : {timeoutMs: flags.timeout}),
    })
    this.registerSecret(environment.credential)
    return environment
  }

  /** Resolve Platform credentials: server API keys only. */
  protected async platformEnvironment(
    flags: GlobalFlags,
    options: PlatformEnvironmentOptions = {},
  ): Promise<ResolvedEnvironment> {
    return this.resolveEnvironment(flags, 'platform', options)
  }

  private async resolveEnvironment(
    flags: GlobalFlags,
    surface: ResolvedEnvironment['surface'],
    options: PlatformEnvironmentOptions & {
      readonly allowProjectToken?: boolean
      readonly readProjectLink?: boolean
    } = {},
  ): Promise<ResolvedEnvironment> {
    const environment = await resolveCommandEnvironment({
      env: process.env,
      surface,
      ...(options.allowProjectToken === true ? {allowProjectToken: true} : {}),
      ...(options.projectTokenAlternative === undefined
        ? {}
        : {projectTokenAlternative: options.projectTokenAlternative}),
      ...(surface === 'messaging' && options.readProjectLink === true
        ? {loadLinkedProject: () => this.linkedProject(flags)}
        : {}),
      ...(flags.project === undefined ? {} : {project: flags.project}),
      ...(flags.profile === undefined ? {} : {profile: flags.profile}),
      ...(flags['api-version'] === undefined
        ? {}
        : {apiVersion: flags['api-version']}),
      ...(flags.region === undefined ? {} : {region: flags.region}),
      ...(flags.timeout === undefined ? {} : {timeoutMs: flags.timeout}),
    })
    this.registerSecret(environment.credential.value)
    return environment
  }

  protected registerSecret(secret: string): void {
    if (secret.length > 0) this.registeredSecrets.push(secret)
  }

  protected override catch(error: Interfaces.CommandError): Promise<never> {
    const presented = presentError(error, [
      process.env.POLYMORFA_API_KEY ?? '',
      process.env.POLYMORFA_CLIENT_TOKEN ?? '',
      process.env.POLYMORFA_PROJECT_TOKEN ?? '',
      ...this.registeredSecrets,
    ])

    if (this.argv.includes('--json')) {
      process.stderr.write(
        `${JSON.stringify(
          errorEnvelope({
            category: presented.category,
            code: presented.code,
            context: this.errorContext,
            message: presented.message,
            ...(presented.requestId === undefined
              ? {}
              : {requestId: presented.requestId}),
            ...(presented.requestLogUrl === undefined
              ? {}
              : {requestLogUrl: presented.requestLogUrl}),
            ...(presented.docUrl === undefined
              ? {}
              : {docUrl: presented.docUrl}),
            retryable: presented.retryable,
            ...(presented.operationId === undefined
              ? {}
              : {operationId: presented.operationId}),
            ...(presented.retryAfterSeconds === undefined
              ? {}
              : {retryAfterSeconds: presented.retryAfterSeconds}),
          }),
        )}\n`,
      )
    } else {
      process.stderr.write(renderErrorDetails(presented))
    }

    this.exit(presented.exitCode)
  }

  protected writeValue(
    value: unknown,
    human: string,
    flags: GlobalFlags,
  ): void {
    const rendered = renderValue(value, this.outputMode(flags), human)
    if (rendered !== undefined) process.stdout.write(rendered)
  }
}
