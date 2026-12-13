import {Flags} from '@oclif/core'

export const testConnectionFlag = Flags.string({
  description: 'Test Connection ID.',
  required: true,
})

export const testingPageFlags = {
  cursor: Flags.string({
    description: 'Continue from the nextCursor of the previous page.',
  }),
  limit: Flags.integer({
    description: 'Request this many messages.',
    max: 100,
    min: 1,
  }),
}

/** Meta error codes the Testing API can return for a message. */
export const failureCodes = [
  '131026',
  '131047',
  '131049',
  '131051',
  '130472',
] as const

export const failureCodeFlag = Flags.option({
  description: 'Meta error code to return. Only with failed messages.',
  options: failureCodes,
})

export type FailureCode = 131026 | 131047 | 131049 | 131051 | 130472

export function failure(code: (typeof failureCodes)[number] | undefined): {
  error?: {code: FailureCode}
} {
  return code === undefined ? {} : {error: {code: Number(code) as FailureCode}}
}
