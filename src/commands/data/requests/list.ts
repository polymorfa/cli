import {BaseCommand} from '../../../base-command.js'
import {
  listDataRightsRequests,
  renderRequests,
} from '../../../services/data-rights.js'

export default class DataRequestsListCommand extends BaseCommand {
  static override summary = 'List tracked team GDPR/LGPD privacy requests.'

  static override description = 'Requires a live team API key with data:read.'

  async run(): Promise<void> {
    const {flags} = await this.parse(DataRequestsListCommand)
    const result = await listDataRightsRequests(
      await this.platformClient(flags),
    )
    this.writeValue(result, renderRequests(result.data.items), flags)
  }
}
