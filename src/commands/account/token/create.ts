import {Flags} from '@oclif/core'

import {
  AccountDeviceCommand,
  waitForAccountDevicePoll,
} from '../../../account-device/command.js'
import {createAccountDeviceAuthService} from '../../../account-device/factory.js'

export default class AccountTokenCreate extends AccountDeviceCommand {
  static override summary = 'Create a project token after you approve it.'
  static override description =
    'Ask for a project token and wait for your approval. The command prints an approval URL to standard error. Open it, check the request and approve it with your passkey, authenticator app or, if you have neither, an email code. The token is then printed once to standard output. You need the owner or admin role, and an account session that can use the project. The approval link expires after 10 minutes and works for these exact settings only.'

  static override examples = [
    '<%= config.bin %> account token create --team TEAM_UUID --project PROJECT_UUID --scope messages:write --scope webhooks:manage --label "Support bot"',
    '<%= config.bin %> account token create --team TEAM_UUID --project PROJECT_UUID --scope connections:read --lifetime-days 30 --json',
  ]

  static override flags = {
    label: Flags.string({
      description: 'Name that says which integration uses the token.',
    }),
    'lifetime-days': Flags.integer({
      description:
        'Days until the token expires. Defaults to the longest allowed.',
      max: 365,
      min: 1,
    }),
    owner: Flags.string({
      default: 'service-account',
      description:
        'Who the token belongs to. A token that belongs to you is revoked when you leave the team.',
      options: ['service-account', 'me'],
    }),
    project: Flags.string({
      description: 'Project UUID returned by account projects.',
      required: true,
    }),
    scope: Flags.string({
      description: 'Permission to grant. Repeat for each one.',
      multiple: true,
      multipleNonGreedy: true,
      required: true,
    }),
    team: Flags.string({
      description: 'Team UUID returned by account teams.',
      required: true,
    }),
  }

  async run(): Promise<void> {
    const {flags} = await this.parse(AccountTokenCreate)
    const result = await this.accountOperation(flags, (signal) =>
      createAccountDeviceAuthService().createProjectToken(
        {
          teamId: flags.team,
          projectId: flags.project,
          scopes: flags.scope,
          ownerType: flags.owner === 'me' ? 'user' : 'service_account',
          ...(flags.label === undefined ? {} : {label: flags.label}),
          ...(flags['lifetime-days'] === undefined
            ? {}
            : {lifetimeDays: flags['lifetime-days']}),
        },
        {
          // Only the validated Console URL is shown. No browser is launched.
          open: (approval) => {
            process.stderr.write(
              flags.json
                ? `${JSON.stringify({approvalUrl: approval.url, expiresAt: new Date(approval.expiresAtMs).toISOString()})}\n`
                : `Approve this request in your browser:\n${approval.url}\nWaiting for approval…\n`,
            )
          },
          wait: waitForAccountDevicePoll,
        },
        signal,
        flags.profile,
      ),
    )
    this.accountResult(result, flags)
  }
}
