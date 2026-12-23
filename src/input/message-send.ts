import {Flags} from '@oclif/core'
import {
  PolymorfaConfigurationError,
  type MessageSendContext,
  type MessageTransport,
  type RequestOptions,
} from '@polymorfa/sdk'

import {
  RECIPIENT_DESCRIPTION,
  recipientReference,
} from '../services/conversation.js'
import {idempotencyKey} from './idempotency.js'
import {usernameKeyFlags} from './username-key.js'

export const transportFlag = Flags.string({
  description:
    'Send using routing rules (auto), Linked Devices, or Official API. Explicit choices never fall back.',
  options: ['auto', 'linked_devices', 'official_api'] as const,
})

/** Flags shared by every `message send <kind>` command. */
export const sendContextFlags = {
  transport: transportFlag,
  forwarded: Flags.boolean({
    description: 'Mark the message as forwarded.',
  }),
  'idempotency-key': Flags.string({
    description:
      'Idempotency-Key header. Generated per invocation when omitted; reuse an explicit key across process retries (1-hour retention).',
  }),
  mention: Flags.string({
    description: 'Mention a Polymorfa user ID. Repeat for multiple recipients.',
    multiple: true,
  }),
  'reply-to': Flags.string({
    description: 'Polymorfa message ID to quote in the reply.',
  }),
  connection: Flags.string({
    description: 'Messaging connection ID.',
    required: true,
  }),
  to: Flags.string({
    description: RECIPIENT_DESCRIPTION,
    required: true,
  }),
  ...usernameKeyFlags,
}

export interface SendContextFlagValues {
  readonly transport?: string | undefined
  readonly forwarded?: boolean | undefined
  readonly mention?: readonly string[] | undefined
  readonly 'reply-to'?: string | undefined
  readonly to: string
}

export function sendContext(
  flags: SendContextFlagValues,
  usernameKey: string | undefined,
): MessageSendContext {
  return {
    conversation: recipientReference(flags.to, usernameKey),
    ...(flags.transport === undefined
      ? {}
      : {transport: messageTransport(flags.transport)}),
    ...(flags.forwarded === true ? {isForwarded: true} : {}),
    ...(flags.mention === undefined ? {} : {mentions: flags.mention}),
    ...(flags['reply-to'] === undefined
      ? {}
      : {quotedMessage: {id: flags['reply-to']}}),
  }
}

export function idempotencyOptions(key: string | undefined): RequestOptions {
  return key === undefined ? {} : {idempotencyKey: key}
}

export function messageTransport(value: string): MessageTransport {
  if (
    value === 'auto' ||
    value === 'linked_devices' ||
    value === 'official_api'
  )
    return value
  throw new PolymorfaConfigurationError(
    'Invalid message transport.',
    'transport',
  )
}

/** Request options for `message send <kind>`: always carries an idempotency key, generated when omitted. */
export function sendIdempotencyOptions(
  key: string | undefined,
): RequestOptions {
  return {idempotencyKey: idempotencyKey(key)}
}
