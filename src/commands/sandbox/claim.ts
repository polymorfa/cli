import {Args, Flags} from '@oclif/core'
import {spawn} from 'node:child_process'

import {BaseCommand} from '../../base-command.js'
import {
  previewClaimableSandbox,
  resolveSandboxPlatformUrl,
} from '../../services/sandbox.js'

export default class SandboxClaim extends BaseCommand {
  static override description =
    'Inspect a claimable sandbox and open its browser claim URL to move it into your permanent team.'

  static override examples = [
    '<%= config.bin %> sandbox claim https://www.polymorfa.com/claim/<token>',
    '<%= config.bin %> sandbox claim <token> --open',
  ]

  static override args = {
    target: Args.string({
      description: 'Sandbox claim URL or opaque claim token.',
      required: true,
    }),
  }

  static override flags = {
    'api-url': Flags.string({
      description:
        'Override the Platform API base URL (defaults to https://eu.platform.polymorfa.com).',
    }),
    open: Flags.boolean({
      default: false,
      description: 'Open the claim URL in your default browser.',
    }),
  }

  async run(): Promise<void> {
    const {args, flags} = await this.parse(SandboxClaim)
    const platformBaseUrl = resolveSandboxPlatformUrl(
      flags['api-url'],
      process.env,
    )
    const result = await previewClaimableSandbox({
      platformBaseUrl,
      timeoutMs: flags.timeout,
      tokenOrUrl: args.target,
    })

    let opened = false
    if (flags.open === true && result.preview.status === 'unclaimed') {
      opened = await openBrowser(result.claimUrl)
    }

    const payload = {
      ...result.preview,
      claimUrl: result.claimUrl,
      opened,
    }

    const lines = [
      `Sandbox:      ${result.preview.projectName} (${result.preview.status})`,
      `Channel:      ${result.preview.channel}`,
      `Region:       ${result.preview.region}`,
      `Project ID:   ${result.preview.projectId}`,
      `Expires at:   ${result.preview.expiresAt}`,
      `Connections:  ${result.preview.connectionCount}`,
      '',
      result.preview.status === 'unclaimed'
        ? `Open in browser to claim (revokes pmfa_sbx_ immediately): ${result.claimUrl}`
        : `Claim URL (${result.preview.status}): ${result.claimUrl}`,
    ]

    this.writeValue(payload, lines.join('\n'), flags)
  }
}

export function openBrowser(
  url: string,
  platform: NodeJS.Platform = process.platform,
  binOverride?: string,
): Promise<boolean> {
  const command =
    platform === 'darwin'
      ? {args: [url], bin: binOverride ?? 'open'}
      : platform === 'win32'
        ? {args: ['/c', 'start', '', url], bin: binOverride ?? 'cmd'}
        : {args: [url], bin: binOverride ?? 'xdg-open'}
  return new Promise((resolve) => {
    try {
      const child = spawn(command.bin, command.args, {
        detached: true,
        stdio: 'ignore',
      })
      child.once('error', () => resolve(false))
      child.once('spawn', () => {
        child.unref()
        resolve(true)
      })
    } catch {
      resolve(false)
    }
  })
}
