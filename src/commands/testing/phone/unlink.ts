import {Flags} from '@oclif/core'

import {BaseCommand} from '../../../base-command.js'
import {testConnectionFlag} from '../../../testing/flags.js'

export default class TestingPhoneUnlink extends BaseCommand {
  static override description =
    "Unlink a device from a Test Connection's simulated phone, as from Linked devices on a phone. Device 0 is the phone and cannot be unlinked."

  static override examples = [
    '<%= config.bin %> testing phone unlink --connection my-test-connection --device 74 --project my-app',
  ]

  static override flags = {
    connection: testConnectionFlag,
    device: Flags.integer({
      description: 'Linked device ID, as shown by testing phone get.',
      min: 1,
      max: 99,
      required: true,
    }),
  }

  async run(): Promise<void> {
    const {flags} = await this.parse(TestingPhoneUnlink)
    const {client, projectId} = await this.projectMessagingClient(flags)
    const response = await client.testing.unlinkPhoneDevice(
      projectId,
      flags.connection,
      flags.device,
    )
    this.writeValue(
      {data: response.data, metadata: response.metadata},
      `Unlinked device ${response.data.deviceId} from the phone of ${response.data.connection}.`,
      flags,
    )
  }
}
