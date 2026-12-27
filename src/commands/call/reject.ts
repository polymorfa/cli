import {Args, Flags} from '@oclif/core'

import {BaseCommand} from '../../base-command.js'
import {
  rejectCall,
  renderCallRejection,
} from '../../services/connection-identities.js'

export default class CallReject extends BaseCommand {
  static override args = {
    call: Args.string({description: 'Incoming call ID.', required: true}),
  }

  static override description =
    'Reject an incoming call through the Linked Device connection route, identified by connection, call ID, and caller ID. Requires a server API key or project token. To decline a call on the unified Calls API, use calls reject.'

  static override summary = 'Reject an incoming call by connection and caller.'

  static override flags = {
    from: Flags.string({
      description: 'Incoming caller Polymorfa ID.',
      required: true,
    }),
    'idempotency-key': Flags.string({
      description: 'Safely identify retries of this call rejection.',
    }),
    connection: Flags.string({
      description: 'Messaging connection ID.',
      required: true,
    }),
  }

  async run(): Promise<void> {
    const {args, flags} = await this.parse(CallReject)
    const result = await rejectCall(
      await this.messagingClient(flags, {serverCredentialOnly: 'Call'}),
      flags.connection,
      args.call,
      flags.from,
      flags['idempotency-key'] === undefined
        ? {}
        : {idempotencyKey: flags['idempotency-key']},
    )
    this.writeValue(result, renderCallRejection(), flags)
  }
}
