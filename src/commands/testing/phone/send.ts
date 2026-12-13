import {Flags} from '@oclif/core'

import {BaseCommand} from '../../../base-command.js'
import {testConnectionFlag} from '../../../testing/flags.js'

export default class TestingPhoneSend extends BaseCommand {
  static override description =
    "Send a text from a Test Connection's simulated phone to another connected Test Connection in the project."

  static override examples = [
    '<%= config.bin %> testing phone send --connection my-test-connection --to +15550100002 --text "hello" --project my-app',
  ]

  static override flags = {
    connection: testConnectionFlag,
    to: Flags.string({
      description:
        'Phone number of another Test Connection in the project, in E.164 format.',
      required: true,
    }),
    text: Flags.string({description: 'Message text.', required: true}),
  }

  async run(): Promise<void> {
    const {flags} = await this.parse(TestingPhoneSend)
    const {client, projectId} = await this.projectMessagingClient(flags)
    const response = await client.testing.sendPhoneMessage(
      projectId,
      flags.connection,
      {to: flags.to, text: flags.text},
    )
    const sent = response.data
    this.writeValue(
      {data: response.data, metadata: response.metadata},
      `Sent from the phone of ${sent.connection} to ${sent.to}${sent.messageId === null ? '.' : ` (${sent.messageId}).`}`,
      flags,
    )
  }
}
