import {Readable} from 'node:stream'

import {runCommand} from '@oclif/test'
import {afterEach, describe, expect, test} from 'vitest'

import {
  startHttpServer,
  withEnvironment,
  type ResponseFixture,
  type TestHttpServer,
} from '../helpers/http-server.js'

const USERNAME_PATH = '/messaging/session_1/profile/username'
const SENT = {body: {data: {id: '901'}, success: true}}
const KEY = 'ZX81QP'

describe('usernames', () => {
  let server: TestHttpServer | undefined

  afterEach(async () => {
    await server?.close()
    server = undefined
  })

  describe('profile username', () => {
    test('views the username without a key', async () => {
      const result = await run('profile username view', {
        body: {
          data: {hasKey: true, state: 'ACTIVE', username: 'acme'},
          success: true,
        },
      })

      expect(result.error).toBeUndefined()
      expect(result.stdout).toBe(
        'Username\tacme\nState\tACTIVE\nProtected by a key\tyes\n',
      )
      expect(server!.requests[0]).toMatchObject({
        method: 'GET',
        url: USERNAME_PATH,
      })
    })

    test('says when there is no username', async () => {
      const result = await run('profile username view', {
        body: {
          data: {hasKey: false, state: null, username: null},
          success: true,
        },
      })

      expect(result.stdout).toBe('This Connection has no username.\n')
    })

    test('prints suggestions for an unavailable username', async () => {
      const result = await run('profile username check --username @acme', {
        body: {
          data: {available: false, suggestions: ['acme.hq', 'acme_1']},
          success: true,
        },
      })

      expect(result.error).toBeUndefined()
      expect(result.stdout).toBe(
        'acme is not available. WhatsApp suggests:\nacme.hq\nacme_1\n',
      )
      expect(server!.requests[0]?.url).toBe(
        `${USERNAME_PATH}/availability?username=acme`,
      )
    })

    test('sets and deletes the username', async () => {
      await run('profile username set --username acme', {body: {success: true}})
      expect(server!.requests[0]).toMatchObject({
        body: '{"username":"acme"}',
        method: 'PUT',
        url: USERNAME_PATH,
      })
      await server!.close()

      await run('profile username delete --yes', {body: {success: true}})
      expect(server!.requests[0]).toMatchObject({
        body: '',
        method: 'DELETE',
        url: USERNAME_PATH,
      })
    })

    test.each(['profile username delete', 'profile username key delete'])(
      '%s requires --yes',
      async (command) => {
        const result = await run(command, {body: {success: true}})

        expect(exitCode(result.error)).toBe(2)
        expect(server!.requests).toHaveLength(0)
      },
    )

    test('deletes the key', async () => {
      await run('profile username key delete --yes', {body: {success: true}})

      expect(server!.requests[0]).toMatchObject({
        method: 'DELETE',
        url: `${USERNAME_PATH}/key`,
      })
    })
  })

  describe('username key', () => {
    test.each(['1234', KEY])(
      'sets %s from standard input without printing it',
      async (key) => {
        const result = await withStdin(`${key}\n`, () =>
          run('profile username key set --json', {body: {success: true}}),
        )

        expect(result.error).toBeUndefined()
        expect(server!.requests[0]).toMatchObject({
          body: JSON.stringify({key}),
          method: 'PUT',
          url: `${USERNAME_PATH}/key`,
        })
        expect(result.stdout + result.stderr).not.toContain(key)
      },
    )

    test('sets the key from a named environment variable', async () => {
      const result = await run(
        'profile username key set --key-env MY_KEY',
        {body: {success: true}},
        {MY_KEY: KEY},
      )

      expect(result.error).toBeUndefined()
      expect(server!.requests[0]?.body).toBe(JSON.stringify({key: KEY}))
    })

    test.each(['12345', 'zx81qp', 'ZX81Q'])(
      'refuses %s before a request and does not repeat it',
      async (key) => {
        const result = await withStdin(key, () =>
          run('profile username key set', {body: {success: true}}),
        )

        expect(exitCode(result.error)).toBe(2)
        expect(result.stderr).toContain(
          'Username key must be 4 digits, or 6 uppercase letters and digits.',
        )
        expect(result.stderr).not.toContain(key)
        expect(server!.requests).toHaveLength(0)
      },
    )

    test('does not wait for a key at a terminal', async () => {
      const terminal = Object.assign(Readable.from([]), {isTTY: true})
      const result = await withStdinStream(terminal, () =>
        run('profile username key set', {body: {success: true}}),
      )

      expect(exitCode(result.error)).toBe(2)
      expect(result.stderr).toContain('--key-env')
    })

    test('redacts a key that an API error repeats', async () => {
      const result = await withStdin(KEY, () =>
        run(
          'profile username key set --json',
          apiError(400, 'invalid_parameter', `Bad key ${KEY}.`),
        ),
      )

      expect(exitCode(result.error)).toBe(2)
      expect(result.stderr).toContain('[REDACTED]')
      expect(result.stdout + result.stderr).not.toContain(KEY)
    })
  })

  describe('recipients', () => {
    const recipients = [
      ['message send text --body Hi --to', 'send'],
      ['message send image --url https://example.test/a.png --to', 'send'],
      ['message send video --url https://example.test/a.mp4 --to', 'send'],
      ['message send audio --url https://example.test/a.ogg --to', 'send'],
      ['message send document --url https://example.test/a.pdf --to', 'send'],
      ['message send poll --title Q --option A --option B --to', 'send'],
      ['message send template --name hello --language en --to', 'send'],
      ['message send location --lat 1 --long 2 --to', 'send'],
      ['message send contact --name Ada --phone +15551234567 --to', 'send'],
      ['message send buttons --body Hi --button reply:Yes=yes --to', 'send'],
      ['message react 900 --emoji 👍 --chat', 'react'],
      ['message mark-seen 900 --chat', 'seen'],
      ['message typing --state typing --chat', 'typing'],
      ['message star 900 --chat', 'star'],
    ] as const

    test.each(recipients)(
      '%s @username with a key',
      async (command, action) => {
        const result = await withStdin(KEY, () =>
          run(`${command} @example --username-key-stdin --json`, SENT),
        )

        expect(result.error).toBeUndefined()
        expect(server!.requests[0]?.url).toBe(
          `/messaging/session_1/messages/${action}`,
        )
        expect(conversation()).toEqual({username: 'example', usernameKey: KEY})
        expect(result.stdout + result.stderr).not.toContain(KEY)
      },
    )

    test('sends to a username without a key', async () => {
      const result = await run(
        'message send text --to @example --body Hi',
        SENT,
      )

      expect(result.stdout).toBe('Sent message 901 to @example.\n')
      expect(conversation()).toEqual({username: 'example'})
    })

    test('keeps sending to an ID by ID', async () => {
      await run('message send text --to 730000000001 --body Hi', SENT)

      expect(conversation()).toEqual({id: '730000000001'})
    })

    test('refuses a key without a username', async () => {
      const result = await withStdin(KEY, () =>
        run(
          'message send text --to 730000000001 --username-key-stdin --body Hi',
          SENT,
        ),
      )

      expect(exitCode(result.error)).toBe(2)
      expect(result.stderr).toContain('works only with a username')
      expect(server!.requests).toHaveLength(0)
    })

    test('refuses to read components and the key from one stream', async () => {
      const result = await withStdin('[]', () =>
        run(
          'message send template --name hello --language en --to @example --components - --username-key-stdin',
          SENT,
        ),
      )

      expect(exitCode(result.error)).toBe(2)
      expect(result.stderr).toContain('Use --username-key-env')
      expect(server!.requests).toHaveLength(0)
    })

    test('does not accept a username for a call permission request', async () => {
      const result = await run(
        'calls permission request @example --body Hi',
        SENT,
      )

      expect(exitCode(result.error)).toBe(2)
      expect(server!.requests).toHaveLength(0)
    })
  })

  describe('identity resolve', () => {
    const resolved = {
      body: {data: {id: '750000000001', username: 'example'}, success: true},
    }

    test('accepts a 6-character key', async () => {
      const result = await run(
        `identity resolve --username example --username-key ${KEY}`,
        resolved,
      )

      expect(result.error).toBeUndefined()
      expect(server!.requests[0]?.url).toBe(
        `/messaging/session_1/identities/resolve?username=example&usernameKey=${KEY}`,
      )
    })

    test('reads the key from standard input', async () => {
      const result = await withStdin(KEY, () =>
        run(
          'identity resolve --username example --username-key-stdin --json',
          resolved,
        ),
      )

      expect(result.error).toBeUndefined()
      expect(server!.requests[0]?.url).toContain(`usernameKey=${KEY}`)
      expect(result.stdout + result.stderr).not.toContain(KEY)
    })

    test('does not print a key given twice', async () => {
      const result = await run(
        `identity resolve --username example --username-key ${KEY} --username-key-env MY_KEY`,
        resolved,
        {MY_KEY: KEY},
      )

      expect(exitCode(result.error)).toBe(2)
      expect(result.stderr).toContain('Provide only one of')
      expect(result.stderr).not.toContain(KEY)
    })
  })

  describe('errors', () => {
    const text = 'message send text --to @example --body Hi'

    test.each([
      [
        'profile username set --username acme',
        409,
        'username_not_available',
        4,
        'polymorfa profile username check',
      ],
      [
        'profile username set --username acme',
        429,
        'username_change_limit',
        5,
        'From the API.',
      ],
      [
        'profile username set --username acme',
        403,
        'username_change_blocked',
        3,
        'From the API.',
      ],
      [text, 404, 'username_not_found', 4, 'Check the spelling.'],
      [text, 400, 'username_key_required', 2, '--username-key-stdin'],
      [
        text,
        403,
        'permission_denied',
        3,
        'WhatsApp usernames may not be available to your team',
      ],
      [
        'profile username view',
        403,
        'permission_denied',
        3,
        'WhatsApp usernames may not be available to your team',
      ],
    ])('%s: %i %s', async (command, status, code, exit, message) => {
      const result = await run(
        `${command} --json`,
        apiError(status, code, 'From the API.'),
      )

      expect(exitCode(result.error)).toBe(exit)
      const {error} = JSON.parse(result.stderr) as {
        error: {code: string; message: string}
      }
      expect(error.code).toBe(code)
      expect(error.message).toContain('From the API.')
      expect(error.message).toContain(message)
      expect(server!.requests).toHaveLength(1)
    })

    test.each([
      'message send text --to @example --body Hi',
      'message react 900 --emoji 👍 --chat @example',
      'identity resolve --username example',
    ])('%s spends one key attempt', async (command) => {
      const result = await withStdin(KEY, () =>
        run(
          `${command} --username-key-stdin`,
          apiError(429, 'username_key_rate_limited', 'From the API.', {
            'retry-after': '0',
          }),
        ),
      )

      expect(exitCode(result.error)).toBe(5)
      expect(result.stderr).toContain('From the API.')
      expect(server!.requests).toHaveLength(1)
    })

    test('does not mention usernames when an ID is refused', async () => {
      const result = await run(
        'message send text --to 730000000001 --body Hi',
        apiError(403, 'permission_denied', 'From the API.'),
      )

      expect(result.stderr).not.toContain('usernames')
    })
  })

  async function run(
    command: string,
    response: ResponseFixture,
    env: Readonly<Record<string, string>> = {},
  ) {
    server = await startHttpServer(response)
    return withEnvironment(
      {
        POLYMORFA_API_KEY: 'pmfa_AAECAwQFBgcICQoLDA0ODxAREhM73f-k',
        POLYMORFA_BASE_URL: server.baseUrl,
        POLYMORFA_CLIENT_TOKEN: undefined,
        ...env,
      },
      () => runCommand([...command.split(' '), '--connection', 'session_1']),
    )
  }

  function conversation(): unknown {
    return (JSON.parse(server!.requests[0]!.body) as {conversation: unknown})
      .conversation
  }
})

function apiError(
  status: number,
  code: string,
  message: string,
  headers: Readonly<Record<string, string>> = {},
): ResponseFixture {
  return {body: {data: null, error: {code, message}}, headers, status}
}

function exitCode(error: unknown): number | undefined {
  return (error as {oclif?: {exit?: number}} | undefined)?.oclif?.exit
}

async function withStdin<T>(value: string, run: () => Promise<T>): Promise<T> {
  return withStdinStream(Readable.from([value]), run)
}

async function withStdinStream<T>(
  stream: Readable,
  run: () => Promise<T>,
): Promise<T> {
  const descriptor = Object.getOwnPropertyDescriptor(process, 'stdin')
  Object.defineProperty(process, 'stdin', {configurable: true, value: stream})
  try {
    return await run()
  } finally {
    if (descriptor !== undefined)
      Object.defineProperty(process, 'stdin', descriptor)
  }
}
