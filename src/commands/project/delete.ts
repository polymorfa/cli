import {Args, Flags} from '@oclif/core'
import {PolymorfaValidationError} from '@polymorfa/sdk'

import {BaseCommand} from '../../base-command.js'
import {deleteProject, requireUuid} from '../../services/project-deletion.js'

export default class ProjectDeleteCommand extends BaseCommand {
  static override summary = 'Permanently delete a project and its Connections.'

  static override description =
    'Requires a live team API key with connections:manage. Pass --confirm <projectId> to confirm permanent deletion.'

  static override args = {
    projectId: Args.string({
      description: 'Project UUID to delete.',
      required: true,
    }),
  }

  static override flags = {
    confirm: Flags.string({
      description: 'Repeat the project UUID to confirm permanent deletion.',
      required: true,
    }),
  }

  async run(): Promise<void> {
    const {args, flags} = await this.parse(ProjectDeleteCommand)
    const projectId = requireUuid(args.projectId, 'project ID')
    const confirmId = requireUuid(flags.confirm, '--confirm project ID')
    if (projectId !== confirmId) {
      throw new PolymorfaValidationError(
        '--confirm must match the project UUID being deleted.',
        {code: 'confirmation_mismatch'},
      )
    }
    const result = await deleteProject(
      await this.platformClient(flags),
      projectId,
    )
    const human = `Project deletion accepted (${result.data.status}): command=${result.data.commandId} operation=${result.data.operationId} connectionsQueued=${result.data.connectionsQueued}`
    this.writeValue(result, human, flags)
  }
}
