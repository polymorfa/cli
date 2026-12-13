import {BaseCommand} from '../../../../base-command.js'
import {
  testConnectionFlag,
  testingPageFlags,
} from '../../../../testing/flags.js'
import {
  pageParams,
  renderTestingOutbound,
  renderTestingPage,
} from '../../../../testing/cloud.js'

export default class TestingCloudOutboundList extends BaseCommand {
  static override description =
    'List messages a Test Connection sent through the simulated Cloud API.'

  static override examples = [
    '<%= config.bin %> testing cloud outbound list --connection my-test-connection --project my-app',
  ]

  static override flags = {connection: testConnectionFlag, ...testingPageFlags}

  async run(): Promise<void> {
    const {flags} = await this.parse(TestingCloudOutboundList)
    const {client, projectId} = await this.projectMessagingClient(flags)
    const response = await client.testing.listCloudOutbound(
      projectId,
      flags.connection,
      pageParams(flags),
    )
    this.writeValue(
      {data: response.data, metadata: response.metadata},
      renderTestingPage(response.data, renderTestingOutbound),
      flags,
    )
  }
}
