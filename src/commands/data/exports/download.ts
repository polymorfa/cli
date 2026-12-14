import {Args, Flags} from '@oclif/core'

import {BaseCommand} from '../../../base-command.js'
import {downloadDataExportPart} from '../../../services/data-rights.js'

export default class DataExportsDownloadCommand extends BaseCommand {
  static override summary =
    'Download one regional ZIP archive from a ready team data export.'

  static override description =
    'Requires a live team API key with data:export. Issues and consumes a single-use download link.'

  static override args = {
    exportId: Args.string({
      description: 'Data export job UUID.',
      required: true,
    }),
    partId: Args.string({
      description: 'Regional export part UUID.',
      required: true,
    }),
  }

  static override flags = {
    output: Flags.string({
      char: 'o',
      description: 'Destination ZIP file path.',
      required: true,
    }),
    force: Flags.boolean({
      description: 'Overwrite an existing output file.',
    }),
  }

  async run(): Promise<void> {
    const {args, flags} = await this.parse(DataExportsDownloadCommand)
    const environment = await this.platformEnvironment(flags)
    const client = await this.platformClient(flags)
    const downloaded = await downloadDataExportPart(client, environment, {
      exportId: args.exportId,
      partId: args.partId,
      outputPath: flags.output,
      force: flags.force,
    })
    this.writeValue(
      downloaded,
      `Saved ${downloaded.region} export (${downloaded.byteSize} bytes) to ${downloaded.path}`,
      flags,
    )
  }
}
