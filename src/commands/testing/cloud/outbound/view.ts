import {Args} from '@oclif/core'

import {BaseCommand} from '../../../../base-command.js'
import {testConnectionFlag} from '../../../../testing/flags.js'
import {renderTestingOutbound} from '../../../../testing/cloud.js'

export default class TestingCloudOutboundView extends BaseCommand {
  static override args = {
    message: Args.string({description: 'Message ID.', required: true}),
  }

  static override description =
    'Show one message a Test Connection sent through the simulated Cloud API.'

  static override examples = [
    '<%= config.bin %> testing cloud outbound view <messageId> --connection my-test-connection --project my-app',
  ]

  static override flags = {connection: testConnectionFlag}

  async run(): Promise<void> {
    const {args, flags} = await this.parse(TestingCloudOutboundView)
    const {client, projectId} = await this.projectMessagingClient(flags)
    const response = await client.testing.getCloudOutbound(
      projectId,
      flags.connection,
      args.message,
    )
    this.writeValue(
      {data: response.data, metadata: response.metadata},
      renderTestingOutbound(response.data),
      flags,
    )
  }
}
