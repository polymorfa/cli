import {readFile, rm, writeFile} from 'node:fs/promises'
import {join} from 'node:path'

import type {ClientInstance} from '@polymorfa/sdk'
import {afterEach, describe, expect, it, vi} from 'vitest'

import type {ResolvedEnvironment} from '../../src/context/environment.js'
import {temporaryDirectory} from '../support/fs.js'
import {
  createDataExport,
  createDataRightsRequest,
  deleteProject,
  downloadDataExportPart,
  getDataExport,
  getDataInventory,
  listDataExports,
  listDataRightsRequests,
} from '../../src/services/data-rights.js'

const EXPORT_ID = '11111111-1111-4111-8111-111111111111'
const PART_ID = '22222222-2222-4222-8222-222222222222'
const PROJECT_ID = '33333333-3333-4333-8333-333333333333'

const tempDirs: string[] = []

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!
    await rm(dir, {recursive: true, force: true})
  }
})

function mockClient(
  replies: readonly {readonly data: unknown; readonly status?: number}[],
) {
  const queue = [...replies]
  const seen: Array<{
    method: string
    path: string
    query?: unknown
    body?: unknown
  }> = []
  const request = vi.fn(
    (req: {method: string; path: string; query?: unknown; body?: unknown}) => {
      seen.push(req)
      const next = queue.shift()
      if (!next) return Promise.reject(new Error('Unexpected request'))
      return Promise.resolve({
        data: {success: true, data: next.data},
        metadata: {status: next.status ?? 200},
      })
    },
  )
  return {
    client: {raw: {request}} as unknown as ClientInstance<'team'>,
    seen,
  }
}

describe('data-rights CLI service', () => {
  it('calls all team data rights endpoints and project deletion with validation', async () => {
    const {client, seen} = mockClient([
      {
        data: {
          scope: 'team',
          locale: 'pt-BR',
          activeRegions: ['platform', 'br'],
          categories: [],
          rights: [],
        },
      },
      {data: {items: []}},
      {data: {id: EXPORT_ID, status: 'queued', expectedRegions: ['platform']}},
      {data: {id: EXPORT_ID, status: 'ready', parts: []}},
      {data: {items: []}},
      {
        data: {
          id: '44444444-4444-4444-8444-444444444444',
          requestType: 'rectification',
          jurisdiction: 'lgpd',
          status: 'open',
        },
      },
      {
        data: {
          commandId: '55555555-5555-4555-8555-555555555555',
          operationId: '66666666-6666-4666-8666-666666666666',
          status: 'deleting',
          connectionsQueued: 2,
        },
        status: 202,
      },
    ])

    expect(
      (await getDataInventory(client, 'pt-BR')).data.activeRegions,
    ).toEqual(['platform', 'br'])
    expect((await listDataExports(client)).data.items).toEqual([])
    expect((await createDataExport(client, 'en')).data.status).toBe('queued')
    expect((await getDataExport(client, EXPORT_ID)).data.status).toBe('ready')
    expect((await listDataRightsRequests(client)).data.items).toEqual([])
    expect(
      (
        await createDataRightsRequest(client, {
          requestType: 'rectification',
          jurisdiction: 'lgpd',
          details: 'Fix team record',
        })
      ).data.status,
    ).toBe('open')
    expect(
      (await deleteProject(client, PROJECT_ID)).data.connectionsQueued,
    ).toBe(2)

    expect(seen.map((entry) => `${entry.method} ${entry.path}`)).toEqual([
      'GET /platform/data/inventory',
      'GET /platform/data/exports',
      'POST /platform/data/exports',
      `GET /platform/data/exports/${EXPORT_ID}`,
      'GET /platform/data/requests',
      'POST /platform/data/requests',
      `DELETE /platform/projects/${PROJECT_ID}`,
    ])
  })

  it('streams an export archive atomically, resolves default baseUrl, applies timeout, and refuses overwrite without --force', async () => {
    const dir = await temporaryDirectory()
    tempDirs.push(dir)
    const outFile = join(dir, 'export.zip')

    const {client} = mockClient([
      {
        data: {
          downloadUrl: `/platform/data/exports/${EXPORT_ID}/parts/${PART_ID}/download?token=once`,
          expiresAt: '2026-12-15T00:00:00Z',
          region: 'eu',
          byteSize: 4,
          sha256: 'deadbeef',
          singleUse: true,
        },
      },
      {
        data: {
          downloadUrl: `/platform/data/exports/${EXPORT_ID}/parts/${PART_ID}/download?token=twice`,
          expiresAt: '2026-12-15T00:00:00Z',
          region: 'eu',
          byteSize: 4,
          sha256: 'deadbeef',
          singleUse: true,
        },
      },
    ])

    const env = {
      hosts: {
        region: 'eu',
        platform: 'https://eu.platform.polymorfa.com',
        messaging: 'https://eu.messaging.polymorfa.com',
      },
      credential: {type: 'apiKey', value: 'pmfa_test_secret'},
      apiVersion: '2026-09-22',
      timeoutMs: 15_000,
    } as unknown as ResolvedEnvironment

    const seenFetch: Array<{url: string; hasSignal: boolean}> = []
    const fetchMock = vi.fn(
      (input: string | URL | Request, init?: RequestInit) => {
        seenFetch.push({
          url:
            typeof input === 'string'
              ? input
              : input instanceof URL
                ? input.toString()
                : input.url,
          hasSignal: init?.signal !== undefined,
        })
        const stream = new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(new Uint8Array([80, 75]))
            controller.enqueue(new Uint8Array([3, 4]))
            controller.close()
          },
        })
        return Promise.resolve(
          new Response(stream, {
            status: 200,
            headers: {'content-type': 'application/zip'},
          }),
        )
      },
    )

    const saved = await downloadDataExportPart(
      client,
      env,
      {exportId: EXPORT_ID, partId: PART_ID, outputPath: outFile},
      fetchMock,
    )
    expect(seenFetch[0]?.url).toBe(
      `https://eu.platform.polymorfa.com/platform/data/exports/${EXPORT_ID}/parts/${PART_ID}/download?token=once`,
    )
    expect(seenFetch[0]?.hasSignal).toBe(true)
    expect(saved.region).toBe('eu')
    expect(saved.byteSize).toBe(4)
    expect(new Uint8Array(await readFile(outFile))).toEqual(
      new Uint8Array([80, 75, 3, 4]),
    )

    await writeFile(outFile, 'existing')
    await expect(
      downloadDataExportPart(
        client,
        env,
        {exportId: EXPORT_ID, partId: PART_ID, outputPath: outFile},
        fetchMock,
      ),
    ).rejects.toThrow(/already exists/i)
  })
})
