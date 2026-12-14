import {Flags} from '@oclif/core'

import {BaseCommand} from '../../../base-command.js'
import {
  createDataExport,
  renderExportDetail,
  type DataRightsLocale,
} from '../../../services/data-rights.js'

export default class DataExportsCreateCommand extends BaseCommand {
  static override summary = 'Start a team GDPR/LGPD data export.'

  static override description =
    'Requires a live team API key with data:export. Produces one encrypted ZIP per active region.'

  static override flags = {
    locale: Flags.string({
      description: 'Language for the archive README.',
      options: ['en', 'pt-BR'],
    }),
  }

  async run(): Promise<void> {
    const {flags} = await this.parse(DataExportsCreateCommand)
    const result = await createDataExport(
      await this.platformClient(flags),
      flags.locale as DataRightsLocale | undefined,
    )
    this.writeValue(result, renderExportDetail(result.data), flags)
  }
}
