import {BaseCommand} from '../../../base-command.js'
import {testConnectionFlag} from '../../../testing/flags.js'

export default class TestingPhoneGet extends BaseCommand {
  static override description =
    "Show a Test Connection's simulated phone: whether it is online and which devices are linked."

  static override examples = [
    '<%= config.bin %> testing phone get --connection my-test-connection --project my-app',
  ]

  static override flags = {connection: testConnectionFlag}

  async run(): Promise<void> {
    const {flags} = await this.parse(TestingPhoneGet)
    const {client, projectId} = await this.projectMessagingClient(flags)
    const response = await client.testing.getPhone(projectId, flags.connection)
    const phone = response.data
    const devices = phone.devices.map(({deviceId}) => deviceId).join(', ')
    this.writeValue(
      {data: response.data, metadata: response.metadata},
      `${phone.connection} ${phone.phone}: phone ${phone.online ? 'online' : 'offline'}\nLinked devices: ${devices || 'none'}`,
      flags,
    )
  }
}
