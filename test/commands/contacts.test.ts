import {runCommand} from '@oclif/test'
import {afterEach, describe, expect, test} from 'vitest'

import {
  startHttpServer,
  withEnvironment,
  type TestHttpServer,
} from '../helpers/http-server.js'

describe('contact commands', () => {
  let server: TestHttpServer | undefined

  afterEach(async () => {
    await server?.close()
    server = undefined
  })

  test('lists complete unpaged connection contacts as JSON', async () => {
    server = await startHttpServer({
      body: {data: [contact()], success: true},
      headers: {'request-id': 'req_contacts'},
    })

    const result = await apiKeyEnvironment(() =>
      runCommand('contact list --connection connection/main --json'),
    )

    expect(result.error).toBeUndefined()
    expect(JSON.parse(result.stdout)).toEqual({
      data: [contact()],
      metadata: {attempts: 1, requestId: 'req_contacts', status: 200},
    })
    expect(server.requests[0]?.url).toBe(
      '/messaging/connection%2Fmain/contacts',
    )
  })

  test('checks multiple phone numbers in one exact registration query', async () => {
    server = await startHttpServer({
      body: {
        data: [
          {exists: true, lid: '750000000001', phoneNumber: '+15551234567'},
          {exists: false, phoneNumber: '+15557654321'},
        ],
        success: true,
      },
    })

    const result = await apiKeyEnvironment(() =>
      runCommand(
        'contact check --connection session_1 --phone +15551234567 --phone +15557654321 --json',
      ),
    )

    expect(result.error).toBeUndefined()
    expect(JSON.parse(result.stdout)).toMatchObject({
      data: [{exists: true}, {exists: false}],
    })
    expect(server.requests[0]?.url).toBe(
      '/messaging/session_1/contacts/check?phone=%2B15551234567%2C%2B15557654321',
    )
  })

  test('rejects a client token before a Contacts request', async () => {
    server = await startHttpServer({body: {data: [], success: true}})

    const result = await clientTokenEnvironment(() =>
      runCommand('contact list --connection session_1 --json'),
    )

    expect(exitCode(result.error)).toBe(2)
    expect(result.stderr).toContain(
      'Contact commands require a server API key or project token',
    )
    expect(server.requests).toHaveLength(0)
  })

  test('lists and views contacts with POLYMORFA_PROJECT_TOKEN', async () => {
    server = await startHttpServer({
      body: {data: [contact()], success: true},
      headers: {'request-id': 'req_contacts_pt'},
    })

    const result = await projectTokenEnvironment(() =>
      runCommand('contact list --connection session_1 --json'),
    )

    expect(result.error).toBeUndefined()
    expect(JSON.parse(result.stdout)).toEqual({
      data: [contact()],
      metadata: {attempts: 1, requestId: 'req_contacts_pt', status: 200},
    })
    expect(server.requests[0]?.headers.authorization).toBe(
      'Bearer pmfa_pt_AAECAwQFBgcICQoLDA0ODxAREhM73f-k',
    )
  })

  test('views one stored connection contact through an encoded LID', async () => {
    server = await startHttpServer({body: {data: contact(), success: true}})

    const result = await apiKeyEnvironment(() =>
      runCommand('contact view 750000000001 --connection connection/main'),
    )

    expect(result.error).toBeUndefined()
    expect(result.stdout).toContain('Alice Example')
    expect(result.stdout).toContain('ID\t750000000001')
    expect(result.stdout).toContain('Phone\t+15551234567')
    expect(server.requests[0]?.url).toBe(
      '/messaging/connection%2Fmain/contacts/750000000001',
    )
  })

  test('returns a contact profile-picture URL without downloading it', async () => {
    server = await startHttpServer({
      body: {data: {url: 'https://example.com/alice.jpg'}, success: true},
    })

    const result = await apiKeyEnvironment(() =>
      runCommand('contact picture 750000000001 --connection session_1'),
    )

    expect(result.error).toBeUndefined()
    expect(result.stdout).toBe('https://example.com/alice.jpg\n')
    expect(server.requests[0]?.url).toBe(
      '/messaging/session_1/contacts/750000000001/picture',
    )
  })

  test('returns live WhatsApp user metadata separately from stored contact data', async () => {
    server = await startHttpServer({
      body: {data: userInfo(), success: true},
      headers: {'request-id': 'req_contact_info'},
    })

    const result = await apiKeyEnvironment(() =>
      runCommand('contact info 750000000001 --connection session_1 --json'),
    )

    expect(result.error).toBeUndefined()
    expect(JSON.parse(result.stdout)).toEqual({
      data: userInfo(),
      metadata: {attempts: 1, requestId: 'req_contact_info', status: 200},
    })
    expect(server.requests[0]?.url).toBe(
      '/messaging/session_1/contacts/750000000001/info',
    )
  })

  test("lists a contact's devices", async () => {
    server = await startHttpServer({
      body: {
        data: [
          {device: 0, id: '750000000001', phoneNumber: '+15550100001'},
          {device: 2, id: '750000000001'},
        ],
        success: true,
      },
    })

    const result = await apiKeyEnvironment(() =>
      runCommand('contact devices 750000000001 --connection session_1'),
    )

    expect(result.error).toBeUndefined()
    expect(result.stdout).toBe('0\t+15550100001\n2\t750000000001\n')
    expect(server.requests[0]?.url).toBe(
      '/messaging/session_1/contacts/750000000001/devices',
    )
  })

  test('renders complete business profile contact details', async () => {
    server = await startHttpServer({
      body: {data: businessProfile(), success: true},
    })

    const result = await apiKeyEnvironment(() =>
      runCommand(
        'contact business-profile 750000000001 --connection session_1',
      ),
    )

    expect(result.error).toBeUndefined()
    expect(result.stdout).toContain('ID\t750000000001')
    expect(result.stdout).toContain('Email\talice@example.com')
    expect(result.stdout).toContain('Category\tSoftware')
    expect(result.stdout).toContain('Website\thttps://example.com')
    expect(server.requests[0]?.url).toBe(
      '/messaging/session_1/contacts/750000000001/business-profile',
    )
  })

  for (const encryption of [
    'end_to_end',
    'hybrid',
    'not_end_to_end',
    undefined,
  ] as const) {
    test(`preserves optional contact encryption ${encryption ?? 'omitted'}`, async () => {
      const profile = {
        ...businessProfile(),
        ...(encryption === undefined ? {} : {encryption}),
      }
      server = await startHttpServer({body: {success: true, data: profile}})
      const result = await apiKeyEnvironment(() =>
        runCommand(
          'contact business-profile 750000000001 --connection session_1 --json',
        ),
      )
      expect(result.error, result.stderr).toBeUndefined()
      expect(JSON.parse(result.stdout) as {data: unknown}).toMatchObject({
        data: profile,
      })
      const plain = await apiKeyEnvironment(() =>
        runCommand(
          'contact business-profile 750000000001 --connection session_1',
        ),
      )
      expect(plain.error, plain.stderr).toBeUndefined()
      if (encryption === undefined)
        expect(plain.stdout).not.toContain('Encryption')
      else expect(plain.stdout).toContain(`Encryption\t${encryption}`)
    })
  }

  test('lists exact blocklist hash and JIDs', async () => {
    server = await startHttpServer({
      body: {
        data: {hash: 'hash_1', contacts: [{id: '750000000002'}]},
        success: true,
      },
    })

    const result = await apiKeyEnvironment(() =>
      runCommand('contact blocklist --connection session_1 --json'),
    )

    expect(result.error).toBeUndefined()
    expect(JSON.parse(result.stdout)).toEqual({
      data: {hash: 'hash_1', contacts: [{id: '750000000002'}]},
      metadata: {attempts: 1, status: 200},
    })
    expect(server.requests[0]?.url).toBe(
      '/messaging/session_1/contacts/blocked',
    )
  })

  test.each(['block', 'unblock'] as const)(
    '%s maps to the exact reversible contact action with idempotency',
    async (action) => {
      server = await startHttpServer({
        body: {message: `Contact ${action}ed.`, success: true},
      })

      const result = await apiKeyEnvironment(() =>
        runCommand(
          `contact ${action} 750000000001 --connection connection/main --idempotency-key ${action}_alice --json`,
        ),
      )

      expect(result.error).toBeUndefined()
      expect(JSON.parse(result.stdout)).toEqual({
        data: {message: `Contact ${action}ed.`, success: true},
        metadata: {attempts: 1, status: 200},
      })
      expect(server.requests[0]).toMatchObject({
        body: '',
        method: 'POST',
        url: `/messaging/connection%2Fmain/contacts/750000000001/${action}`,
      })
      expect(server.requests[0]?.headers['idempotency-key']).toBe(
        `${action}_alice`,
      )
    },
  )

  async function apiKeyEnvironment<T>(run: () => Promise<T>): Promise<T> {
    if (server === undefined) throw new Error('Test server was not started.')
    return withEnvironment(
      {
        POLYMORFA_API_KEY: 'pmfa_AAECAwQFBgcICQoLDA0ODxAREhM73f-k',
        POLYMORFA_BASE_URL: server.baseUrl,
        POLYMORFA_CLIENT_TOKEN: undefined,
        POLYMORFA_PROJECT_TOKEN: undefined,
      },
      run,
    )
  }

  async function clientTokenEnvironment<T>(run: () => Promise<T>): Promise<T> {
    if (server === undefined) throw new Error('Test server was not started.')
    return withEnvironment(
      {
        POLYMORFA_API_KEY: undefined,
        POLYMORFA_BASE_URL: server.baseUrl,
        POLYMORFA_CLIENT_TOKEN: 'pmfa_ct_cG1mYV9jdF9icm93c2Vy',
        POLYMORFA_PROJECT_TOKEN: undefined,
      },
      run,
    )
  }

  async function projectTokenEnvironment<T>(run: () => Promise<T>): Promise<T> {
    if (server === undefined) throw new Error('Test server was not started.')
    return withEnvironment(
      {
        POLYMORFA_API_KEY: undefined,
        POLYMORFA_BASE_URL: server.baseUrl,
        POLYMORFA_CLIENT_TOKEN: undefined,
        POLYMORFA_PROJECT_TOKEN: 'pmfa_pt_AAECAwQFBgcICQoLDA0ODxAREhM73f-k',
      },
      run,
    )
  }
})

function contact() {
  return {
    businessName: 'Alice Software',
    id: '750000000001',
    name: 'Alice Example',
    phoneNumber: '+15551234567',
    profileUrl: 'https://example.com/alice.jpg',
    pushName: 'Alice',
    username: 'alice',
  }
}

function userInfo() {
  return {
    devices: [{id: '750000000001', device: 1}],
    id: '750000000001',
    phoneNumber: '+15551234567',
    pictureId: 'picture_1',
    status: 'Available',
    username: 'alice',
    verifiedName: 'Alice Software',
  }
}

function businessProfile() {
  return {
    id: '750000000001',
    address: '1 Example Street',
    categories: [{id: 'software', name: 'Software'}],
    coverPhotoId: 'cover_1',
    description: 'Tools for developers.',
    email: 'alice@example.com',
    hours: [
      {
        closeTime: '17:00',
        dayOfWeek: 'MONDAY',
        mode: 'OPEN',
        openTime: '09:00',
      },
    ],
    hoursTimeZone: 'America/New_York',
    options: {cartEnabled: 'true'},
    websites: ['https://example.com'],
  }
}

function exitCode(error: unknown): number | undefined {
  return (error as {oclif?: {exit?: number}} | undefined)?.oclif?.exit
}
