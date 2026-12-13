import {captureOutput} from '@oclif/test'
import {beforeEach, describe, expect, it, vi} from 'vitest'

import type {AccountDeviceAuthService} from '../../src/account-device/service.js'
import {AccountDeviceError} from '../../src/account-device/transport.js'
import AccountLogin from '../../src/commands/account/login.js'
import AccountTokenCreate from '../../src/commands/account/token/create.js'
import {CONFIG, serviceFixture} from './service-fixture.js'

const context = vi.hoisted(() => ({
  service: undefined as AccountDeviceAuthService | undefined,
  waits: [] as number[],
  tick: (milliseconds: number) => {
    void milliseconds
  },
}))
vi.mock('../../src/account-device/factory.js', () => ({
  createAccountDeviceAuthService: () => context.service,
}))
vi.mock('../../src/account-device/command.js', async (original) => ({
  ...(await original<typeof import('../../src/account-device/command.js')>()),
  waitForAccountDevicePoll: (milliseconds: number, signal: AbortSignal) => {
    signal.throwIfAborted()
    context.waits.push(milliseconds)
    context.tick(milliseconds)
    return Promise.resolve()
  },
}))

const ROOT = new URL('../../', import.meta.url).pathname
const TEAM = '11111111-1111-4111-8111-111111111111'
const PROJECT = '22222222-2222-4222-8222-222222222222'
const TOKEN = 'pmfa_pt_synthetic-project-token'
const TOKENS_PATH = `/api/account/device/projects/${PROJECT}/tokens`

function create(...extra: string[]) {
  return captureOutput(() =>
    AccountTokenCreate.run(
      [
        ...['--team', TEAM, '--project', PROJECT],
        ...['--scope', 'messages:write', '--scope', 'webhooks:manage'],
        ...extra,
      ],
      ROOT,
    ),
  )
}
function refusal(result: {stderr: string}): unknown {
  const line = result.stderr.trim().split('\n').at(-1) ?? ''
  return (JSON.parse(line) as {error: {code: string}}).error.code
}

describe('account token create', () => {
  let fixture: Awaited<ReturnType<typeof serviceFixture>>
  beforeEach(async () => {
    fixture = await serviceFixture()
    context.service = fixture.service
    context.tick = fixture.tick
    const login = await captureOutput(() =>
      AccountLogin.run(
        [
          ...['--profile', 'own', '--api-origin', CONFIG.issuer],
          ...['--console-origin', CONFIG.consoleOrigin, '--json'],
        ],
        ROOT,
      ),
    )
    expect(login.error, login.stderr).toBeUndefined()
    context.waits = []
  })
  const mints = () =>
    fixture.calls.filter((entry) => entry.path === TOKENS_PATH)

  it('waits for approval, then sends the same request with the approval', async () => {
    const result = await create('--label', 'Support bot', '--json')
    expect(result.error, result.stderr).toBeUndefined()
    expect(JSON.parse(result.stdout)).toEqual({
      projectId: PROJECT,
      token: TOKEN,
      last4: 'oken',
      tokenId: '44444444-4444-4444-8444-444444444444',
    })
    expect(JSON.parse(result.stderr)).toMatchObject({
      approvalUrl: `${CONFIG.consoleOrigin}/verify/${fixture.approval.id}`,
    })
    expect(result.stderr).not.toContain(TOKEN)
    const [first, second] = mints()
    expect(mints()).toHaveLength(2)
    expect(first!.headers.has('polymorfa-step-up')).toBe(false)
    expect(second!.headers.get('polymorfa-step-up')).toBe(fixture.approval.id)
    expect(second!.body).toEqual(first!.body)
    expect(first!.body).toEqual({
      scopes: ['messages:write', 'webhooks:manage'],
      ownerType: 'service_account',
      label: 'Support bot',
    })
    expect(context.waits).toEqual([3000, 3000])
  })

  it('keeps waiting when the sign-in cannot be refreshed for a moment', async () => {
    const service = fixture.service as unknown as {
      jwt: (...values: unknown[]) => Promise<unknown>
    }
    const refresh = service.jwt.bind(service)
    let calls = 0
    vi.spyOn(service, 'jwt').mockImplementation((...values) =>
      // The first call sends the request and the second is the first poll.
      ++calls === 2
        ? Promise.reject(new AccountDeviceError('authority_unavailable'))
        : refresh(...values),
    )
    const result = await create('--json')
    expect(result.error, result.stderr).toBeUndefined()
    expect(context.waits).toEqual([3000, 3000, 3000])
    expect(mints()).toHaveLength(2)
  })

  it.each([
    ['denied', 'approval_declined'],
    ['expired', 'approval_expired'],
    ['used', 'approval_expired'],
  ])('creates nothing when the approval is %s', async (status, code) => {
    fixture.approval.statuses = ['pending', status]
    const result = await create('--json')
    expect(result.error).toBeDefined()
    expect(refusal(result)).toBe(code)
    expect(result.stdout).toBe('')
    expect(mints()).toHaveLength(1)
  })

  it.each([
    'https://elsewhere.example.invalid/verify/33333333-3333-4333-8333-333333333333',
    `${CONFIG.consoleOrigin}/verify/33333333-3333-4333-8333-333333333334`,
    `${CONFIG.consoleOrigin}/device`,
  ])('never shows an approval link it does not recognize: %s', async (url) => {
    fixture.approval.url = url
    const result = await create('--json')
    expect(refusal(result)).toBe('invalid_response')
    expect(result.stderr).not.toContain(url)
    expect(context.waits).toEqual([])
  })

  it.each([
    ['a lost connection', () => Response.error()],
    [
      'a server error',
      () => Response.json({code: 'step_up_unavailable'}, {status: 503}),
    ],
    ['an unreadable answer', () => Response.json({token: 'other'})],
  ])('says the result is unknown after %s', async (_name, mint) => {
    fixture.approval.mint = mint
    const result = await create('--json')
    expect(refusal(result)).toBe('outcome_unknown')
    expect(result.stdout).toBe('')
    expect(mints()).toHaveLength(2)
  })

  it('reports an approval that was spent by another request', async () => {
    fixture.approval.mint = () =>
      Response.json({code: 'approval_invalid'}, {status: 403})
    expect(refusal(await create('--json'))).toBe('approval_expired')
  })

  it.each([
    ['no scope', ['--team', TEAM, '--project', PROJECT]],
    ['an owner it does not know', ['--owner', 'organization']],
    ['an expiry that is too long', ['--lifetime-days', '366']],
  ])('refuses %s before any request', async (name, flags) => {
    const before = fixture.calls.length
    const result =
      name === 'no scope'
        ? await captureOutput(() => AccountTokenCreate.run(flags, ROOT))
        : await create(...flags)
    expect(result.error).toBeDefined()
    expect(fixture.calls).toHaveLength(before)
  })

  it('refuses a project that is not a UUID before asking for approval', async () => {
    const result = await create('--project', '../keys', '--json')
    expect(result.error).toBeDefined()
    expect(mints()).toHaveLength(0)
  })
})
