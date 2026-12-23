import {runCommand} from '@oclif/test'
import {expect, test} from 'vitest'
import {parseOverrides} from '../../src/commands/trigger.js'
import {
  startHttpSequenceServer,
  withEnvironment,
} from '../helpers/http-server.js'

const projectId = '11111111-1111-4111-8111-111111111111'
const apiKey = 'pmfa_AAECAwQFBgcICQoLDA0ODxAREhM73f-k'
const eventId = '0199f1c2-7a4e-7c55-9d1e-3f0b8a2c6d10'

async function run(
  command: string,
  responses: Parameters<typeof startHttpSequenceServer>[0],
) {
  const server = await startHttpSequenceServer(responses)
  try {
    const result = await withEnvironment(
      {
        POLYMORFA_API_KEY: apiKey,
        POLYMORFA_BASE_URL: server.baseUrl,
        POLYMORFA_CLIENT_TOKEN: undefined,
        POLYMORFA_PROJECT_TOKEN: undefined,
      },
      () => runCommand(command),
    )
    return {result, requests: server.requests}
  } finally {
    await server.close()
  }
}

test('triggers message.received with text and typed overrides', async () => {
  const {result, requests} = await run(
    `trigger message.received --project ${projectId} --connection test-a --text hi --override pushName=Ada`,
    [
      {
        status: 202,
        body: {
          event: 'message.received',
          connection: 'test-a',
          delivery: 'generated',
          eventId,
          source: 'test',
        },
      },
    ],
  )
  expect(result.error).toBeUndefined()
  expect(result.stdout).toContain(
    `Triggered message.received ${eventId} on test-a (source: test).`,
  )
  expect(result.stdout).toContain(`message.received ${eventId}`)
  expect(requests.map(({method, url}) => `${method} ${url}`)).toEqual([
    `POST /messaging/testing/projects/${projectId}/connections/test-a/events`,
  ])
  expect(JSON.parse(requests[0]!.body)).toEqual({
    event: 'message.received',
    overrides: {pushName: 'Ada', text: 'hi'},
  })
})

test('sends a simulated message with --from-connection and prints JSON', async () => {
  const {result, requests} = await run(
    `trigger message.received --project ${projectId} --connection test-a --from-connection test-b --json`,
    [
      {
        status: 202,
        body: {
          event: 'message.received',
          connection: 'test-a',
          delivery: 'simulated',
          eventId: null,
          source: 'runtime',
        },
      },
    ],
  )
  expect(result.error).toBeUndefined()
  expect(JSON.parse(result.stdout)).toMatchObject({
    data: {delivery: 'simulated', eventId: null},
  })
  expect(JSON.parse(requests[0]!.body)).toEqual({
    event: 'message.received',
    fromConnection: 'test-b',
  })
})

test('lists fixtures', async () => {
  const {result, requests} = await run(
    `trigger --list --project ${projectId}`,
    [
      {
        body: {
          fixtures: [
            {
              name: 'message.ack',
              description: 'Delivery or read receipt for an outbound message',
              overrides: ['from', 'ackStatus', 'messageId'],
            },
          ],
        },
      },
    ],
  )
  expect(result.error).toBeUndefined()
  expect(result.stdout).toContain('message.ack')
  expect(result.stdout).toContain('overrides: from, ackStatus, messageId')
  expect(requests[0]!.url).toBe(
    `/messaging/testing/projects/${projectId}/scenarios/event-fixtures`,
  )
})

test.each(['true', 'false'])(
  'triggers the listed restriction fixture with restrictionActive=%s',
  async (active) => {
    const fixture = 'connection.restriction_updated'
    const listed = await run(`trigger --list --project ${projectId}`, [
      {
        body: {
          fixtures: [
            {
              name: fixture,
              description: 'WhatsApp restriction changed',
              overrides: ['restrictionActive'],
            },
          ],
        },
      },
    ])
    expect(listed.result.stdout).toContain(fixture)

    const {result, requests} = await run(
      `trigger ${fixture} --project ${projectId} --connection test-a --override restrictionActive=${active}`,
      [
        {
          status: 202,
          body: {
            event: fixture,
            connection: 'test-a',
            delivery: 'generated',
            eventId,
            source: 'test',
          },
        },
      ],
    )
    expect(result.error, result.stderr).toBeUndefined()
    expect(requests).toHaveLength(1)
    expect(JSON.parse(requests[0]!.body)).toEqual({
      event: fixture,
      overrides: {restrictionActive: active === 'true'},
    })
  },
)

test('reports a real-connection refusal without retrying', async () => {
  const {result, requests} = await run(
    `trigger call.received --project ${projectId} --connection real-number`,
    [
      {
        status: 400,
        body: {
          error: {
            type: 'invalid_request_error',
            code: 'invalid_parameter',
            message:
              'Test events are available only for Test connections. This connection is not a Test Connection in the project, or it does not exist.',
            param: null,
          },
          data: null,
        },
      },
    ],
  )
  expect(result.stderr).toMatch(/only for Test connections/)
  expect(requests).toHaveLength(1)
})

test('requires a connection and a fixture before any request', async () => {
  const noConnection = await run(
    `trigger call.missed --project ${projectId}`,
    [],
  )
  expect(noConnection.result.stderr).toMatch(/--connection/)
  expect(noConnection.requests).toHaveLength(0)
  const unknown = await run(
    `trigger message.sent --project ${projectId} --connection test-a`,
    [],
  )
  expect(unknown.result.error).toBeDefined()
  expect(unknown.requests).toHaveLength(0)
})

test.each([
  'bansafe.risk_changed',
  'bansafe.health_changed',
  'bansafe.enforcement',
])('rejects retired %s test fixtures before any request', async (fixture) => {
  const {result, requests} = await run(
    `trigger ${fixture} --project ${projectId} --connection test-a`,
    [
      {
        status: 202,
        body: {
          event: fixture,
          connection: 'test-a',
          delivery: 'generated',
          eventId,
          source: 'test',
        },
      },
    ],
  )
  expect(result.error).toBeDefined()
  expect(requests).toHaveLength(0)
})

test('parses typed overrides and rejects malformed ones', () => {
  expect(
    parseOverrides(['video=true', 'durationSeconds=12', 'reason=a=b']),
  ).toEqual({video: true, durationSeconds: 12, reason: 'a=b'})
  expect(() => parseOverrides(['text'])).toThrow('key=value')
  expect(() => parseOverrides(['video=yes'])).toThrow('true or false')
  expect(() => parseOverrides(['durationSeconds=-1'])).toThrow('whole number')
  expect(() => parseOverrides(['text=a', 'text=b'])).toThrow('more than once')
  expect(parseOverrides(['restrictionActive=false'])).toEqual({
    restrictionActive: false,
  })
  expect(() => parseOverrides(['restrictionActive=yes'])).toThrow(
    'true or false',
  )
})

test('rejects a shortcut that repeats an explicit override', async () => {
  for (const flags of [
    '--override text=first --text second',
    '--override from=+15550001111 --from +15550002222',
  ]) {
    const collision = await run(
      `trigger message.received --project ${projectId} --connection test-a ${flags}`,
      [],
    )
    expect(collision.result.error).toBeDefined()
    expect(collision.result.stderr).toContain('not both')
    expect(collision.requests).toHaveLength(0)
  }
})
