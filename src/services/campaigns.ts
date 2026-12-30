import {
  renderCampaignBetas,
  renderExperimentAnalytics,
} from './campaign-experiments.js'
import {
  renderDripConfiguration,
  renderDripStats,
} from './campaign-segments-drip.js'
import {
  renderFrequencyCapAnalytics,
  frequencyCapRecipientCell,
} from './campaign-frequency-cap.js'
import {
  followUpCell,
  renderFollowUpAnalytics,
  renderFollowUpConfiguration,
} from './campaign-follow-ups.js'
import {
  type AddCampaignRecipientsResult,
  type Campaign,
  type CampaignAnalytics,
  type CampaignOperation,
  type CampaignRecipient,
  type CampaignRecipientFailureReason,
  type CampaignRecipientInput,
  type CampaignRecipientPage,
  type CampaignRecipientStatus,
  type CampaignRecipientExportParams,
  type CampaignRequeueResult,
  type CampaignStopOperation,
  type CreateCampaignRequest,
  type InvalidRecipientRow,
  type ListCampaignRecipientsParams,
  type MessagingClient,
  PolymorfaValidationError,
  type RequestOptions,
  type ResponseMetadata,
} from '@polymorfa/sdk'

export interface CampaignResult<T> {
  readonly data: T
  readonly metadata: {
    readonly apiVersion?: string
    readonly attempts: number
    readonly requestId?: string
    readonly status: number
  }
}

export async function listCampaigns(
  client: MessagingClient,
  projectSlug: string,
): Promise<CampaignResult<readonly Campaign[]>> {
  const response = await client.campaigns.list(projectSlug)
  return result(response.data.data, response.metadata)
}

export async function createCampaign(
  client: MessagingClient,
  projectSlug: string,
  input: unknown,
  options: RequestOptions = {},
): Promise<CampaignResult<Campaign>> {
  const response = await client.campaigns.create(
    projectSlug,
    campaignInput(input),
    options,
  )
  return result(response.data.data, response.metadata)
}

export async function viewCampaign(
  client: MessagingClient,
  projectSlug: string,
  campaignId: string,
): Promise<CampaignResult<Campaign>> {
  const response = await client.campaigns.retrieve(projectSlug, campaignId)
  return result(response.data.data, response.metadata)
}

export async function viewCampaignAnalytics(
  client: MessagingClient,
  projectSlug: string,
  campaignId: string,
): Promise<CampaignResult<CampaignAnalytics>> {
  const response = await client.campaigns.analytics(projectSlug, campaignId)
  return result(response.data.data, response.metadata)
}

export async function launchCampaign(
  client: MessagingClient,
  projectSlug: string,
  campaignId: string,
  scheduledAt: number | undefined,
  skipMissingVariables: boolean,
  options: RequestOptions = {},
): Promise<CampaignResult<CampaignOperation>> {
  const response = await client.campaigns.launch(
    projectSlug,
    campaignId,
    {
      ...(scheduledAt === undefined ? {} : {scheduledAt}),
      ...(skipMissingVariables ? {skipMissingVariables: true} : {}),
    },
    options,
  )
  return result(response.data.data, response.metadata)
}

export async function pauseCampaign(
  client: MessagingClient,
  projectSlug: string,
  campaignId: string,
  options: RequestOptions = {},
): Promise<CampaignResult<CampaignOperation>> {
  const response = await client.campaigns.pause(
    projectSlug,
    campaignId,
    options,
  )
  return result(response.data.data, response.metadata)
}

export async function resumeCampaign(
  client: MessagingClient,
  projectSlug: string,
  campaignId: string,
  options: RequestOptions = {},
): Promise<CampaignResult<CampaignOperation>> {
  const response = await client.campaigns.resume(
    projectSlug,
    campaignId,
    options,
  )
  return result(response.data.data, response.metadata)
}

export async function stopCampaign(
  client: MessagingClient,
  projectSlug: string,
  campaignId: string,
  options: RequestOptions = {},
): Promise<CampaignResult<CampaignStopOperation>> {
  const response = await client.campaigns.stop(projectSlug, campaignId, options)
  return result(response.data.data, response.metadata)
}

export interface CampaignRecipientPageResult {
  readonly data: readonly CampaignRecipient[]
  readonly page: CampaignRecipientPage
}

export async function listCampaignRecipients(
  client: MessagingClient,
  projectSlug: string,
  campaignId: string,
  params: Omit<ListCampaignRecipientsParams, 'reason'> & {
    readonly reason?: string
  },
): Promise<CampaignResult<CampaignRecipientPageResult>> {
  const response = await client.raw.request<{
    data: readonly CampaignRecipient[]
    page: CampaignRecipientPage
  }>({
    method: 'GET',
    path: `/messaging/projects/${encodeURIComponent(projectSlug)}/campaigns/${encodeURIComponent(campaignId)}/recipients`,
    query: {
      ...(params.status === undefined ? {} : {status: params.status}),
      ...(params.reason === undefined ? {} : {reason: params.reason}),
      ...(params.cursor === undefined ? {} : {cursor: params.cursor}),
      ...(params.limit === undefined ? {} : {limit: params.limit}),
    },
  })
  return result(
    {data: response.data.data, page: response.data.page},
    response.metadata,
  )
}

export interface CampaignRecipientCsvResult {
  readonly csv: string
  readonly nextCursor: string | null
  readonly pages: number
}

/** Download bounded CSV pages, keeping the header only once. */
export async function exportCampaignRecipients(
  client: MessagingClient,
  projectSlug: string,
  campaignId: string,
  params: CampaignRecipientExportParams,
  maxPages = 500,
): Promise<CampaignRecipientCsvResult> {
  const filtered = params.status !== undefined || params.reason !== undefined
  if (
    filtered &&
    (params.cursor !== undefined ||
      (params.limit !== undefined && params.limit !== 1000))
  )
    throw new PolymorfaValidationError(
      'Filtered exports use one page of up to 1,000 matches. Remove --cursor and use --limit 1000.',
    )
  const chunks: string[] = []
  let header: string | null = null
  let cursor = params.cursor
  const seen = new Set<string>()
  for (let page = 0; page < maxPages; page += 1) {
    const response = await client.campaigns.exportRecipients(
      projectSlug,
      campaignId,
      {
        ...params,
        ...(cursor === undefined ? {} : {cursor}),
      },
    )
    const {csv, nextCursor} = response.data
    if (filtered && nextCursor !== null)
      throw new PolymorfaValidationError(
        'The filtered export returned an unexpected cursor. No partial CSV was written.',
      )
    const headerEnd = csv.indexOf('\r\n')
    if (headerEnd < 0)
      throw new PolymorfaValidationError(
        'The recipient export did not return a CSV header.',
      )
    const pageHeader = csv.slice(0, headerEnd)
    if (header === null) header = pageHeader
    else if (pageHeader !== header)
      throw new PolymorfaValidationError(
        'The recipient export columns changed between pages.',
      )
    chunks.push(page === 0 ? csv : csv.slice(headerEnd + 2))
    if (nextCursor === null)
      return {csv: chunks.join(''), nextCursor: null, pages: page + 1}
    if (seen.has(nextCursor) || nextCursor === cursor)
      throw new PolymorfaValidationError(
        'The recipient export returned a repeated cursor.',
      )
    seen.add(nextCursor)
    cursor = nextCursor
  }
  return {csv: chunks.join(''), nextCursor: cursor ?? null, pages: maxPages}
}

export async function addCampaignRecipients(
  client: MessagingClient,
  projectSlug: string,
  campaignId: string,
  recipients: readonly CampaignRecipientInput[],
  options: RequestOptions = {},
): Promise<CampaignResult<AddCampaignRecipientsResult>> {
  const response = await client.campaigns.addRecipients(
    projectSlug,
    campaignId,
    {recipients},
    options,
  )
  return result(response.data.data, response.metadata)
}

export async function requeueCampaign(
  client: MessagingClient,
  projectSlug: string,
  campaignId: string,
  includeSkippedError: boolean,
  options: RequestOptions = {},
): Promise<CampaignResult<CampaignRequeueResult>> {
  const response = await client.campaigns.requeue(
    projectSlug,
    campaignId,
    includeSkippedError ? {includeSkippedError: true} : {},
    options,
  )
  return result(response.data.data, response.metadata)
}

export function parseCampaignSchedule(value?: string): number | undefined {
  if (value === undefined) return undefined

  if (/^\d+$/.test(value)) {
    const milliseconds = Number(value)
    if (Number.isSafeInteger(milliseconds)) return milliseconds
  } else if (/^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d{2}:\d{2})$/i.test(value)) {
    const milliseconds = Date.parse(value)
    if (!Number.isNaN(milliseconds)) return milliseconds
  }

  throw new PolymorfaValidationError(
    'Scheduled time must be epoch milliseconds or an ISO 8601 instant.',
    {code: 'invalid_campaign_schedule'},
  )
}

export function renderCampaigns(campaigns: readonly Campaign[]): string {
  if (campaigns.length === 0) return 'No campaigns found.'
  return campaigns
    .map((campaign) =>
      [
        campaign.id,
        campaign.name,
        campaign.status,
        `${campaign.sentCount}/${campaign.recipientCount} sent`,
      ].join('\t'),
    )
    .join('\n')
}

export function renderCampaign(campaign: Campaign): string {
  return [
    `ID\t${campaign.id}`,
    `Name\t${campaign.name}`,
    `Status\t${campaign.status}`,
    `Template\t${campaign.templateId ?? ''}`,
    ...(campaign.variableMapping === undefined ||
    campaign.variableMapping === null
      ? []
      : [`Variable mapping\t${JSON.stringify(campaign.variableMapping)}`]),
    `Recipients\t${campaign.recipientCount}`,
    `Sent\t${campaign.sentCount}`,
    `Delivered\t${campaign.deliveredCount}`,
    `Read\t${campaign.readCount}`,
    `Failed\t${campaign.failedCount}`,
    `Skipped\t${campaign.skippedCount}`,
    `Scheduled\t${formatCampaignTime(campaign.scheduledAt)}`,
    ...renderFollowUpConfiguration(campaign),
    ...renderDripConfiguration(campaign),
    ...renderCampaignBetas(campaign),
  ].join('\n')
}

export function renderCampaignAnalytics(analytics: CampaignAnalytics): string {
  return [
    `Campaign\t${analytics.campaignId}`,
    `Recipients\t${analytics.recipientCount}`,
    `Sent\t${analytics.sentCount}`,
    `Delivered\t${analytics.deliveredCount}`,
    `Read\t${analytics.readCount}`,
    `Failed\t${analytics.failedCount}`,
    `Skipped\t${analytics.skippedCount}`,
    `Responded\t${analytics.respondedCount}`,
    `Response rate\t${analytics.responseRate}`,
    ...renderFollowUpAnalytics(analytics),
    ...renderDripStats(analytics),
    ...renderFrequencyCapAnalytics(analytics),
    ...renderExperimentAnalytics(analytics),
  ].join('\n')
}

export function renderCampaignOperation(
  action: string,
  campaign: CampaignOperation | CampaignStopOperation,
): string {
  if (campaign.operationId === null) {
    return `Stopped campaign ${campaign.id} immediately; no delivery operation was needed.`
  }
  return [
    campaign.operationId === null
      ? `Campaign ${campaign.id} stopped immediately; no operation was created.`
      : `Accepted campaign ${action} as operation ${campaign.operationId}.`,
    `Campaign ${campaign.id} is ${campaign.status}.`,
    ...(campaign.operationId === null
      ? []
      : ['Check the campaign status with polymorfa campaign view.']),
  ].join('\n')
}

export function renderCampaignRequeue(result: CampaignRequeueResult): string {
  return `Requeued ${result.requeued} ${result.requeued === 1 ? 'recipient' : 'recipients'}.`
}

/**
 * Stop answers with a null operation ID when the campaign had no delivery run
 * to stop. Saying "accepted as operation null" would be untrue, so the two
 * outcomes read differently.
 */
export function renderCampaignStop(campaign: CampaignStopOperation): string {
  if (campaign.operationId === null) {
    return [
      `Cancelled campaign ${campaign.id}; it had no active delivery run.`,
      `The campaign is ${campaign.status}. No remaining recipient is sent.`,
    ].join('\n')
  }
  return [
    `Accepted campaign stop as operation ${campaign.operationId}.`,
    `Campaign ${campaign.id} is ${campaign.status}.`,
    'Check the campaign status with polymorfa campaign view.',
  ].join('\n')
}

export function renderCampaignRecipients(
  result: CampaignRecipientPageResult,
): string {
  if (result.data.length === 0) return 'No recipients found.'
  // The follow-up column appears only when a recipient has a follow-up, so
  // campaigns without the beta keep their existing columns.
  const followUps = result.data.some(
    (recipient) => followUpCell(recipient) !== '',
  )
  const rows = result.data.map((recipient) =>
    [
      recipient.id,
      recipient.phone,
      recipient.status,
      String(recipient.attempts),
      recipient.lastError ?? '',
      ...frequencyCapRecipientCell(recipient),
      formatCampaignTime(recipient.sentAt),
      ...(followUps ? [followUpCell(recipient)] : []),
    ].join('\t'),
  )
  if (result.page.hasMore && result.page.nextCursor !== null) {
    rows.push(
      `More recipients remain. Continue with --cursor ${result.page.nextCursor}.`,
    )
  }
  return rows.join('\n')
}

export function renderRecipientAppend(
  result: AddCampaignRecipientsResult,
): string {
  return [
    `Added\t${result.added}`,
    `On campaign\t${result.recipientCount}`,
    `Duplicates skipped\t${result.duplicateCount}`,
    `Invalid\t${result.invalidCount}`,
    ...renderInvalidRows(result.invalidRows),
  ].join('\n')
}

/** Report why entries were rejected instead of only counting them. */
export function renderInvalidRows(
  rows: readonly InvalidRecipientRow[],
): string[] {
  return rows.map((row) => `Row ${row.row}\t${row.reason}`)
}

export function recipientStatus(
  value?: string,
): CampaignRecipientStatus | undefined {
  if (value === undefined) return undefined
  return value as CampaignRecipientStatus
}

export function recipientFailureReason(
  value?: string,
): CampaignRecipientFailureReason | undefined {
  return value as CampaignRecipientFailureReason | undefined
}

export const RECIPIENT_FAILURE_REASONS = [
  'opted_out',
  'cold_held',
  'campaign_cancelled',
  'invalid_recipient',
  'session_not_connected',
  'ack_timeout',
  'blocked_by_safety',
  'send_failed',
  'other',
] as const

export const RECIPIENT_STATUSES = [
  'queued',
  'sending',
  'sent',
  'delivered',
  'read',
  'failed',
  'skipped',
] as const

function campaignInput(input: unknown): CreateCampaignRequest {
  if (!isRecord(input)) {
    throw new PolymorfaValidationError(
      'Campaign input must contain one JSON object.',
      {code: 'invalid_campaign_input'},
    )
  }
  if (typeof input.name !== 'string' || input.name.trim().length === 0) {
    throw new PolymorfaValidationError(
      'Campaign input must contain a non-empty name.',
      {code: 'missing_campaign_name'},
    )
  }
  return input as unknown as CreateCampaignRequest
}

function result<T>(data: T, metadata: ResponseMetadata): CampaignResult<T> {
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

function formatCampaignTime(value: number | null): string {
  return value === null ? '' : new Date(value).toISOString()
}

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
