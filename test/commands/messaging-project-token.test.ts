import {runCommand} from '@oclif/test'
import {AsyncEntry} from '@napi-rs/keyring'
import {mkdtemp, rm, writeFile} from 'node:fs/promises'
import {homedir} from 'node:os'
import {join} from 'node:path'
import {afterEach, describe, expect, test, vi} from 'vitest'

import {
  startHttpServer,
  withEnvironment,
  type TestHttpServer,
} from '../helpers/http-server.js'

const project = '11111111-1111-4111-8111-111111111111'
const otherProject = '22222222-2222-4222-8222-222222222222'
const projectToken = 'pmfa_pt_AAECAwQFBgcICQoLDA0ODxAREhM73f-k'
const clientToken = 'pmfa_ct_cG1mYV9jdF9icm93c2Vy'
const sendText =
  'message send text --connection session_1 --to +15551234567 --body Hello --json'

describe('Messaging commands with project tokens', () => {
  let server: TestHttpServer | undefined
  let configDirectory: string | undefined

  afterEach(async () => {
    vi.restoreAllMocks()
    await server?.close()
    server = undefined
    if (configDirectory !== undefined) {
      await rm(configDirectory, {force: true, recursive: true})
      configDirectory = undefined
    }
  })

  async function withProjectTokenProfile<T>(run: () => Promise<T>): Promise<T> {
    configDirectory = await mkdtemp(join(homedir(), '.polymorfa-cli-tests-'))
    await writeFile(
      join(configDirectory, 'config.json'),
      JSON.stringify({
        version: 2,
        activeProfile: 'bound',
        profiles: {
          bound: {
            credential: {
              kind: 'projectToken',
              account: 'profile:bound:projectToken',
            },
            owner: 'project',
            project,
          },
        },
      }),
    )
    vi.spyOn(AsyncEntry.prototype, 'getPassword').mockResolvedValue(
      projectToken,
    )
    return withEnvironment(
      {
        POLYMORFA_CONFIG_DIR: configDirectory,
        POLYMORFA_BASE_URL: server!.baseUrl,
        POLYMORFA_API_KEY: undefined,
        POLYMORFA_CLIENT_TOKEN: undefined,
        POLYMORFA_PROJECT_TOKEN: undefined,
      },
      run,
    )
  }

  test('a project-token profile sends a text message', async () => {
    server = await messageServer()

    const result = await withProjectTokenProfile(() => runCommand(sendText))

    expect(result.error, result.stderr).toBeUndefined()
    expect(result.stdout).not.toContain(projectToken)
    expect(server.requests).toHaveLength(1)
    expect(server.requests[0]).toMatchObject({
      method: 'POST',
      url: '/messaging/session_1/messages/send',
    })
    expect(server.requests[0]?.headers.authorization).toBe(
      `Bearer ${projectToken}`,
    )
  })

  test('POLYMORFA_PROJECT_TOKEN sends a text message', async () => {
    server = await messageServer()

    const result = await withEnvironment(
      {
        POLYMORFA_BASE_URL: server.baseUrl,
        POLYMORFA_API_KEY: undefined,
        POLYMORFA_CLIENT_TOKEN: undefined,
        POLYMORFA_PROJECT_TOKEN: projectToken,
      },
      () => runCommand(sendText),
    )

    expect(result.error, result.stderr).toBeUndefined()
    expect(server.requests[0]?.headers.authorization).toBe(
      `Bearer ${projectToken}`,
    )
  })

  test.each([
    ['group list --connection session_1', 'GET', '/messaging/session_1/groups'],
    [
      'presence view --connection session_1',
      'GET',
      '/messaging/session_1/presence',
    ],
    [
      'campaign list --project-slug launch',
      'GET',
      '/messaging/projects/launch/campaigns',
    ],
  ])(
    'a project-token profile reaches the API for %s',
    async (command, method, url) => {
      server = await startHttpServer({body: {data: [], success: true}})

      await withProjectTokenProfile(() => runCommand(`${command} --json`))

      expect(server.requests).toHaveLength(1)
      expect(server.requests[0]).toMatchObject({method, url})
      expect(server.requests[0]?.headers.authorization).toBe(
        `Bearer ${projectToken}`,
      )
    },
  )

  test('a project-token profile cannot send for another --project', async () => {
    server = await messageServer()

    const result = await withProjectTokenProfile(() =>
      runCommand(`${sendText} --project ${otherProject}`),
    )

    expect(result.error).toBeDefined()
    expect(result.stderr).toContain(
      'A project-token profile cannot access a different --project.',
    )
    expect(server.requests).toHaveLength(0)
  })

  test('a refused command names the credential it needs', async () => {
    server = await messageServer()

    const result = await withProjectTokenProfile(() =>
      runCommand('routing-policy get --scope team --json'),
    )

    expect(result.error).toBeDefined()
    expect(result.stderr).toContain(
      'Team Hybrid routing commands require a server API key; project and Messaging client tokens do not have Team Hybrid routing access.',
    )
    expect(server.requests).toHaveLength(0)
  })

  test('a client token still sends a text message', async () => {
    server = await messageServer()

    const result = await withEnvironment(
      {
        POLYMORFA_BASE_URL: server.baseUrl,
        POLYMORFA_API_KEY: undefined,
        POLYMORFA_CLIENT_TOKEN: clientToken,
        POLYMORFA_PROJECT_TOKEN: undefined,
      },
      () => runCommand(sendText),
    )

    expect(result.error, result.stderr).toBeUndefined()
    expect(server.requests).toHaveLength(1)
    expect(server.requests[0]?.headers.authorization).toBe(
      `Bearer ${clientToken}`,
    )
  })

  test('a client token is still refused before a group request', async () => {
    server = await messageServer()

    const result = await withEnvironment(
      {
        POLYMORFA_BASE_URL: server.baseUrl,
        POLYMORFA_API_KEY: undefined,
        POLYMORFA_CLIENT_TOKEN: clientToken,
        POLYMORFA_PROJECT_TOKEN: undefined,
      },
      () => runCommand('group list --connection session_1 --json'),
    )

    expect(result.error).toBeDefined()
    expect(result.stderr).toContain(
      'Groups commands require a server API key or project token; Messaging client tokens do not have this access.',
    )
    expect(result.stderr).not.toContain(clientToken)
    expect(server.requests).toHaveLength(0)
  })
})

async function messageServer(): Promise<TestHttpServer> {
  return startHttpServer({
    body: {
      data: {
        id: '740000000001',
        conversation: {id: '730000000001', phoneNumber: '+15551234567'},
        type: 'text',
        timestamp: '2026-08-19T20:00:00.000Z',
      },
      success: true,
    },
  })
}
