import {
  PolymorfaConfigurationError,
  type ConversationReference,
} from '@polymorfa/sdk'

import {parseUsername} from './usernames.js'

export const RECIPIENT_DESCRIPTION =
  'Conversation ID, E.164 phone number, BSUID, or @username.'

/** A person selected by username. The API looks the username up per request. */
export interface UsernameReference {
  readonly username: string
  readonly usernameKey?: string
}

/** CLI input never accepts raw provider addresses. */
export function conversationReference(
  value: string,
  accepted = 'conversation ID, E.164 phone number, or BSUID',
): {id: string} | {phoneNumber: string} | {bsuid: string} {
  if (/^\+[1-9]\d{1,14}$/.test(value)) return {phoneNumber: value}
  if (/^[1-9]\d{0,18}$/.test(value)) return {id: value}
  if (/^[A-Z]{2}\.[A-Za-z0-9]{1,128}$/.test(value)) return {bsuid: value}
  throw new PolymorfaConfigurationError(
    `Use a Polymorfa ${accepted}.`,
    'conversation',
  )
}

/** A message recipient: a conversation reference, or `@username` with its key. */
export function recipientReference(
  value: string,
  usernameKey: string | undefined,
): ConversationReference {
  if (value.startsWith('@')) {
    const reference: UsernameReference = {
      username: parseUsername(value),
      ...(usernameKey === undefined ? {} : {usernameKey}),
    }
    // @polymorfa/sdk 0.1.0 does not type a username as a selector.
    return reference as unknown as ConversationReference
  }
  if (usernameKey !== undefined) {
    throw new PolymorfaConfigurationError(
      'A username key works only with a username, such as @example.',
      'usernameKey',
    )
  }
  return conversationReference(
    value,
    'conversation ID, E.164 phone number, BSUID, or @username',
  )
}

/** The username reference when only a username selects the conversation. */
export function usernameSelector(
  conversation: ConversationReference,
): UsernameReference | undefined {
  return 'id' in conversation ||
    'phoneNumber' in conversation ||
    'bsuid' in conversation
    ? undefined
    : conversation
}
