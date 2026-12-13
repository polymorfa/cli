import {Flags} from '@oclif/core'

import {BaseCommand} from '../../../../base-command.js'
import {testConnectionFlag} from '../../../../testing/flags.js'

export default class TestingCloudInboundSend extends BaseCommand {
  static override description =
    'Send a text from a simulated customer to a Test Connection.'

  static override examples = [
    '<%= config.bin %> testing cloud inbound send --connection my-test-connection --from +15550100002 --text "hello" --project my-app',
  ]

  static override flags = {
    connection: testConnectionFlag,
    from: Flags.string({
      description: 'Simulated customer phone number, in E.164 format.',
      required: true,
    }),
    text: Flags.string({description: 'Message text.', required: true}),
  }

  async run(): Promise<void> {
    const {flags} = await this.parse(TestingCloudInboundSend)
    const {client, projectId} = await this.projectMessagingClient(flags)
    const response = await client.testing.sendCloudInbound(
      projectId,
      flags.connection,
      {from: flags.from, message: {type: 'text', text: flags.text}},
    )
    this.writeValue(
      {data: response.data, metadata: response.metadata},
      `Accepted message ${response.data.messageId} from ${flags.from}.`,
      flags,
    )
  }
}
