import {Flags} from '@oclif/core'

import {BaseCommand} from '../../base-command.js'
import {
  getDataInventory,
  type DataRightsLocale,
} from '../../services/data-rights.js'

export default class DataInventoryCommand extends BaseCommand {
  static override summary =
    'Show the team data inventory, active regions, and retention categories.'

  static override description = 'Requires a live team API key with data:read.'

  static override flags = {
    locale: Flags.string({
      description: 'Language for inventory descriptions.',
      options: ['en', 'pt-BR'],
    }),
  }

  async run(): Promise<void> {
    const {flags} = await this.parse(DataInventoryCommand)
    const result = await getDataInventory(
      await this.platformClient(flags),
      flags.locale as DataRightsLocale | undefined,
    )
    const human = `Scope: ${result.data.scope}\nRegions: ${result.data.activeRegions.join(', ')}\nCategories: ${result.data.categories?.length ?? 0}`
    this.writeValue(result, human, flags)
  }
}
