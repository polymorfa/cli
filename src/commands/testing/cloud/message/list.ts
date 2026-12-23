import {Flags} from '@oclif/core'

import {BaseCommand} from '../../../../base-command.js'
import {
  testConnectionFlag,
  testingPageFlags,
} from '../../../../testing/flags.js'
import {
  pageParams,
  renderTestingMessage,
  renderTestingPage,
} from '../../../../testing/cloud.js'

export default class TestingCloudMessageList extends BaseCommand {
  static override description =
    'List simulated Cloud API messages in both directions.'

  static override examples = [
    '<%= config.bin %> testing cloud message list --connection my-test-connection --customer +15550100002 --project my-app',
  ]

  static override flags = {
    connection: testConnectionFlag,
    customer: Flags.string({
      description: 'Only messages with this customer, in E.164 format.',
    }),
    ...testingPageFlags,
  }

  async run(): Promise<void> {
    const {flags} = await this.parse(TestingCloudMessageList)
    const {client, projectId} = await this.projectMessagingClient(flags)
    const response = await client.testing.listCloudMessages(
      projectId,
      flags.connection,
      {
        ...pageParams(flags),
        ...(flags.customer === undefined ? {} : {customer: flags.customer}),
      },
    )
    this.writeValue(
      {data: response.data, metadata: response.metadata},
      renderTestingPage(response.data, renderTestingMessage),
      flags,
    )
  }
}
