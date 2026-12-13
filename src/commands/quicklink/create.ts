import {MESSAGING_REGIONS, PolymorfaConfigurationError} from '@polymorfa/sdk'
import {Flags} from '@oclif/core'
import {readJsonInput} from '../../api/request.js'
import {BaseCommand} from '../../base-command.js'
import {limitValue} from '../../services/billing-controls.js'
import {createQuickLink} from '../../services/quicklinks.js'
import {testingAccountTypes} from '../../services/testing-account-mode.js'

export default class QuickLinkCreate extends BaseCommand {
  static override description =
    'Create a persistent real or simulated onboarding QuickLink.'
  static override examples = [
    '<%= config.bin %> quicklink create --project my-app',
    '<%= config.bin %> quicklink create --project my-app --region br',
    '<%= config.bin %> quicklink create --project my-app --region auto --auto-region-target customer',
  ]
  static override flags = {
    region: Flags.option({
      description:
        'Region for the new Connection. auto picks the closest region when the link is opened. By default it follows the Customer, project or team.',
      options: [...MESSAGING_REGIONS, 'auto'] as const,
    })(),
    'auto-region-target': Flags.option({
      description:
        'Where the automatic region choice is saved. Only with --region auto.',
      options: ['connection', 'customer'] as const,
    })(),
    purpose: Flags.string({
      options: ['initial', 'add_method'] as const,
      description: 'Initial setup or add a method to an existing Connection.',
    }),
    'connection-goal': Flags.string({
      options: ['single', 'hybrid'] as const,
      description: 'One method or authorized Hybrid setup.',
    }),
    connection: Flags.string({
      description: 'Existing Connection for an added method.',
    }),
    'add-method': Flags.string({
      options: ['linked_devices', 'official_api'] as const,
      description: 'Missing method to add.',
    }),
    'limit-credits': Flags.string({
      description:
        'Initial monthly limit in credits; team billing:manage credential required.',
    }),
    priority: Flags.integer({
      min: 0,
      max: 1000000,
      description: 'Initial Connection funding priority.',
    }),
    'account-type': Flags.string({
      options: [...testingAccountTypes],
      description: 'Create a Test Connection in this account mode.',
    }),
    'primary-platform': Flags.string({
      options: ['android', 'ios'],
      description:
        'Test primary phone platform. Not accepted for Official API mode.',
      dependsOn: ['account-type'],
    }),
    input: Flags.string({
      description:
        'JSON request file or - for stdin. Use configuration for connection, phone, history and simulation.',
    }),
  }
  async run(): Promise<void> {
    const {flags} = await this.parse(QuickLinkCreate)
    const input = flags.input ? await readJsonInput(flags.input) : {}
    if (!input || typeof input !== 'object' || Array.isArray(input))
      throw new PolymorfaConfigurationError(
        'QuickLink input must be an object.',
        'input',
      )
    const body = {...input} as Record<string, unknown>
    for (const [key, value] of Object.entries({
      purpose: flags.purpose,
      connectionGoal: flags['connection-goal'],
      connection: flags.connection,
      addMethod: flags['add-method'],
      region: flags.region,
      autoRegionTarget: flags['auto-region-target'],
    })) {
      if (value === undefined) continue
      if (body[key] !== undefined && body[key] !== value)
        throw new PolymorfaConfigurationError(
          `Input ${key} conflicts with its flag.`,
          'input',
        )
      body[key] = value
    }
    if (flags['account-type'] !== undefined) {
      const object = (
        value: unknown,
        field: string,
      ): Record<string, unknown> => {
        if (value === undefined) return {}
        if (!value || typeof value !== 'object' || Array.isArray(value))
          throw new PolymorfaConfigurationError(
            `${field} must be an object.`,
            'input',
          )
        return {...(value as Record<string, unknown>)}
      }
      const configuration = object(body.configuration, 'configuration')
      const testing = object(configuration.testing, 'configuration.testing')
      const mode = object(
        testing.configuration,
        'configuration.testing.configuration',
      )
      for (const [key, value] of Object.entries({
        accountType: flags['account-type'],
        primaryPlatform: flags['primary-platform'],
      })) {
        if (value === undefined) continue
        if (mode[key] !== undefined && mode[key] !== value)
          throw new PolymorfaConfigurationError(
            `Input ${key} conflicts with its flag.`,
            'input',
          )
        mode[key] = value
      }
      body.configuration = {
        ...configuration,
        testing: {...testing, configuration: mode},
      }
    }
    if (flags['limit-credits'] !== undefined || flags.priority !== undefined) {
      if (body.billingControls !== undefined)
        throw new PolymorfaConfigurationError(
          'Use either input billingControls or financial flags.',
          'input',
        )
      body.billingControls = {
        limitCredits:
          flags['limit-credits'] === undefined
            ? null
            : limitValue(flags['limit-credits'], false),
        priority: flags.priority ?? 0,
      }
    }
    if (
      body.purpose === 'add_method' &&
      (!body.connection || !body.addMethod || body.connectionGoal === 'single')
    )
      throw new PolymorfaConfigurationError(
        'Adding a method requires --connection and --add-method with the hybrid goal.',
        'input',
      )
    const linkedProject = await this.linkedProject(flags)
    const useInputProject =
      flags.project === undefined &&
      linkedProject === undefined &&
      typeof body.projectId === 'string'
    if (body.autoRegionTarget !== undefined && body.region !== 'auto')
      throw new PolymorfaConfigurationError(
        '--auto-region-target requires --region auto.',
        'region',
      )
    // Here --region names the new Connection's region, not the API host.
    const selectedFlags = {
      ...flags,
      region: undefined,
      ...(useInputProject ? {project: body.projectId as string} : {}),
    }
    if (useInputProject) delete body.projectId
    const {client, projectId} = await this.projectMessagingClient(selectedFlags)
    const result = await createQuickLink(client, body, projectId)
    this.writeValue(result, result.data.url, flags)
  }
}
