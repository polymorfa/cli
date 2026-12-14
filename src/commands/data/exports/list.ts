import {BaseCommand} from '../../../base-command.js'
import {listDataExports, renderExports} from '../../../services/data-rights.js'

export default class DataExportsListCommand extends BaseCommand {
  static override summary = 'List team GDPR/LGPD data export jobs.'

  static override description = 'Requires a live team API key with data:read.'

  async run(): Promise<void> {
    const {flags} = await this.parse(DataExportsListCommand)
    const result = await listDataExports(await this.platformClient(flags))
    this.writeValue(result, renderExports(result.data.items), flags)
  }
}
