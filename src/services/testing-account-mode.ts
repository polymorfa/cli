import {
  PolymorfaConflictError,
  PolymorfaValidationError,
  type MessagingClient,
  type RequestOptions,
  type TestingAccountMode,
  type TestingAccountModeRequest,
} from '@polymorfa/sdk'
import {z} from 'zod'

export const testingAccountTypes = [
  'whatsapp_app',
  'business_app',
  'meta_cloud',
  'meta_coexistence',
] as const

const modeFields = z
  .object({
    accountType: z.enum(testingAccountTypes),
    primaryPlatform: z.enum(['android', 'ios']).optional(),
  })
  .strict()
  .superRefine((value, context) => {
    if (
      value.accountType === 'meta_cloud' &&
      value.primaryPlatform !== undefined
    )
      context.addIssue({
        code: 'custom',
        path: ['primaryPlatform'],
        message: 'Official API mode does not accept a phone platform.',
      })
  })

export function testingAccountModeInput(
  input: unknown,
): TestingAccountModeRequest {
  const parsed = modeFields.safeParse(input)
  if (!parsed.success)
    throw new PolymorfaValidationError(
      parsed.error.issues.map((issue) => issue.message).join(' '),
      {code: 'invalid_testing_account_mode'},
    )
  return parsed.data as TestingAccountModeRequest
}

export async function setTestingAccountMode(
  client: MessagingClient,
  projectId: string,
  connection: string,
  input: unknown,
  options: RequestOptions = {},
): Promise<{
  data: TestingAccountMode
  metadata: {readonly status: number}
}> {
  const body = testingAccountModeInput(input)
  const response = await client.testing
    .setAccountMode(projectId, connection, body, options)
    .catch((error: unknown) => {
      if (!(error instanceof PolymorfaConflictError)) throw error
      throw new PolymorfaConflictError(
        `The Test Connection is claimed in Inspector, or another mode change is pending. Unclaim it in Inspector or retry. The API said: ${error.message}`,
        {
          cause: error,
          details: error.details,
          ...(error.code === undefined ? {} : {code: error.code}),
          ...(error.status === undefined ? {} : {status: error.status}),
          ...(error.requestId === undefined
            ? {}
            : {requestId: error.requestId}),
          ...(error.docUrl === undefined ? {} : {docUrl: error.docUrl}),
          ...(error.metadata === undefined ? {} : {metadata: error.metadata}),
        },
      )
    })
  return {data: response.data, metadata: response.metadata}
}
