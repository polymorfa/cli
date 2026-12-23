import {runCommand} from '@oclif/test'
import {mkdtemp, rm, writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {expect, test} from 'vitest'
import {
  startHttpSequenceServer,
  withEnvironment,
} from '../helpers/http-server.js'

test('creates a QuickLink and uploads separate test history with exact project scope', async () => {
  const server = await startHttpSequenceServer([
    {
      body: {
        success: true,
        data: {
          id: 'ql_test',
          url: 'https://example.test/connect/test',
          connection: 'reserved',
          expiresAt: null,
        },
      },
    },
    {status: 201, body: {fixtureId: '11111111-1111-1111-1111-111111111111'}},
  ])
  const directory = await mkdtemp(join(tmpdir(), 'polymorfa-cli-quicklink-'))
  const input = join(directory, 'quicklink.json')
  const history = join(directory, 'history.json')
  const configuration = {
    connectionPreference: 'linked',
    historySync: {consent: 'ask'},
  }
  await writeFile(input, JSON.stringify({configuration}))
  await writeFile(history, JSON.stringify({messages: []}))
  try {
    await withEnvironment(
      {
        POLYMORFA_API_KEY: 'pmfa_AAECAwQFBgcICQoLDA0ODxAREhM73f-k',
        POLYMORFA_BASE_URL: server.baseUrl,
        POLYMORFA_CLIENT_TOKEN: undefined,
        POLYMORFA_PROJECT_TOKEN: undefined,
      },
      async () => {
        const created = await runCommand(
          `quicklink create --project ${projectId} --input ${input} --json`,
        )
        expect(created.error).toBeUndefined()
        expect(JSON.parse(created.stdout)).toMatchObject({
          data: {id: 'ql_test', expiresAt: null},
        })
        const uploaded = await runCommand(
          `testing history-fixture create --project ${projectId} --input ${history} --json`,
        )
        expect(uploaded.error).toBeUndefined()
      },
    )
    expect(server.requests.map(({method, url}) => `${method} ${url}`)).toEqual([
      'POST /platform/quicklinks',
      `POST /messaging/testing/projects/${projectId}/scenarios/history-fixtures`,
    ])
    expect(JSON.parse(server.requests[0]!.body)).toEqual({
      projectId,
      configuration,
    })
  } finally {
    await server.close()
    await rm(directory, {recursive: true, force: true})
  }
})

const projectId = '11111111-1111-4111-8111-111111111111'
const apiKey = 'pmfa_AAECAwQFBgcICQoLDA0ODxAREhM73f-k'
const projectToken = 'pmfa_pt_AAECAwQFBgcICQoLDA0ODxAREhM73f-k'

test('retrieves QuickLink status with an exact-project token and encoded ID', async () => {
  const server = await startHttpSequenceServer([
    {
      body: {
        success: true,
        data: {
          connectedAt: null,
          errorCode: null,
          expiresAt: null,
          id: 'ql/123',
          openedAt: null,
          phone: null,
          connection: 'quicklink-123',
          status: 'pending',
        },
      },
    },
  ])
  try {
    const result = await withEnvironment(
      {
        POLYMORFA_API_KEY: undefined,
        POLYMORFA_BASE_URL: server.baseUrl,
        POLYMORFA_CLIENT_TOKEN: undefined,
        POLYMORFA_PROJECT_TOKEN: projectToken,
      },
      () => runCommand(`quicklink view ql/123 --project ${projectId} --json`),
    )
    expect(result.error, result.stderr).toBeUndefined()
    expect(JSON.parse(result.stdout)).toMatchObject({
      data: {data: {id: 'ql/123', status: 'pending', expiresAt: null}},
    })
    expect(server.requests[0]).toMatchObject({
      method: 'GET',
      url: '/platform/quicklinks/ql%2F123',
    })
    expect(server.requests[0]?.headers.authorization).toBe(
      `Bearer ${projectToken}`,
    )
  } finally {
    await server.close()
  }
})

test('cancels a QuickLink only after confirmation', async () => {
  const server = await startHttpSequenceServer([
    {
      status: 202,
      body: {message: 'QuickLink cancellation requested', success: true},
    },
  ])
  try {
    await withEnvironment(
      {
        POLYMORFA_API_KEY: apiKey,
        POLYMORFA_BASE_URL: server.baseUrl,
        POLYMORFA_CLIENT_TOKEN: undefined,
        POLYMORFA_PROJECT_TOKEN: undefined,
      },
      async () => {
        const refused = await runCommand(
          `quicklink cancel ql_123 --project ${projectId} --json`,
        )
        expect(exitCode(refused.error)).toBe(2)
        expect(server.requests).toHaveLength(0)

        const unsupported = await runCommand(
          `quicklink cancel ql_123 --project ${projectId} --yes --idempotency-key cancel_1 --json`,
        )
        expect(exitCode(unsupported.error)).toBe(2)
        expect(unsupported.stderr).toContain('Nonexistent flag')
        expect(server.requests).toHaveLength(0)

        const cancelled = await runCommand(
          `quicklink cancel ql_123 --project ${projectId} --yes --json`,
        )
        expect(cancelled.error, cancelled.stderr).toBeUndefined()
        expect(JSON.parse(cancelled.stdout)).toMatchObject({
          data: {message: 'QuickLink cancellation requested', success: true},
          metadata: {status: 202},
        })

        const requested = await runCommand(
          `quicklink cancel ql_123 --project ${projectId} --yes`,
        )
        expect(requested.error, requested.stderr).toBeUndefined()
        expect(requested.stdout).toContain('QuickLink cancellation requested')
        expect(requested.stdout).toContain('cleanup may continue')
      },
    )
    expect(server.requests[0]).toMatchObject({
      method: 'DELETE',
      url: '/platform/quicklinks/ql_123',
    })
    expect(server.requests[0]?.headers['idempotency-key']).toBeUndefined()
  } finally {
    await server.close()
  }
})

test('reports completed QuickLink cancellation after a synchronous response', async () => {
  const server = await startHttpSequenceServer([
    {status: 200, body: {message: 'QuickLink cancelled', success: true}},
  ])
  try {
    const result = await withEnvironment(
      {
        POLYMORFA_API_KEY: apiKey,
        POLYMORFA_BASE_URL: server.baseUrl,
        POLYMORFA_CLIENT_TOKEN: undefined,
        POLYMORFA_PROJECT_TOKEN: undefined,
      },
      () => runCommand(`quicklink cancel ql_123 --project ${projectId} --yes`),
    )
    expect(result.error, result.stderr).toBeUndefined()
    expect(result.stdout).toContain('Cancelled QuickLink ql_123.')
  } finally {
    await server.close()
  }
})

function exitCode(error: unknown): number | undefined {
  return (error as {oclif?: {exit?: number}} | undefined)?.oclif?.exit
}

test('includes initial number financial controls and rejects invalid precision before transport', async () => {
  const server = await startHttpSequenceServer([
    {
      body: {
        success: true,
        data: {
          id: 'ql_budget',
          url: 'https://example.test/connect/budget',
          connection: 'reserved',
          expiresAt: null,
        },
      },
    },
  ])
  try {
    await withEnvironment(
      {
        POLYMORFA_API_KEY: apiKey,
        POLYMORFA_BASE_URL: server.baseUrl,
        POLYMORFA_CLIENT_TOKEN: undefined,
        POLYMORFA_PROJECT_TOKEN: undefined,
      },
      async () => {
        const result = await runCommand(
          `quicklink create --project ${projectId} --limit-credits 250 --priority 30 --json`,
        )
        expect(result.error, result.stderr).toBeUndefined()
        expect(JSON.parse(server.requests[0]!.body)).toMatchObject({
          projectId,
          billingControls: {limitCredits: 250, priority: 30},
        })
        const invalid = await runCommand(
          `quicklink create --project ${projectId} --limit-credits 0.0000001 --priority 30 --json`,
        )
        expect(invalid.error).toBeDefined()
        expect(server.requests).toHaveLength(1)
      },
    )
  } finally {
    await server.close()
  }
})

test.each([
  {flags: '--region br', body: {region: 'br'}},
  {
    flags: '--region auto --auto-region-target customer',
    body: {autoRegionTarget: 'customer', region: 'auto'},
  },
])('creates a QuickLink with $flags', async ({body, flags}) => {
  const server = await startHttpSequenceServer([
    {
      body: {
        data: {
          connection: 'conn',
          expiresAt: null,
          id: 'ql',
          url: 'https://q/',
        },
        success: true,
      },
    },
  ])
  try {
    const result = await withEnvironment(
      {
        POLYMORFA_API_KEY: apiKey,
        POLYMORFA_BASE_URL: server.baseUrl,
        POLYMORFA_CLIENT_TOKEN: undefined,
        POLYMORFA_PROJECT_TOKEN: undefined,
      },
      () => runCommand(`quicklink create --project ${projectId} ${flags}`),
    )
    expect(result.error, result.stderr).toBeUndefined()
    expect(JSON.parse(server.requests[0]!.body)).toEqual({projectId, ...body})
  } finally {
    await server.close()
  }
})

test('refuses an automatic region target without an automatic region', async () => {
  const result = await withEnvironment(
    {
      POLYMORFA_API_KEY: apiKey,
      POLYMORFA_CLIENT_TOKEN: undefined,
      POLYMORFA_PROJECT_TOKEN: undefined,
    },
    () =>
      runCommand(
        `quicklink create --project ${projectId} --region br --auto-region-target customer`,
      ),
  )
  expect(result.stderr).toContain('requires --region auto')
})
