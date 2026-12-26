import {testingAccountModeInput} from './testing-account-mode.js'
import {
  PolymorfaConfigurationError,
  PolymorfaConflictError,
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
  try {
    const response = await client.quickLinks.create(request)
    return {data: response.data.data, metadata: response.metadata}
  } catch (error) {
    throw testing === undefined ? explainQuickLinkConflict(error) : error
  }
}

/** The API's general message for `state_conflict`, sent before it named the reason. */
const GENERAL_STATE_CONFLICT = 'The request conflicts with the resource state.'

const LINK_DIRECTLY =
  'If the phone is at hand, link it directly in the Console instead: New connection > Link a number now.'

/**
 * Explain a refused QuickLink for a real Connection. A team on Free, or
 * without credits, cannot share one. Newer API versions say why in the
 * message; older ones send only the general `state_conflict` message, so name
 * the likely reason here.
 */
export function explainQuickLinkConflict(error: unknown): unknown {
  if (
    !(error instanceof PolymorfaConflictError) ||
    error.code !== 'state_conflict'
  )
    return error
  const reason =
    error.message.trim() === GENERAL_STATE_CONFLICT ||
    error.message.trim() === ''
      ? 'The API refused this QuickLink (state_conflict). A team on Free, or a team without credits, gets this answer for a QuickLink to a real Connection: upgrade to Pay-As-You-Go or add credits in the Console.'
      : error.message.trim()
  return new PolymorfaConflictError(`${reason} ${LINK_DIRECTLY}`, {
    code: error.code,
    ...(error.param === undefined ? {} : {param: error.param}),
    ...(error.status === undefined ? {} : {status: error.status}),
    ...(error.requestId === undefined ? {} : {requestId: error.requestId}),
    ...(error.requestLogUrl === undefined
      ? {}
      : {requestLogUrl: error.requestLogUrl}),
    ...(error.docUrl === undefined ? {} : {docUrl: error.docUrl}),
    ...(error.metadata === undefined ? {} : {metadata: error.metadata}),
    cause: error,
  })
}
