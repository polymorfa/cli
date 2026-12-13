import {BaseCommand} from '../../../base-command.js'
import {testConnectionFlag} from '../../../testing/flags.js'
import {renderTestingCloud} from '../../../testing/cloud.js'

export default class TestingCloudGet extends BaseCommand {
  static override description =
    'Show the simulated Cloud API of a Test Connection: recent messages it sent and active delivery overrides.'

  static override examples = [
    '<%= config.bin %> testing cloud get --connection my-test-connection --project my-app',
  ]

  static override flags = {connection: testConnectionFlag}

  async run(): Promise<void> {
    const {flags} = await this.parse(TestingCloudGet)
    const {client, projectId} = await this.projectMessagingClient(flags)
    const response = await client.testing.getCloud(projectId, flags.connection)
    this.writeValue(
      {data: response.data, metadata: response.metadata},
      renderTestingCloud(response.data),
      flags,
    )
  }
}
