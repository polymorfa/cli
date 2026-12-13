import {Args, Flags} from '@oclif/core'
import {BaseCommand} from '../../../base-command.js'
import {
  setResourceControls,
  limitValue,
} from '../../../services/billing-controls.js'
export default class ControlsSet extends BaseCommand {
  static override summary = 'Atomically save one resource limit and priority.'
  static override description =
    'Requires Pay-As-You-Go and a team key with billing:manage. A key can set a first limit or lower one. Raising or removing a limit fails with dashboard_session_required; do it in the Console. To change only the priority, pass the current limit.'
  static override args = {
    id: Args.string({required: true, description: 'Resource UUID.'}),
  }
  static override flags = {
    scope: Flags.string({
      required: true,
      options: ['project', 'customer', 'connection'],
    }),
    credits: Flags.string(),
    unlimited: Flags.boolean({exclusive: ['credits']}),
    priority: Flags.integer({required: true, min: 0, max: 1000000}),
    'expected-budget-revision': Flags.integer({required: true, min: 0}),
    'expected-priority-revision': Flags.integer({required: true, min: 0}),
  }
  async run() {
    const {args, flags} = await this.parse(ControlsSet)
    const result = await setResourceControls(
      await this.platformClient(flags),
      flags.scope as 'project' | 'customer' | 'connection',
      args.id,
      {
        limitCredits: limitValue(flags.credits, flags.unlimited),
        priority: flags.priority,
        expectedBudgetRevision: flags['expected-budget-revision'],
        expectedPriorityRevision: flags['expected-priority-revision'],
      },
    )
    this.writeValue(result, 'Limits and priority saved.', flags)
  }
}
