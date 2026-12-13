import {Args} from '@oclif/core'

import {BaseCommand} from '../../base-command.js'

export default class TestingView extends BaseCommand {
  static override args = {
    connection: Args.string({
      description: 'Test Connection ID.',
      required: true,
    }),
  }

  static override description =
    "Show a Test Connection's method, tier and the Testing actions it accepts."

  static override examples = [
    '<%= config.bin %> testing view my-test-connection --project my-app',
  ]

  async run(): Promise<void> {
    const {args, flags} = await this.parse(TestingView)
    const {client, projectId} = await this.projectMessagingClient(flags)
    const response = await client.testing.getConnection(
      projectId,
      args.connection,
    )
    const test = response.data
    this.writeValue(
      {data: response.data, metadata: response.metadata},
      `${test.connection}\t${test.method}\t${test.tier}\nActions: ${test.actions.join(', ') || 'none'}`,
      flags,
    )
  }
}
