import {Args, Flags} from '@oclif/core'

import {BaseCommand} from '../../base-command.js'
import {idempotencyFlag} from '../../developer/flags.js'
import {developerMutation} from '../../developer/output.js'
import {record, stringField} from '../../developer/support.js'
import {idempotencyKey} from '../../input/idempotency.js'

export default class WebhookTest extends BaseCommand {
  static override args = {
    webhook: Args.string({description: 'Webhook ID.', required: true}),
  }

  static override description = 'Create a durable synthetic webhook delivery.'

  static override flags = {
    event: Flags.string({description: 'Synthetic event type.', required: true}),
    'idempotency-key': idempotencyFlag,
  }

  async run(): Promise<void> {
    const {args, flags} = await this.parse(WebhookTest)
    const connection = await this.developerConnection(flags)
    const response = await connection.client.webhooks.test(
      args.webhook,
      {eventType: flags.event},
      {
        ...connection.requestOptions,
        idempotencyKey: idempotencyKey(flags['idempotency-key']),
      },
    )
    const receipt = record(response.data, 'Webhook test receipt')
    const deliveryId = stringField(receipt, 'deliveryId')
    const output = developerMutation({
      context: connection.context,
      metadata: response.metadata,
      receipt,
      resource: {id: deliveryId, type: 'webhook_delivery'},
    })
    this.writeValue(output, `Created test delivery ${deliveryId}.`, flags)
  }
}
