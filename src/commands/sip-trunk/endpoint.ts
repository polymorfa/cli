import {BaseCommand} from '../../base-command.js'
import {getSipEndpoints, renderSipEndpoints} from '../../services/sip-trunks.js'

export default class SipTrunkEndpoint extends BaseCommand {
  static override description =
    'Show the SIP address of each Connection region, EU and Brazil: the host and ports your PBX sends SIP to, whether each transport requires SRTP, and the UDP port range call audio uses. Use the entry for the region of the Connection the trunk calls through. The addresses are the same for every trunk. A region without a SIP address says so and prints no address. Requires a server API key.'

  static override examples = [
    '<%= config.bin %> sip-trunk endpoint',
    '<%= config.bin %> sip-trunk endpoint --json',
  ]

  static override summary = 'Show the SIP addresses for your PBX.'

  async run(): Promise<void> {
    const {flags} = await this.parse(SipTrunkEndpoint)
    const result = await getSipEndpoints(await this.platformClient(flags))
    this.writeValue(result, renderSipEndpoints(result.data), flags)
  }
}
