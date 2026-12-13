import {runCommand} from '@oclif/test'
import {expect, test} from 'vitest'

import {
  startHttpSequenceServer,
  withEnvironment,
} from '../helpers/http-server.js'

const PROJECT = '11111111-1111-4111-8111-111111111111'
const PROJECT_TOKEN = 'pmfa_pt_AAECAwQFBgcICQoLDA0ODxAREhM73f-k'
const CONNECTION = `/messaging/testing/projects/${PROJECT}/connections/test-a`
const TARGET = `--connection test-a --project ${PROJECT}`

async function run(
  command: string,
  responses: Parameters<typeof startHttpSequenceServer>[0],
) {
  // Platform answers on another server, which must never be called here.
  const platform = await startHttpSequenceServer([])
  const messaging = await startHttpSequenceServer(responses)
  try {
    const result = await withEnvironment(
      {
        POLYMORFA_API_KEY: undefined,
        POLYMORFA_CLIENT_TOKEN: undefined,
        POLYMORFA_MESSAGING_BASE_URL: messaging.baseUrl,
        POLYMORFA_PLATFORM_BASE_URL: platform.baseUrl,
        POLYMORFA_PROJECT_TOKEN: PROJECT_TOKEN,
      },
      () => runCommand(command),
    )
    expect(platform.requests).toHaveLength(0)
    return {
      requests: messaging.requests.map(({body, method, url}) => ({
        route: `${method} ${url}`,
        ...(body === '' ? {} : {body: JSON.parse(body) as unknown}),
      })),
      result,
    }
  } finally {
    await messaging.close()
    await platform.close()
  }
}

const outbound = {
  createdAt: '2026-12-01T10:00:00.000Z',
  handledBy: 'cloud_api',
  messageId: 'msg_1',
  status: 'sent',
  to: '+15550100002',
  type: 'text',
  updatedAt: '2026-12-01T10:00:00.000Z',
}

test.each([
  {
    command: `testing view test-a --project ${PROJECT}`,
    body: {
      actions: ['phone.read'],
      connection: 'test-a',
      method: 'hybrid',
      tier: 'pro',
    },
    request: {route: `GET ${CONNECTION}`},
    stdout: 'Actions: phone.read',
  },
  {
    command: `testing phone get ${TARGET}`,
    body: {
      connection: 'test-a',
      devices: [{deviceId: 33}, {deviceId: 74}],
      online: true,
      phone: '+15550100001',
    },
    request: {route: `GET ${CONNECTION}/phone`},
    stdout: 'Linked devices: 33, 74',
  },
  {
    command: `testing phone send ${TARGET} --to +15550100002 --text hello`,
    body: {connection: 'test-a', messageId: '3EB0AA', to: '+15550100002'},
    status: 202,
    request: {
      route: `POST ${CONNECTION}/phone/messages`,
      body: {text: 'hello', to: '+15550100002'},
    },
    stdout: 'Sent from the phone of test-a to +15550100002 (3EB0AA).',
  },
  {
    command: `testing phone unlink ${TARGET} --device 74`,
    body: {connection: 'test-a', deviceId: 74, unlinked: true},
    request: {route: `POST ${CONNECTION}/phone/devices/74/unlink`},
    stdout: 'Unlinked device 74',
  },
  {
    command: `testing cloud get ${TARGET}`,
    body: {
      businessNumber: '+15550100001',
      connection: 'test-a',
      messages: [outbound],
      method: 'cloud_api',
      overrides: [],
    },
    request: {route: `GET ${CONNECTION}/cloud`},
    stdout: 'msg_1',
  },
  {
    command: `testing cloud message list ${TARGET} --customer +15550100002 --limit 5 --cursor c1`,
    body: {data: [{...outbound, direction: 'outbound'}], nextCursor: 'c2'},
    request: {
      route: `GET ${CONNECTION}/cloud/messages?after=c1&limit=5&customer=%2B15550100002`,
    },
    stdout: 'Next cursor\tc2',
  },
  {
    command: `testing cloud outbound list ${TARGET}`,
    body: {data: [], nextCursor: null},
    request: {route: `GET ${CONNECTION}/cloud/outbound`},
    stdout: 'No messages found.',
  },
  {
    command: `testing cloud outbound view msg_1 ${TARGET}`,
    body: outbound,
    request: {route: `GET ${CONNECTION}/cloud/outbound/msg_1`},
    stdout: 'msg_1',
  },
  {
    command: `testing cloud outbound status msg_1 ${TARGET} --status failed --error-code 131026`,
    body: {
      ...outbound,
      error: {code: 131026, title: 'Undeliverable'},
      status: 'failed',
    },
    request: {
      route: `POST ${CONNECTION}/cloud/outbound/msg_1/status`,
      body: {error: {code: 131026}, status: 'failed'},
    },
    stdout: '131026 Undeliverable',
  },
  {
    command: `testing cloud inbound send ${TARGET} --from +15550100002 --text hi`,
    body: {acceptedAt: '2026-12-01T10:00:00.000Z', messageId: 'msg_2'},
    status: 202,
    request: {
      route: `POST ${CONNECTION}/cloud/inbound`,
      body: {from: '+15550100002', message: {text: 'hi', type: 'text'}},
    },
    stdout: 'Accepted message msg_2',
  },
  {
    command: `testing cloud override create ${TARGET} --to +15550100002 --outcome hold --expires-in 60`,
    body: {
      expiresAt: '2026-12-01T10:01:00.000Z',
      outcome: 'hold',
      overrideId: 'ovr_1',
      to: '+15550100002',
    },
    status: 201,
    request: {
      route: `POST ${CONNECTION}/cloud/delivery-overrides`,
      body: {expiresInSeconds: 60, outcome: 'hold', to: '+15550100002'},
    },
    stdout: 'ovr_1',
  },
  {
    command: `testing cloud override delete ovr_1 ${TARGET}`,
    body: undefined,
    status: 204,
    request: {route: `DELETE ${CONNECTION}/cloud/delivery-overrides/ovr_1`},
    stdout: 'Deleted delivery override ovr_1.',
  },
])('$command', async ({body, command, request, status = 200, stdout}) => {
  const {requests, result} = await run(command, [{body, status}])
  expect(result.error, result.stderr).toBeUndefined()
  expect(result.stdout).toContain(stdout)
  expect(requests).toEqual([request])
})

test.each([
  [`testing phone unlink ${TARGET} --device 0`, '--device'],
  [`testing phone get --project ${PROJECT}`, 'connection'],
  ['testing phone get --connection test-a', '--project'],
])('refuses %s before any request', async (command, message) => {
  const {requests, result} = await run(command, [])
  expect(result.error).toBeDefined()
  expect(`${result.stderr}${result.error?.message ?? ''}`).toContain(message)
  expect(requests).toHaveLength(0)
})
