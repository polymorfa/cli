import type {Client as PlatformClient} from '@polymorfa/sdk'
import {describe, expect, test} from 'vitest'

import {
  getSipEndpoints,
  renderSipEndpoints,
  trySipEndpoints,
  type SipRegionalEndpoints,
} from '../../src/services/sip-trunks.js'

const hosted = {
  status: 'hosted',
  host: 'sip.br.example.test',
  transports: [{transport: 'tls', port: 5061, srtp: 'required'}],
  rtp: {protocol: 'udp', portMin: 30000, portMax: 30499},
} as const

const notHosted = {
  status: 'sip_not_hosted',
  host: null,
  transports: [],
  rtp: null,
} as const

function clientAnswering(data: unknown): PlatformClient {
  return {
    sipTrunks: {
      endpoint: () =>
        Promise.resolve({data, metadata: {attempts: 1, status: 200}}),
    },
  } as unknown as PlatformClient
}

describe('regional SIP addresses', () => {
  test('returns the API object unchanged after checking every region', async () => {
    const data = {eu: notHosted, br: hosted}

    const result = await getSipEndpoints(clientAnswering(data))

    expect(result.data).toBe(data)
    expect(result.metadata).toEqual({attempts: 1, status: 200})
  })

  test.each([
    ['the single-address shape', hosted],
    ['a missing region', {eu: hosted}],
    ['a malformed region', {eu: hosted, br: {...notHosted, rtp: hosted.rtp}}],
    ['no object', null],
  ])('refuses %s with invalid_response', async (_, data) => {
    await expect(getSipEndpoints(clientAnswering(data))).rejects.toMatchObject({
      code: 'invalid_response',
    })
    await expect(trySipEndpoints(clientAnswering(data))).resolves.toBe(
      undefined,
    )
  })

  test('renders EU before Brazil with the region hint first', () => {
    const endpoints = {eu: notHosted, br: hosted} as SipRegionalEndpoints

    expect(renderSipEndpoints(endpoints).split('\n')).toEqual([
      'Use the entry for the region of the Connection the trunk calls through.',
      '',
      'EU',
      'This region has no SIP address.',
      '',
      'Brazil',
      'Host\tsip.br.example.test',
      'Transport\tTLS 5061, SRTP required',
      'RTP\tUDP 30000-30499',
      'Allow SIP and RTP in both directions between your PBX and the addresses sip.br.example.test resolves to.',
    ])
  })
})
