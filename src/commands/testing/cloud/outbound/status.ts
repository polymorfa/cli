import {Args, Flags} from '@oclif/core'

import {BaseCommand} from '../../../../base-command.js'
import {
  failure,
  failureCodeFlag,
  testConnectionFlag,
} from '../../../../testing/flags.js'
import {renderTestingOutbound} from '../../../../testing/cloud.js'

export default class TestingCloudOutboundStatus extends BaseCommand {
  static override args = {
    message: Args.string({description: 'Message ID.', required: true}),
  }

  static override description =
    'Move a sent message to delivered or read, or fail a held message. Sends the matching receipt event.'

  static override examples = [
    '<%= config.bin %> testing cloud outbound status <messageId> --status read --connection my-test-connection --project my-app',
  ]

  static override flags = {
    connection: testConnectionFlag,
    status: Flags.option({
      description: 'New status.',
      options: ['delivered', 'read', 'failed'] as const,
      required: true,
    })(),
    'error-code': failureCodeFlag(),
  }

  async run(): Promise<void> {
    const {args, flags} = await this.parse(TestingCloudOutboundStatus)
    const {client, projectId} = await this.projectMessagingClient(flags)
    const response = await client.testing.setCloudOutboundStatus(
      projectId,
      flags.connection,
      args.message,
      {status: flags.status, ...failure(flags['error-code'])},
    )
    this.writeValue(
      {data: response.data, metadata: response.metadata},
      renderTestingOutbound(response.data),
      flags,
    )
  }
}
