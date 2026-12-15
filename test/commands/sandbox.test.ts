import {runCommand} from '@oclif/test'
import {createHash} from 'node:crypto'
import {mkdtemp, readFile, rm, stat, writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {afterEach, describe, expect, test} from 'vitest'

import {openBrowser} from '../../src/commands/sandbox/claim.js'
import {resolveListenerEnvironment} from '../../src/context/environment.js'
import {
  countLeadingZeroBits,
  extractClaimToken,
  solveSandboxPow,
} from '../../src/services/sandbox.js'
import {
  startHttpSequenceServer,
  startHttpServer,
  withEnvironment,
} from '../helpers/http-server.js'

describe('sandbox commands', () => {
  const tempDirs: string[] = []

  afterEach(async () => {
    await Promise.all(
      tempDirs.splice(0).map((dir) => rm(dir, {force: true, recursive: true})),
    )
  })

  test('solves SHA-256 Proof-of-Work challenges accurately', () => {
    const nonce = 'a1b2c3d4e5f60718293a4b5c6d7e8f90'
    const solution = solveSandboxPow(nonce, 10)
    const digest = createHash('sha256').update(`${nonce}:${solution}`).digest()
    expect(countLeadingZeroBits(digest)).toBeGreaterThanOrEqual(10)
  })

  test('extracts claim tokens from bare tokens and claim URLs', () => {
    const token = 'claim_token_0123456789abcdefABCDEF'
    expect(extractClaimToken(token)).toEqual({
      claimToken: token,
      consoleOrigin: 'https://www.polymorfa.com',
    })
    expect(
      extractClaimToken(`https://staging.polymorfa.com/claim/${token}`),
    ).toEqual({
      claimToken: token,
      consoleOrigin: 'https://staging.polymorfa.com',
    })
  })

  test('sandbox create solves PoW, writes mode-0600 env file, and returns regional URLs', async () => {
    const nonce = '0123456789abcdef0123456789abcdef'
    const challengeId = '019b0f86-7d43-7e61-ae2f-d76289a3b400'
    const projectId = '019b0f86-7d43-7e61-ae2f-d76289a3b403'
    const apiKey = 'pmfa_sbx_testkey0123456789abcdef0123456789abcdef'
    const claimToken = 'claim_token_0123456789abcdefABCDEF'

    const server = await startHttpSequenceServer([
      {
        body: {
          data: {
            algorithm: 'sha256',
            challengeId,
            difficulty: 8,
            expiresAt: '2026-12-13T16:00:00.000Z',
            nonce,
          },
        },
        status: 200,
      },
      {
        body: {
          data: {
            apiKey,
            channel: 'whatsapp',
            claimToken,
            claimUrl: `https://www.polymorfa.com/claim/${claimToken}`,
            connections: [
              {
                connectionId: 'sandbox-sender',
                id: '019b0f86-7d43-7e61-ae2f-d76289a3b404',
                method: 'linked_device',
                name: 'Sandbox Sender',
                phone: '+15550100001',
                role: 'sender',
                status: 'CONNECTED',
                testMode: true,
              },
              {
                connectionId: 'sandbox-recipient',
                id: '019b0f86-7d43-7e61-ae2f-d76289a3b405',
                method: 'linked_device',
                name: 'Sandbox Recipient',
                phone: '+15550100002',
                role: 'recipient',
                status: 'CONNECTED',
                testMode: true,
              },
            ],
            endpoints: {
              messagingBaseUrl: 'https://br.messaging.polymorfa.com',
              platformBaseUrl: 'https://eu.platform.polymorfa.com',
            },
            env: {
              POLYMORFA_API_KEY: apiKey,
              POLYMORFA_CONNECTION_ID: 'sandbox-sender',
              POLYMORFA_MESSAGING_URL: 'https://br.messaging.polymorfa.com',
              POLYMORFA_PLATFORM_URL: 'https://eu.platform.polymorfa.com',
              POLYMORFA_PROJECT_ID: projectId,
              POLYMORFA_REGION: 'br',
              POLYMORFA_TEST_RECIPIENT_CONNECTION_ID: 'sandbox-recipient',
              POLYMORFA_TEST_RECIPIENT_PHONE: '+15550100002',
            },
            expiresAt: '2026-12-16T15:00:00.000Z',
            keyPrefix: 'pmfa_sbx_',
            limits: {
              maxMessageBodyBytes: 16_384,
              maxTotalMessages: 200,
              messagesPerMinute: 15,
              requestsPerMinute: 30,
              webhooks: 'cli_listen_only',
            },
            projectId,
            region: 'br',
            sandboxId: '019b0f86-7d43-7e61-ae2f-d76289a3b401',
            verification: {
              listenCommand:
                'polymorfa listen --forward-to http://localhost:3000/webhook',
              sendMessageUrl:
                'https://br.messaging.polymorfa.com/messaging/sandbox-sender/messages/send',
              simulateInboundUrl: `https://br.messaging.polymorfa.com/messaging/testing/projects/${projectId}/connections/sandbox-recipient/phone/messages`,
            },
          },
        },
        status: 201,
      },
    ])

    const dir = await mkdtemp(join(tmpdir(), 'polymorfa-sandbox-cli-'))
    tempDirs.push(dir)
    const envFile = join(dir, '.env.sandbox')

    try {
      const result = await withEnvironment(
        {POLYMORFA_PLATFORM_URL: server.baseUrl},
        () =>
          runCommand(
            `sandbox create --region br --name "Bot Demo" --env-file ${envFile} --json`,
          ),
      )
      expect(result.error, result.stderr).toBeUndefined()
      expect(server.requests).toHaveLength(2)
      expect(server.requests[0]?.url).toBe('/public/sandbox/challenge')
      expect(server.requests[1]?.url).toBe('/public/sandbox')

      const createBody = JSON.parse(server.requests[1]!.body) as {
        challengeId: string
        name: string
        region: string
        solution: string
      }
      expect(createBody.challengeId).toBe(challengeId)
      expect(createBody.region).toBe('br')
      expect(createBody.name).toBe('Bot Demo')
      const digest = createHash('sha256')
        .update(`${nonce}:${createBody.solution}`)
        .digest()
      expect(countLeadingZeroBits(digest)).toBeGreaterThanOrEqual(8)

      const parsed = JSON.parse(result.stdout) as {
        apiKey: string
        claimUrl: string
        envFile: string
        region: string
      }
      expect(parsed.apiKey).toBe(apiKey)
      expect(parsed.region).toBe('br')
      expect(parsed.claimUrl).toBe(
        `https://www.polymorfa.com/claim/${claimToken}`,
      )
      expect(parsed.envFile).toBe(envFile)

      const written = await readFile(envFile, 'utf8')
      expect(written).toContain(`POLYMORFA_API_KEY=${apiKey}`)
      expect(written).toContain(
        'POLYMORFA_MESSAGING_URL=https://br.messaging.polymorfa.com',
      )
      const fileStat = await stat(envFile)
      expect(fileStat.mode & 0o777).toBe(0o600)
    } finally {
      await server.close()
    }
  })

  test('sandbox claim fetches preview metadata from claim URL', async () => {
    const claimToken = 'claim_token_0123456789abcdefABCDEF'
    const server = await startHttpServer({
      body: {
        data: {
          channel: 'whatsapp',
          claimedAt: null,
          connectionCount: 2,
          connections: [
            {
              connectionId: 'sandbox-sender',
              name: 'Sandbox Sender',
              phone: '+15550100001',
            },
          ],
          createdAt: '2026-12-13T15:00:00.000Z',
          expiresAt: '2026-12-16T15:00:00.000Z',
          projectId: '019b0f86-7d43-7e61-ae2f-d76289a3b403',
          projectName: 'Bot Demo',
          region: 'eu',
          sandboxId: '019b0f86-7d43-7e61-ae2f-d76289a3b401',
          status: 'unclaimed',
        },
      },
      status: 200,
    })

    try {
      const result = await withEnvironment(
        {POLYMORFA_PLATFORM_URL: server.baseUrl},
        () =>
          runCommand(
            `sandbox claim https://www.polymorfa.com/claim/${claimToken} --json`,
          ),
      )
      expect(result.error, result.stderr).toBeUndefined()
      expect(server.requests[0]?.url).toBe(
        `/public/sandbox/claim/${claimToken}`,
      )
      const parsed = JSON.parse(result.stdout) as {
        claimUrl: string
        opened: boolean
        region: string
        status: string
      }
      expect(parsed.status).toBe('unclaimed')
      expect(parsed.region).toBe('eu')
      expect(parsed.opened).toBe(false)
      expect(parsed.claimUrl).toBe(
        `https://www.polymorfa.com/claim/${claimToken}`,
      )
    } finally {
      await server.close()
    }
  })

  test('sandbox create fails preflight before contacting API when env file exists without --force', async () => {
    const server = await startHttpServer({body: {}, status: 200})
    const dir = await mkdtemp(join(tmpdir(), 'polymorfa-sandbox-preflight-'))
    tempDirs.push(dir)
    const existing = join(dir, '.env')
    await writeFile(existing, 'EXISTING=1\n', 'utf8')

    try {
      const result = await withEnvironment(
        {POLYMORFA_PLATFORM_URL: server.baseUrl},
        () => runCommand(`sandbox create --env-file ${existing}`),
      )
      expect(result.error).toBeDefined()
      expect(server.requests).toHaveLength(0)
    } finally {
      await server.close()
    }
  })

  test('sandbox create human output includes env-loading command when writing an env file', async () => {
    const nonce = '0123456789abcdef0123456789abcdef'
    const challengeId = '019b0f86-7d43-7e61-ae2f-d76289a3b400'
    const projectId = '019b0f86-7d43-7e61-ae2f-d76289a3b403'
    const apiKey = 'pmfa_sbx_testkey0123456789abcdef0123456789abcdef'
    const claimToken = 'claim_token_0123456789abcdefABCDEF'
    const server = await startHttpSequenceServer([
      {
        body: {
          data: {
            algorithm: 'sha256',
            challengeId,
            difficulty: 6,
            expiresAt: '2026-12-13T16:00:00.000Z',
            nonce,
          },
        },
        status: 200,
      },
      {
        body: {
          data: {
            apiKey,
            channel: 'whatsapp',
            claimToken,
            claimUrl: `https://www.polymorfa.com/claim/${claimToken}`,
            connections: [],
            endpoints: {
              messagingBaseUrl: 'https://eu.messaging.polymorfa.com',
              platformBaseUrl: 'https://eu.platform.polymorfa.com',
            },
            env: {
              POLYMORFA_API_KEY: apiKey,
              POLYMORFA_PROJECT_ID: projectId,
            },
            expiresAt: '2026-12-16T15:00:00.000Z',
            keyPrefix: 'pmfa_sbx_',
            limits: {
              maxMessageBodyBytes: 16_384,
              maxTotalMessages: 200,
              messagesPerMinute: 15,
              requestsPerMinute: 30,
              webhooks: 'cli_listen_only',
            },
            projectId,
            region: 'eu',
            sandboxId: '019b0f86-7d43-7e61-ae2f-d76289a3b401',
            verification: {
              listenCommand:
                'polymorfa listen --forward-to http://localhost:3000/webhook',
              sendMessageUrl:
                'https://eu.messaging.polymorfa.com/messaging/sandbox-sender/messages/send',
              simulateInboundUrl: `https://eu.messaging.polymorfa.com/messaging/testing/projects/${projectId}/connections/sandbox-recipient/phone/messages`,
            },
          },
        },
        status: 201,
      },
    ])

    const dir = await mkdtemp(join(tmpdir(), 'polymorfa-sandbox-human-'))
    tempDirs.push(dir)
    const envFile = join(dir, '.env')

    try {
      const result = await withEnvironment(
        {POLYMORFA_PLATFORM_URL: server.baseUrl},
        () => runCommand(`sandbox create --env-file ${envFile}`),
      )
      expect(result.error, result.stderr).toBeUndefined()
      expect(result.stdout).toContain(`set -a; source ${envFile}; set +a`)
      expect(result.stdout).toContain('polymorfa listen --forward-to')
    } finally {
      await server.close()
    }
  })

  test('openBrowser resolves false cleanly when launcher executable is missing', async () => {
    await expect(
      openBrowser(
        'https://www.polymorfa.com/claim/claim_token_0123456789abcdef',
        'linux',
        'definitely-nonexistent-browser-launcher-binary',
      ),
    ).resolves.toBe(false)
  })

  test('resolveListenerEnvironment recognizes pmfa_sbx_, POLYMORFA_PROJECT_ID, and POLYMORFA_PLATFORM_URL', async () => {
    const projectId = '019b0f86-7d43-7e61-ae2f-d76289a3b403'
    const resolved = await resolveListenerEnvironment({
      env: {
        POLYMORFA_API_KEY: 'pmfa_sbx_testkey0123456789abcdef0123456789abcdef',
        POLYMORFA_PLATFORM_URL: 'https://eu.platform.polymorfa.com',
        POLYMORFA_PROJECT_ID: projectId,
      },
    })
    expect(resolved.principalType).toBe('project_token')
    expect(resolved.projectId).toBe(projectId)
    expect(resolved.baseUrl).toBe('https://eu.platform.polymorfa.com')
  })
})
