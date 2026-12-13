import {testingAccountModeInput} from './testing-account-mode.js'
import {
  PolymorfaConfigurationError,
  type CreateQuickLinkResponse,
  type MessagingClient,
} from '@polymorfa/sdk'

export async function createQuickLink(
  client: MessagingClient,
  input: unknown,
  projectId?: string,
) {
  if (!input || typeof input !== 'object' || Array.isArray(input))
    throw new PolymorfaConfigurationError(
      'QuickLink input must be an object.',
      'input',
    )
  const body = input as Record<string, unknown>
  const allowed = new Set([
    'billingControls',
    'projectId',
    'purpose',
    'connectionGoal',
    'connection',
    'addMethod',
    'customerId',
    'externalId',
    'configuration',
    'region',
    'autoRegionTarget',
    'signalMode',
  ])
  if (Object.keys(body).some((key) => !allowed.has(key)))
    throw new PolymorfaConfigurationError(
      'QuickLinks accept configuration; presentation and callbacks belong in saved settings.',
      'input',
    )
  if (projectId && body.projectId !== undefined && body.projectId !== projectId)
    throw new PolymorfaConfigurationError(
      'Input projectId conflicts with --project.',
      'project',
    )
  if (body.billingControls !== undefined) {
    const financial = body.billingControls as Record<string, unknown>
    if (
      !financial ||
      typeof financial !== 'object' ||
      Array.isArray(financial) ||
      Object.keys(financial).some(
        (key) => !['limitCredits', 'priority'].includes(key),
      ) ||
      (financial.limitCredits !== null &&
        (typeof financial.limitCredits !== 'number' ||
          !/^\d+(\.\d{1,6})?$/.test(String(financial.limitCredits)) ||
          financial.limitCredits > 1000000)) ||
      typeof financial.priority !== 'number' ||
      !Number.isInteger(financial.priority) ||
      financial.priority < 0 ||
      financial.priority > 1000000 ||
      body.purpose === 'add_method' ||
      (body.configuration as {testing?: unknown} | undefined)?.testing
    )
      throw new PolymorfaConfigurationError(
        'Billing controls require a new real Connection, credits and numeric priority.',
        'input',
      )
  }
  const configuration = body.configuration as
    {testing?: {configuration?: unknown}} | undefined
  const testing = configuration?.testing?.configuration
  if (testing !== undefined) {
    if (!testing || typeof testing !== 'object' || Array.isArray(testing))
      throw new PolymorfaConfigurationError(
        'Testing configuration must be an object.',
        'input',
      )
    const mode = testing as {accountType?: unknown; primaryPlatform?: unknown}
    testingAccountModeInput({
      accountType:
        mode.accountType === undefined ? 'whatsapp_app' : mode.accountType,
      ...(mode.primaryPlatform === undefined
        ? {}
        : {primaryPlatform: mode.primaryPlatform}),
    })
  }
  const request = {...body, ...(projectId ? {projectId} : {})}
  // SDK 0.1.0 types `region` and `autoRegionTarget` but its create method
  // still refuses them, so those requests use the SDK's raw client.
  const response =
    body.region === undefined && body.autoRegionTarget === undefined
      ? await client.quickLinks.create(request)
      : await client.raw.request<CreateQuickLinkResponse>({
          method: 'POST',
          path: '/platform/quicklinks',
          body: request,
        })
  return {data: response.data.data, metadata: response.metadata}
}
