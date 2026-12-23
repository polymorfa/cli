import {Args} from '@oclif/core'

import {BaseCommand} from '../../../../base-command.js'
import {testConnectionFlag} from '../../../../testing/flags.js'

export default class TestingCloudOverrideDelete extends BaseCommand {
  static override args = {
    override: Args.string({description: 'Override ID.', required: true}),
  }

  static override description =
    'End a delivery override. Messages it held stay held.'

  static override examples = [
    '<%= config.bin %> testing cloud override delete <overrideId> --connection my-test-connection --project my-app',
  ]

  static override flags = {connection: testConnectionFlag}

  async run(): Promise<void> {
    const {args, flags} = await this.parse(TestingCloudOverrideDelete)
    const {client, projectId} = await this.projectMessagingClient(flags)
    const response = await client.testing.deleteCloudDeliveryOverride(
      projectId,
      flags.connection,
      args.override,
    )
    this.writeValue(
      {
        data: {overrideId: args.override, deleted: true},
        metadata: response.metadata,
      },
      `Deleted delivery override ${args.override}.`,
      flags,
    )
  }
}
