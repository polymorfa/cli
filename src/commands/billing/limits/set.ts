import {Args, Flags} from '@oclif/core'
import {BaseCommand} from '../../../base-command.js'
import {setLimit, limitValue} from '../../../services/billing-controls.js'
export default class LimitsSet extends BaseCommand {
  static override summary = 'Set or remove a monthly spending limit.'
  static override description =
    'Requires Pay-As-You-Go and a team key with billing:manage. A key can set a first limit or lower one. Raising or removing a limit fails with dashboard_session_required; do it in the Console. Zero blocks new charges; already-paid service continues. A stale observed revision fails without overwriting newer settings.'
  static override args = {
    id: Args.string({
      required: true,
      description: 'Project or Connection UUID.',
    }),
  }
  static override flags = {
    scope: Flags.string({
      options: ['project', 'customer', 'connection'],
      required: true,
    }),
    credits: Flags.string({
      description: 'Monthly Polymorfa credits, up to six decimal places.',
    }),
    unlimited: Flags.boolean({
      description: 'Remove the limit.',
      exclusive: ['credits'],
    }),
    'expected-revision': Flags.integer({
      required: true,
      min: 0,
      description: 'Revision from billing limits list.',
    }),
  }
  async run(): Promise<void> {
    const {args, flags} = await this.parse(LimitsSet)
    const value = limitValue(flags.credits, flags.unlimited)
    const result = await setLimit(
      await this.platformClient(flags),
      flags.scope as 'project' | 'customer' | 'connection',
      args.id,
      value,
      flags['expected-revision'],
    )
    this.writeValue(result, 'Spending limit saved.', flags)
  }
}
