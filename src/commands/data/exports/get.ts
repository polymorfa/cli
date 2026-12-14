import {Args} from '@oclif/core'

import {BaseCommand} from '../../../base-command.js'
import {
  getDataExport,
  renderExportDetail,
} from '../../../services/data-rights.js'

export default class DataExportsGetCommand extends BaseCommand {
  static override summary =
    'Show status and regional parts for one team data export.'

  static override description = 'Requires a live team API key with data:read.'

  static override args = {
    exportId: Args.string({
      description: 'Data export job UUID.',
      required: true,
    }),
  }

  async run(): Promise<void> {
    const {args, flags} = await this.parse(DataExportsGetCommand)
    const result = await getDataExport(
      await this.platformClient(flags),
      args.exportId,
    )
    this.writeValue(result, renderExportDetail(result.data), flags)
  }
}
