import type {
  TestingCloud,
  TestingCloudDeliveryOverride,
  TestingCloudMessage,
  TestingCloudOutboundMessage,
  TestingCloudPage,
  TestingCloudPageParams,
} from '@polymorfa/sdk'

export function pageParams(flags: {
  readonly cursor?: string | undefined
  readonly limit?: number | undefined
}): TestingCloudPageParams {
  return {
    ...(flags.cursor === undefined ? {} : {after: flags.cursor}),
    ...(flags.limit === undefined ? {} : {limit: flags.limit}),
  }
}

export function renderTestingPage<T>(
  page: TestingCloudPage<T>,
  render: (item: T) => string,
): string {
  if (page.data.length === 0) return 'No messages found.'
  return [
    ...page.data.map(render),
    ...(page.nextCursor === null ? [] : [`Next cursor\t${page.nextCursor}`]),
  ].join('\n')
}

export function renderTestingOutbound(
  message: TestingCloudOutboundMessage,
): string {
  return [
    message.messageId,
    message.to,
    message.type,
    message.status,
    message.error === undefined
      ? ''
      : `${message.error.code} ${message.error.title}`,
  ].join('\t')
}

export function renderTestingMessage(message: TestingCloudMessage): string {
  return message.direction === 'outbound'
    ? `outbound\t${renderTestingOutbound(message)}`
    : [
        'inbound',
        message.messageId,
        message.from,
        message.type,
        message.status,
      ].join('\t')
}

export function renderTestingOverride(
  override: TestingCloudDeliveryOverride,
): string {
  return [
    override.overrideId,
    override.to,
    override.outcome,
    override.error?.code ?? '',
    `until ${override.expiresAt}`,
  ].join('\t')
}

export function renderTestingCloud(cloud: TestingCloud): string {
  return [
    `Connection\t${cloud.connection}`,
    `Business number\t${cloud.businessNumber}`,
    `Method\t${cloud.method}`,
    '',
    'Messages',
    ...(cloud.messages.length === 0
      ? ['none']
      : cloud.messages.map(renderTestingOutbound)),
    '',
    'Delivery overrides',
    ...(cloud.overrides.length === 0
      ? ['none']
      : cloud.overrides.map(renderTestingOverride)),
  ].join('\n')
}
