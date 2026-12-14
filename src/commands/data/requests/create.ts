import {Flags} from '@oclif/core'

import {BaseCommand} from '../../../base-command.js'
import {
  createDataRightsRequest,
  renderRequests,
  type DataRightsJurisdiction,
  type DataRightsLocale,
  type DataRightsRequestType,
} from '../../../services/data-rights.js'

export default class DataRequestsCreateCommand extends BaseCommand {
  static override summary = 'Submit a tracked team GDPR/LGPD privacy request.'

  static override description = 'Requires a live team API key with data:export.'

  static override flags = {
    type: Flags.string({
      description: 'Privacy request type.',
      required: true,
      options: [
        'rectification',
        'restriction',
        'objection',
        'consent_withdrawal',
        'support_conversations_export',
        'support_conversations_erasure',
        'automated_decision_review',
        'anonymization_or_blocking',
        'third_party_sharing_info',
      ],
    }),
    jurisdiction: Flags.string({
      default: 'gdpr',
      description: 'Applicable privacy law for response deadline calculation.',
      options: ['gdpr', 'lgpd', 'other'],
    }),
    details: Flags.string({
      description: 'Request details (1 to 4000 characters).',
      required: true,
    }),
    locale: Flags.string({
      description: 'Language for confirmation emails.',
      options: ['en', 'pt-BR'],
    }),
  }

  async run(): Promise<void> {
    const {flags} = await this.parse(DataRequestsCreateCommand)
    const result = await createDataRightsRequest(
      await this.platformClient(flags),
      {
        requestType: flags.type as DataRightsRequestType,
        jurisdiction: flags.jurisdiction as DataRightsJurisdiction,
        details: flags.details,
        ...(flags.locale === undefined
          ? {}
          : {locale: flags.locale as DataRightsLocale}),
      },
    )
    this.writeValue(result, renderRequests([result.data]), flags)
  }
}
