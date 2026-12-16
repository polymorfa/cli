import {
  PolymorfaServerError,
  PolymorfaValidationError,
  type ClientInstance,
} from '@polymorfa/sdk'
import {z} from 'zod'

const uuidSchema = z.uuid()

const projectDeletionAcceptedSchema = z
  .object({
    commandId: z.string(),
    operationId: z.string(),
    status: z.string(),
    connectionsQueued: z.number(),
  })
  .passthrough()

export type ProjectDeletionAccepted = z.infer<
  typeof projectDeletionAcceptedSchema
>

export function requireUuid(value: string, label: string): string {
  const parsed = uuidSchema.safeParse(value.trim())
  if (!parsed.success) {
    throw new PolymorfaValidationError(`Invalid ${label}: expected a UUID.`, {
      code: 'invalid_uuid',
    })
  }
  return parsed.data.toLowerCase()
}

export async function deleteProject(
  client: ClientInstance<'team'>,
  projectId: string,
) {
  const id = requireUuid(projectId, 'project ID')
  const response = await client.raw.request<{data: unknown}>({
    method: 'DELETE',
    path: `/platform/projects/${encodeURIComponent(id)}`,
  })
  const parsed = projectDeletionAcceptedSchema.safeParse(response.data.data)
  if (!parsed.success) {
    throw new PolymorfaServerError('Project deletion response is invalid.', {
      code: 'invalid_response',
      status: response.metadata.status,
    })
  }
  return {data: parsed.data, metadata: response.metadata}
}
