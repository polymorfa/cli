import {describe, expect, test} from 'vitest'

import {resolveApiHosts} from '../../src/context/hosts.js'

const EU = 'https://eu.platform.polymorfa.com'

describe('resolveApiHosts', () => {
  test('defaults to the EU hosts', () => {
    expect(resolveApiHosts({env: {}})).toEqual({
      messaging: 'https://eu.messaging.polymorfa.com',
      platform: EU,
      region: 'eu',
    })
  })

  test('picks the region from the flag, then the environment, then the profile', () => {
    const env = {POLYMORFA_REGION: 'br'}
    const profile = {region: 'br'} as const
    expect(resolveApiHosts({env, region: 'eu'}).region).toBe('eu')
    expect(resolveApiHosts({env, profile: {region: 'eu'}}).region).toBe('br')
    expect(resolveApiHosts({env: {}, profile})).toEqual({
      messaging: 'https://br.messaging.polymorfa.com',
      platform: EU,
      region: 'br',
    })
  })

  test('uses one origin for both services with POLYMORFA_BASE_URL', () => {
    expect(
      resolveApiHosts({
        env: {POLYMORFA_BASE_URL: 'http://127.0.0.1:4100/'},
        profile: {messagingBaseUrl: 'https://messaging.example.com'},
        region: 'br',
      }),
    ).toEqual({
      messaging: 'http://127.0.0.1:4100',
      platform: 'http://127.0.0.1:4100',
      region: null,
    })
  })

  test('lets a service override replace only its own host', () => {
    const env = {POLYMORFA_MESSAGING_BASE_URL: 'http://localhost:4200'}
    expect(resolveApiHosts({env})).toEqual({
      messaging: 'http://localhost:4200',
      platform: EU,
      region: null,
    })
    expect(
      resolveApiHosts({
        env: {
          ...env,
          POLYMORFA_BASE_URL: 'http://localhost:4100',
          POLYMORFA_PLATFORM_BASE_URL: 'http://localhost:4300',
        },
      }),
    ).toMatchObject({
      messaging: 'http://localhost:4200',
      platform: 'http://localhost:4300',
    })
  })

  test.each([
    ['http://api.example.com', 'must use HTTPS'],
    ['https://user:pass@api.example.com', 'must not contain credentials'],
    ['not a url', 'must be an absolute'],
  ])('refuses %s', (url, message) => {
    expect(() =>
      resolveApiHosts({env: {POLYMORFA_PLATFORM_BASE_URL: url}}),
    ).toThrow(`POLYMORFA_PLATFORM_BASE_URL ${message}`)
  })

  test('refuses an unknown region', () => {
    expect(() => resolveApiHosts({env: {POLYMORFA_REGION: 'us'}})).toThrow(
      'POLYMORFA_REGION must be one of: eu, br.',
    )
  })
})
