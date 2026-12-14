import {open, rename, unlink} from 'node:fs/promises'
import {dirname, resolve} from 'node:path'

import {
  PolymorfaServerError,
  PolymorfaValidationError,
  type ClientInstance,
} from '@polymorfa/sdk'
import {z} from 'zod'

import type {ResolvedEnvironment} from '../context/environment.js'

const DEFAULT_BASE_URL = 'https://eu.platform.polymorfa.com'

const uuidSchema = z.uuid()
export const dataRightsLocaleSchema = z.enum(['en', 'pt-BR'])
export const dataRightsJurisdictionSchema = z.enum(['gdpr', 'lgpd', 'other'])
export const dataRightsRequestTypeSchema = z.enum([
  'rectification',
  'restriction',
  'objection',
  'consent_withdrawal',
  'support_conversations_export',
  'support_conversations_erasure',
  'automated_decision_review',
  'anonymization_or_blocking',
  'third_party_sharing_info',
])

export type DataRightsLocale = z.infer<typeof dataRightsLocaleSchema>
export type DataRightsJurisdiction = z.infer<
  typeof dataRightsJurisdictionSchema
>
export type DataRightsRequestType = z.infer<typeof dataRightsRequestTypeSchema>

const dataInventorySchema = z
  .object({
    scope: z.string(),
    locale: z.string(),
    activeRegions: z.array(z.string()),
    categories: z.array(z.record(z.string(), z.unknown())).optional(),
    rights: z.array(z.record(z.string(), z.unknown())).optional(),
  })
  .passthrough()

const dataExportPartSchema = z
  .object({
    id: z.string(),
    region: z.string(),
    status: z.string(),
    byteSize: z.number().nullable().optional(),
    recordCount: z.number().optional(),
    expiresAt: z.string().optional(),
  })
  .passthrough()

const dataExportJobSchema = z
  .object({
    id: z.string(),
    scope: z.string().optional(),
    status: z.string(),
    expectedRegions: z.array(z.string()).optional(),
    createdAt: z.string().optional(),
    expiresAt: z.string().optional(),
    parts: z.array(dataExportPartSchema).optional(),
  })
  .passthrough()

const dataExportListSchema = z.object({
  items: z.array(dataExportJobSchema),
})

const dataDownloadLinkSchema = z
  .object({
    downloadUrl: z.string().min(1),
    expiresAt: z.string(),
    region: z.string(),
    byteSize: z.number().nullable().optional(),
    sha256: z.string().nullable().optional(),
    singleUse: z.boolean(),
  })
  .passthrough()

const dataRightsRequestSchema = z
  .object({
    id: z.string(),
    requestType: z.string(),
    jurisdiction: z.string(),
    status: z.string(),
    dueAt: z.string().optional(),
    createdAt: z.string().optional(),
  })
  .passthrough()

const dataRightsRequestListSchema = z.object({
  items: z.array(dataRightsRequestSchema),
})

const projectDeletionAcceptedSchema = z
  .object({
    commandId: z.string(),
    operationId: z.string(),
    status: z.string(),
    connectionsQueued: z.number(),
  })
  .passthrough()

export type DataInventory = z.infer<typeof dataInventorySchema>
export type DataExportJob = z.infer<typeof dataExportJobSchema>
export type DataDownloadLink = z.infer<typeof dataDownloadLinkSchema>
export type DataRightsRequest = z.infer<typeof dataRightsRequestSchema>
export type ProjectDeletionAccepted = z.infer<
  typeof projectDeletionAcceptedSchema
>

export function requireUuid(value: string, label: string): string {
  const parsed = uuidSchema.safeParse(value.trim())
  if (!parsed.success) {
    throw new PolymorfaValidationError(`Invalid ${label}: expected a UUID.`, {
      code: 'invalid_uuid',
    })
  }
  return parsed.data.toLowerCase()
}

async function platformRequest<T>(
  client: ClientInstance<'team'>,
  method: 'GET' | 'POST' | 'DELETE',
  path: string,
  schema: z.ZodType<T>,
  options: {
    readonly query?: Readonly<Record<string, string>>
    readonly body?: unknown
  } = {},
) {
  const response = await client.raw.request<{data: unknown}>({
    method,
    path,
    ...(options.query === undefined ? {} : {query: options.query}),
    ...(options.body === undefined ? {} : {body: options.body}),
  })
  const parsed = schema.safeParse(response.data.data)
  if (!parsed.success) {
    throw new PolymorfaServerError('Data rights API response is invalid.', {
      code: 'invalid_response',
      status: response.metadata.status,
    })
  }
  return {data: parsed.data, metadata: response.metadata}
}

export function getDataInventory(
  client: ClientInstance<'team'>,
  locale?: DataRightsLocale,
) {
  return platformRequest(
    client,
    'GET',
    '/platform/data/inventory',
    dataInventorySchema,
    locale === undefined ? {} : {query: {locale}},
  )
}

export function listDataExports(client: ClientInstance<'team'>) {
  return platformRequest(
    client,
    'GET',
    '/platform/data/exports',
    dataExportListSchema,
  )
}

export function createDataExport(
  client: ClientInstance<'team'>,
  locale?: DataRightsLocale,
) {
  return platformRequest(
    client,
    'POST',
    '/platform/data/exports',
    dataExportJobSchema,
    {body: locale === undefined ? {} : {locale}},
  )
}

export function getDataExport(
  client: ClientInstance<'team'>,
  exportId: string,
) {
  const id = requireUuid(exportId, 'export ID')
  return platformRequest(
    client,
    'GET',
    `/platform/data/exports/${encodeURIComponent(id)}`,
    dataExportJobSchema,
  )
}

export function issueDataExportDownloadLink(
  client: ClientInstance<'team'>,
  exportId: string,
  partId: string,
) {
  const eId = requireUuid(exportId, 'export ID')
  const pId = requireUuid(partId, 'part ID')
  return platformRequest(
    client,
    'POST',
    `/platform/data/exports/${encodeURIComponent(eId)}/parts/${encodeURIComponent(pId)}/download-link`,
    dataDownloadLinkSchema,
    {body: {}},
  )
}

export async function downloadDataExportPart(
  client: ClientInstance<'team'>,
  environment: ResolvedEnvironment,
  args: {
    readonly exportId: string
    readonly partId: string
    readonly outputPath: string
    readonly force?: boolean
  },
  fetchImpl: typeof fetch = fetch,
): Promise<{
  readonly path: string
  readonly region: string
  readonly byteSize: number
  readonly sha256: string | null
}> {
  const link = await issueDataExportDownloadLink(
    client,
    args.exportId,
    args.partId,
  )
  const downloadPath = link.data.downloadUrl
  if (!downloadPath.startsWith('/platform/data/')) {
    throw new PolymorfaServerError(
      'Export download URL is outside the Platform data prefix.',
      {code: 'invalid_download_url', status: 502},
    )
  }
  const baseUrl = environment.hosts.platform || DEFAULT_BASE_URL
  const targetUrl = new URL(downloadPath, baseUrl).toString()
  const headers: Record<string, string> = {
    Authorization: `Bearer ${environment.credential.value}`,
    Accept: 'application/zip, application/octet-stream',
  }
  if (environment.apiVersion !== undefined) {
    headers['Polymorfa-Version'] = environment.apiVersion
  }
  const signal =
    environment.timeoutMs === undefined
      ? undefined
      : AbortSignal.timeout(environment.timeoutMs)
  const response = await fetchImpl(targetUrl, {
    method: 'GET',
    headers,
    ...(signal === undefined ? {} : {signal}),
  })
  if (!response.ok) {
    throw new PolymorfaServerError(
      `Export download failed with HTTP ${response.status}.`,
      {code: 'download_failed', status: response.status},
    )
  }
  const destination = resolve(args.outputPath)
  const tempPath = resolve(
    dirname(destination),
    `.polymorfa-export-${Date.now()}-${Math.random().toString(16).slice(2)}.tmp`,
  )
  let wroteTemp = false
  let byteSize = 0
  try {
    if (!args.force) {
      const checkHandle = await open(destination, 'wx').catch(
        (error: unknown) => {
          if (
            error instanceof Error &&
            'code' in error &&
            error.code === 'EEXIST'
          ) {
            throw new PolymorfaValidationError(
              `Output file already exists: ${destination}. Pass --force to overwrite.`,
              {code: 'output_exists'},
            )
          }
          throw error
        },
      )
      await checkHandle.close()
    }
    const handle = await open(tempPath, 'wx', 0o600)
    wroteTemp = true
    try {
      if (response.body) {
        const reader = response.body.getReader()
        try {
          for (;;) {
            signal?.throwIfAborted()
            const {done, value} = await reader.read()
            if (done) break
            await handle.write(value)
            byteSize += value.byteLength
          }
        } finally {
          reader.releaseLock()
        }
      } else {
        const bytes = new Uint8Array(await response.arrayBuffer())
        await handle.writeFile(bytes)
        byteSize = bytes.byteLength
      }
    } finally {
      await handle.close()
    }
    await rename(tempPath, destination)
    wroteTemp = false
  } finally {
    if (wroteTemp) {
      await unlink(tempPath).catch(() => undefined)
    }
  }
  return {
    path: destination,
    region: link.data.region,
    byteSize,
    sha256: link.data.sha256 ?? null,
  }
}

export function listDataRightsRequests(client: ClientInstance<'team'>) {
  return platformRequest(
    client,
    'GET',
    '/platform/data/requests',
    dataRightsRequestListSchema,
  )
}

export function createDataRightsRequest(
  client: ClientInstance<'team'>,
  input: {
    readonly requestType: DataRightsRequestType
    readonly jurisdiction: DataRightsJurisdiction
    readonly details: string
    readonly locale?: DataRightsLocale
  },
) {
  const details = input.details.trim()
  if (details.length === 0 || details.length > 4000) {
    throw new PolymorfaValidationError(
      'Request details must be between 1 and 4000 characters.',
      {code: 'invalid_request'},
    )
  }
  return platformRequest(
    client,
    'POST',
    '/platform/data/requests',
    dataRightsRequestSchema,
    {
      body: {
        requestType: input.requestType,
        jurisdiction: input.jurisdiction,
        details,
        ...(input.locale === undefined ? {} : {locale: input.locale}),
      },
    },
  )
}

export function deleteProject(
  client: ClientInstance<'team'>,
  projectId: string,
) {
  const id = requireUuid(projectId, 'project ID')
  return platformRequest(
    client,
    'DELETE',
    `/platform/projects/${encodeURIComponent(id)}`,
    projectDeletionAcceptedSchema,
  )
}

export function renderExports(items: readonly DataExportJob[]): string {
  if (items.length === 0) return 'No data exports found.'
  return items
    .map(
      (job) =>
        `${job.id}\t${job.status}\t${(job.expectedRegions ?? []).join(',') || '-'}\t${job.createdAt ?? '-'}`,
    )
    .join('\n')
}

export function renderExportDetail(job: DataExportJob): string {
  const header = `${job.id}\t${job.status}\texpires=${job.expiresAt ?? '-'}`
  const parts = (job.parts ?? []).map(
    (part) =>
      `  part ${part.id}\tregion=${part.region}\tstatus=${part.status}\trecords=${part.recordCount ?? 0}\tbytes=${part.byteSize ?? 0}`,
  )
  return [header, ...parts].join('\n')
}

export function renderRequests(items: readonly DataRightsRequest[]): string {
  if (items.length === 0) return 'No privacy requests found.'
  return items
    .map(
      (req) =>
        `${req.id}\t${req.requestType}\t${req.jurisdiction}\t${req.status}\tdue=${req.dueAt ?? '-'}`,
    )
    .join('\n')
}
