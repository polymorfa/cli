import type {ClientInstance} from '@polymorfa/sdk'
import {describe, expect, it, vi} from 'vitest'

import {
  deleteProject,
  requireUuid,
} from '../../src/services/project-deletion.js'

const PROJECT_ID = '33333333-3333-4333-8333-333333333333'

function mockClient(
  replies: readonly {readonly data: unknown; readonly status?: number}[],
) {
  const queue = [...replies]
  const seen: Array<{method: string; path: string}> = []
  const request = vi.fn((req: {method: string; path: string}) => {
    seen.push(req)
    const next = queue.shift()
    if (!next) return Promise.reject(new Error('Unexpected request'))
    return Promise.resolve({
      data: {success: true, data: next.data},
      metadata: {status: next.status ?? 200},
    })
  })
  return {
    client: {raw: {request}} as unknown as ClientInstance<'team'>,
    seen,
  }
}

describe('project deletion CLI service', () => {
  it('deletes a project through the Platform API', async () => {
    const {client, seen} = mockClient([
      {
        data: {
          commandId: '55555555-5555-4555-8555-555555555555',
          operationId: '66666666-6666-4666-8666-666666666666',
          status: 'deleting',
          connectionsQueued: 2,
        },
        status: 202,
      },
    ])

    expect(
      (await deleteProject(client, PROJECT_ID)).data.connectionsQueued,
    ).toBe(2)
    expect(seen.map((entry) => `${entry.method} ${entry.path}`)).toEqual([
      `DELETE /platform/projects/${PROJECT_ID}`,
    ])
  })

  it('rejects an invalid project ID before sending a request', async () => {
    const {client, seen} = mockClient([])
    await expect(deleteProject(client, 'not-a-uuid')).rejects.toThrow(
      /expected a UUID/,
    )
    expect(seen).toEqual([])
  })

  it('rejects an invalid deletion response', async () => {
    const {client} = mockClient([{data: {status: 'deleting'}}])
    await expect(deleteProject(client, PROJECT_ID)).rejects.toThrow(
      /response is invalid/,
    )
  })

  it('normalizes UUIDs to lower case', () => {
    expect(requireUuid(` ${PROJECT_ID.toUpperCase()} `, 'project ID')).toBe(
      PROJECT_ID,
    )
  })
})
