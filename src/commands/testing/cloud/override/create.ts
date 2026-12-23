import {Flags} from '@oclif/core'

import {BaseCommand} from '../../../../base-command.js'
import {
  failure,
  failureCodeFlag,
  testConnectionFlag,
} from '../../../../testing/flags.js'
import {renderTestingOverride} from '../../../../testing/cloud.js'

export default class TestingCloudOverrideCreate extends BaseCommand {
  static override description =
    'Hold or fail future messages from a Test Connection to one number.'

  static override examples = [
    '<%= config.bin %> testing cloud override create --connection my-test-connection --to +15550100002 --outcome fail --error-code 131026 --project my-app',
  ]

  static override flags = {
    connection: testConnectionFlag,
    to: Flags.string({
      description: 'Recipient phone number, in E.164 format.',
      required: true,
    }),
    outcome: Flags.option({
      description:
        'hold keeps messages at sent; fail rejects them with --error-code.',
      options: ['hold', 'fail'] as const,
      required: true,
    })(),
    'error-code': failureCodeFlag(),
    'expires-in': Flags.integer({
      description: 'Seconds until the override ends.',
      min: 1,
      max: 3600,
    }),
  }

  async run(): Promise<void> {
    const {flags} = await this.parse(TestingCloudOverrideCreate)
    const {client, projectId} = await this.projectMessagingClient(flags)
    const response = await client.testing.createCloudDeliveryOverride(
      projectId,
      flags.connection,
      {
        to: flags.to,
        outcome: flags.outcome,
        ...failure(flags['error-code']),
        ...(flags['expires-in'] === undefined
          ? {}
          : {expiresInSeconds: flags['expires-in']}),
      },
    )
    this.writeValue(
      {data: response.data, metadata: response.metadata},
      renderTestingOverride(response.data),
      flags,
    )
  }
}
