import {Command} from '@oclif/core'
import {PolymorfaConfigurationError} from '@polymorfa/sdk'

import {initStarter} from '../services/init-starter.js'

export default class Init extends Command {
  static override description =
    'Create a credential-free Node.js and TypeScript starter in the current directory.'
  static override examples = ['<%= config.bin %> init']

  async run(): Promise<void> {
    await this.parse(Init)
    const sdkVersion = this.config.pjson.dependencies?.['@polymorfa/sdk']
    if (sdkVersion === undefined)
      throw new PolymorfaConfigurationError(
        'This CLI installation does not name its SDK version. Reinstall @polymorfa/cli.',
        'sdk',
      )
    const result = await initStarter(process.cwd(), sdkVersion)
    this.log(
      `Created ${result.files.join(', ')} in ${result.directory}. Run npm install, then npm run typecheck.`,
    )
  }
}
