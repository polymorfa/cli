import {Flags} from '@oclif/core'

import {BaseCommand} from '../../base-command.js'
import {
  createClaimableSandbox,
  resolveSandboxPlatformUrl,
  SANDBOX_REGIONS,
  type SandboxRegion,
  writeSandboxEnvFile,
} from '../../services/sandbox.js'

export default class SandboxCreate extends BaseCommand {
  static override description =
    'Create an ephemeral, claimable simulated WhatsApp sandbox without signing up first.'

  static override examples = [
    '<%= config.bin %> sandbox create',
    '<%= config.bin %> sandbox create --region br --name "WhatsApp Bot"',
    '<%= config.bin %> sandbox create --region eu --write-env --json',
  ]

  static override flags = {
    'api-url': Flags.string({
      description:
        'Override the Platform API base URL (defaults to https://eu.platform.polymorfa.com).',
    }),
    'env-file': Flags.string({
      description:
        'Write sandbox environment variables to this mode-0600 file.',
    }),
    force: Flags.boolean({
      default: false,
      description: 'Overwrite an existing env file when writing env variables.',
    }),
    name: Flags.string({
      description: 'Optional display name for the temporary sandbox project.',
    }),
    region: Flags.string({
      default: 'eu',
      description: 'WhatsApp Messaging region for simulated traffic.',
      options: [...SANDBOX_REGIONS],
    }),
    'write-env': Flags.boolean({
      default: false,
      description:
        'Write sandbox environment variables to .env (mode 0600) in the current directory.',
    }),
  }

  async run(): Promise<void> {
    const {flags} = await this.parse(SandboxCreate)
    const platformBaseUrl = resolveSandboxPlatformUrl(
      flags['api-url'],
      process.env,
    )
    const created = await createClaimableSandbox({
      name: flags.name,
      platformBaseUrl,
      region: flags.region as SandboxRegion,
      timeoutMs: flags.timeout,
    })
    this.registerSecret(created.apiKey)

    const envPath =
      flags['env-file'] ?? (flags['write-env'] === true ? '.env' : undefined)
    let writtenEnvFile: string | undefined
    if (envPath !== undefined) {
      writtenEnvFile = await writeSandboxEnvFile(envPath, created.env, {
        force: flags.force,
      })
    }

    const payload =
      writtenEnvFile === undefined
        ? created
        : {...created, envFile: writtenEnvFile}

    const lines = [
      `Sandbox created (${created.channel}, region ${created.region})`,
      `Project ID:   ${created.projectId}`,
      `Expires at:   ${created.expiresAt}`,
      `Platform URL: ${created.endpoints.platformBaseUrl}`,
      `Messaging URL:${' '}${created.endpoints.messagingBaseUrl}`,
      '',
      'Simulated test connections:',
      ...created.connections.map(
        (conn) =>
          `  - ${conn.connectionId} (${conn.role}, ${conn.phone}, ${conn.status})`,
      ),
      '',
      ...(writtenEnvFile === undefined
        ? [
            'Environment variables (temporary pmfa_sbx_ key shown once):',
            ...Object.entries(created.env).map(
              ([key, value]) => `  export ${key}=${value}`,
            ),
          ]
        : [
            `Wrote sandbox environment variables to ${writtenEnvFile} (mode 0600).`,
          ]),
      '',
      'Next step (local event forwarding, no outbound HTTP webhooks until claimed):',
      `  ${created.verification.listenCommand}`,
      '',
      'Claim URL (moves project to your standard Free tier and revokes pmfa_sbx_ immediately):',
      `  ${created.claimUrl}`,
    ]

    this.writeValue(payload, lines.join('\n'), flags)
  }
}
