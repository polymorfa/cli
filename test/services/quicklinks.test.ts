import {PolymorfaConflictError} from '@polymorfa/sdk'
import {describe, expect, it, vi} from 'vitest'
import {createQuickLink} from '../../src/services/quicklinks.js'

describe('QuickLink creation', () => {
  it('rejects per-link presentation and project replacement before transport', async () => {
    const create = vi.fn()
    const client = {quickLinks: {create}}
    await expect(
      createQuickLink(client as never, {theme: 'light'}),
    ).rejects.toThrow('saved settings')
    await expect(
      createQuickLink(client as never, {projectId: 'other'}, 'selected'),
    ).rejects.toThrow('conflicts')
    expect(create).not.toHaveBeenCalled()
  })
  it('forwards nested configuration with the selected project', async () => {
    const create = vi.fn(() =>
      Promise.resolve({
        data: {
          data: {
            id: 'ql_test',
            url: 'https://example.test/connect/test',
            expiresAt: null,
          },
        },
        metadata: {status: 201},
      }),
    )
    const configuration = {
      connectionPreference: 'linked',
      historySync: {consent: 'ask'},
    }
    const result = await createQuickLink(
      {quickLinks: {create}} as never,
      {configuration},
      'project',
    )
    expect(create).toHaveBeenCalledWith({projectId: 'project', configuration})
    expect(result.data.expiresAt).toBeNull()
  })

  it('names the likely reason when the API sends only the general conflict message', async () => {
    const create = vi.fn(() =>
      Promise.reject(
        new PolymorfaConflictError(
          'The request conflicts with the resource state.',
          {code: 'state_conflict', status: 409, requestId: 'req_1'},
        ),
      ),
    )
    const error = await createQuickLink(
      {quickLinks: {create}} as never,
      {},
      'project',
    ).catch((caught: unknown) => caught)
    expect(error).toBeInstanceOf(PolymorfaConflictError)
    expect(error).toMatchObject({
      code: 'state_conflict',
      requestId: 'req_1',
      status: 409,
    })
    expect((error as Error).message).toContain('Pay-As-You-Go')
    expect((error as Error).message).toContain('Link a number now')
  })
  it('shows the API message when the API says why', async () => {
    const create = vi.fn(() =>
      Promise.reject(
        new PolymorfaConflictError('Sharing a QuickLink needs credits.', {
          code: 'state_conflict',
          status: 409,
        }),
      ),
    )
    const error = await createQuickLink(
      {quickLinks: {create}} as never,
      {},
    ).catch((caught: unknown) => caught)
    expect((error as Error).message).toMatch(
      /^Sharing a QuickLink needs credits\. If the phone is at hand/,
    )
    expect((error as Error).message).not.toContain('Pay-As-You-Go')
  })
  it('leaves other refusals and test Connections unchanged', async () => {
    const other = new PolymorfaConflictError('Busy.', {
      code: 'operation_in_progress',
    })
    await expect(
      createQuickLink(
        {quickLinks: {create: vi.fn(() => Promise.reject(other))}} as never,
        {},
      ),
    ).rejects.toBe(other)
    const testing = new PolymorfaConflictError(
      'The request conflicts with the resource state.',
      {code: 'state_conflict'},
    )
    await expect(
      createQuickLink(
        {quickLinks: {create: vi.fn(() => Promise.reject(testing))}} as never,
        {
          configuration: {
            testing: {configuration: {accountType: 'whatsapp_app'}},
          },
        },
      ),
    ).rejects.toBe(testing)
  })
})
